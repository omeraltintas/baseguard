import type { Finding, RiskLevel, ScanResult } from "@baseguard/core";

export const RISK_ORDER: RiskLevel[] = ["critical", "high", "medium", "low", "info"];

export const RISK_LABEL: Record<RiskLevel, string> = {
  critical: "Kritik",
  high: "Yüksek",
  medium: "Orta",
  low: "Düşük",
  info: "Bilgi",
};

export const RISK_COLOR: Record<RiskLevel, string> = {
  critical: "#ff5c5c",
  high: "#ff8a4c",
  medium: "#ffc857",
  low: "#4dd4c0",
  info: "#7b8aa0",
};

export function riskRank(risk: RiskLevel): number {
  const index = RISK_ORDER.indexOf(risk);
  return index === -1 ? RISK_ORDER.length : index;
}

export function activeFindings(scan: ScanResult): Finding[] {
  return scan.findings.filter((finding) => !finding.suppressed);
}

export function suppressedFindings(scan: ScanResult): Finding[] {
  return scan.findings.filter((finding) => finding.suppressed);
}

export function matchesQuery(finding: Finding, query: string): boolean {
  if (!query.trim()) return true;
  const needle = query.toLocaleLowerCase("tr-TR");
  const haystack = [
    finding.image ?? "",
    finding.title,
    finding.target.file,
    finding.target.stage ?? "",
    ...finding.reasons,
  ]
    .join(" ")
    .toLocaleLowerCase("tr-TR");
  return haystack.includes(needle);
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" }).format(date);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function daysBetween(fromIso: string, toIso: string): number | null {
  const from = new Date(fromIso).getTime();
  const to = new Date(toIso).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.round((to - from) / 86_400_000);
}

export function signalString(finding: Finding, key: string): string | null {
  const value = finding.signals[key];
  return typeof value === "string" && value !== "" ? value : null;
}

export function signalNumber(finding: Finding, key: string): number | null {
  const value = finding.signals[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function isScanResult(value: unknown): value is ScanResult {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.scannedAt === "string" &&
    typeof candidate.summary === "object" &&
    candidate.summary !== null &&
    Array.isArray(candidate.findings) &&
    Array.isArray(candidate.notes) &&
    typeof candidate.root === "string"
  );
}

export interface EolEntry {
  finding: Finding;
  date: string | null;
  days: number | null;
  ended: boolean;
}

/** Destek bitişlerini tarama zamanına göre sıralar. */
export function eolEntries(scan: ScanResult): EolEntry[] {
  const entries: EolEntry[] = [];

  for (const finding of activeFindings(scan)) {
    const eol = finding.signals.eol;
    if (typeof eol === "string") {
      const days = daysBetween(eol, scan.scannedAt);
      entries.push({
        finding,
        date: eol,
        days,
        ended: days !== null && days >= 0,
      });
    } else if (eol === true) {
      entries.push({ finding, date: null, days: null, ended: true });
    }
  }

  return entries.sort((a, b) => {
    const left = a.date ? new Date(a.date).getTime() : Number.MAX_SAFE_INTEGER;
    const right = b.date ? new Date(b.date).getTime() : Number.MAX_SAFE_INTEGER;
    return right - left;
  });
}

export function initialsForImage(image: string | null): string {
  if (!image) return "ARG";
  const name = image.split("/").at(-1) ?? image;
  const base = name.split(":")[0] ?? name;
  return base.slice(0, 3).toUpperCase();
}
