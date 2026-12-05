import { NextResponse, after, type NextRequest } from 'next/server'
import {
  getWhatsAppConfig,
  parseWebhookPayload,
  resolveVerificationChallenge,
  verifyWebhookSignature,
} from '@novafit/whatsapp'
import { handleInboundMessage, handleStatusUpdate } from '@/lib/whatsapp/plan-notifications'

export const dynamic = 'force-dynamic'

/** Meta's one-time verification handshake when the webhook URL is saved. */
export async function GET(request: NextRequest) {
  const challenge = resolveVerificationChallenge(
    request.nextUrl.searchParams,
    getWhatsAppConfig()?.webhookVerifyToken
  )
  if (!challenge) return new NextResponse('Forbidden', { status: 403 })
  return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
}

/** Inbound messages and delivery receipts. */
export async function POST(request: NextRequest) {
  const config = getWhatsAppConfig()
  const rawBody = await request.text()

  if (!config?.appSecret) {
    console.error('[WhatsAppWebhook] WHATSAPP_APP_SECRET is not set; rejecting webhook')
    return new NextResponse('Not configured', { status: 503 })
  }
  if (!verifyWebhookSignature(rawBody, request.headers.get('x-hub-signature-256'), config.appSecret)) {
    return new NextResponse('Invalid signature', { status: 401 })
  }

  let payload: unknown
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return new NextResponse('Bad request', { status: 400 })
  }

  const { messages, statuses } = parseWebhookPayload(payload)

  // Acknowledge right away; Meta retries if we take too long.
  after(async () => {
    for (const status of statuses) {
      await handleStatusUpdate(status).catch((e) => console.error('[WhatsAppWebhook] status error:', e))
    }
    for (const message of messages) {
      await handleInboundMessage(message).catch((e) => console.error('[WhatsAppWebhook] message error:', e))
    }
  })

  return NextResponse.json({ received: true })
}
