/** The browser only ever talks to this origin; /api/* is proxied to the Express server,
 *  so the httpOnly session cookie is first-party and no CORS is needed. */
const API_URL = process.env.API_URL || "http://localhost:4000";

/** @type {import('next').NextConfig} */
export default {
  agentRules: false, // don't let `next dev` write an AGENTS.md into the repo
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};
