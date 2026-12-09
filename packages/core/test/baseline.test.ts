import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareToBaseline,
  failingFindings,
  parseBaselineJson,
  BaselineError,
} from "../src/baseline.ts";
import { formatTable } from "../src/report/table.ts";
import { toSarif } from "../src/report/sarif.ts";
import type { Finding, RiskLevel, ScanResult } from "../src/types.ts";
import { RISK_WEIGHT } from "../src/types.ts";

function makeFinding(id: string, risk: RiskLevel): Finding {
  return {
    id,
    kind: "image-risk",
    risk,
    score: RISK_WEIGHT[risk],
    title: id,
    target: {
      file: "Dockerfile",
      line: 1,
      stage: "final",
      isFinal: true,
    },
    image: id,
    reasons: ["test"],
    signals: {},
  };
}

function makeScan(findings: Finding[]): ScanResult {
  return {
    root: "fixtures",
    scannedAt: "2026-01-01T00:00:00.000Z",
    summary: {
      dockerfiles: 1,
      images: findings.length,
      findings: findings.length,
      suppressed: 0,
      highest: "high",
      byRisk: { critical: 0, high: 0, medium: 0, low: 0, info: 0 },
    },
    findings,
    notes: [],
  };
}

test("baseline: yeni, kötüleşen ve çözülen bulguları ayırır", () => {
  const baseline = makeScan([
    makeFinding("image-risk:a:runtime", "high"),
    makeFinding("image-risk:b:runtime", "medium"),
    makeFinding("image-risk:c:runtime", "low"),
    makeFinding("image-risk:e:runtime", "medium"),
  ]);
  const suppressed = makeFinding("image-risk:c:runtime", "low");
  suppressed.suppressed = { reason: "planlı geçiş", matchedBy: "id" };

  const current = makeScan([
    makeFinding("image-risk:a:runtime", "high"),
    makeFinding("image-risk:b:runtime", "high"),
    makeFinding("image-risk:d:runtime", "high"),
    suppressed,
  ]);

  const compared = compareToBaseline(current, baseline);
  assert.ok(compared.baseline);
  assert.deepEqual(compared.baseline.summary, {
    new: 1,
    worsened: 1,
    improved: 0,
    unchanged: 1,
    resolved: 1,
    suppressed: 1,
  });
  assert.equal(compared.baseline.statuses["image-risk:a:runtime"], "unchanged");
  assert.equal(compared.baseline.statuses["image-risk:b:runtime"], "worsened");
  assert.equal(compared.baseline.statuses["image-risk:d:runtime"], "new");
  assert.equal(compared.baseline.statuses["image-risk:c:runtime"], undefined);
  assert.equal(compared.baseline.resolved[0]?.id, "image-risk:e:runtime");
});

test("baseline: risk düşüşü iyileşme sayılır", () => {
  const baseline = makeScan([makeFinding("image-risk:node:16-alpine:runtime", "high")]);
  const current = makeScan([makeFinding("image-risk:node:16-alpine:runtime", "medium")]);

  const compared = compareToBaseline(current, baseline);
  assert.equal(compared.baseline?.statuses["image-risk:node:16-alpine:runtime"], "improved");
  assert.equal(compared.baseline?.summary.improved, 1);
});

test("baseline: yalnızca yeni ve kötüleşen bulgular CI kapısını kapatır", () => {
  const baseline = makeScan([
    makeFinding("image-risk:old:runtime", "high"),
    makeFinding("image-risk:worse:runtime", "medium"),
  ]);
  const current = makeScan([
    makeFinding("image-risk:old:runtime", "high"),
    makeFinding("image-risk:worse:runtime", "high"),
    makeFinding("image-risk:new:runtime", "high"),
    makeFinding("image-risk:lower:runtime", "medium"),
  ]);

  const compared = compareToBaseline(current, baseline);
  const failing = failingFindings(compared, "high", { onlyNew: true }).map(
    (finding) => finding.id,
  );

  assert.deepEqual(failing.sort(), [
    "image-risk:new:runtime",
    "image-risk:worse:runtime",
  ]);
  assert.deepEqual(
    failingFindings(compared, "high").map((finding) => finding.id).sort(),
    ["image-risk:new:runtime", "image-risk:old:runtime", "image-risk:worse:runtime"],
  );
});

test("baseline: tablo karşılaştırma özeti ve durum sütununu gösterir", () => {
  const baseline = makeScan([makeFinding("image-risk:node:18-alpine:runtime", "medium")]);
  const current = makeScan([
    makeFinding("image-risk:node:18-alpine:runtime", "high"),
    makeFinding("image-risk:redis:5-alpine:runtime", "high"),
  ]);

  const table = formatTable(compareToBaseline(current, baseline), { color: false });
  assert.ok(table.includes("Baseline 2026-01-01"));
  assert.ok(table.includes("yeni 1"));
  assert.ok(table.includes("kötüleşen 1"));
  assert.ok(table.includes("DURUM"));
  assert.ok(table.includes("YENİ"));
  assert.ok(table.includes("KÖTÜ"));
});

test("baseline: SARIF diff durumunu ve baseline bilgisini taşır", () => {
  const baseline = makeScan([makeFinding("image-risk:node:16-alpine:runtime", "medium")]);
  const current = makeScan([makeFinding("image-risk:node:16-alpine:runtime", "high")]);

  const sarif = toSarif(compareToBaseline(current, baseline));
  const runs = sarif.runs as Array<{
    properties?: { baseguardBaseline?: { scannedAt?: string } };
    results: Array<{ properties?: { baseguardDiff?: string } }>;
  }>;

  assert.equal(runs[0]?.properties?.baseguardBaseline?.scannedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(runs[0]?.results[0]?.properties?.baseguardDiff, "worsened");
});

test("baseline: geçersiz dosya anlaşılır hata verir", () => {
  assert.throws(() => parseBaselineJson("{"), BaselineError);
  assert.throws(() => parseBaselineJson("[]"), BaselineError);
  assert.throws(
    () =>
      parseBaselineJson(
        JSON.stringify({
          root: "x",
          scannedAt: "2026-01-01T00:00:00.000Z",
          summary: {},
          findings: [{ id: "x", risk: "unknown" }],
          notes: [],
        }),
      ),
    BaselineError,
  );
});
