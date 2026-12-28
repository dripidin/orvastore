import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveSupabaseHostname() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  try {
    return rawUrl ? new URL(rawUrl).hostname : null;
  } catch {
    return null;
  }
}

/** @type {(phase: string) => import('next').NextConfig} */
export default function nextConfig(phase) {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;
  const supabaseHostname = resolveSupabaseHostname();
  return {
    distDir: isDev ? ".next-dev" : ".next",
    outputFileTracingRoot: __dirname,
    turbopack: {
      root: __dirname,
    },
    serverExternalPackages: ["mysql2", "imapflow", "mailparser", "capi-param-builder-nodejs"],
    poweredByHeader: false,
    ...(isDev ? {} : { output: "standalone" }),
    compress: true,
    experimental: {
      optimizePackageImports: [
        "lucide-react",
        "simple-icons",
        "recharts",
        "date-fns",
        "@tanstack/react-table",
        "motion",
      ],
    },
    images: {
      unoptimized: false,
      formats: ["image/avif", "image/webp"],
      minimumCacheTTL: 2592000,
      deviceSizes: [390, 640, 750, 828, 1080, 1200],
      remotePatterns: [
        { protocol: "https", hostname: "media.orva-store.com" },
        { protocol: "https", hostname: "www.media.orva-store.com" },
        { protocol: "https", hostname: "orva-store.com" },
        { protocol: "https", hostname: "www.orva-store.com" },
        ...(supabaseHostname ? [{ protocol: "https", hostname: supabaseHostname }] : []),
      ],
    },
    trailingSlash: true,
    typescript: {
      ignoreBuildErrors: true,
    },
    async headers() {
      const agentLinkHeader = [
        '</llms.txt>; rel="llms-txt"; type="text/plain"',
        '</>; rel="alternate"; type="text/markdown"',
        '</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/json"',
      ].join(", ");

      return [
        {
          source: "/",
          headers: [
            { key: "Link", value: agentLinkHeader },
            { key: "Content-Signal", value: "search=yes, ai-input=yes, ai-train=no" },
          ],
        },
        {
          source: "/shop/:path*",
          headers: [{ key: "Link", value: agentLinkHeader }],
        },
      ];
    },
    async redirects() {
      return [
        {
          source: "/",
          has: [{ type: "host", value: "www.orva-store.com" }],
          destination: "https://orva-store.com/",
          permanent: true,
        },
        {
          source: "/:path((?!api/).+)",
          has: [{ type: "host", value: "www.orva-store.com" }],
          destination: "https://orva-store.com/:path*",
          permanent: true,
        },
        {
          source: "/admin.html",
          destination: "/dashboard/ecommerce/",
          permanent: false,
        },
        {
          source: "/admin",
          destination: "/dashboard/ecommerce/",
          permanent: false,
        },
        {
          source: "/confirm-desk/delivery",
          destination: "/confirm-desk/logistics/",
          permanent: false,
        },
        {
          source: "/confirm-desk/delivery/",
          destination: "/confirm-desk/logistics/",
          permanent: false,
        },
      ];
    },
  };
}
