'use client'

import { useActionState, useState } from 'react'
import Link from 'next/link'
import type { PromotionDiscountType, PromotionWithAudit } from '@novafit/types'
import { formatDateTime } from '@novafit/supabase/src/utils/date'
import { createPromotion, updatePromotion } from '@/app/actions/promotions'

type PromotionFormProps = {
  initialData?: PromotionWithAudit
}

const INPUT_CLASS = 'input bg-black/40 border-white/10 focus:border-accent focus:bg-black/60 rounded-xl'

export function PromotionForm({ initialData }: PromotionFormProps) {
  const isEditing = !!initialData
  const action = isEditing ? updatePromotion.bind(null, initialData.id) : createPromotion
  const [state, formAction, pending] = useActionState(action, null)
  const [discountType, setDiscountType] = useState<PromotionDiscountType>(initialData?.discount_type ?? 'percent')

  return (
    <form action={formAction} className="flex flex-col gap-5 glass p-6">
      {state?.error && (
        <div className="bg-error/10 border border-error/20 text-error px-4 py-3 rounded-xl text-sm font-medium">
          {state.error}
        </div>
      )}

      <div className="input-group">
        <label className="input-label" htmlFor="title">Título</label>
        <input
          id="title"
          name="title"
          type="text"
          defaultValue={initialData?.title || ''}
          className={INPUT_CLASS}
          required
          maxLength={120}
          placeholder="Ej. Promo 50% Diciembre"
        />
      </div>

      <div className="input-group">
        <label className="input-label" htmlFor="description">Descripción (Opcional)</label>
        <textarea
          id="description"
          name="description"
          rows={3}
          defaultValue={initialData?.description || ''}
          className={`${INPUT_CLASS} py-3 min-h-[88px]`}
          placeholder="Condiciones, vigencia, a quién aplica..."
        />
      </div>

      <div className="input-group">
        <span className="input-label">Tipo de descuento</span>
        <div className="grid grid-cols-2 gap-2">
          {([
            { value: 'percent', label: 'Porcentaje (%)' },
            { value: 'amount', label: 'Monto fijo (C$)' },
          ] as const).map((option) => (
            <label key={option.value} className="cursor-pointer">
              <input
                type="radio"
                name="discount_type"
                value={option.value}
                checked={discountType === option.value}
                onChange={() => setDiscountType(option.value)}
                className="peer sr-only"
              />
              <div className="glass p-3 rounded-lg border-2 border-transparent text-sm font-semibold text-center peer-checked:border-accent peer-checked:bg-accent-subtle transition-all">
                {option.label}
              </div>
            </label>
          ))}
        </div>
      </div>

      <div className="input-group">
        <label className="input-label" htmlFor="discount_value">
          {discountType === 'percent' ? 'Porcentaje a descontar (%)' : 'Monto a descontar (C$)'}
        </label>
        <input
          id="discount_value"
          name="discount_value"
          type="number"
          inputMode="decimal"
          min="0.01"
          max={discountType === 'percent' ? 100 : undefined}
          step="0.01"
          defaultValue={initialData?.discount_value ?? ''}
          className={`${INPUT_CLASS} tabular-nums min-w-[8rem]`}
          required
          placeholder={discountType === 'percent' ? 'Ej. 50' : 'Ej. 200'}
        />
      </div>

      <div className="flex items-center gap-3 mt-2">
        <input
          type="checkbox"
          id="active"
          name="active"
          defaultChecked={initialData ? initialData.active : true}
          className="w-5 h-5 rounded border-white/20 bg-black/40 accent-accent"
        />
        <label htmlFor="active" className="text-sm font-medium">
          Promoción activa
          <span className="block text-xs text-muted-foreground font-normal">
            Solo las promociones activas aparecen en ventas y registro de miembros.
          </span>
        </label>
      </div>

      {initialData && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs text-muted-foreground bg-black/20 border border-white/5 rounded-xl p-3">
          <dt>Registrado por:</dt>
          <dd className="text-white/80">{initialData.creator?.name || 'N/A'} · {formatDateTime(initialData.created_at)}</dd>
          <dt>Modificado por:</dt>
          <dd className="text-white/80">{initialData.updater?.name || 'N/A'} · {formatDateTime(initialData.updated_at)}</dd>
        </dl>
      )}

      <div className="flex gap-3 mt-4">
        <button
          type="submit"
          disabled={pending}
          className="btn flex-1 h-12 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-accent to-[#818cf8] border-none shadow-[0_0_30px_-5px_rgba(99,102,241,0.6)] hover:shadow-[0_0_50px_-5px_rgba(99,102,241,0.8)] hover:scale-[1.02] transition-all"
        >
          {pending ? 'Guardando...' : isEditing ? 'Guardar Cambios' : 'Crear Promoción'}
        </button>
        <Link
          href="/promotions"
          className="btn flex-1 h-12 rounded-xl text-sm font-bold bg-white/5 border border-white/10 hover:bg-white/10 transition-all text-white flex items-center justify-center"
        >
          Cancelar
        </Link>
      </div>
    </form>
  )
}
