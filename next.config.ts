import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["@prisma/adapter-libsql", "@libsql/client", "libsql"],
  outputFileTracingRoot: path.join(__dirname),
  outputFileTracingIncludes: {
    "/**": ["./prisma/dev.db", "./prisma/cloud-seed.json"],
  },
};

export default nextConfig;
