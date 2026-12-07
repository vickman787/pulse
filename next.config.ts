import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* cacheComponents is intentionally OFF: the keeper API routes must stay
     dynamic (force-dynamic) and the market pages poll live chain data. */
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
