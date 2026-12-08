import type { NextConfig } from "next";

// GitHub Pages serves project sites from /<repo>/. Set PAGES_BASE_PATH in CI;
// leave it unset for `pnpm web:dev` and the default local build.
const basePath = process.env.PAGES_BASE_PATH?.trim() ?? "";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  ...(basePath ? { basePath } : {}),
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
