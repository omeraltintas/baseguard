import type { BaselineDiff, DiffStatus, Finding, RiskLevel, ScanResult } from "./types.ts";
import { meetsThreshold, RISK_LEVELS, RISK_WEIGHT } from "./types.ts";

export class BaselineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BaselineError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFinding(value: unknown): value is Finding {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || value.id === "") return false;
  if (typeof value.risk !== "string") return false;
  if (!(RISK_LEVELS as readonly string[]).includes(value.risk)) return false;
  if (!isRecord(value.target)) return false;
  return typeof value.target.file === "string" && typeof value.target.line === "number";
}

/**
 * Validate a previous BaseGuard report before it is used as a baseline.
 *
 * We check the fields the diff and the dashboard actually read. Rejecting
 * malformed files here gives a clear config error instead of a crash halfway
 * through a scan.
 */
export function parseBaseline(value: unknown): ScanResult {
  if (!isRecord(value)) {
    throw new BaselineError("Baseline bir JSON nesnesi olmalı.");
  }
  if (typeof value.root !== "string" || value.root === "") {
    throw new BaselineError("Baseline `root` alanı eksik veya geçersiz.");
  }
  if (typeof value.scannedAt !== "string" || Number.isNaN(new Date(value.scannedAt).getTime())) {
    throw new BaselineError("Baseline `scannedAt` alanı eksik veya geçersiz.");
  }
  if (!isRecord(value.summary)) {
    throw new BaselineError("Baseline `summary` alanı eksik.");
  }
  if (!Array.isArray(value.findings)) {
    throw new BaselineError("Baseline `findings` alanı bir dizi olmalı.");
  }
  if (!Array.isArray(value.notes)) {
    throw new BaselineError("Baseline `notes` alanı bir dizi olmalı.");
  }
  for (const finding of value.findings) {
    if (!isFinding(finding)) {
      throw new BaselineError(
        "Baseline içinde geçersiz bulgu var. Dosya `baseguard scan --out` çıktısı mı?",
      );
    }
  }

  return value as unknown as ScanResult;
}

export function parseBaselineJson(text: string): ScanResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BaselineError("Baseline geçerli bir JSON dosyası değil.");
  }
  return parseBaseline(parsed);
}

/**
 * Compare the current scan with a previous report.
 *
 * Matching is by stable finding id, not line number. A risk increase on the
 * same finding is "worsened" and gates like a new finding; a drop is
 * "improved" and is informational.
 */
export function compareToBaseline(current: ScanResult, baseline: ScanResult): ScanResult {
  const baselineById = new Map<string, Finding>();
  for (const finding of baseline.findings) {
    if (finding.suppressed) continue;
    const existing = baselineById.get(finding.id);
    if (!existing || RISK_WEIGHT[finding.risk] > RISK_WEIGHT[existing.risk]) {
      baselineById.set(finding.id, finding);
    }
  }

  const statuses: Record<string, DiffStatus> = {};
  const summary: BaselineDiff["summary"] = {
    new: 0,
    worsened: 0,
    improved: 0,
    unchanged: 0,
    resolved: 0,
    suppressed: 0,
  };

  const currentAllIds = new Set<string>();
  for (const finding of current.findings) {
    currentAllIds.add(finding.id);
    if (finding.suppressed) {
      // A policy suppression clears the gate but is not a fix. Keep it out of
      // "resolved" so the report does not claim work that never happened.
      if (baselineById.has(finding.id)) summary.suppressed += 1;
      continue;
    }

    const previous = baselineById.get(finding.id);
    if (!previous) {
      statuses[finding.id] = "new";
      summary.new += 1;
      continue;
    }

    const previousWeight = RISK_WEIGHT[previous.risk];
    const currentWeight = RISK_WEIGHT[finding.risk];
    if (currentWeight > previousWeight) {
      statuses[finding.id] = "worsened";
      summary.worsened += 1;
    } else if (currentWeight < previousWeight) {
      statuses[finding.id] = "improved";
      summary.improved += 1;
    } else {
      statuses[finding.id] = "unchanged";
      summary.unchanged += 1;
    }
  }

  const resolved = [...baselineById.values()]
    .filter((finding) => !currentAllIds.has(finding.id))
    .sort((a, b) => RISK_WEIGHT[b.risk] - RISK_WEIGHT[a.risk]);
  summary.resolved = resolved.length;

  const diff: BaselineDiff = {
    baselineScannedAt: baseline.scannedAt,
    baselineRoot: baseline.root,
    statuses,
    resolved,
    summary,
  };

  return { ...current, baseline: diff };
}

export function diffStatusFor(
  result: ScanResult,
  finding: Finding | string,
): DiffStatus | undefined {
  const id = typeof finding === "string" ? finding : finding.id;
  return result.baseline?.statuses[id];
}

/**
 * Findings that should close the CI gate.
 *
 * `onlyNew` is used with a baseline: existing debt is reported but does not
 * fail the build, while new or worsened risk still does.
 */
export function failingFindings(
  result: ScanResult,
  threshold: RiskLevel,
  options: { onlyNew?: boolean } = {},
): Finding[] {
  return result.findings.filter((finding) => {
    if (finding.suppressed) return false;
    if (!meetsThreshold(finding.risk, threshold)) return false;
    if (!options.onlyNew) return true;
    const status = result.baseline?.statuses[finding.id];
    return status === "new" || status === "worsened";
  });
}
