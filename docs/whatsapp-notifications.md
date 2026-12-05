# WhatsApp plan notifications

NovaFit sends WhatsApp messages to members through Meta's **WhatsApp Cloud API** (no Twilio).

| When | Template | Trigger |
| --- | --- | --- |
| A member buys or renews a plan | `novafit_plan_registrado` | `registerMember` / `assignPlanAction` (runs after the response with `after()`) |
| A plan expires in N days (default 3) | `novafit_plan_por_vencer` | Vercel Cron → `GET /api/cron/whatsapp-reminders`, daily at 8:00 AM Managua |
| Staff taps **WhatsApp** on a member profile | `novafit_estado_plan` | `sendPlanStatusWhatsAppAction` |
| A member writes `ESTADO`, `ALTA` or `BAJA` | free-form reply | `POST /api/whatsapp/webhook` |

Only members with `whatsapp_opt_in = true` and a phone number get messages. Day passes (`plans.key = 'day'`) are skipped. A reminder is skipped when the member already has a later plan. Every message is logged in `whatsapp_messages`. A unique index there means each plan gets at most one purchase message and one expiry reminder, even if the cron runs twice.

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
| `WHATSAPP_EXPIRY_REMINDER_DAYS` | no | Default `3` |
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

**novafit_plan_registrado**
```
Hola {{1}}, registramos tu plan {{2}} en {{3}}.

Inicio: {{4}}
Vencimiento: {{5}}
Visitas disponibles: {{6}}

Gracias por entrenar con nosotros.
```
{{1}} first name · {{2}} plan · {{3}} gym name · {{4}} start date · {{5}} expiration date · {{6}} visits

**novafit_plan_por_vencer**
```
Hola {{1}}, te recordamos que tu plan {{2}} en {{3}} vence el {{4}}.

Visitas disponibles: {{5}}

Puedes renovarlo en recepción para mantener tu acceso sin interrupciones.
```

**novafit_estado_plan**
```
Hola {{1}}, este es el estado de tu plan en {{2}}.

Plan: {{3}}
Estado: {{4}}
Visitas disponibles: {{5}}
Vencimiento: {{6}}

Si tienes dudas, escríbenos por este medio.
```

## Testing

- Before you have a real number, Meta's API Setup page gives you a test number and lets you add up to 5 recipient numbers. Put the test Phone Number ID and a temporary token in `.env.local` to try it end to end. Template sends from the test number only work with Meta's `hello_world` template until your own templates are approved on the real account.
- Trigger the cron by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://<admin-domain>/api/cron/whatsapp-reminders`. It returns a summary (`sent`, `skipped` by reason, `failed`).
- Check `whatsapp_messages` in Supabase for each send, its `delivery_status` (delivered/read/failed), and the errors.
