import type { TagResolution, TagSource } from "./types.ts";
import { SourceError } from "./types.ts";

const HUB_API = "https://hub.docker.com/v2";
const USER_AGENT = "baseguard/0.1 (+https://github.com/baseguard/baseguard)";

interface HubTag {
  name?: string;
  digest?: string | null;
  last_updated?: string | null;
}

interface HubTagList {
  results?: HubTag[];
  next?: string | null;
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "user-agent": USER_AGENT,
    accept: "application/json",
  };
  const token = process.env.DOCKER_HUB_TOKEN;
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

async function getJson(url: string, timeoutMs = 10_000): Promise<Response> {
  try {
    return await fetch(url, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new SourceError(`Docker Hub isteği başarısız: ${(error as Error).message}`);
  }
}

/**
 * Docker Hub adapter.
 *
 * Existence is answered by the tag endpoint, not by scanning a tag list: the
 * most recent 100 tags of a popular image say nothing about whether an old
 * tag still exists. The tag list is fetched lazily only to validate a
 * suggested upgrade target.
 */
export class DockerHubSource implements TagSource {
  private readonly tagsByRepository = new Map<string, Promise<string[]>>();

  async resolve(_registry: string, repository: string, tag: string): Promise<TagResolution> {
    const response = await getJson(
      `${HUB_API}/repositories/${repository}/tags/${encodeURIComponent(tag)}`,
    );

    if (response.status === 404) {
      return { exists: false, digest: null, lastUpdated: null, tags: [] };
    }
    if (!response.ok) {
      throw new SourceError(`Docker Hub ${response.status}: ${repository}:${tag}`, response.status);
    }

    const body = (await response.json()) as HubTag;
    return {
      exists: true,
      digest: body.digest ?? null,
      lastUpdated: body.last_updated ?? null,
      tags: [],
    };
  }

  listTags(_registry: string, repository: string): Promise<string[]> {
    const cached = this.tagsByRepository.get(repository);
    if (cached) return cached;

    const promise = this.fetchTagNames(repository);
    this.tagsByRepository.set(repository, promise);
    return promise;
  }

  private async fetchTagNames(repository: string): Promise<string[]> {
    const names: string[] = [];
    let url: string | null =
      `${HUB_API}/repositories/${repository}/tags?page_size=100&ordering=last_updated`;

    for (let page = 0; page < 5 && url; page += 1) {
      const response = await getJson(url);
      if (response.status === 404) return names;
      if (!response.ok) {
        throw new SourceError(
          `Docker Hub ${response.status}: ${repository}`,
          response.status,
        );
      }
      const body = (await response.json()) as HubTagList;
      for (const item of body.results ?? []) {
        if (item.name) names.push(item.name);
      }
      url = body.next ?? null;
    }

    return names;
  }
}
