import type { NextConfig } from "next";

const isVercel = Boolean(process.env.VERCEL);
const standaloneBackendUrl = (
  process.env.API_URL ||
  process.env.BACKEND_INTERNAL_URL ||
  "http://127.0.0.1:8000"
).replace(/\/$/, "");

const nextConfig: NextConfig = {
  transpilePackages: ["@dineos/shared-types", "@dineos/api-client", "@dineos/ui"],
  images: {
    unoptimized: true,
  },
  async rewrites() {
    // On Vercel Services (deployments and `vercel dev`), root vercel.json routes
    // /api/v1/*, /health*, /uploads/*, and /ws/* directly to the `api` service.
    // Do not bake build-time localhost rewrites into the Next.js manifest on Vercel.
    if (isVercel) {
      return [];
    }
    return [
      {
        source: "/api/v1/:path*",
        destination: `${standaloneBackendUrl}/api/v1/:path*`,
      },
      {
        source: "/uploads/:path*",
        destination: `${standaloneBackendUrl}/uploads/:path*`,
      },
      {
        source: "/health",
        destination: `${standaloneBackendUrl}/health`,
      },
      {
        source: "/health/:path*",
        destination: `${standaloneBackendUrl}/health/:path*`,
      },
    ];
  },
};

export default nextConfig;
