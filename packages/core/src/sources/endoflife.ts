import type { EolCycle, EolSource } from "./types.ts";

const EOL_API = "https://endoflife.date/api";

/**
 * Docker image names rarely match endoflife.date product slugs.
 * Unknown names fall through to the raw name and fail soft.
 */
const PRODUCT_ALIASES: Record<string, string> = {
  golang: "go",
  postgres: "postgresql",
  mongo: "mongodb",
  httpd: "apache-http-server",
  amazonlinux: "amazon-linux",
  corretto: "amazon-corretto",
  "eclipse-temurin": "eclipse-temurin",
  openjdk: "openjdk",
  dotnet: "dotnet",
  "mcr.microsoft.com/dotnet": "dotnet",
};

export function productForRepository(repository: string): string | null {
  const withoutNamespace = repository.replace(/^library\//, "");
  const last = withoutNamespace.split("/").at(-1) ?? "";
  if (!last) return null;
  return PRODUCT_ALIASES[last] ?? last;
}

export class EndOfLifeSource implements EolSource {
  private readonly cache = new Map<string, Promise<EolCycle[] | null>>();

  cycles(product: string): Promise<EolCycle[] | null> {
    const cached = this.cache.get(product);
    if (cached) return cached;

    const promise = this.fetchCycles(product);
    this.cache.set(product, promise);
    return promise;
  }

  private async fetchCycles(product: string): Promise<EolCycle[] | null> {
    let response: Response;
    try {
      response = await fetch(`${EOL_API}/${encodeURIComponent(product)}.json`, {
        headers: { accept: "application/json", "user-agent": "baseguard/0.1" },
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      return null;
    }

    if (response.status === 404) return null;
    if (!response.ok) return null;

    const body = (await response.json()) as unknown;
    if (!Array.isArray(body)) return null;

    return body
      .filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null)
      .map((row) => ({
        cycle: String(row.cycle ?? ""),
        eol: row.eol as EolCycle["eol"],
        latest: row.latest === undefined ? null : String(row.latest),
        latestReleaseDate:
          row.latestReleaseDate === undefined ? null : String(row.latestReleaseDate),
        lts: row.lts as EolCycle["lts"],
      }))
      .filter((row) => row.cycle !== "");
  }
}
