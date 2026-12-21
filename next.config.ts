import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_CRM_BASE_PATH || '';
if (!/^(?:\/[A-Za-z0-9_-]+)*$/.test(basePath)) throw new Error('Invalid CRM base path');

const nextConfig: NextConfig = process.env.SAZACRM_STATIC_EXPORT === '1'
  ? { basePath, env: { NEXT_PUBLIC_PHP: '1' }, output: 'export', pageExtensions: ['tsx', 'jsx'], images: { unoptimized: true } }
  : {};

export default nextConfig;
