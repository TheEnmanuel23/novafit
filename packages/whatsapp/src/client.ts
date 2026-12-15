import type { WhatsAppConfig } from './config'
import { normalizePhone } from './phone'

export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: number | undefined,
    public readonly details?: unknown
  ) {
    super(message)
    this.name = 'WhatsAppApiError'
  }
}

export interface SendResult {
  /** WhatsApp message id (wamid.*), used to match delivery status webhooks */
  messageId: string
  /** WhatsApp id of the recipient as resolved by Meta */
  waId?: string | undefined
}

export interface TemplateMessage {
  to: string
  name: string
  /** Defaults to the configured template language */
  language?: string
  /** Positional body parameters, in order ({{1}}, {{2}}, ...) */
  bodyParams?: string[]
}

export interface TextMessage {
  to: string
  body: string
  previewUrl?: boolean
  /** Message id to quote as a reply */
  replyTo?: string
}

type FetchLike = typeof fetch

/**
 * Thin, reusable client for the WhatsApp Cloud API (graph.facebook.com).
 * Used by plan notifications today, and meant to back a conversational assistant later.
 *
 * Note: free-form text (sendText) only reaches the member inside the 24-hour
 * customer service window that opens when they message us. Outside it, use templates.
 */
export class WhatsAppClient {
  private readonly baseUrl: string

  constructor(
    private readonly config: WhatsAppConfig,
    private readonly fetchImpl: FetchLike = fetch
  ) {
    this.baseUrl = `https://graph.facebook.com/${config.apiVersion}`
  }

  get settings(): Readonly<WhatsAppConfig> {
    return this.config
  }

  normalize(phone: string | null | undefined): string | null {
    return normalizePhone(phone, this.config.defaultCountryCode)
  }

  async sendTemplate(msg: TemplateMessage): Promise<SendResult> {
    const to = this.requirePhone(msg.to)
    const components = msg.bodyParams?.length
      ? [
          {
            type: 'body',
            parameters: msg.bodyParams.map((text) => ({ type: 'text', text: sanitizeParam(text) })),
          },
        ]
      : undefined

    return this.sendMessage({
      to,
      type: 'template',
      template: {
        name: msg.name,
        language: { code: msg.language || this.config.templateLanguage },
        ...(components ? { components } : {}),
      },
    })
  }

  async sendText(msg: TextMessage): Promise<SendResult> {
    const to = this.requirePhone(msg.to)
    return this.sendMessage({
      to,
      type: 'text',
      text: { body: msg.body, preview_url: !!msg.previewUrl },
      ...(msg.replyTo ? { context: { message_id: msg.replyTo } } : {}),
    })
  }

  /** Marks an inbound message as read (blue ticks). */
  async markAsRead(messageId: string): Promise<void> {
    await this.post(`/${this.config.phoneNumberId}/messages`, {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId,
    })
  }

  private async sendMessage(payload: Record<string, unknown>): Promise<SendResult> {
    const data = await this.post(`/${this.config.phoneNumberId}/messages`, {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...payload,
    })
    const messageId = data?.messages?.[0]?.id
    if (!messageId) {
      throw new WhatsAppApiError('WhatsApp API returned no message id', 200, undefined, data)
    }
    return { messageId, waId: data?.contacts?.[0]?.wa_id }
  }

  private async post(path: string, body: unknown): Promise<any> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })

    const text = await res.text()
    let data: any = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = text
    }

    if (!res.ok) {
      const err = data?.error
      throw new WhatsAppApiError(
        err?.error_user_msg || err?.message || `WhatsApp API error (HTTP ${res.status})`,
        res.status,
        err?.code,
        data
      )
    }
    return data
  }

  private requirePhone(raw: string): string {
    const to = this.normalize(raw)
    if (!to) throw new WhatsAppApiError(`Número de teléfono inválido: ${raw}`, 400)
    return to
  }
}

/** Template params can't contain newlines, tabs or 4+ consecutive spaces. */
function sanitizeParam(value: string): string {
  return String(value ?? '')
    .replace(/[\n\r\t]+/g, ' ')
    .replace(/ {4,}/g, '   ')
    .trim() || '-'
}
