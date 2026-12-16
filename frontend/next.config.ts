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

/**
 * The site's first address. Emailed private links and shared pages still point at it, so
 * every page there goes to the same page on the new address for good. Never drop this
 * rule, the domain in Vercel or its DNS record.
 *
 * Calls from pages opened before the redirect (/api, /_next) are still answered on the old
 * address: a browser refuses to follow them to another site, and a pick would not save.
 */
const OLD_HOST = "pools.brandon-nance.com";
const SITE = "https://drewsbracket.com";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/:path((?!api/|_next/).*)",
        has: [{ type: "host", value: OLD_HOST }],
        destination: `${SITE}/:path`,
        permanent: true,
      },
    ];
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
