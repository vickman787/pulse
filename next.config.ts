import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* cacheComponents is intentionally OFF: the keeper API routes must stay
     dynamic (force-dynamic) and the market pages poll live chain data. */
  // CORS on /actions.json: Blink clients fetch the actions.json rules file
  // cross-origin, and Next.js serves public/ files with no CORS headers.
  async headers() {
    return [
      {
        source: "/actions.json",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Requested-With",
          },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
    // @anchor-lang/core's browser build still requires("fs") (NodeWallet
    // code path, never executed in the browser). Point it at an empty stub
    // FOR THE BROWSER ONLY (per Next 16 upgrade guide) — the server routes
    // in lib/keeper need the real node:fs.
    resolveAlias: {
      fs: { browser: "./lib/fs-stub.js" },
    },
  },
};

export default nextConfig;
