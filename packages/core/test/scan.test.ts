import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { scan } from "../src/scan.ts";
import { toSarif } from "../src/report/sarif.ts";
import { fakeSources, healthyTags, NOW, nodeCycles } from "./helpers.ts";

const here = dirname(fileURLToPath(import.meta.url));

test("scan: özet ve bulgular tutarlı", async () => {
  const result = await scan({
    root: join(here, "fixtures", "scan"),
    sources: fakeSources({ tags: healthyTags(), cycles: { node: nodeCycles() } }),
    now: NOW,
  });

  assert.equal(result.summary.dockerfiles, 1);
  assert.equal(result.summary.images, 1);
  assert.equal(result.summary.findings, 1);
  assert.equal(result.summary.highest, "high");
  assert.equal(result.findings[0]?.target.file, "Dockerfile");
});

test("scan: deterministik kimlik ve sıralama", async () => {
  const first = await scan({
    root: join(here, "fixtures", "scan"),
    sources: fakeSources({ tags: healthyTags(), cycles: { node: nodeCycles() } }),
    now: NOW,
  });
  const second = await scan({
    root: join(here, "fixtures", "scan"),
    sources: fakeSources({ tags: healthyTags(), cycles: { node: nodeCycles() } }),
    now: NOW,
  });
  assert.deepEqual(first, second);
});

test("toSarif: geçerli SARIF iskeleti üretir", async () => {
  const result = await scan({
    root: join(here, "fixtures", "scan"),
    sources: fakeSources({ tags: healthyTags(), cycles: { node: nodeCycles() } }),
    now: NOW,
  });
  const sarif = toSarif(result) as {
    version: string;
    runs: Array<{ tool: { driver: { name: string } }; results: unknown[] }>;
  };

  assert.equal(sarif.version, "2.1.0");
  assert.equal(sarif.runs[0]?.tool.driver.name, "BaseGuard");
  assert.equal(sarif.runs[0]?.results.length, 1);
});
