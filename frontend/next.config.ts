import type { NextConfig } from "next";

/**
 * Sent with every response. The content policy is deliberately narrow: it stops other
 * sites framing ours, plugins, and a planted <base> or form target. It does not restrict
 * scripts, styles or connections (Next.js inline scripts and Supabase would need a
 * per-request nonce and an allow list).
 */
export const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Private links carry their token in the path: other sites see only our origin
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
