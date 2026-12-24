import type { NextConfig } from 'next';
import path from 'node:path';

/** Flujo de Google Analytics de opusorg.com y sus subdominios. Es público: se ve en el navegador. */
const PRODUCTION_GA_MEASUREMENT_ID = 'G-VC5MZ2BH77';

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.resolve(__dirname, '../..'),
  turbopack: { root: path.resolve(__dirname, '../..') },
  transpilePackages: ['@sincvete/shared', '@sincvete/db'],
  outputFileTracingIncludes: {
    '/api/historia-clinica/pdf': ['./public/fonts/*.ttf'],
  },
  env: {
    NEXT_PUBLIC_BUILD_ID:
      process.env.VERCEL_DEPLOYMENT_ID ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.NEXT_PUBLIC_BUILD_ID ||
      'local',
    // Solo mide la web publicada: staging, CI y el entorno local quedan apagados.
    NEXT_PUBLIC_GA_MEASUREMENT_ID:
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ||
      (process.env.VERCEL_ENV === 'production' ? PRODUCTION_GA_MEASUREMENT_ID : ''),
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '12mb',
    },
  },
};

export default nextConfig;
