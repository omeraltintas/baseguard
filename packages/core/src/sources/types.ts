/**
 * Data sources are the only part of BaseGuard that talks to the network.
 * Keeping them behind interfaces means the scanner can be tested with
 * deterministic fixtures, and a new registry is one adapter away.
 */

export interface TagResolution {
  exists: boolean;
  digest: string | null;
  lastUpdated: string | null;
  /** Other tags in the same repository, used to validate fix suggestions. */
  tags: string[];
}

export interface EolCycle {
  cycle: string;
  eol: string | boolean | null;
  latest: string | null;
  latestReleaseDate?: string | null;
  lts?: boolean | string | null;
}

export interface TagSource {
  resolve(registry: string, repository: string, tag: string): Promise<TagResolution>;
  /**
   * Optional: used only to validate a suggested upgrade target. Implementations
   * that cannot list tags still work; the suggestion is marked unverified.
   */
  listTags?(registry: string, repository: string): Promise<string[]>;
}

export interface EolSource {
  cycles(product: string): Promise<EolCycle[] | null>;
}

export interface Sources {
  tags: TagSource;
  eol: EolSource;
}

export class SourceError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "SourceError";
    this.status = status;
  }
}
