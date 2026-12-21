'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import type { PromotionWithAudit } from '@novafit/types'
import { formatDateTime } from '@novafit/supabase/src/utils/date'
import { formatPromotionDiscount } from '@novafit/supabase/src/utils/promotion'
import { togglePromotionStatus, deletePromotion } from '@/app/actions/promotions'

export function PromotionsView({ promotions }: { promotions: PromotionWithAudit[] }) {
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const run = (id: string, action: () => Promise<{ error?: string } | null>) => {
    setError(null)
    setPendingId(id)
    startTransition(async () => {
      const result = await action()
      if (result?.error) setError(result.error)
      setPendingId(null)
    })
  }

  const handleDelete = (promotion: PromotionWithAudit) => {
    if (!window.confirm(`¿Eliminar la promoción "${promotion.title}"? Las ventas que ya la usaron la conservan.`)) return
    run(promotion.id, () => deletePromotion(promotion.id))
  }

  if (promotions.length === 0) {
    return (
      <div className="text-center py-10 text-muted-foreground text-sm glass rounded-xl">
        No hay promociones registradas.
      </div>
    )
  }

  return (
    <>
      {error && (
        <div className="bg-error/10 border border-error/20 text-error px-4 py-3 rounded-xl text-sm font-medium">
          {error}
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {promotions.map((promotion) => {
          const isPending = pendingId === promotion.id
          return (
            <div
              key={promotion.id}
              className={`glass p-5 rounded-xl border-l-4 ${promotion.active ? 'border-l-success' : 'border-l-error'} flex flex-col gap-3 ${isPending ? 'opacity-60' : ''}`}
            >
              <div className="flex justify-between items-start gap-3">
                <div className="min-w-0">
                  <h3 className="font-bold text-lg break-words">{promotion.title}</h3>
                  <span className={`badge mt-1 ${promotion.active ? 'badge-active' : 'badge-expired'}`}>
                    {promotion.active ? 'Activa' : 'Inactiva'}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-black text-xl text-accent tabular-nums">
                    -{formatPromotionDiscount(promotion)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {promotion.discount_type === 'percent' ? 'Porcentaje' : 'Monto fijo'}
                  </div>
                </div>
              </div>

              {promotion.description && (
                <p className="text-sm text-muted-foreground whitespace-pre-line">{promotion.description}</p>
              )}

              <div className="h-px bg-white/5 w-full" />

              <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                <dt>Registrado por:</dt>
                <dd className="text-white/80 truncate">
                  {promotion.creator?.name || 'N/A'} · {formatDateTime(promotion.created_at)}
                </dd>
                <dt>Modificado por:</dt>
                <dd className="text-white/80 truncate">
                  {promotion.updater?.name || 'N/A'} · {formatDateTime(promotion.updated_at)}
                </dd>
              </dl>

              <div className="flex flex-wrap gap-2 mt-1">
                <Link
                  href={`/promotions/${promotion.id}`}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
                >
                  Editar
                </Link>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => run(promotion.id, () => togglePromotionStatus(promotion.id, !promotion.active))}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/5 border border-white/10 hover:bg-white/10 transition-colors"
                >
                  {promotion.active ? 'Desactivar' : 'Activar'}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDelete(promotion)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-error/10 text-error hover:bg-error/20 transition-colors ml-auto"
                >
                  Eliminar
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}
