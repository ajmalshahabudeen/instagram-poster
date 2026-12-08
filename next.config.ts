import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: {
    "/api/*": ["./node_modules/better-sqlite3/build/Release/*.node"],
  },
}

export default nextConfig
