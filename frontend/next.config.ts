import type { NextConfig } from "next";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dir = dirname(fileURLToPath(import.meta.url));

// Where the Express API runs. The browser never calls it directly: every request goes to
// /backend/* on this site and is proxied there, so the session cookie is first-party.
const BACKEND_URL = (process.env.BACKEND_URL ?? "http://localhost:3001").replace(/\/+$/, "");

const production = process.env.NODE_ENV === "production";

// TEMPORARY: the test login with sample data instead of the API (see app/demo/answer.ts). Vercel's previews of a
// branch have it; the live site doesn't, unless DEMO_LOGIN=1 is set there.
const DEMO_LOGIN = process.env.DEMO_LOGIN === "1" || process.env.VERCEL_ENV === "preview" ? "1" : "";

/**
 * What a page may load, and that nobody may put it in a frame. Next.js starts pages with inline scripts, and
 * a nonce for them would mean building every page again for each visit. Profile pictures come from GitHub.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://github.com https://avatars.githubusercontent.com",
  "font-src 'self' data:",
  `connect-src 'self'${production ? "" : " ws:"}`,
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const HEADERS = {
  "Content-Security-Policy": CSP,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  ...(production ? { "Strict-Transport-Security": "max-age=31536000" } : {}),
};

const nextConfig: NextConfig = {
  turbopack: {
    root: resolve(__dir, ".."),
  },
  transpilePackages: ["shared"],
  poweredByHeader: false,
  env: { DEMO_LOGIN },
  // The API sends its own, stricter ones
  async headers() {
    return [{ source: "/((?!backend/).*)", headers: Object.entries(HEADERS).map(([key, value]) => ({ key, value })) }];
  },
  async rewrites() {
    if (DEMO_LOGIN) return [];
    return [{ source: "/backend/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
};

export default nextConfig;
