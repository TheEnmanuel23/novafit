-- Migration: let settings managers read the WhatsApp message log (used by the report on Settings > WhatsApp)

DROP POLICY IF EXISTS "staff_read_whatsapp_messages" ON whatsapp_messages;
CREATE POLICY "staff_read_whatsapp_messages" ON whatsapp_messages
  FOR SELECT TO authenticated
  USING (has_role('manage_members') OR has_role('manage_settings') OR is_global_admin());
