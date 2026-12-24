import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import type { NextConfig } from "next";

/** The movement test's files, whose addresses carry a fingerprint of all of them. See src/lib/asset.ts. */
const FOLDERS = ["models", "garments", "wear", "props"];
const hash = createHash("sha256");
for (const folder of FOLDERS) for (const name of readdirSync(`public/${folder}`).sort()) hash.update(name).update(readFileSync(`public/${folder}/${name}`));

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_TEST_FILES: hash.digest("hex").slice(0, 10) },
  headers: async () => FOLDERS.map((folder) => ({
    source: `/${folder}/:file*`, has: [{ type: "query" as const, key: "v" }], headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
  })),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
