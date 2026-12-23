/** Lowercase, without accents or repeated spaces: "  José  PÉREZ " → "jose perez". */
export function normalizeSearchText(value: string | null | undefined): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}

/** Last 8 digits (Nicaraguan number without +505), or '' when the phone is incomplete. */
export function normalizeMemberPhone(value: string | null | undefined): string {
  const digits = (value || '').replace(/\D/g, '')
  return digits.length >= 8 ? digits.slice(-8) : ''
}

/** Whether two member records look like the same person: same name or same phone. */
export function isLikelySameMember(
  a: { name: string; phone?: string | null },
  b: { name: string; phone?: string | null }
): boolean {
  const name = normalizeSearchText(a.name)
  if (name && name === normalizeSearchText(b.name)) return true
  const phone = normalizeMemberPhone(a.phone)
  return phone !== '' && phone === normalizeMemberPhone(b.phone)
}

/** Whether a client matches a search box query by name, code or phone, ignoring accents. */
export function matchesClientSearch(
  client: { name: string; username: string; phone?: string | null },
  query: string
): boolean {
  const q = normalizeSearchText(query)
  return (
    !q ||
    normalizeSearchText(client.name).includes(q) ||
    client.username.toLowerCase().includes(q) ||
    (client.phone || '').toLowerCase().includes(q)
  )
}
