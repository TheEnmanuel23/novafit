'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { updateWhatsAppSettings, type WhatsAppSettings } from '@/app/actions/whatsapp-settings'

export function WhatsAppSettingsForm({ initialData }: { initialData: WhatsAppSettings }) {
  const { plans } = initialData
  const [state, setState] = useState<{ error?: string; success?: boolean } | null>(null)
  const [pending, startTransition] = useTransition()
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(initialData.planIds ?? plans.map((p) => p.id))
  )

  const allSelected = selected.size === plans.length
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (pending) return
    const formData = new FormData(e.currentTarget)
    setState(null)

    startTransition(async () => {
      try {
        setState(await updateWhatsAppSettings(null, formData))
      } catch {
        setState({ error: 'No se pudo guardar la configuración. Intenta de nuevo.' })
      }
    })
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      {state?.error && (
        <div role="alert" className="bg-error/10 border border-error/20 text-error px-4 py-3 rounded-xl text-sm font-medium">
          {state.error}
        </div>
      )}
      {state?.success && (
        <div role="status" className="bg-success/10 border border-success/20 text-success px-4 py-3 rounded-xl text-sm font-medium">
          Configuración guardada.
        </div>
      )}

      <div className="input-group">
        <label className="input-label" htmlFor="whatsapp_reminder_days">Días antes del vencimiento</label>
        <input
          id="whatsapp_reminder_days"
          name="whatsapp_reminder_days"
          type="number"
          inputMode="numeric"
          min={1}
          max={30}
          step={1}
          defaultValue={initialData.reminderDays}
          aria-describedby="whatsapp_reminder_days-hint"
          className="input bg-black/40 border-white/10 focus:border-accent focus:bg-black/60 rounded-xl tabular-nums"
          required
        />
        <p id="whatsapp_reminder_days-hint" className="text-[11px] text-muted-foreground mt-1">
          El recordatorio se envía esa cantidad de días antes de que venza el plan, una vez al día a las 8:00 AM. Entre 1 y 30.
        </p>
      </div>

      <fieldset className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <legend className="input-label !mb-0">Planes con recordatorio</legend>
          <button
            type="button"
            onClick={() => setSelected(allSelected ? new Set() : new Set(plans.map((p) => p.id)))}
            className="text-xs font-semibold text-accent hover:underline"
          >
            {allSelected ? 'Quitar todos' : 'Marcar todos'}
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground -mt-1">
          Solo los miembros con estos planes reciben el recordatorio. Si marcas todos, los planes nuevos se incluyen automáticamente.
          Los pases de un día nunca reciben recordatorio.
        </p>

        {plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay planes creados todavía.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {plans.map((plan) => (
              <li key={plan.id}>
                <label
                  htmlFor={`plan-${plan.id}`}
                  className="flex items-start gap-3 rounded-xl border border-white/10 bg-black/20 p-3 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    id={`plan-${plan.id}`}
                    name="plan_ids"
                    value={plan.id}
                    checked={selected.has(plan.id)}
                    onChange={() => toggle(plan.id)}
                    className="mt-0.5 w-5 h-5 rounded border-white/20 bg-black/40 accent-accent"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      {plan.description}
                      {!plan.active && <span className="ml-2 text-[10px] uppercase text-muted-foreground">Inactivo</span>}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {plan.visits_included} visitas · {plan.expiration_days} días
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}

        {plans.length > 0 && selected.size === 0 && (
          <p className="text-[11px] text-warning">Sin planes marcados, no se enviará ningún recordatorio.</p>
        )}
      </fieldset>

      <button
        type="submit"
        disabled={pending}
        className="btn h-12 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-accent to-[#818cf8] border-none disabled:opacity-60"
      >
        {pending ? 'Guardando...' : 'Guardar Cambios'}
      </button>
    </form>
  )
}
