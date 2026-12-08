import type { ScanResult } from "../types.ts";

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";

const RISK_COLORS: Record<string, string> = {
  critical: "\x1b[41;97m",
  high: "\x1b[31m",
  medium: "\x1b[33m",
  low: "\x1b[36m",
  info: "\x1b[90m",
};

function paint(text: string, color: string, enabled: boolean): string {
  return enabled ? `${color}${text}${RESET}` : text;
}

function pad(value: string, width: number): string {
  if (value.length === width) return value;
  if (value.length > width) return `${value.slice(0, Math.max(0, width - 1))}…`;
  return value.padEnd(width, " ");
}

function truncate(value: string, width: number): string {
  return value.length > width ? `${value.slice(0, Math.max(0, width - 1))}…` : value;
}

export interface TableOptions {
  color: boolean;
}

export function formatTable(result: ScanResult, options: TableOptions): string {
  const { summary } = result;
  const lines: string[] = [];
  const active = result.findings.filter((finding) => !finding.suppressed);

  lines.push(
    `${paint("BaseGuard", BOLD, options.color)} ${paint(
      "container image risk report",
      DIM,
      options.color,
    )}`,
  );
  lines.push(
    `${summary.dockerfiles} Dockerfile · ${summary.images} imaj · ${summary.findings} bulgu` +
      (summary.suppressed > 0 ? ` · ${summary.suppressed} bastırıldı` : ""),
  );
  lines.push("");

  if (active.length === 0) {
    lines.push(paint("Temiz. Değerlendirilen imajlarda eşik üstü risk yok.", "\x1b[32m", options.color));
  } else {
    const widths = {
      risk: 8,
      image: Math.min(34, Math.max(18, ...active.map((finding) => (finding.image ?? "-").length))),
      where: Math.min(38, Math.max(16, ...active.map((finding) => locationOf(finding).length))),
    };

    lines.push(
      `${pad("RISK", widths.risk)}  ${pad("IMAGE", widths.image)}  ${pad(
        "WHERE",
        widths.where,
      )}  WHY`,
    );

    for (const finding of active) {
      const riskText = paint(
        pad(finding.risk.toUpperCase(), widths.risk),
        RISK_COLORS[finding.risk] ?? "",
        options.color,
      );
      const image = pad(finding.image ?? "-", widths.image);
      const where = pad(locationOf(finding), widths.where);
      const why = truncate(finding.reasons[0] ?? finding.title, 80);
      lines.push(`${riskText}  ${image}  ${where}  ${why}`);
      if (finding.fix) {
        lines.push(
          `${" ".repeat(widths.risk + 2)}${paint(`↳ düzeltme: ${finding.fix.to}`, DIM, options.color)}`,
        );
      }
    }
  }

  if (summary.suppressed > 0) {
    lines.push("");
    lines.push(paint(`${summary.suppressed} bulgu politika ile bastırıldı.`, DIM, options.color));
  }

  if (result.notes.length > 0) {
    lines.push("");
    lines.push(paint("Notlar:", BOLD, options.color));
    for (const note of result.notes) lines.push(paint(`  - ${note}`, DIM, options.color));
  }

  return lines.join("\n");
}

function locationOf(finding: ScanResult["findings"][number]): string {
  const stage = finding.target.stage ? ` (${finding.target.stage})` : "";
  return `${finding.target.file}:${finding.target.line}${stage}`;
}

export function summaryLine(result: ScanResult): string {
  const { summary } = result;
  return `en yüksek risk: ${summary.highest} · bulgu: ${summary.findings} (${RISK_LINE(summary)})`;
}

function RISK_LINE(summary: ScanResult["summary"]): string {
  return (["critical", "high", "medium", "low"] as const)
    .filter((level) => summary.byRisk[level] > 0)
    .map((level) => `${level}=${summary.byRisk[level]}`)
    .join(", ") || "risk yok";
}
