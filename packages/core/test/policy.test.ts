import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPolicy, parsePolicy, PolicyError } from "../src/policy.ts";
import type { Finding } from "../src/types.ts";
import { NOW } from "./helpers.ts";

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: "image-risk:node:16-alpine:runtime",
    kind: "image-risk",
    risk: "high",
    score: 70,
    title: "node:16-alpine destek dışı",
    target: { file: "Dockerfile", line: 1, stage: "final", isFinal: true },
    image: "node:16-alpine",
    reasons: ["destek bitti"],
    signals: {},
    ...overrides,
  };
}

test("parsePolicy: geçerli dosya", () => {
  const policy = parsePolicy(`
fail_on: medium
ignore:
  - image: node:16-alpine
    reason: "geçiş planı"
    expires: 2026-06-30
`);
  assert.equal(policy.failOn, "medium");
  assert.equal(policy.ignore.length, 1);
  assert.equal(policy.ignore[0]?.image, "node:16-alpine");
});

test("parsePolicy: geçersiz fail_on", () => {
  assert.throws(() => parsePolicy("fail_on: yuksek"), PolicyError);
});

test("parsePolicy: ignore gerekçesiz olamaz", () => {
  assert.throws(
    () => parsePolicy("ignore:\n  - image: node:16-alpine\n"),
    PolicyError,
  );
});

test("applyPolicy: süresi dolmamış istisna bastırır", () => {
  const policy = parsePolicy(`
ignore:
  - image: node:16-alpine
    reason: "geçiş planı"
    expires: 2026-06-30
`);
  const [result] = applyPolicy([finding()], policy, NOW);
  assert.ok(result?.suppressed);
  assert.equal(result?.suppressed?.matchedBy, "image");
});

test("applyPolicy: süresi geçmiş istisna yeni bulgu üretir", () => {
  const policy = parsePolicy(`
ignore:
  - id: image-risk:node:16-alpine:runtime
    reason: "eski istisna"
    expires: 2025-01-01
`);
  const [result] = applyPolicy([finding()], policy, NOW);
  assert.equal(result?.kind, "policy");
  assert.equal(result?.suppressed, undefined);
  assert.ok(result?.title.includes("Süresi geçmiş"));
  assert.ok(result?.reasons[0]?.includes("2025-01-01"));
});
