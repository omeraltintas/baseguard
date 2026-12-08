import type { RiskLevel } from "@baseguard/core";
import { RISK_COLOR, RISK_LABEL, RISK_ORDER } from "../lib/scan";

const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function RiskDonut({ byRisk }: { byRisk: Record<RiskLevel, number> }) {
  const entries = RISK_ORDER.map((risk) => ({ risk, count: byRisk[risk] })).filter(
    (entry) => entry.count > 0,
  );
  const total = entries.reduce((sum, entry) => sum + entry.count, 0);

  let offset = 0;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Risk dağılımı</h2>
        <span>{total} bulgu</span>
      </div>

      <div className="donut-wrap">
        <svg
          viewBox="0 0 120 120"
          className="donut"
          role="img"
          aria-label={`Toplam ${total} aktif bulgu`}
        >
          <circle cx="60" cy="60" r={RADIUS} fill="none" stroke="#1b2635" strokeWidth="14" />
          {entries.map((entry) => {
            const length = (entry.count / total) * CIRCUMFERENCE;
            const segment = (
              <circle
                key={entry.risk}
                cx="60"
                cy="60"
                r={RADIUS}
                fill="none"
                stroke={RISK_COLOR[entry.risk]}
                strokeWidth="14"
                strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 60 60)"
              />
            );
            offset += length;
            return segment;
          })}
        </svg>
        <div className="donut-center">
          <strong>{total}</strong>
          <span>aktif bulgu</span>
        </div>
      </div>

      <ul className="legend">
        {entries.map((entry) => (
          <li key={entry.risk}>
            <span className="dot" style={{ background: RISK_COLOR[entry.risk] }} />
            <span>{RISK_LABEL[entry.risk]}</span>
            <strong>{entry.count}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
