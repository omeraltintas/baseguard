import type { DiffStatus, Finding } from "@baseguard/core";
import { DIFF_LABEL, formatDate, RISK_LABEL } from "../lib/scan";

const SIGNAL_LABELS: Record<string, string> = {
  tag: "Tag",
  digest: "Digest",
  lastUpdated: "Son güncelleme",
  isFinal: "Runtime imajı",
  eol: "Destek bitişi",
  cycle: "Sürüm döngüsü",
  ageDays: "İmaj yaşı",
  suggestedTag: "Önerilen tag",
  suggestedTagVerified: "Hedef doğrulandı",
  eolInDays: "Kalan gün",
};

function signalText(key: string, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value ? "evet" : "hayır";
  if (typeof value === "number") {
    if (key === "ageDays") return `${value} gün`;
    return String(value);
  }
  if (typeof value === "string") {
    if (value === "") return null;
    if (key === "lastUpdated" || key === "eol") return formatDate(value);
    if (key === "digest" && value.length > 18) return `${value.slice(0, 18)}…`;
    return value;
  }
  return null;
}

interface FindingCardProps {
  finding: Finding;
  open: boolean;
  onToggle: () => void;
  status?: DiffStatus;
}

export function FindingCard({ finding, open, onToggle, status }: FindingCardProps) {
  return (
    <article className={`finding accent-${finding.risk} ${open ? "open" : ""}`}>
      <button
        type="button"
        className="finding-head"
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className="finding-badges">
          <span className={`pill risk-${finding.risk}`}>{RISK_LABEL[finding.risk]}</span>
          {status ? <span className={`diff diff-${status}`}>{DIFF_LABEL[status]}</span> : null}
        </span>
        <span className="finding-title">
          <strong>{finding.image ?? finding.title}</strong>
          <span className="finding-loc">
            {finding.target.file}:{finding.target.line}
            {finding.target.stage ? ` · ${finding.target.stage}` : ""}
          </span>
        </span>
        <span className="chev" aria-hidden="true">
          {open ? "−" : "+"}
        </span>
      </button>

      {open ? (
        <div className="finding-body">
          <p className="finding-lede">{finding.title}</p>

          <ul className="reasons">
            {finding.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>

          <div className="signal-grid">
            {Object.entries(finding.signals).map(([key, value]) => {
              const text = signalText(key, value);
              if (!text) return null;
              return (
                <span className="signal" key={key}>
                  <span>{SIGNAL_LABELS[key] ?? key}</span>
                  <strong>{text}</strong>
                </span>
              );
            })}
          </div>

          {finding.fix ? (
            <div className="fix">
              <div className="fix-head">
                <span className="fix-label">Önerilen düzeltme</span>
                <code>
                  {finding.fix.from} <span aria-hidden="true">→</span> {finding.fix.to}
                </code>
              </div>
              <p>{finding.fix.note}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
