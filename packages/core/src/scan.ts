import { readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { compareToBaseline } from "./baseline.ts";
import { discoverDockerfiles, parseDockerfile } from "./discovery/dockerfile.ts";
import { applyPolicy, DEFAULT_POLICY, type Policy } from "./policy.ts";
import { evaluateDockerfile } from "./risk/evaluate.ts";
import { createLiveSources } from "./sources/live.ts";
import type { Sources } from "./sources/types.ts";
import type { RiskLevel, ScanResult, ScanSummary } from "./types.ts";
import { maxRisk, RISK_LEVELS } from "./types.ts";

export interface ScanOptions {
  root: string;
  sources?: Sources;
  policy?: Policy;
  now?: Date;
  baseline?: ScanResult;
}

function emptyByRisk(): Record<RiskLevel, number> {
  return { info: 0, low: 0, medium: 0, high: 0, critical: 0 };
}

/**
 * Scan a directory.
 *
 * Determinism matters: callers can pass `now` and `sources`, so a test and a
 * re-run on the same day produce the same result.
 */
export async function scan(options: ScanOptions): Promise<ScanResult> {
  const root = resolve(options.root);
  const now = options.now ?? new Date();
  const sources = options.sources ?? createLiveSources();
  const policy = options.policy ?? DEFAULT_POLICY;

  const files = await discoverDockerfiles(root);
  const notes = new Set<string>();
  const images = new Set<string>();
  const rawFindings = [];

  for (const file of files) {
    const content = await readFile(file, "utf8");
    const report = parseDockerfile(
      content,
      relative(root, file).split("\\").join("/"),
    );
    for (const stage of report.stages) {
      if (stage.base.unresolved) continue;
      images.add(`${stage.base.registry}/${stage.base.repository}:${stage.base.tag}`);
    }
    const evaluated = await evaluateDockerfile(report, sources, now);
    rawFindings.push(...evaluated.findings);
    for (const note of evaluated.notes) notes.add(note);
  }

  // The same image can appear in several Dockerfiles. Keep one finding per id,
  // preferring the highest score so the summary is not inflated.
  const deduped = new Map<string, (typeof rawFindings)[number]>();
  for (const finding of rawFindings) {
    const existing = deduped.get(finding.id);
    if (!existing || finding.score > existing.score) deduped.set(finding.id, finding);
  }

  const findings = applyPolicy([...deduped.values()], policy, now);
  const active = findings.filter((finding) => !finding.suppressed);

  const byRisk = emptyByRisk();
  let highest: RiskLevel = "info";
  for (const finding of active) {
    byRisk[finding.risk] += 1;
    highest = maxRisk(highest, finding.risk);
  }

  const summary: ScanSummary = {
    dockerfiles: files.length,
    images: images.size,
    findings: active.length,
    suppressed: findings.length - active.length,
    highest,
    byRisk,
  };

  const result: ScanResult = {
    // Keep the caller's path so JSON reports stay portable across machines.
    root: options.root,
    scannedAt: now.toISOString(),
    summary,
    findings,
    notes: [...notes].sort(),
  };

  return options.baseline ? compareToBaseline(result, options.baseline) : result;
}

export function riskLevels(): readonly RiskLevel[] {
  return RISK_LEVELS;
}
