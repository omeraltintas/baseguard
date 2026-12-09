#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  BaselineError,
  failingFindings,
  formatTable,
  parseBaselineJson,
  parsePolicy,
  PolicyError,
  RISK_LEVELS,
  scan,
  toSarif,
  type Policy,
  type RiskLevel,
  type ScanResult,
} from "@baseguard/core";

const VERSION = "0.2.0";

const HELP = `BaseGuard ${VERSION}

Kullanım:
  baseguard scan [yol] [seçenekler]

Seçenekler:
  --json               Sonucu JSON olarak yazdır (tablo yerine)
  --out <dosya>        JSON raporunu dosyaya yaz (dashboard için)
  --sarif <dosya>      SARIF 2.1.0 çıktısı yaz (GitHub Code Scanning)
  --baseline <dosya>   Önceki JSON raporu; yeni/çözülen bulguları karşılaştır
  --fail-on <seviye>   CI eşiği: info | low | medium | high | critical
  --fail-on-new <seviye> Baseline varken yalnızca yeni/kötüleşen bulgu eşiği
  --policy <dosya>     Politika dosyası (varsayılan: .baseguard.yaml)
  --no-color           Renkleri kapat
  -h, --help           Yardım
  -v, --version        Sürüm

Örnekler:
  baseguard scan .
  baseguard scan examples --fail-on high
  baseguard scan . --baseline previous.json --fail-on high
  baseguard scan . --baseline previous.json --fail-on-new high
  baseguard scan . --out report.json --json
  baseguard scan . --sarif baseguard.sarif --json

Çıkış kodu:
  0  eşik aşılmadı
  1  eşik aşıldı
  2  kullanım veya yapılandırma hatası
`;

async function loadPolicy(path: string | undefined, root: string): Promise<Policy | undefined> {
  const candidates = path
    ? [resolve(path)]
    : [join(root, ".baseguard.yaml"), join(root, ".baseguard.yml")];

  for (const candidate of candidates) {
    try {
      return parsePolicy(await readFile(candidate, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
  }
  return undefined;
}

function parseRisk(value: string | undefined, flag = "--fail-on"): RiskLevel | undefined {
  if (value === undefined) return undefined;
  if (!(RISK_LEVELS as readonly string[]).includes(value)) {
    throw new PolicyError(
      `${flag} geçersiz: ${value}. Beklenen: ${RISK_LEVELS.join(" | ")}`,
    );
  }
  return value as RiskLevel;
}

async function loadBaseline(path: string): Promise<ScanResult> {
  const baselinePath = resolve(path);
  try {
    return parseBaselineJson(await readFile(baselinePath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new BaselineError(`Baseline bulunamadı: ${baselinePath}`);
    }
    throw error;
  }
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: "boolean", default: false },
      out: { type: "string" },
      sarif: { type: "string" },
      baseline: { type: "string" },
      "fail-on": { type: "string" },
      "fail-on-new": { type: "string" },
      policy: { type: "string" },
      "no-color": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });

  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (values.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }

  const command = positionals[0] ?? "scan";
  if (command !== "scan") {
    process.stderr.write(`Bilinmeyen komut: ${command}\n\n${HELP}`);
    return 2;
  }

  const target = positionals[1] ?? ".";
  const root = resolve(target);
  const policy = await loadPolicy(values.policy, root);
  const failOn = parseRisk(values["fail-on"]) ?? policy?.failOn ?? "high";
  const failOnNew = parseRisk(values["fail-on-new"], "--fail-on-new");

  if (failOnNew && !values.baseline) {
    throw new PolicyError("--fail-on-new yalnızca --baseline ile kullanılabilir.");
  }

  const baseline = values.baseline ? await loadBaseline(values.baseline) : undefined;

  const result = await scan({
    root: target,
    ...(policy ? { policy } : {}),
    ...(baseline ? { baseline } : {}),
  });

  const color = !values["no-color"] && !process.env.NO_COLOR && Boolean(process.stdout.isTTY);

  if (values.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatTable(result, { color })}\n`);
  }

  if (values.out) {
    const outPath = resolve(values.out);
    await writeFile(outPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    process.stderr.write(`JSON raporu yazıldı: ${outPath}\n`);
  }

  if (values.sarif) {
    const sarifPath = resolve(values.sarif);
    await writeFile(sarifPath, `${JSON.stringify(toSarif(result, VERSION), null, 2)}\n`, "utf8");
    process.stderr.write(`SARIF yazıldı: ${sarifPath}\n`);
  }

  if (result.summary.dockerfiles === 0) {
    process.stderr.write("Dockerfile bulunamadı. Yolu kontrol et.\n");
    return 0;
  }

  return gate(result, failOn, failOnNew);
}

function gate(result: ScanResult, failOn: RiskLevel, failOnNew?: RiskLevel): number {
  const baselineMode = Boolean(result.baseline);
  const threshold = baselineMode ? (failOnNew ?? failOn) : failOn;
  const failing = failingFindings(result, threshold, { onlyNew: baselineMode });

  if (failing.length > 0) {
    process.stderr.write(
      baselineMode
        ? `\nKapı kapalı: ${failing.length} yeni/kötüleşen bulgu ${threshold} eşiğini aşıyor.\n`
        : `\nKapı kapalı: ${failing.length} bulgu fail_on=${failOn} eşiğini aşıyor.\n`,
    );
    return 1;
  }

  if (baselineMode) {
    const existing = result.baseline?.summary.unchanged ?? 0;
    process.stderr.write(
      `\nKapı açık: yeni/kötüleşen bulgu yok (eşik ${threshold}). ` +
        `${existing} mevcut bulgu baseline ile izleniyor.\n`,
    );
  } else {
    process.stderr.write(`\nKapı açık: fail_on=${failOn} eşiğini aşan bulgu yok.\n`);
  }
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    if (error instanceof PolicyError) {
      process.stderr.write(`Politika hatası: ${error.message}\n`);
    } else if (error instanceof BaselineError) {
      process.stderr.write(`Baseline hatası: ${error.message}\n`);
    } else {
      process.stderr.write(`Hata: ${(error as Error).message}\n`);
    }
    process.exitCode = 2;
  });
