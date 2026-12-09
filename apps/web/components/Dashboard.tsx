"use client";

import type { RiskLevel, ScanResult } from "@baseguard/core";
import { useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import {
  activeFindings,
  DIFF_LABEL,
  DIFF_ORDER,
  diffStatusFor,
  eolEntries,
  formatDate,
  formatDateTime,
  isScanResult,
  matchesQuery,
  riskRank,
  RISK_LABEL,
  RISK_ORDER,
  suppressedFindings,
} from "../lib/scan";
import { EolTimeline } from "./EolTimeline";
import { FindingCard } from "./FindingCard";
import { RiskDonut } from "./RiskDonut";

function ShieldMark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
      <path
        d="M12 2.5 4.5 5.5v6c0 5 3.2 8.4 7.5 10 4.3-1.6 7.5-5 7.5-10v-6L12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="m8.8 11.8 2.2 2.2 4.2-4.4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="kpi">
      <span className="kpi-label">{label}</span>
      <strong className="kpi-value">{value}</strong>
      {hint ? <span className="kpi-hint">{hint}</span> : null}
    </div>
  );
}

type RiskFilter = RiskLevel | "all";

export function Dashboard({ initial }: { initial: ScanResult }) {
  const [scan, setScan] = useState<ScanResult>(initial);
  const [query, setQuery] = useState("");
  const [risk, setRisk] = useState<RiskFilter>("all");
  const [openId, setOpenId] = useState<string | null>(
    activeFindings(initial)[0]?.id ?? null,
  );
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const active = activeFindings(scan);
  const suppressed = suppressedFindings(scan);
  const baseline = scan.baseline;
  const isDemo = scan === initial;

  const visible = useMemo(() => {
    return active
      .filter((finding) => (risk === "all" ? true : finding.risk === risk))
      .filter((finding) => matchesQuery(finding, query))
      .sort((a, b) => riskRank(a.risk) - riskRank(b.risk) || b.score - a.score);
  }, [active, query, risk]);

  const eol = useMemo(() => eolEntries(scan), [scan]);

  async function loadFile(file: File) {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isScanResult(parsed)) {
        throw new Error("Bu dosya bir BaseGuard raporu değil. `baseguard scan --out` çıktısını dene.");
      }
      setScan(parsed);
      setQuery("");
      setRisk("all");
      setOpenId(activeFindings(parsed)[0]?.id ?? null);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Dosya okunamadı.");
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files.item(0);
    if (file) void loadFile(file);
  }

  function resetDemo() {
    setScan(initial);
    setQuery("");
    setRisk("all");
    setOpenId(activeFindings(initial)[0]?.id ?? null);
    setError(null);
  }

  const filterEntries: Array<{ key: RiskFilter; label: string; count: number }> = [
    { key: "all", label: "Tümü", count: active.length },
    ...RISK_ORDER.filter((level) => scan.summary.byRisk[level] > 0).map((level) => ({
      key: level as RiskFilter,
      label: RISK_LABEL[level],
      count: scan.summary.byRisk[level],
    })),
  ];

  return (
    <div
      className="page"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={onDrop}
    >
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <ShieldMark />
          </span>
          <span className="brand-name">BaseGuard</span>
          <span className="brand-tag">container image risk</span>
        </div>

        <div className="topbar-actions">
          {!isDemo ? (
            <button type="button" className="ghost" onClick={resetDemo}>
              Demo verisine dön
            </button>
          ) : null}
          <span className="badge">v0.2 · statik demo</span>
          <button type="button" className="primary" onClick={() => fileInput.current?.click()}>
            JSON yükle
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.item(0);
              if (file) void loadFile(file);
              event.currentTarget.value = "";
            }}
          />
        </div>
      </header>

      <section className="hero">
        <p className="eyebrow">Dockerfile → risk → düzeltme</p>
        <h1>
          Hangi imaj <span>gerçekten</span> riskli?
        </h1>
        <p className="lede">
          Destek dışı base imajlar, silinmiş tag'ler ve yıllardır dokunulmamış imajlar.
          Her bulgu bir gerekçe ve mümkünse bir düzeltme önerisi taşır.
        </p>
        <div className="scan-meta">
          <code>{scan.root}</code>
          <span>·</span>
          <span>{formatDateTime(scan.scannedAt)}</span>
          <span>·</span>
          <span>{scan.summary.dockerfiles} Dockerfile</span>
        </div>
      </section>

      <section className="kpis" aria-label="Tarama özeti">
        <Kpi label="Dockerfile" value={String(scan.summary.dockerfiles)} />
        <Kpi label="Benzersiz imaj" value={String(scan.summary.images)} />
        <Kpi label="Aktif bulgu" value={String(scan.summary.findings)} />
        <Kpi label="Bastırılan" value={String(scan.summary.suppressed)} hint="politika ile" />
        <Kpi
          label="En yüksek risk"
          value={RISK_LABEL[scan.summary.highest]}
          hint={`fail_on eşiği: yüksek`}
        />
      </section>

      <div className="layout">
        <main>
          <div className="toolbar">
            <div className="risk-filter" role="group" aria-label="Risk filtresi">
              {filterEntries.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  className={`chip ${risk === entry.key ? "active" : ""}`}
                  onClick={() => setRisk(entry.key)}
                  aria-pressed={risk === entry.key}
                >
                  {entry.label}
                  <span>{entry.count}</span>
                </button>
              ))}
            </div>

            <label className="search">
              <span className="search-icon" aria-hidden="true">
                ⌕
              </span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="İmaj, dosya veya gerekçe ara"
                aria-label="Bulgu ara"
              />
            </label>
          </div>

          <div className="finding-list">
            {visible.length === 0 ? (
              <div className="empty-state">
                <strong>Bu filtreye uyan bulgu yok.</strong>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    setQuery("");
                    setRisk("all");
                  }}
                >
                  Filtreleri temizle
                </button>
              </div>
            ) : (
              visible.map((finding) => (
                <FindingCard
                  key={finding.id}
                  finding={finding}
                  status={diffStatusFor(scan, finding)}
                  open={openId === finding.id}
                  onToggle={() =>
                    setOpenId((current) => (current === finding.id ? null : finding.id))
                  }
                />
              ))
            )}
          </div>
        </main>

        <aside className="sidebar">
          {baseline ? (
            <section className="panel">
              <div className="panel-head">
                <h2>Baseline karşılaştırması</h2>
                <span>{formatDate(baseline.baselineScannedAt)}</span>
              </div>
              <div className="diff-summary">
                {DIFF_ORDER.map((status) => (
                  <div className={`diff-cell diff-cell-${status}`} key={status}>
                    <span>{DIFF_LABEL[status]}</span>
                    <strong>{baseline.summary[status]}</strong>
                  </div>
                ))}
                <div className="diff-cell diff-cell-resolved">
                  <span>Çözülen</span>
                  <strong>{baseline.summary.resolved}</strong>
                </div>
                {baseline.summary.suppressed > 0 ? (
                  <div className="diff-cell diff-cell-suppressed">
                    <span>Bastırılan</span>
                    <strong>{baseline.summary.suppressed}</strong>
                  </div>
                ) : null}
              </div>
              {baseline.resolved.length > 0 ? (
                <ul className="resolved-list">
                  {baseline.resolved.map((finding) => (
                    <li key={finding.id}>
                      <strong>{finding.image ?? finding.title}</strong>
                      <span>
                        {finding.target.file}:{finding.target.line}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <RiskDonut byRisk={scan.summary.byRisk} />
          <EolTimeline entries={eol} />

          {suppressed.length > 0 ? (
            <section className="panel">
              <div className="panel-head">
                <h2>Bastırılanlar</h2>
                <span>{suppressed.length}</span>
              </div>
              <ul className="suppressed-list">
                {suppressed.map((finding) => (
                  <li key={finding.id}>
                    <strong>{finding.image ?? finding.title}</strong>
                    <span>{finding.suppressed?.reason}</span>
                    {finding.suppressed?.expires ? (
                      <em>{formatDate(finding.suppressed.expires)} tarihine kadar</em>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {scan.notes.length > 0 ? (
            <section className="panel">
              <div className="panel-head">
                <h2>Kapsam notları</h2>
                <span>{scan.notes.length}</span>
              </div>
              <ul className="notes">
                {scan.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>

      <footer className="footer">
        <span>BaseGuard v0.2</span>
        <span>
          Kendi raporunu görmek için <code>baseguard scan . --out rapor.json</code> çalıştır,
          dosyayı bu sayfaya bırak.
        </span>
      </footer>

      {dragging ? (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-box">
            <strong>Raporu bırak</strong>
            <span>BaseGuard JSON çıktısı</span>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="toast" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Kapat">
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}
