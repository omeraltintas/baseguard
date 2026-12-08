import { DockerHubSource } from "./dockerhub.ts";
import { EndOfLifeSource } from "./endoflife.ts";
import type { Sources } from "./types.ts";

/**
 * Live sources. Kept in one place so the CLI and the future worker construct
 * the dependency graph identically.
 */
export function createLiveSources(): Sources {
  return {
    tags: new DockerHubSource(),
    eol: new EndOfLifeSource(),
  };
}
