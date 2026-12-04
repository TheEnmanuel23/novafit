import type { NextConfig } from 'next'
import path from 'path'

const posthogHost = (
  process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
).replace(/\/+$/, '')

const posthogAssetsHost = posthogHost.includes('eu.i.posthog.com')
  ? 'https://eu-assets.i.posthog.com'
  : 'https://us-assets.i.posthog.com'

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@novafit/ui', '@novafit/supabase', '@novafit/types'],
  // Allows Next.js to resolve workspace dependencies from the monorepo root
  turbopack: {
    root: path.join(__dirname, '../../'),
  },
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      {
        source: '/ingest/static/:path*',
        destination: `${posthogAssetsHost}/static/:path*`,
      },
      {
        source: '/ingest/:path*',
        destination: `${posthogHost}/:path*`,
      },
    ]
  },
  async redirects() {
    return [
      { source: '/perfil', destination: '/profile', permanent: false },
      { source: '/planes', destination: '/plans', permanent: false },
      { source: '/visitas', destination: '/attendances', permanent: false },
    ]
  },
}

export default nextConfig
