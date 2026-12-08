import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseDockerfile,
  parseImageRef,
  substituteArgs,
} from "../src/discovery/dockerfile.ts";

test("parseImageRef: resmi imajı library/ altına taşır", () => {
  const ref = parseImageRef("node:16-alpine");
  assert.equal(ref.registry, "docker.io");
  assert.equal(ref.repository, "library/node");
  assert.equal(ref.tag, "16-alpine");
  assert.equal(ref.digest, null);
});

test("parseImageRef: registry, port ve digest", () => {
  const ref = parseImageRef(
    "registry.example.com:5000/team/api@sha256:abc123",
  );
  assert.equal(ref.registry, "registry.example.com:5000");
  assert.equal(ref.repository, "team/api");
  assert.equal(ref.tag, "latest");
  assert.equal(ref.digest, "sha256:abc123");
});

test("parseImageRef: tag verilmezse latest olur", () => {
  const ref = parseImageRef("ghcr.io/acme/worker");
  assert.equal(ref.registry, "ghcr.io");
  assert.equal(ref.repository, "acme/worker");
  assert.equal(ref.tag, "latest");
});

test("substituteArgs: ${VAR}, $VAR ve varsayılan değer", () => {
  const result = substituteArgs("node:${VERSION}-${FLAVOR:-alpine}", {
    VERSION: "22",
  });
  assert.equal(result.value, "node:22-alpine");
  assert.deepEqual(result.missing, []);
});

test("substituteArgs: eksik değeri sessizce yutmaz", () => {
  const result = substituteArgs("node:${MISSING}-alpine", {});
  assert.equal(result.value, "node:-alpine");
  assert.deepEqual(result.missing, ["MISSING"]);
});

test("parseDockerfile: çok aşamalı build, ARG ve alias", () => {
  const content = `
ARG NODE_VERSION=22
FROM --platform=linux/amd64 node:\${NODE_VERSION}-alpine AS build
WORKDIR /app
RUN echo hi
FROM build AS runtime
CMD ["node", "index.js"]
`;
  const report = parseDockerfile(content, "Dockerfile");
  assert.equal(report.stages.length, 2);
  assert.equal(report.args.NODE_VERSION, "22");

  const [build, runtime] = report.stages;
  assert.ok(build);
  assert.ok(runtime);
  assert.equal(build.isFinal, false);
  assert.equal(build.base.raw, "node:22-alpine");
  assert.equal(build.base.platform, "linux/amd64");
  assert.equal(build.name, "build");

  assert.equal(runtime.isFinal, true);
  assert.equal(runtime.fromStage, "build");
  assert.equal(runtime.base.repository, "library/node");
});

test("parseDockerfile: satır devamı ve yorumlar", () => {
  const content = `
# yorum satırı
FROM --platform=linux/amd64 \\
  node:22-alpine AS build
`;
  const report = parseDockerfile(content);
  assert.equal(report.stages.length, 1);
  assert.equal(report.stages[0]?.base.raw, "node:22-alpine");
  assert.equal(report.stages[0]?.base.platform, "linux/amd64");
});

test("parseDockerfile: çözülemeyen ARG işaretlenir", () => {
  const report = parseDockerfile("FROM node:${MISSING}-alpine\n");
  assert.equal(report.stages[0]?.base.unresolved, true);
});

test("parseDockerfile: son aşama final kabul edilir", () => {
  const report = parseDockerfile(`
FROM node:22-alpine AS build
FROM nginx:1.27-alpine
`);
  assert.deepEqual(
    report.stages.map((stage) => stage.isFinal),
    [false, true],
  );
});
