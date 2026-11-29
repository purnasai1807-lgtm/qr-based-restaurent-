import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@dineos/shared-types", "@dineos/api-client", "@dineos/ui"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
