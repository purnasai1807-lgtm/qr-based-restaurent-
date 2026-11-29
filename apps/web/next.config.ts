import type { NextConfig } from "next";

const backendInternalUrl = (
  process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");

const nextConfig: NextConfig = {
  transpilePackages: ["@dineos/shared-types", "@dineos/api-client", "@dineos/ui"],
  images: {
    unoptimized: true,
  },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendInternalUrl}/api/v1/:path*`,
      },
      {
        source: "/uploads/:path*",
        destination: `${backendInternalUrl}/uploads/:path*`,
      },
      {
        source: "/health",
        destination: `${backendInternalUrl}/health`,
      },
      {
        source: "/health/:path*",
        destination: `${backendInternalUrl}/health/:path*`,
      },
    ];
  },
};

export default nextConfig;
