export const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY || ''

export const POSTHOG_HOST = (
  process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com'
).replace(/\/+$/, '')

export const POSTHOG_UI_HOST = POSTHOG_HOST.includes('eu.i.posthog.com')
  ? 'https://eu.posthog.com'
  : 'https://us.posthog.com'

/**
 * PostHog is strictly enabled only when `NEXT_PUBLIC_APP_ENV=production`
 * and `NEXT_PUBLIC_POSTHOG_KEY` is configured.
 * This keeps local dev and non-prod Vercel deployments completely untracked.
 */
export function isPostHogEnabled(): boolean {
  return process.env.NEXT_PUBLIC_APP_ENV === 'production' && Boolean(POSTHOG_KEY)
}

