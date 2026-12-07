-- Migration: WhatsApp plan notifications
-- Opt-in fields on members + an outbound/inbound message log used for idempotency and auditing.

-- 1. Opt-in on members (default off: members must agree before we message them)
ALTER TABLE members
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in        BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS whatsapp_opt_in_source TEXT CHECK (whatsapp_opt_in_source IN ('staff', 'member', 'whatsapp'));

COMMENT ON COLUMN members.whatsapp_opt_in IS 'Member agreed to receive WhatsApp plan notifications.';
COMMENT ON COLUMN members.whatsapp_opt_in_at IS 'When the opt-in (or opt-out) was last changed.';
COMMENT ON COLUMN members.whatsapp_opt_in_source IS 'Who changed it last: staff (admin app), member (member app) or whatsapp (keyword reply).';

-- 2. Message log
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  direction        TEXT NOT NULL DEFAULT 'outbound' CHECK (direction IN ('outbound', 'inbound')),
  member_id        UUID REFERENCES members(member_id) ON DELETE SET NULL,
  member_plan_id   UUID REFERENCES member_plans(id) ON DELETE SET NULL,
  kind             TEXT NOT NULL,          -- plan_purchased | plan_expiring | plan_status | reply | inbound
  template_name    TEXT,
  phone            TEXT NOT NULL,          -- normalized digits, e.g. 50588888888
  body             TEXT,                   -- inbound text or outbound free-form text
  params           JSONB,                  -- template parameters sent
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'received')),
  wa_message_id    TEXT,
  delivery_status  TEXT,                   -- latest webhook status: sent | delivered | read | failed
  error            TEXT,
  deleted          BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by       UUID REFERENCES staff(id) ON DELETE SET NULL,
  updated_by       UUID REFERENCES staff(id) ON DELETE SET NULL
);

COMMENT ON TABLE whatsapp_messages IS 'WhatsApp Cloud API message log. Written by the server with the service role.';

-- One notification of each kind per member plan (prevents duplicate reminders if the cron runs twice)
CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_messages_plan_kind
  ON whatsapp_messages(member_plan_id, kind)
  WHERE member_plan_id IS NOT NULL AND kind IN ('plan_purchased', 'plan_expiring') AND status IN ('pending', 'sent');

CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_messages_wa_id ON whatsapp_messages(wa_message_id) WHERE wa_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_member ON whatsapp_messages(member_id, created_at DESC);

DROP TRIGGER IF EXISTS whatsapp_messages_updated_at ON whatsapp_messages;
CREATE TRIGGER whatsapp_messages_updated_at
  BEFORE UPDATE ON whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS whatsapp_messages_audit_fields ON whatsapp_messages;
CREATE TRIGGER whatsapp_messages_audit_fields
  BEFORE INSERT OR UPDATE ON whatsapp_messages
  FOR EACH ROW EXECUTE FUNCTION set_audit_fields();

-- RLS: staff who manage members can read the log; writes only happen through the service role.
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_read_whatsapp_messages" ON whatsapp_messages;
CREATE POLICY "staff_read_whatsapp_messages" ON whatsapp_messages
  FOR SELECT TO authenticated
  USING (has_role('manage_members') OR is_global_admin());
