import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Hide the lower-left development status/error badge. Real runtime errors
  // remain available in the browser console and terminal during development.
  devIndicators: false,
  turbopack: {
    root: projectRoot,
  },
};

export default nextConfig;
