import Link from 'next/link'
import { formatDateTime } from '@novafit/supabase/src/utils/date'
import { formatInTimeZone } from 'date-fns-tz'
import { es } from 'date-fns/locale'
import type { WhatsAppMessageReport as Report } from '@/app/actions/whatsapp-settings'

const KIND_LABELS: Record<string, string> = {
  plan_purchased: 'Confirmaciones de plan',
  plan_expiring: 'Recordatorios de vencimiento',
  plan_status: 'Estado del plan',
  reply: 'Respuestas automáticas',
}

function monthLabel(month: string): string {
  const label = formatInTimeZone(`${month}-15T12:00:00Z`, 'UTC', 'LLLL yyyy', { locale: es })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function statusLabel(status: string, delivery: string | null): { text: string; className: string } {
  if (status === 'failed' || delivery === 'failed') return { text: 'Falló', className: 'text-error' }
  if (delivery === 'read') return { text: 'Leído', className: 'text-success' }
  if (delivery === 'delivered') return { text: 'Entregado', className: 'text-success' }
  if (status === 'sent') return { text: 'Enviado', className: 'text-muted-foreground' }
  return { text: 'Pendiente', className: 'text-warning' }
}

export function WhatsAppMessageReport({ report }: { report: Report }) {
  return (
    <section className="glass p-6 flex flex-col gap-5" aria-labelledby="whatsapp-report-title">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="whatsapp-report-title" className="text-lg font-bold">Mensajes enviados</h2>
          <p className="text-[11px] text-muted-foreground">Solo cuenta los mensajes enviados desde esta app.</p>
        </div>
        <nav className="flex items-center gap-2 text-sm" aria-label="Mes del reporte">
          <Link href={`?month=${report.prevMonth}`} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10" aria-label="Mes anterior">‹</Link>
          <span className="font-semibold min-w-[8.5rem] text-center">{monthLabel(report.month)}</span>
          {report.nextMonth ? (
            <Link href={`?month=${report.nextMonth}`} className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10" aria-label="Mes siguiente">›</Link>
          ) : (
            <span className="px-2 py-1 rounded-lg opacity-30" aria-hidden="true">›</span>
          )}
        </nav>
      </div>

      <p className="text-3xl font-bold tabular-nums">
        {report.totalSent} <span className="text-sm font-medium text-muted-foreground">mensajes enviados</span>
      </p>

      {report.byKind.length === 0 ? (
        <p className="text-sm text-muted-foreground">No se enviaron mensajes en este mes.</p>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-sm border-separate border-spacing-0">
            <thead>
              <tr className="text-left text-[11px] uppercase text-muted-foreground">
                <th className="py-2 pr-3 font-semibold">Tipo</th>
                <th className="py-2 px-2 font-semibold text-right">Enviados</th>
                <th className="py-2 px-2 font-semibold text-right">Entregados</th>
                <th className="py-2 px-2 font-semibold text-right">Leídos</th>
                <th className="py-2 pl-2 font-semibold text-right">Fallidos</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {report.byKind.map((k) => (
                <tr key={k.kind} className="border-t border-white/10">
                  <td className="py-2 pr-3">{KIND_LABELS[k.kind] ?? k.kind}</td>
                  <td className="py-2 px-2 text-right">{k.sent}</td>
                  <td className="py-2 px-2 text-right">{k.delivered}</td>
                  <td className="py-2 px-2 text-right">{k.read}</td>
                  <td className={`py-2 pl-2 text-right ${k.failed ? 'text-error font-semibold' : ''}`}>{k.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {report.recent.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Últimos mensajes</h3>
          <ul className="flex flex-col gap-2 max-h-[48dvh] overflow-auto overscroll-contain">
            {report.recent.map((m) => {
              const st = statusLabel(m.status, m.delivery_status)
              return (
                <li key={m.id} className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium truncate">{m.member?.name ?? m.phone}</span>
                    <span className={`text-[11px] font-semibold shrink-0 ${st.className}`}>{st.text}</span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {KIND_LABELS[m.kind] ?? m.kind} · {formatDateTime(m.created_at)}
                  </div>
                  {m.error && <div className="mt-1 text-[11px] text-error break-words">{m.error}</div>}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <p className="text-[11px] text-muted-foreground">
        &quot;Entregados&quot; y &quot;Leídos&quot; llegan desde WhatsApp y requieren el webhook configurado. El conteo y el cobro oficiales están en WhatsApp Manager → Estadísticas.
      </p>
    </section>
  )
}
