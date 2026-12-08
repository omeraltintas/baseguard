import type {
  DockerfileReport,
  DockerfileStage,
  Finding,
  RiskLevel,
  Suppression,
} from "../types.ts";
import { downgrade, maxRisk } from "../types.ts";
import type { EolCycle, Sources } from "../sources/types.ts";
import { SourceError } from "../sources/types.ts";
import { productForRepository } from "../sources/endoflife.ts";

const MS_PER_DAY = 86_400_000;
const EOL_WARNING_WINDOW_DAYS = 90;
const STALE_AFTER_DAYS = 730;
const VERY_STALE_AFTER_DAYS = 1460;

const RISK_BASE_SCORE: Record<RiskLevel, number> = {
  info: 0,
  low: 15,
  medium: 40,
  high: 70,
  critical: 90,
};

export interface EvaluateResult {
  findings: Finding[];
  notes: string[];
}

/** `16-alpine` -> `16`, `3.12-slim` -> `3.12`, `latest` -> null. */
export function cycleFromTag(tag: string): string | null {
  const match = tag.match(/^(\d+(?:\.\d+)*)/);
  return match ? (match[1] as string) : null;
}

function compareCycles(a: string, b: string): number {
  const left = a.split(".").map((part) => Number(part));
  const right = b.split(".").map((part) => Number(part));
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function findCycle(cycles: EolCycle[], tag: string): EolCycle | null {
  const cycle = cycleFromTag(tag);
  if (!cycle) return null;

  const exact = cycles.find((row) => row.cycle === cycle);
  if (exact) return exact;

  const major = cycle.split(".")[0] as string;
  const sameMajor = cycles
    .filter((row) => row.cycle === major || row.cycle.startsWith(`${major}.`))
    .sort((a, b) => compareCycles(b.cycle, a.cycle));
  return sameMajor[0] ?? null;
}

function parseEol(cycle: EolCycle): { ended: boolean; date: Date | null } {
  if (cycle.eol === true) return { ended: true, date: null };
  if (cycle.eol === false || cycle.eol === null) return { ended: false, date: null };
  const date = new Date(cycle.eol);
  if (Number.isNaN(date.getTime())) return { ended: false, date: null };
  return { ended: false, date };
}

function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY));
}

function riskForScore(risk: RiskLevel, extraReasons: number): number {
  return RISK_BASE_SCORE[risk] + Math.min(9, Math.max(0, extraReasons - 1));
}

function stageLabel(stage: DockerfileStage): string {
  if (stage.name) return stage.name;
  return stage.isFinal ? "final" : `stage-${stage.index}`;
}

/** One finding per image + context, not one per symptom. Noise is the enemy. */
function imageFindingId(stage: DockerfileStage): string {
  return `image-risk:${stage.base.raw}:${stage.isFinal ? "runtime" : "build"}`;
}

