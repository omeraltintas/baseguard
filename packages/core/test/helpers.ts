import type { EolCycle, Sources, TagResolution } from "../src/sources/types.ts";

export const NOW = new Date("2026-01-15T00:00:00.000Z");

/**
 * Deterministic fake sources. Tests must never depend on Docker Hub or the
 * network, otherwise a flaky Wi-Fi turns into a red build.
 */
export function fakeSources(options?: {
  tags?: Record<string, TagResolution>;
  cycles?: Record<string, EolCycle[]>;
}): Sources {
  const tags = options?.tags ?? {};
  const cycles = options?.cycles ?? {};

  return {
    tags: {
      async resolve(_registry, repository, tag): Promise<TagResolution> {
        const key = `${repository}:${tag}`;
        const known = tags[key];
        if (known) return known;

        const tagsForRepo = Object.keys(tags)
          .filter((entry) => entry.startsWith(`${repository}:`))
          .map((entry) => entry.slice(repository.length + 1));

        // A missing tag is a finding, not a fallback: do not pretend the
        // repository merely having other tags means this one exists.
        return {
          exists: false,
          digest: null,
          lastUpdated: null,
          tags: tagsForRepo,
        };
      },
    },
    eol: {
      async cycles(product: string): Promise<EolCycle[] | null> {
        return cycles[product] ?? null;
      },
    },
  };
}

export function nodeCycles(): EolCycle[] {
  return [
    { cycle: "16", eol: "2023-09-11", latest: "16.20.2" },
    { cycle: "20", eol: "2026-04-30", latest: "20.19.0" },
    { cycle: "22", eol: "2027-04-30", latest: "22.14.0" },
    { cycle: "24", eol: "2028-04-30", latest: "24.1.0" },
  ];
}

export function healthyTags(): Record<string, TagResolution> {
  return {
    "library/node:22-alpine": {
      exists: true,
      digest: "sha256:22",
      lastUpdated: "2025-12-20T00:00:00.000Z",
      tags: ["22-alpine", "24-alpine"],
    },
    "library/node:24-alpine": {
      exists: true,
      digest: "sha256:24",
      lastUpdated: "2025-12-20T00:00:00.000Z",
      tags: ["22-alpine", "24-alpine"],
    },
    "library/node:16-alpine": {
      exists: true,
      digest: "sha256:16",
      lastUpdated: "2023-01-01T00:00:00.000Z",
      tags: ["16-alpine", "22-alpine", "24-alpine"],
    },
  };
}
