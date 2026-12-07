'use client'

import { useState, useTransition } from 'react'
import { sendPlanStatusWhatsAppAction } from '@/app/actions/members'

export function SendWhatsAppStatusButton({
  memberId,
  optedIn,
  hasPhone,
}: {
  memberId: string
  optedIn: boolean
  hasPhone: boolean
}) {
  const [isPending, startTransition] = useTransition()
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const disabled = isPending || !optedIn || !hasPhone

  const handleClick = () => {
    setFeedback(null)
    startTransition(async () => {
      const result = await sendPlanStatusWhatsAppAction(memberId)
      setFeedback(
        result?.success
          ? { ok: true, text: 'Estado enviado por WhatsApp.' }
          : { ok: false, text: result?.error || 'No se pudo enviar el mensaje.' }
      )
      setTimeout(() => setFeedback(null), 4000)
    })
  }

  const title = !hasPhone
    ? 'El miembro no tiene teléfono registrado'
    : !optedIn
      ? 'El miembro no ha aceptado recibir mensajes por WhatsApp'
      : 'Enviar el estado del plan por WhatsApp'

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled}
        title={title}
        aria-label={title}
        className="btn btn-secondary h-10 px-3.5 rounded-xl flex items-center gap-2 text-xs font-semibold disabled:opacity-40"
      >
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
        </svg>
        <span className="hidden sm:inline">{isPending ? 'Enviando...' : 'WhatsApp'}</span>
      </button>
      {feedback && (
        <div
          role="status"
          className={`absolute right-0 top-12 z-[100] w-60 rounded-xl border px-3 py-2 text-xs font-medium shadow-xl ${
            feedback.ok ? 'bg-success/15 border-success/30 text-success' : 'bg-error/15 border-error/30 text-error'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  )
}
