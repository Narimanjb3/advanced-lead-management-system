import type { NextConfig } from "next";

const nextConfig: NextConfig = process.env.SAZACRM_STATIC_EXPORT === '1'
  ? { env: { NEXT_PUBLIC_PHP: '1' }, output: 'export', pageExtensions: ['tsx'], images: { unoptimized: true } }
  : {};

export default nextConfig;
