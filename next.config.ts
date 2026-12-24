import type { NextConfig } from "next";

/** Files the movement test downloads. An hour is long enough for a visit, and a new release still reaches everyone the same day. */
const TEST_FILES = "/:folder(models|garments|props|backdrops|products)/:file*";

const nextConfig: NextConfig = {
  headers: async () => [{ source: TEST_FILES, headers: [{ key: "Cache-Control", value: "public, max-age=3600" }] }],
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
