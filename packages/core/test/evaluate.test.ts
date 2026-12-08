import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDockerfile } from "../src/discovery/dockerfile.ts";
import { evaluateDockerfile } from "../src/risk/evaluate.ts";
import { fakeSources, healthyTags, NOW, nodeCycles } from "./helpers.ts";

const nodeEol = { node: nodeCycles() };

test("EOL imaj yüksek risk alır ve desteklenen sürüme yükseltme önerir", async () => {
  const report = parseDockerfile("FROM node:16-alpine\n", "api/Dockerfile");
  const { findings } = await evaluateDockerfile(
    report,
    fakeSources({ tags: healthyTags(), cycles: nodeEol }),
    NOW,
  );

  assert.equal(findings.length, 1);
  const finding = findings[0];
  assert.ok(finding);
  assert.equal(finding.risk, "high");
  assert.equal(finding.fix?.to, "node:24-alpine");
  assert.equal(finding.fix?.note, "Hedef tag Docker Hub'da mevcut.");
  assert.ok(finding.reasons.some((reason) => reason.includes("desteği")));
  assert.equal(finding.target.file, "api/Dockerfile");
  assert.equal(finding.target.isFinal, true);
});

test("önerilen tag yoksa düzeltme doğrulanamadı olarak işaretlenir", async () => {
  const report = parseDockerfile("FROM node:16-alpine\n");
  const { findings } = await evaluateDockerfile(
    report,
    fakeSources({
      tags: {
        "library/node:16-alpine": {
          exists: true,
          digest: "sha256:16",
          lastUpdated: "2025-12-20T00:00:00.000Z",
          tags: ["16-alpine"],
        },
      },
      cycles: nodeEol,
    }),
    NOW,
  );

  assert.equal(findings[0]?.fix?.to, "node:24-alpine");
  assert.ok(findings[0]?.fix?.note.includes("doğrulanamadı"));
});

test("build aşamasındaki EOL imaj bir kademe düşürülür", async () => {
  const report = parseDockerfile(`
FROM node:16-alpine AS build
FROM node:22-alpine
`, "Dockerfile");

  const { findings } = await evaluateDockerfile(
    report,
    fakeSources({ tags: healthyTags(), cycles: nodeEol }),
    NOW,
  );

  const buildFinding = findings.find((finding) => finding.image === "node:16-alpine");
  assert.ok(buildFinding);
  assert.equal(buildFinding.risk, "medium");
  assert.ok(
    buildFinding.reasons.some((reason) => reason.includes("build aşamasında")),
  );
  assert.equal(
    findings.some((finding) => finding.image === "node:22-alpine"),
    false,
  );
});

test("bulunamayan tag yüksek risk", async () => {
  const report = parseDockerfile("FROM node:99-alpine\n");
  const { findings } = await evaluateDockerfile(
    report,
    fakeSources({ tags: healthyTags(), cycles: nodeEol }),
    NOW,
  );

  assert.equal(findings[0]?.risk, "high");
  assert.ok(findings[0]?.reasons[0]?.includes("bulunamadı"));
});

test("EOL bilgisi olmayan ürün sessizce atlanmaz, not düşülür", async () => {
  const report = parseDockerfile("FROM ghcr.io/acme/app:1.0.0\n");
  const { findings, notes } = await evaluateDockerfile(
    report,
    fakeSources({ tags: {}, cycles: {} }),
    NOW,
  );

  assert.equal(findings.length, 0);
  assert.ok(notes.some((note) => note.includes("Docker Hub dışındaki registry atlandı")));
});

test("scratch özel imajı tag kontrolünden muaf tutulur", async () => {
  const report = parseDockerfile("FROM scratch\n", "Dockerfile");
  const { findings, notes } = await evaluateDockerfile(
    report,
    fakeSources({ tags: {}, cycles: {} }),
    NOW,
  );

  assert.equal(findings.length, 0);
  assert.ok(notes.some((note) => note.includes("scratch")));
});

test("major-only tag, minor döngülerle eşleşir (redis:5 → 5.0)", async () => {
  const report = parseDockerfile("FROM redis:5-alpine\n");
  const { findings } = await evaluateDockerfile(
    report,
    fakeSources({
      tags: {
        "library/redis:5-alpine": {
          exists: true,
          digest: "sha256:r5",
          lastUpdated: "2025-12-01T00:00:00.000Z",
          tags: ["5-alpine", "7-alpine"],
        },
      },
      cycles: {
        redis: [
          { cycle: "5.0", eol: "2021-04-30", latest: "5.0.14" },
          { cycle: "7.4", eol: false, latest: "7.4.1" },
        ],
      },
    }),
    NOW,
  );

  assert.equal(findings[0]?.risk, "high");
  assert.ok(findings[0]?.reasons[0]?.includes("5.0"));
});

test("eski imaj yaş nedeniyle orta risk alır", async () => {
  const report = parseDockerfile("FROM node:22-alpine\n");
  const { findings } = await evaluateDockerfile(
    report,
    fakeSources({
      tags: {
        "library/node:22-alpine": {
          exists: true,
          digest: "sha256:x",
          lastUpdated: "2022-01-01T00:00:00.000Z",
          tags: ["22-alpine"],
        },
      },
      cycles: nodeEol,
    }),
    NOW,
  );

  assert.equal(findings[0]?.risk, "high");
  assert.ok(findings[0]?.reasons.some((reason) => reason.includes("güncellenmemiş")));
});
