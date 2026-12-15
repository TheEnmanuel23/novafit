# WhatsApp plan notifications

NovaFit sends WhatsApp messages to members through Meta's **WhatsApp Cloud API** (no Twilio).

| When | Template | Trigger |
| --- | --- | --- |
| A member buys or renews a plan | `novafit_plan_registrado_v2` | `registerMember` / `assignPlanAction` (runs after the response with `after()`) |
| A plan expires in N days (default 3; days and plans chosen in the admin app under user menu → WhatsApp) | `novafit_plan_por_vencer_v2` | Vercel Cron → `GET /api/cron/whatsapp-reminders`, daily at 8:00 AM Managua |
| Staff taps **WhatsApp** on a member profile | `novafit_estado_plan_v2` | `sendPlanStatusWhatsAppAction` |
| A member writes `ESTADO`, `ALTA` or `BAJA` | free-form reply | `POST /api/whatsapp/webhook` |

Messages go to members who have a phone number and haven't replied BAJA (`whatsapp_opt_in`, on by default). Purchase confirmations are always sent. Expiry reminders also need `whatsapp_reminders = true`, which the member controls with the **Recordatorios por WhatsApp** switch on their profile in the member app (on by default). BAJA stops everything, and ALTA turns everything back on. Day passes (`plans.key = 'day'`) never get a purchase confirmation, but they can be ticked for expiry reminders on the WhatsApp settings page. A reminder is skipped when the member already has a later plan. Every message is logged in `whatsapp_messages`. A unique index there means each plan gets at most one purchase message and one expiry reminder, even if the cron runs twice.

## Code map

- `packages/whatsapp` (`@novafit/whatsapp`): a reusable Cloud API client (`WhatsAppClient.sendTemplate`, `sendText`, `markAsRead`), phone normalization (`8888-8888` → `50588888888`), webhook signature checks and parsing, and the template definitions (`src/plan-templates.json`). It has no Supabase or Next dependencies, so a future conversational assistant can reuse it.
- `apps/admin/src/lib/whatsapp/plan-notifications.ts`: the business logic (who gets what, logging, keyword replies). `handleInboundMessage` is where an assistant would plug in later.
- `apps/admin/src/app/api/cron/whatsapp-reminders/route.ts`: the daily job.
- `apps/admin/src/app/api/whatsapp/webhook/route.ts`: Meta's webhook (verification, inbound messages, delivery receipts).
- `supabase/migrations/20261205000000_whatsapp_notifications.sql`: the opt-in columns on `members` and the `whatsapp_messages` log table.
- UI: an opt-in checkbox in the new-member form and the edit-member modal, plus a WhatsApp button on the member profile.

## Environment variables (Vercel → admin project → Settings → Environment Variables)

| Variable | Required | Notes |
| --- | --- | --- |
| `WHATSAPP_ACCESS_TOKEN` | yes | Permanent **System User** token with `whatsapp_business_messaging` and `whatsapp_business_management` |
| `WHATSAPP_PHONE_NUMBER_ID` | yes | WhatsApp → API Setup in the Meta app |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | for template script | WABA ID |
| `WHATSAPP_APP_SECRET` | for webhook | Meta app → App settings → Basic → App secret |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | for webhook | Any random string; enter the same value in Meta's webhook setup |
| `CRON_SECRET` | yes | Random string, 16+ characters. Vercel sends it to the cron route automatically |
| `SUPABASE_SECRET_KEY` | yes | Already used by the app; the cron and webhook need it |
| `NEXT_PUBLIC_MEMBER_APP_URL` | yes | Already used by the admin share/QR link. Also the portal link shown in WhatsApp messages: `https://dev-app.novafitnic.com` in dev/preview, `https://app.novafitnic.com` in production |
| `WHATSAPP_EXPIRY_REMINDER_DAYS` | no | Fallback only. The days are set in the admin app (user menu → WhatsApp); default `3` |
| `WHATSAPP_TEMPLATE_LANGUAGE` | no | Default `es`; must match the language the templates were approved in |
| `WHATSAPP_DEFAULT_COUNTRY_CODE` | no | Default `505` |
| `WHATSAPP_API_VERSION` | no | Default `v23.0` |
| `WHATSAPP_NOTIFICATIONS_ENABLED` | no | Set `false` to stop all sending immediately |

Without `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`, everything is skipped quietly. Sales and plan assignment are never blocked by WhatsApp.

## Setup steps

