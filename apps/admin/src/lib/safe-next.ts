/**
 * Post-login return path. Only the OAuth consent page is allowed (so this can't become an
 * open redirect): must be a same-origin path under /oauth/consent.
 */
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (!value.startsWith('/oauth/consent')) return null
  if (value.startsWith('//') || value.includes('\\') || /[\r\n]/.test(value)) return null
  return value
}
