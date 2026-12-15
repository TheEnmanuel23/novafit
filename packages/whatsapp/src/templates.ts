import templates from './plan-templates.json'

/**
 * Utility templates submitted for Meta approval. The JSON file is the single source
 * of truth, shared with `scripts/whatsapp-submit-templates.mjs`. Names, language and
 * parameter order must match what Meta approved, so change both sides together.
 *
 * - planPurchased: sent when a member buys or renews a plan
 * - planExpiring:  sent N days before a plan expires (WHATSAPP_EXPIRY_REMINDER_DAYS)
 * - planStatus:    sent on demand by staff from the member profile
 */
export interface TemplateDefinition {
  name: string
  category: string
  body: string
  footer?: string
  /** Example values for each {{n}}, required by Meta for review */
  example: string[]
}

export const PLAN_TEMPLATES: Record<'planPurchased' | 'planExpiring' | 'planStatus', TemplateDefinition> = templates

/** Payload for POST /{WABA_ID}/message_templates */
export function toMetaTemplatePayload(t: TemplateDefinition, language: string) {
  return {
    name: t.name,
    language,
    category: t.category,
    components: [
      { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
      ...(t.footer ? [{ type: 'FOOTER', text: t.footer }] : []),
    ],
  }
}
