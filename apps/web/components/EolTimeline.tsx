import type { EolEntry } from "../lib/scan";
import { formatDate } from "../lib/scan";

export function EolTimeline({ entries }: { entries: EolEntry[] }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Destek bitişleri</h2>
        <span>{entries.length}</span>
      </div>

      {entries.length === 0 ? (
        <p className="empty-note">Değerlendirilen imajlarda bilinen bir destek bitişi yok.</p>
      ) : (
        <ol className="timeline">
          {entries.map(({ finding, date, days, ended }) => (
            <li key={finding.id}>
              <span className={`dot accent-bg-${finding.risk}`} aria-hidden="true" />
              <div>
                <strong>{finding.image ?? finding.title}</strong>
                <span className="timeline-meta">
                  {date
                    ? `${formatDate(date)} · ${
                        ended
                          ? `${days ?? 0} gün önce`
                          : `${Math.abs(days ?? 0)} gün kaldı`
                      }`
                    : "desteklenmiyor"}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