export async function evaluateDockerfile(
  report: DockerfileReport,
  sources: Sources,
  now: Date,
): Promise<EvaluateResult> {
  const findings: Finding[] = [];
  const notes = new Set<string>();

  // Several stages can share an image. Evaluate it once, but keep the
  // strongest context: a runtime stage always outranks a build stage.
  const groups = new Map<string, DockerfileStage>();
  for (const stage of report.stages) {
    const key = `${stage.base.raw}|${stage.base.platform ?? ""}`;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, stage);
      continue;
    }
    if (stage.isFinal && !existing.isFinal) groups.set(key, stage);
  }

  for (const stage of groups.values()) {
    const target = {
      file: report.file,
      line: stage.line,
      stage: stageLabel(stage),
      isFinal: stage.isFinal,
    };

    if (stage.base.unresolved) {
      findings.push({
        id: `unresolved:${stage.base.raw}`,
        kind: "unresolved",
        risk: "low",
        score: RISK_BASE_SCORE.low,
        title: `Çözümlenemeyen imaj: ${stage.base.raw}`,
        target,
        image: null,
        reasons: [
          "Build argümanı çözülemedi, bu imaj değerlendirilemedi.",
          "ARG tanımına varsayılan değer ekle veya taramada değeri sağla.",
        ],
        signals: { raw: stage.base.raw },
      });
      continue;
    }

    // `scratch` is Docker's empty base image, not a Docker Hub repository.
    if (
      stage.base.repository === "scratch" ||
      stage.base.repository === "library/scratch"
    ) {
      notes.add("`scratch` özel boş imaj olduğu için atlandı.");
      continue;
    }

    if (stage.base.registry !== "docker.io") {
      notes.add(
        `Docker Hub dışındaki registry atlandı: ${stage.base.registry}/${stage.base.repository}`,
      );
      continue;
    }

    let resolution;
    try {
      resolution = await sources.tags.resolve(
        stage.base.registry,
        stage.base.repository,
        stage.base.tag,
      );
    } catch (error) {
      const message = error instanceof SourceError ? error.message : String(error);
      notes.add(`İmaj çözümlenemedi (${stage.base.raw}): ${message}`);
      continue;
    }

    const reasons: string[] = [];
    let risk: RiskLevel = "info";
    const signals: Record<string, unknown> = {
      tag: stage.base.tag,
      digest: resolution.digest,
      lastUpdated: resolution.lastUpdated,
      isFinal: stage.isFinal,
    };

    if (!resolution.exists) {
      risk = "high";
      reasons.push(
        `Docker Hub'da \`${stage.base.repository}:${stage.base.tag}\` tag'i bulunamadı (silinmiş veya hiç var olmamış).`,
      );
      reasons.push("Farklı bir tag seç veya imaj referansını düzelt.");
      findings.push(
        toFinding({
          id: imageFindingId(stage),
          risk,
          title: `${displayName(stage)} bulunamadı`,
          target,
          reasons,
          image: stage.base.raw,
          signals,
        }),
      );
      continue;
    }

    const product = productForRepository(stage.base.repository);
    const cycles = product ? await sources.eol.cycles(product) : null;
    const cycle = cycles ? findCycle(cycles, stage.base.tag) : null;

    if (!product) {
      notes.add(`EOL ürün eşleşmesi yok: ${stage.base.repository}`);
    } else if (!cycles) {
      notes.add(`endoflife.date kapsamı dışında: ${product}`);
    } else if (!cycle) {
      notes.add(
        `Tag'den sürüm çıkarılamadı: ${stage.base.repository}:${stage.base.tag}`,
      );
    }

    if (cycle) {
      const eol = parseEol(cycle);
      const ended = eol.ended || (eol.date !== null && eol.date.getTime() <= now.getTime());
      const productLabel = product ?? stage.base.repository;
      signals.eol = cycle.eol;
      signals.cycle = cycle.cycle;

      if (ended) {
        risk = maxRisk(risk, "high");
        reasons.push(
          eol.date
            ? `${productLabel} ${cycle.cycle} desteği ${formatDate(eol.date)} tarihinde bitti (${daysBetween(eol.date, now)} gün önce).`
            : `${productLabel} ${cycle.cycle} sürümü artık desteklenmiyor.`,
        );
      } else if (eol.date) {
        const daysLeft = Math.ceil((eol.date.getTime() - now.getTime()) / MS_PER_DAY);
        signals.eolInDays = daysLeft;
        if (daysLeft <= EOL_WARNING_WINDOW_DAYS) {
          risk = maxRisk(risk, "medium");
          reasons.push(
            `${productLabel} ${cycle.cycle} desteği ${daysLeft} gün içinde bitiyor (${formatDate(eol.date)}).`,
          );
        }
      }

      const supported = cycles ? supportedCycles(cycles, now) : [];
      if (ended && supported.length > 0) {
        const targetCycle = supported.sort((a, b) => compareCycles(b.cycle, a.cycle))[0] as EolCycle;
        const suffix = stage.base.tag.replace(/^\d+(?:\.\d+)*/, "");
        const suggestedTag = `${targetCycle.cycle}${suffix}`;

        // Verify the target directly. Listing recent tags is unreliable for
        // large repositories, where the exact tag may be far beyond page one.
        let known = resolution.tags.includes(suggestedTag);
        if (!known) {
          try {
            const target = await sources.tags.resolve(
              stage.base.registry,
              stage.base.repository,
              suggestedTag,
            );
            known = target.exists;
          } catch {
            known = false;
          }
        }
        signals.suggestedTag = suggestedTag;
        signals.suggestedTagVerified = known;

        if (reasons.length > 0) {
          reasons.push(
            known
              ? `Önerilen hedef: ${displayRepository(stage.base.repository)}:${suggestedTag}`
              : `Olası hedef: ${displayRepository(stage.base.repository)}:${suggestedTag} (tag doğrulanamadı)`,
          );
        }
      }
    }

    if (resolution.lastUpdated) {
      const updated = new Date(resolution.lastUpdated);
      if (!Number.isNaN(updated.getTime())) {
        const ageDays = daysBetween(updated, now);
        signals.ageDays = ageDays;
        if (ageDays >= VERY_STALE_AFTER_DAYS) {
          risk = maxRisk(risk, "high");
          reasons.push(`İmaj ${ageDays} gündür güncellenmemiş, bakım izi yok.`);
        } else if (ageDays >= STALE_AFTER_DAYS) {
          risk = maxRisk(risk, "medium");
          reasons.push(`İmaj ${ageDays} gündür güncellenmemiş.`);
        }
      }
    }

    if (risk === "info") continue;

    if (!stage.isFinal) {
      reasons.push("Yalnızca build aşamasında kullanılıyor, runtime riski daha düşük.");
      risk = downgrade(risk);
      if (risk === "info") continue;
    }

    findings.push(
      toFinding({
        id: imageFindingId(stage),
        risk,
        title: titleFor(stage, risk, signals),
        target,
        reasons,
        image: stage.base.raw,
        signals,
        fix: buildFix(stage, signals),
      }),
    );
  }

  return { findings, notes: [...notes] };
}

