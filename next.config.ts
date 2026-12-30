import type { NextConfig } from "next";
import { browserPolicy } from "./lib/server/browser-policy.ts";

const nextConfig: NextConfig = {
  // ExcelJS ładuje unzipper w Node. Nie pakuj jego opcjonalnej integracji z AWS.
  serverExternalPackages: ["unzipper"],
  poweredByHeader: false,
  headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: browserPolicy() },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "X-DNS-Prefetch-Control", value: "off" },
      ],
    }];
  },
  experimental: {
    agentUpgrade: "security",
  },
};

export default nextConfig;
