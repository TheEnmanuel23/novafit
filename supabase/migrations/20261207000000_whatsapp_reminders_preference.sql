-- Migration: WhatsApp reminders preference
-- Plan confirmations (purchase/renewal) go to every member with a phone unless they sent BAJA.
-- Expiry reminders are optional and controlled by the member from the member app.

ALTER TABLE members
  ADD COLUMN IF NOT EXISTS whatsapp_reminders BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN members.whatsapp_reminders IS 'Member wants WhatsApp reminders before their plan expires. Editable in the member app.';
COMMENT ON COLUMN members.whatsapp_opt_in IS 'WhatsApp messages allowed for this member (plan confirmations and status). Set to false when the member replies BAJA.';

-- Messaging is now allowed by default; BAJA / staff can still turn it off.
ALTER TABLE members ALTER COLUMN whatsapp_opt_in SET DEFAULT true;
UPDATE members SET whatsapp_opt_in = true
  WHERE whatsapp_opt_in = false AND whatsapp_opt_in_source IS NULL;
