import { parse as parseYaml } from "yaml";
import type { Finding, RiskLevel } from "./types.ts";
import { RISK_LEVELS, maxRisk } from "./types.ts";

export interface PolicyIgnore {
  id?: string;
  image?: string;
  reason: string;
  expires?: string;
}

export interface Policy {
  failOn: RiskLevel;
  ignore: PolicyIgnore[];
}

export const DEFAULT_POLICY: Policy = { failOn: "high", ignore: [] };

export class PolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PolicyError";
  }
}

function isRiskLevel(value: unknown): value is RiskLevel {
  return typeof value === "string" && (RISK_LEVELS as readonly string[]).includes(value);
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value).getTime());
}

/**
 * Parse `.baseguard.yaml`.
 *
 * The schema is intentionally small. A config file that can express anything
 * becomes a config file nobody understands.
 */
export function parsePolicy(text: string): Policy {
  let document: unknown;
  try {
    document = parseYaml(text);
  } catch (error) {
    throw new PolicyError(`Politika dosyası okunamadı: ${(error as Error).message}`);
  }

  if (document === null || document === undefined) return { ...DEFAULT_POLICY };
  if (typeof document !== "object") {
    throw new PolicyError("Politika dosyası bir obje olmalı.");
  }

  const raw = document as Record<string, unknown>;
  let failOn: RiskLevel = DEFAULT_POLICY.failOn;

  if (raw.fail_on !== undefined) {
    if (!isRiskLevel(raw.fail_on)) {
      throw new PolicyError(
        `fail_on geçersiz: ${String(raw.fail_on)}. Beklenen: ${RISK_LEVELS.join(", ")}`,
      );
    }
    failOn = raw.fail_on;
  }

  const ignore: PolicyIgnore[] = [];
  if (raw.ignore !== undefined) {
    if (!Array.isArray(raw.ignore)) {
      throw new PolicyError("ignore bir liste olmalı.");
    }
    for (const entry of raw.ignore) {
      if (typeof entry !== "object" || entry === null) {
        throw new PolicyError("Her ignore kaydı bir obje olmalı.");
      }
      const item = entry as Record<string, unknown>;
      const reason = item.reason;
      if (typeof reason !== "string" || reason.trim() === "") {
        throw new PolicyError("Her ignore kaydı bir reason içermeli.");
      }
      const id = typeof item.id === "string" ? item.id : undefined;
      const image = typeof item.image === "string" ? item.image : undefined;
      if (!id && !image) {
        throw new PolicyError("ignore kaydı id veya image alanlarından birini içermeli.");
      }
      const expires = typeof item.expires === "string" ? item.expires : undefined;
      if (expires && !isIsoDate(expires)) {
        throw new PolicyError(`expires YYYY-MM-DD formatında olmalı: ${expires}`);
      }
      ignore.push({
        ...(id ? { id } : {}),
        ...(image ? { image } : {}),
        reason,
        ...(expires ? { expires } : {}),
      });
    }
  }

  return { failOn, ignore };
}

/**
 * Apply suppressions. Expired suppressions do not silently disappear: they
 * resurface as a policy finding so debt cannot hide forever.
 */
export function applyPolicy(findings: Finding[], policy: Policy, now: Date): Finding[] {
  const result: Finding[] = [];

  for (const finding of findings) {
    const match = policy.ignore.find(
      (rule) =>
        (rule.id !== undefined && rule.id === finding.id) ||
        (rule.image !== undefined && rule.image === finding.image),
    );

    if (!match) {
      result.push(finding);
      continue;
    }

    const expired = match.expires ? new Date(match.expires).getTime() < now.getTime() : false;
    if (!expired) {
      result.push({
        ...finding,
        suppressed: {
          reason: match.reason,
          ...(match.expires ? { expires: match.expires } : {}),
          matchedBy: match.id ? "id" : "image",
        },
      });
      continue;
    }

    result.push({
      ...finding,
      id: `${finding.id}@expired`,
      kind: "policy",
      risk: maxRisk(finding.risk, "medium"),
      score: 45,
      title: `Süresi geçmiş istisna: ${finding.title}`,
      reasons: [
        `"${match.reason}" gerekçesi ${match.expires} tarihinde doldu.`,
        "İstisnayı yeniden gerekçelendir veya düzeltmeyi uygula.",
      ],
    });
  }

  return result.sort((a, b) => {
    if (Boolean(a.suppressed) !== Boolean(b.suppressed)) return a.suppressed ? 1 : -1;
    if (a.score !== b.score) return b.score - a.score;
    return a.id.localeCompare(b.id);
  });
}
