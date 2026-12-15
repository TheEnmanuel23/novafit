/**
 * Normalizes a phone number to the digits-only international format the
 * WhatsApp Cloud API expects (e.g. "8888-8888" -> "50588888888").
 *
 * Returns null when the number can't be a valid WhatsApp recipient.
 */
export function normalizePhone(raw: string | null | undefined, defaultCountryCode = '505'): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  let digits = trimmed.replace(/\D/g, '')
  if (!digits) return null

  if (trimmed.startsWith('+')) {
    // Already international
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2)
  } else if (digits.length === 8 && defaultCountryCode === '505') {
    // Nicaraguan local numbers are 8 digits
    digits = `505${digits}`
  } else if (defaultCountryCode && !digits.startsWith(defaultCountryCode) && digits.length <= 10) {
    digits = `${defaultCountryCode}${digits}`
  }

  // E.164 allows 8 to 15 digits including the country code
  if (digits.length < 8 || digits.length > 15) return null
  return digits
}

/** True when two numbers point to the same WhatsApp account after normalization. */
export function samePhone(a: string | null | undefined, b: string | null | undefined, defaultCountryCode = '505'): boolean {
  const na = normalizePhone(a, defaultCountryCode)
  const nb = normalizePhone(b, defaultCountryCode)
  return !!na && na === nb
}
