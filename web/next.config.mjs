/** The browser only ever talks to this origin; /api/* is proxied to the Express server,
 *  so the httpOnly session cookie is first-party and no CORS is needed. */
const API_URL = process.env.API_URL || `http://localhost:${process.env.API_PORT || 4000}`;
// Uploads pass through this proxy, and Next cuts proxied request bodies at 10 MB by default: a 24 MB
// PDF arrived truncated and the upload hung. Allow a margin above the API's own limit so the API
// sees the oversize file and answers 413 with a plain message.
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 25;

/** @type {import('next').NextConfig} */
export default {
  agentRules: false, // don't let `next dev` write an AGENTS.md into the repo
  poweredByHeader: false,
  // the upload panel rejects oversize files before sending them
  env: { NEXT_PUBLIC_MAX_UPLOAD_MB: String(MAX_UPLOAD_MB) },
  experimental: {
    agentUpgrade: false,
    // Ingesting a long PDF can take longer than the proxy's default 30s.
    proxyTimeout: 5 * 60_000,
    proxyClientMaxBodySize: `${MAX_UPLOAD_MB + 5}mb`,
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};