1. **Meta Business portfolio**: create one at business.facebook.com and start business verification.
2. **Meta developer app**: go to developers.facebook.com → Create app → Business type → add the **WhatsApp** product, then link the business portfolio.
3. **Phone number**: in WhatsApp → API Setup, add the gym's dedicated number and verify it by SMS or voice. The number can't be active on the WhatsApp or WhatsApp Business app.
4. **Permanent token**: in Business Settings → Users → System users, add an admin system user, assign it the app and the WhatsApp account, then generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`.
5. **Payment method**: in WhatsApp Manager → Payment settings, add a card. Utility templates are billed per delivered message.
6. **Templates**: run `WHATSAPP_ACCESS_TOKEN=... WHATSAPP_BUSINESS_ACCOUNT_ID=... node scripts/whatsapp-submit-templates.mjs`, or create them by hand in WhatsApp Manager → Message templates with the texts below, category **Utility**, language **Spanish (es)**. Wait until all three show **Active**.
7. **Env vars**: add them in Vercel (see above) and redeploy.
8. **Migration**: push to `dev` / `main`, and the deploy workflow runs `supabase db push`. Locally, run `npm run migrations`.
9. **Webhook** (for the ALTA/BAJA/ESTADO replies and delivery receipts): in the Meta app → WhatsApp → Configuration, set the callback URL to `https://<admin-domain>/api/whatsapp/webhook` and the verify token to `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Then subscribe to the **messages** field.
10. **Cron**: `apps/admin/vercel.json` registers the daily cron. Check Vercel → project → Settings → Cron Jobs after deploying. Cron jobs only run on production deployments.
11. **Opt in members**: tick "Acepta recibir avisos por WhatsApp" when you register or edit a member, or have the member send **ALTA** to the WhatsApp number.

## Templates (submit exactly as written)

Footer on all three: `Responde BAJA para dejar de recibir estos mensajes.`
The last parameter of each is the member portal link (`NEXT_PUBLIC_MEMBER_APP_URL`). Meta can't edit a pending template and won't reuse a deleted name for a while, so changes to the text go in a new name (`_v3`, ...) in `plan-templates.json`. Templates can't be deleted while they are in review; once decided, delete the ones you no longer use.

**novafit_plan_registrado_v2**
```
Hola {{1}}, registramos tu plan {{2}} en {{3}}.

Inicio: {{4}}
Vencimiento: {{5}}
Visitas disponibles: {{6}}

Puedes revisar tu plan y tus visitas cuando quieras en {{7}} desde tu perfil.

Gracias por entrenar con nosotros.
```

**novafit_plan_por_vencer_v2**
```
Hola {{1}}, te recordamos que tu plan {{2}} en {{3}} vence el {{4}}.

Visitas disponibles: {{5}}

Puedes revisar tu plan y tus visitas en {{6}} desde tu perfil, y renovarlo en recepción para mantener tu acceso sin interrupciones.
```

**novafit_estado_plan_v2**
```
Hola {{1}}, este es el estado de tu plan en {{2}}.

Plan: {{3}}
Estado: {{4}}
Visitas disponibles: {{5}}
Vencimiento: {{6}}

Puedes consultarlo cuando quieras en {{7}} desde tu perfil. Si tienes dudas, escríbenos por este medio.
```

## Testing

- **Dev / local:** use the free test number Meta creates in the app's WhatsApp → API Setup page. It can only message up to 5 recipient numbers that you verify there, so real members can't get a message by mistake. Submit the 3 templates to the test business account too (same script, with the test WABA ID). Put the test Phone Number ID and token in `apps/admin/.env.local` and in the Vercel Preview env vars.
- **Production:** use the real number, its own WABA ID, and a permanent System User token, in the Vercel Production env vars only.
- **Webhook locally:** expose port 3010 with a tunnel (`cloudflared tunnel --url http://localhost:3010` or ngrok) and set `<tunnel-url>/api/whatsapp/webhook` as the callback URL. A Meta app has one callback URL, so use one Meta app for dev and another for production, or switch the URL while you test. On Vercel preview deployments, Deployment Protection blocks Meta, so use a protection bypass or test the webhook locally.
- Vercel Cron only runs on production deployments. In dev, call the route yourself (below).
- Trigger the cron by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://<admin-domain>/api/cron/whatsapp-reminders`. It returns a summary (`sent`, `skipped` by reason, `failed`).
- Check `whatsapp_messages` in Supabase for each send, its `delivery_status` (delivered/read/failed), and the errors.

## Counting messages

- **In the app:** user menu → WhatsApp → **Mensajes enviados** shows a monthly total by type (confirmations, reminders, status, replies) with delivered/read/failed counts and the latest 30 messages. It counts what this app sent. Delivered/read need the webhook configured.
- **In Meta:** WhatsApp Manager → **Estadísticas** (Insights) for the official message counts, and **Facturación** (Billing) for what is charged. The templates list also has a **Mensajes enviados** column per template.

## Preview before sending

`GET /api/cron/whatsapp-reminders?dryRun=1` (same `Authorization: Bearer $CRON_SECRET`) sends nothing and returns `wouldSend`, the members who would be reminded today, plus the usual `skipped` reasons. Use it before the first production run.
