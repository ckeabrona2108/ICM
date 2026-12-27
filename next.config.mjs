/** @type {import('next').NextConfig} */
const resolvedImageHosts = (() => {
  const hosts = new Set([
    "images.unsplash.com",
    "s3.icecreammusic.net",
    "avatars.yandex.net",
    "localhost",
    "127.0.0.1"
  ]);
  const candidateUrls = [process.env.NEXT_PUBLIC_S3_URL, process.env.S3_ENDPOINT];
  for (const candidate of candidateUrls) {
    if (!candidate) continue;
    try {
      hosts.add(new URL(candidate).hostname);
    } catch {
      // ignore invalid env values
    }
  }
  return Array.from(hosts);
})();

const configuredDistDir = process.env.NEXT_DIST_DIR?.trim();
if (configuredDistDir && (
  !/^\.next-e2e\/[a-z0-9][a-z0-9-]{0,31}$/u.test(configuredDistDir)
  || configuredDistDir.includes("..")
)) {
  throw new Error("NEXT_DIST_DIR must be a repo-local .next-e2e/<instance> directory");
}

const nextConfig = {
  distDir: configuredDistDir || ".next",
  output: "standalone",
  // Never publish browser source maps: they would hand out the original, commented source.
  productionBrowserSourceMaps: false,
  // Drop the "X-Powered-By: Next.js" header that advertises the framework.
  poweredByHeader: false,
  async redirects() {
    // Answered by the server before the page starts to render: a redirect() inside a page that is already
    // streaming its loading screen now and then crashes the Next 14 router (React error #310).
    return [
      ["/dashboard/ai-studio", "/dashboard/ai-studio/image"],
      ["/dashboard/ai-recommendations", "/dashboard/statistics"],
      ["/dashboard/marketplace", "/dashboard/plugins"],
      ["/dashboard/partner/studio", "/dashboard/studio"],
      ["/dashboard/community/artists/:slug", "/dashboard/community"]
    ].map(([source, destination]) => ({ source, destination, permanent: false }));
  },
  async headers() {
    return [
      {
        // Lets smart links with theme "auto" match the visitor's system theme on first render.
        source: "/l/:slug",
        headers: [
          { key: "Accept-CH", value: "Sec-CH-Prefers-Color-Scheme" },
          { key: "Critical-CH", value: "Sec-CH-Prefers-Color-Scheme" },
          { key: "Vary", value: "Sec-CH-Prefers-Color-Scheme" }
        ]
      },
      {
        // Landing hero covers: let browsers keep them instead of re-checking on every visit.
        source: "/hero/:file*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=86400" }
        ]
      },
      // Logos, landing pictures, cabinet icons and the sign-in video: kept 7 days, then reused while
      // the browser re-checks in the background, so repeat visits don't download them again.
      // A file replaced under the same name may show the old copy for up to a week: give it a new name.
      ...["/brand/:path*", "/landing/:path*", "/assets/:path*", "/video/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }]
      })),
      {
        source: "/",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0"
          }
        ]
      }
    ];
  },
  eslint: {
    ignoreDuringBuilds: true
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      ...resolvedImageHosts.flatMap((hostname) => [
        { protocol: "https", hostname },
        { protocol: "http", hostname }
      ]),
      { protocol: "https", hostname: "**.userapi.com" },
      { protocol: "http", hostname: "**.userapi.com" }
    ]
  },
  experimental: {
    instrumentationHook: true,
    // pdfmake (beat licence PDFs) reads its font tables from files beside its code: it runs from node_modules.
    serverComponentsExternalPackages: ["pdfmake"],
    outputFileTracingIncludes: {
      "/api/public/beat-orders/[token]/license": ["./node_modules/pdfmake/**/*", "./node_modules/@foliojs-fork/**/*"],
      // sharp (small covers) loads its native library from files the tracer cannot see in the code.
      "/api/uploads/thumb/[...key]": ["./node_modules/sharp/**/*", "./node_modules/@img/**/*"]
    },
    optimizePackageImports: ["lucide-react", "framer-motion", "recharts"]
  },
  webpack: (config, { dev, isServer }) => {
    if (dev && !isServer) {
      config.output = config.output ?? {};
      config.output.chunkLoadTimeout = 300000;
    }
    return config;
  }
};

export default nextConfig;
