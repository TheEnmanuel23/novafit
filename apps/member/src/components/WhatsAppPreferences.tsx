'use client'

import { useId, useState, useTransition } from 'react'
import { updateMyWhatsAppReminders } from '@/app/actions/auth'

type WhatsAppPreferencesProps = {
  hasPhone: boolean
  /** False after the member replied BAJA: every WhatsApp message is stopped. */
  messagesAllowed: boolean
  remindersEnabled: boolean
}

export function WhatsAppPreferences({ hasPhone, messagesAllowed, remindersEnabled }: WhatsAppPreferencesProps) {
  const labelId = useId()
  const hintId = useId()
  const [enabled, setEnabled] = useState(remindersEnabled)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const disabled = isPending || !hasPhone || !messagesAllowed

  const toggle = () => {
    const next = !enabled
    setError(null)
    setEnabled(next)
    startTransition(async () => {
      const result = await updateMyWhatsAppReminders(next)
      if (result.error) {
        setEnabled(!next)
        setError(result.error)
      }
    })
  }

  const hint = !hasPhone
    ? 'Agrega tu teléfono en "Editar" para recibir recordatorios por WhatsApp.'
    : !messagesAllowed
      ? 'Cancelaste los mensajes de WhatsApp. Responde ALTA al número de NovaFit para volver a recibirlos.'
      : 'Te avisamos por WhatsApp unos días antes de que venza tu plan. Siempre recibirás la confirmación cuando compres o renueves un plan.'

  return (
    <section className="glass-strong p-5 rounded-[20px] mt-4" aria-labelledby={labelId}>
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id={labelId} className="text-base font-semibold text-ink">
            Recordatorios por WhatsApp
          </h2>
          <p id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled && messagesAllowed}
          aria-labelledby={labelId}
          aria-describedby={hintId}
          onClick={toggle}
          disabled={disabled}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-40 ${
            enabled && messagesAllowed ? 'bg-ink' : 'bg-border-strong'
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
              enabled && messagesAllowed ? 'translate-x-5' : ''
            }`}
          />
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-xs font-medium text-error">
          {error}
        </p>
      )}
    </section>
  )
}
