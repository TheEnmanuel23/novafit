import { createHmac, timingSafeEqual } from 'crypto'

/**
 * Verifies the X-Hub-Signature-256 header Meta sends with every webhook POST.
 * `rawBody` must be the exact request body string, before JSON parsing.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  appSecret: string
): boolean {
  if (!signatureHeader?.startsWith('sha256=')) return false
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex')
  const received = signatureHeader.slice('sha256='.length)
  const a = Buffer.from(expected, 'hex')
  const b = Buffer.from(received, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Handles Meta's GET verification handshake. Returns the challenge to echo back,
 * or null when the token doesn't match.
 */
export function resolveVerificationChallenge(params: URLSearchParams, verifyToken: string | undefined): string | null {
  if (!verifyToken) return null
  const mode = params.get('hub.mode')
  const token = params.get('hub.verify_token')
  const challenge = params.get('hub.challenge')
  return mode === 'subscribe' && token === verifyToken && challenge ? challenge : null
}

export interface InboundMessage {
  id: string
  from: string // wa_id, digits only
  profileName?: string | undefined
  timestamp: string
  type: string
  /** Text body, or the title of a tapped button / interactive reply */
  text?: string | undefined
}

export interface StatusUpdate {
  messageId: string
  recipientId: string
  status: 'sent' | 'delivered' | 'read' | 'failed' | string
  timestamp: string
  errorTitle?: string | undefined
}

export interface ParsedWebhook {
  messages: InboundMessage[]
  statuses: StatusUpdate[]
}

/** Flattens the nested entry/changes/value structure of a WhatsApp webhook payload. */
export function parseWebhookPayload(body: any): ParsedWebhook {
  const result: ParsedWebhook = { messages: [], statuses: [] }
  if (body?.object !== 'whatsapp_business_account') return result

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue
      const value = change.value ?? {}
      const names = new Map<string, string>()
      for (const c of value.contacts ?? []) {
        if (c?.wa_id) names.set(c.wa_id, c.profile?.name)
      }

      for (const m of value.messages ?? []) {
        result.messages.push({
          id: m.id,
          from: m.from,
          profileName: names.get(m.from),
          timestamp: m.timestamp,
          type: m.type,
          text:
            m.text?.body ??
            m.button?.text ??
            m.interactive?.button_reply?.title ??
            m.interactive?.list_reply?.title,
        })
      }

      for (const s of value.statuses ?? []) {
        result.statuses.push({
          messageId: s.id,
          recipientId: s.recipient_id,
          status: s.status,
          timestamp: s.timestamp,
          errorTitle: s.errors?.[0]?.title,
        })
      }
    }
  }
  return result
}
