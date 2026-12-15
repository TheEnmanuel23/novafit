#!/usr/bin/env node
/**
 * Submits NovaFit's WhatsApp utility templates to Meta for approval.
 *
 * Usage (from the repo root):
 *   WHATSAPP_ACCESS_TOKEN=... WHATSAPP_BUSINESS_ACCOUNT_ID=... node scripts/whatsapp-submit-templates.mjs
 *   add --dry-run to print the payloads without sending.
 *
 * Optional: WHATSAPP_API_VERSION (default v23.0), WHATSAPP_TEMPLATE_LANGUAGE (default es).
 * Approval usually takes minutes to a few hours; check WhatsApp Manager > Message templates.
 */
import { readFileSync } from 'node:fs'

const templates = JSON.parse(
  readFileSync(new URL('../packages/whatsapp/src/plan-templates.json', import.meta.url), 'utf8')
)
const dryRun = process.argv.includes('--dry-run')
const token = process.env.WHATSAPP_ACCESS_TOKEN
const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID
const version = process.env.WHATSAPP_API_VERSION || 'v23.0'
const language = process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'es'

if (!dryRun && (!token || !wabaId)) {
  console.error('Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID (or use --dry-run).')
  process.exit(1)
}

for (const t of Object.values(templates)) {
  const payload = {
    name: t.name,
    language,
    category: t.category,
    components: [
      { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
      ...(t.footer ? [{ type: 'FOOTER', text: t.footer }] : []),
    ],
  }

  if (dryRun) {
    console.log(JSON.stringify(payload, null, 2))
    continue
  }

  const res = await fetch(`https://graph.facebook.com/${version}/${wabaId}/message_templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok) {
    console.log(`✓ ${t.name}: ${data.status ?? 'submitted'} (id ${data.id})`)
  } else {
    console.error(`✗ ${t.name}: ${data?.error?.error_user_msg || data?.error?.message || res.status}`)
  }
}
