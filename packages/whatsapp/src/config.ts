/**
 * WhatsApp Cloud API configuration, read from environment variables.
 *
 * Required to send:
 *   WHATSAPP_ACCESS_TOKEN        Permanent System User token (whatsapp_business_messaging)
 *   WHATSAPP_PHONE_NUMBER_ID     Phone Number ID from the Meta app's WhatsApp > API Setup page
 * Optional:
 *   WHATSAPP_BUSINESS_ACCOUNT_ID WABA ID (only needed to submit templates via API)
 *   WHATSAPP_API_VERSION         Graph API version, default v23.0
 *   WHATSAPP_APP_SECRET          Meta app secret, used to verify webhook signatures
 *   WHATSAPP_WEBHOOK_VERIFY_TOKEN Any string; must match the one entered in the Meta webhook setup
 *   WHATSAPP_DEFAULT_COUNTRY_CODE Prefix for local numbers without a country code, default 505 (Nicaragua)
 *   WHATSAPP_TEMPLATE_LANGUAGE   Language code of the approved templates, default es
 *   WHATSAPP_NOTIFICATIONS_ENABLED Set to "false" to stop all outgoing messages (kill switch)
 */
export interface WhatsAppConfig {
  accessToken: string
  phoneNumberId: string
  businessAccountId?: string | undefined
  apiVersion: string
  appSecret?: string | undefined
  webhookVerifyToken?: string | undefined
  defaultCountryCode: string
  templateLanguage: string
  enabled: boolean
}

type Env = Record<string, string | undefined>

/** Returns the config, or null when the required credentials are missing. */
export function getWhatsAppConfig(env: Env = process.env): WhatsAppConfig | null {
  const accessToken = env['WHATSAPP_ACCESS_TOKEN']?.trim()
  const phoneNumberId = env['WHATSAPP_PHONE_NUMBER_ID']?.trim()
  if (!accessToken || !phoneNumberId) return null

  return {
    accessToken,
    phoneNumberId,
    businessAccountId: env['WHATSAPP_BUSINESS_ACCOUNT_ID']?.trim() || undefined,
    apiVersion: env['WHATSAPP_API_VERSION']?.trim() || 'v23.0',
    appSecret: env['WHATSAPP_APP_SECRET']?.trim() || undefined,
    webhookVerifyToken: env['WHATSAPP_WEBHOOK_VERIFY_TOKEN']?.trim() || undefined,
    defaultCountryCode: (env['WHATSAPP_DEFAULT_COUNTRY_CODE'] || '505').replace(/\D/g, ''),
    templateLanguage: env['WHATSAPP_TEMPLATE_LANGUAGE']?.trim() || 'es',
    enabled: (env['WHATSAPP_NOTIFICATIONS_ENABLED'] ?? 'true').toLowerCase() !== 'false',
  }
}