function supportedCycles(cycles: EolCycle[], now: Date): EolCycle[] {
  return cycles.filter((cycle) => {
    const eol = parseEol(cycle);
    if (eol.ended) return false;
    if (eol.date && eol.date.getTime() <= now.getTime()) return false;
    return true;
  });
}

function buildFix(
  stage: DockerfileStage,
  signals: Record<string, unknown>,
): Finding["fix"] | undefined {
  const suggestedTag = signals.suggestedTag;
  if (typeof suggestedTag !== "string") return undefined;
  const repository = displayRepository(stage.base.repository);
  return {
    type: "image-bump",
    from: stage.base.raw,
    to: `${repository}:${suggestedTag}`,
    note:
      signals.suggestedTagVerified === true
        ? "Hedef tag Docker Hub'da mevcut."
        : "Hedef tag Docker Hub'da doğrulanamadı, elle kontrol et.",
  };
}

function titleFor(
  stage: DockerfileStage,
  risk: RiskLevel,
  signals: Record<string, unknown>,
): string {
  const name = displayName(stage);
  if (signals.eol === true || typeof signals.eol === "string") return `${name} destek dışı`;
  if (signals.ageDays !== undefined) return `${name} güncel değil`;
  return `${name} riskli (${risk})`;
}

function displayRepository(repository: string): string {
  return repository.replace(/^library\//, "");
}

function displayName(stage: DockerfileStage): string {
  const registryPrefix =
    stage.base.registry === "docker.io" ? "" : `${stage.base.registry}/`;
  return `${registryPrefix}${displayRepository(stage.base.repository)}:${stage.base.tag}`;
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toFinding(input: {
  id: string;
  risk: RiskLevel;
  title: string;
  target: Finding["target"];
  reasons: string[];
  image: string | null;
  signals: Record<string, unknown>;
  fix?: Finding["fix"];
}): Finding {
  return {
    id: input.id,
    kind: "image-risk",
    risk: input.risk,
    score: riskForScore(input.risk, input.reasons.length + 1),
    title: input.title,
    target: input.target,
    image: input.image,
    reasons: input.reasons,
    ...(input.fix ? { fix: input.fix } : {}),
    signals: input.signals,
  };
}

export function suppressionSummary(finding: Finding): Suppression | undefined {
  return finding.suppressed;
}
