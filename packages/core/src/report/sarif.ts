import type { Finding, RiskLevel, ScanResult } from "../types.ts";

const RULE_DESCRIPTIONS: Record<Finding["kind"], string> = {
  "image-risk":
    "Container base image is end-of-life, missing, or too old to have received security fixes.",
  unresolved: "Image reference could not be resolved from its build arguments.",
  policy: "A suppression expired and needs to be re-justified or fixed.",
};

function levelFor(risk: RiskLevel): "error" | "warning" | "note" {
  if (risk === "critical" || risk === "high") return "error";
  if (risk === "medium") return "warning";
  return "note";
}

/**
 * SARIF is the interface to GitHub code scanning. Emitting it turns a CLI
 * into a product that shows up in the Security tab with zero extra UI work.
 */
export function toSarif(result: ScanResult, version = "0.2.0"): Record<string, unknown> {
  const kinds = [...new Set(result.findings.map((finding) => finding.kind))];

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "BaseGuard",
            informationUri: "https://github.com/baseguard/baseguard",
            version,
            rules: kinds.map((kind) => ({
              id: kind,
              name: kind,
              shortDescription: { text: RULE_DESCRIPTIONS[kind] },
            })),
          },
        },
        ...(result.baseline
          ? {
              properties: {
                baseguardBaseline: {
                  scannedAt: result.baseline.baselineScannedAt,
                  root: result.baseline.baselineRoot,
                },
              },
            }
          : {}),
        results: result.findings.map((finding) => ({
          ruleId: finding.kind,
          level: levelFor(finding.risk),
          message: {
            text: [finding.title, ...finding.reasons.map((reason) => `- ${reason}`)].join("\n"),
          },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: finding.target.file },
                region: { startLine: finding.target.line },
              },
            },
          ],
          partialFingerprints: { "baseguardFinding/v1": finding.id },
          ...(result.baseline?.statuses[finding.id]
            ? { properties: { baseguardDiff: result.baseline.statuses[finding.id] } }
            : {}),
          ...(finding.suppressed
            ? {
                suppressions: [
                  {
                    kind: "external",
                    justification: finding.suppressed.reason,
                  },
                ],
              }
            : {}),
        })),
      },
    ],
  };
}
