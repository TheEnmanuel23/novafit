-- Migration: choose which plans get WhatsApp expiry reminders
-- NULL = every plan (including plans created later). An array = only those plans.

ALTER TABLE business_settings
  ADD COLUMN IF NOT EXISTS whatsapp_reminder_plan_ids UUID[];

COMMENT ON COLUMN business_settings.whatsapp_reminder_plan_ids IS 'Plans that receive WhatsApp expiry reminders. NULL means all plans.';
