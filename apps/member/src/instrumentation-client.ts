import posthog from 'posthog-js'
import { isPostHogEnabled, POSTHOG_KEY, POSTHOG_UI_HOST } from '@/lib/posthog'

if (isPostHogEnabled()) {
  try {
    posthog.init(POSTHOG_KEY, {
      api_host: '/ingest',
      ui_host: POSTHOG_UI_HOST,
      defaults: '2026-05-30',
      capture_exceptions: true,
    })
  } catch (err) {
    console.error('[PostHog] Initialization failed:', err)
  }
}
