import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { DockerfileReport, DockerfileStage, ImageRef } from "../types.ts";

const FROM_PATTERN = /^\s*FROM\s+(?:--platform=(\S+)\s+)?(\S+)(?:\s+AS\s+(\S+))?\s*$/i;
const ARG_PATTERN = /^\s*ARG\s+([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?\s*$/;
const SKIP_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".turbo",
  ".cache",
  "coverage",
  ".venv",
  "vendor",
]);

/**
 * Turn a Docker image reference into its parts.
 *
 * Handles the cases that actually break naive implementations:
 * registry:port, digests, official images without a namespace, and tags
 * containing dots or dashes.
 */
export function parseImageRef(input: string, platform: string | null = null): ImageRef {
  const raw = input.trim();
  let rest = raw;
  let digest: string | null = null;

  const at = rest.lastIndexOf("@");
  if (at > 0) {
    digest = rest.slice(at + 1);
    rest = rest.slice(0, at);
  }

  let registry = "docker.io";
  const firstSlash = rest.indexOf("/");
  if (firstSlash > 0) {
    const head = rest.slice(0, firstSlash);
    if (head.includes(".") || head.includes(":") || head === "localhost") {
      registry = head;
      rest = rest.slice(firstSlash + 1);
    }
  }

  let tag = "latest";
  const lastSlash = rest.lastIndexOf("/");
  const lastColon = rest.lastIndexOf(":");
  if (lastColon > lastSlash) {
    tag = rest.slice(lastColon + 1);
    rest = rest.slice(0, lastColon);
  }

  let repository = rest;
  if (registry === "docker.io" && !repository.includes("/")) {
    repository = `library/${repository}`;
  }

  return {
    raw,
    registry,
    repository,
    tag,
    digest,
    platform,
    unresolved: false,
  };
}

/**
 * Substitute `$NAME`, `${NAME}` and `${NAME:-fallback}` using build args.
 * Missing values are reported instead of silently producing a broken image.
 */
export function substituteArgs(
  value: string,
  args: Record<string, string | undefined>,
): { value: string; missing: string[] } {
  const missing: string[] = [];
  const replaced = value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (_match, braced: string | undefined, fallback: string | undefined, bare: string | undefined) => {
      const name = braced ?? bare ?? "";
      const resolved = args[name];
      if (resolved !== undefined && resolved !== "") return resolved;
      if (fallback !== undefined) return fallback;
      missing.push(name);
      return "";
    },
  );
  return { value: replaced, missing };
}

function logicalLines(content: string): Array<{ text: string; line: number }> {
  const rawLines = content.split(/\r?\n/);
  const result: Array<{ text: string; line: number }> = [];
  let buffer = "";
  let startLine = 1;

  for (let index = 0; index < rawLines.length; index += 1) {
    const line = rawLines[index] ?? "";
    if (/^\s*#/.test(line)) continue;
    if (buffer === "") startLine = index + 1;

    if (line.trimEnd().endsWith("\\")) {
      buffer += `${line.trimEnd().slice(0, -1)} `;
      continue;
    }

    buffer += line;
    if (buffer.trim() !== "") result.push({ text: buffer, line: startLine });
    buffer = "";
  }

  if (buffer.trim() !== "") result.push({ text: buffer, line: startLine });
  return result;
}

export function parseDockerfile(content: string, file = "Dockerfile"): DockerfileReport {
  const args: Record<string, string | undefined> = {};
  const stages: DockerfileStage[] = [];
  const aliases = new Map<string, ImageRef>();

  for (const { text, line } of logicalLines(content)) {
    const argMatch = text.match(ARG_PATTERN);
    if (argMatch) {
      const name = argMatch[1] as string;
      const rawDefault = argMatch[2];
      if (rawDefault !== undefined) {
        const cleaned = rawDefault.trim().replace(/^["']|["']$/g, "");
        const { value, missing } = substituteArgs(cleaned, args);
        args[name] = missing.length > 0 ? undefined : value;
      } else if (!(name in args)) {
        args[name] = undefined;
      }
      continue;
    }

    const fromMatch = text.match(FROM_PATTERN);
    if (!fromMatch) continue;

    const platform = fromMatch[1] ?? null;
    const token = fromMatch[2] as string;
    const alias = fromMatch[3] ?? null;

    const { value: expanded, missing } = substituteArgs(token, args);
    const reference = expanded.trim();

    let fromStage: string | null = null;
    let base: ImageRef;

    const inherited = aliases.get(reference.toLowerCase());
    if (!missing.length && inherited) {
      fromStage = reference.toLowerCase();
      base = { ...inherited };
    } else if (!reference || missing.length > 0) {
      base = {
        raw: token,
        registry: "docker.io",
        repository: "",
        tag: "",
        digest: null,
        platform,
        unresolved: true,
      };
    } else {
      base = parseImageRef(reference, platform);
    }

    const stage: DockerfileStage = {
      index: stages.length,
      name: alias,
      base,
      fromStage,
      isFinal: false,
      line,
    };
    stages.push(stage);
    if (alias) aliases.set(alias.toLowerCase(), base);
  }

  if (stages.length > 0) {
    const last = stages[stages.length - 1] as DockerfileStage;
    last.isFinal = true;
  }

  const resolvedArgs: Record<string, string> = {};
  for (const [key, value] of Object.entries(args)) {
    if (value !== undefined) resolvedArgs[key] = value;
  }

  return { file, stages, args: resolvedArgs };
}

export function isDockerfileName(name: string): boolean {
  return (
    name === "Dockerfile" ||
    name === "dockerfile" ||
    name.endsWith(".Dockerfile") ||
    name.startsWith("Dockerfile.")
  );
}

/** Recursively find Dockerfiles, skipping the directories that never matter. */
export async function discoverDockerfiles(root: string, maxDepth = 6): Promise<string[]> {
  const found: string[] = [];

  async function walk(directory: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        await walk(join(directory, entry.name), depth + 1);
      } else if (entry.isFile() && isDockerfileName(entry.name)) {
        found.push(join(directory, entry.name));
      }
    }
  }

  await walk(root, 0);
  return found.sort();
}
