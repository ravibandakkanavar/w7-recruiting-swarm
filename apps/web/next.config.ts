import type { NextConfig } from "next";
import path from "node:path";

const config: NextConfig = {
  poweredByHeader: false,
  turbopack: { root: path.resolve(".") },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        // booking URLs carry a secret token, so never leak them in a Referer
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    }];
  },
};
export default config;
