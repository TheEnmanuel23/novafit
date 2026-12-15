-- Migration: configurable WhatsApp reminder lead time
-- Editable by staff in Settings > Info de Empresa; read by the daily reminder job.

ALTER TABLE business_settings
  ADD COLUMN IF NOT EXISTS whatsapp_reminder_days INTEGER NOT NULL DEFAULT 3
  CHECK (whatsapp_reminder_days BETWEEN 1 AND 30);

COMMENT ON COLUMN business_settings.whatsapp_reminder_days IS 'Days before a plan expires when the WhatsApp reminder is sent.';
