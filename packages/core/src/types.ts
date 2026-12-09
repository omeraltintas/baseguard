/**
 * Shared domain types for BaseGuard.
 *
 * The core is deliberately dependency-free: scanning, parsing and scoring are
 * pure functions that take data in and return findings. Network access lives
 * behind the `Sources` interfaces so tests never touch the internet.
 */

export type RiskLevel = "info" | "low" | "medium" | "high" | "critical";

export const RISK_LEVELS: readonly RiskLevel[] = ["info", "low", "medium", "high", "critical"];

export const RISK_WEIGHT: Record<RiskLevel, number> = {
  info: 0,
  low: 15,
  medium: 40,
  high: 70,
  critical: 90,
};

export type FindingKind = "image-risk" | "unresolved" | "policy";

export interface TargetRef {
  /** Path relative to the scan root, always POSIX style. */
  file: string;
  line: number;
  stage: string | null;
  isFinal: boolean;
}

export interface ImageRef {
  /** Exactly what the Dockerfile wrote, after ARG substitution. */
  raw: string;
  registry: string;
  /** Full repository path, e.g. `library/node`. */
  repository: string;
  tag: string;
  digest: string | null;
  platform: string | null;
  unresolved: boolean;
}

export interface DockerfileStage {
  index: number;
  /** Name from `AS <name>`, if any. */
  name: string | null;
  base: ImageRef;
  /** Set when `FROM <name>` refers to an earlier build stage. */
  fromStage: string | null;
  isFinal: boolean;
  line: number;
}

export interface DockerfileReport {
  file: string;
  stages: DockerfileStage[];
  args: Record<string, string>;
}

export interface Fix {
  type: "image-bump";
  from: string;
  to: string;
  /** Human readable confidence note about the suggested target tag. */
  note: string;
}

export interface Suppression {
  reason: string;
  expires?: string;
  matchedBy: "id" | "image";
}

export interface Finding {
  /** Stable across line moves, safe to use in ignore rules. */
  id: string;
  kind: FindingKind;
  risk: RiskLevel;
  score: number;
  title: string;
  target: TargetRef;
  image: string | null;
  /** Ordered, human readable explanation. This is the product. */
  reasons: string[];
  fix?: Fix;
  suppressed?: Suppression;
  signals: Record<string, unknown>;
}

export interface ScanSummary {
  dockerfiles: number;
  images: number;
  findings: number;
  suppressed: number;
  highest: RiskLevel;
  byRisk: Record<RiskLevel, number>;
}

export type DiffStatus = "new" | "worsened" | "improved" | "unchanged";

export interface BaselineDiff {
  baselineScannedAt: string;
  baselineRoot: string;
  /** Status for every active finding in the current scan, keyed by finding id. */
  statuses: Record<string, DiffStatus>;
  /** Findings that were active in the baseline but no longer gate this scan. */
  resolved: Finding[];
  summary: {
    new: number;
    worsened: number;
    improved: number;
    unchanged: number;
    resolved: number;
    /** Previously active findings that are now hidden by policy. */
    suppressed: number;
  };
}

export interface ScanResult {
  /** Path as the user supplied it, not an absolute path. */
  root: string;
  scannedAt: string;
  summary: ScanSummary;
  findings: Finding[];
  notes: string[];
  /** Present only when the scan was compared against a previous report. */
  baseline?: BaselineDiff;
}

export function downgrade(risk: RiskLevel): RiskLevel {
  const index = RISK_LEVELS.indexOf(risk);
  return RISK_LEVELS[Math.max(0, index - 1)] ?? "info";
}

export function maxRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return RISK_WEIGHT[a] >= RISK_WEIGHT[b] ? a : b;
}

export function meetsThreshold(risk: RiskLevel, threshold: RiskLevel): boolean {
  return RISK_WEIGHT[risk] >= RISK_WEIGHT[threshold];
}
