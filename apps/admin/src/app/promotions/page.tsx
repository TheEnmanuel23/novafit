import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, hasRole, isGlobalAdmin, getPromotions } from '@novafit/supabase'
import type { PromotionWithAudit } from '@novafit/types'
import { BottomNav } from '@/components/BottomNav'
import { PromotionsView } from './PromotionsView'

export default async function PromotionsPage() {
  const supabase = await createClient()

  const staff = await getCurrentStaff(supabase)
  if (!staff || !((await isGlobalAdmin(staff)) || (await hasRole(staff, 'manage_promotions')))) {
    redirect('/dashboard')
  }

  let promotions: PromotionWithAudit[] = []
  let loadError: string | null = null
  try {
    promotions = await getPromotions(supabase)
  } catch (error) {
    loadError = (error as Error).message
  }

  return (
    <div className="app-container">
      <header className="page-header items-center justify-between border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-bold">Promociones</h1>
          <p className="text-muted-foreground text-xs">Descuentos para ventas y planes</p>
        </div>
        <Link href="/promotions/new" className="btn btn-primary h-10 px-4 text-sm rounded-lg shadow-lg shadow-accent/20">
          + Nueva Promo
        </Link>
      </header>

      <main className="page-content mt-6 flex flex-col gap-4 pb-24">
        {loadError ? (
          <div className="bg-error/10 text-error p-4 rounded-lg text-sm">
            Error al cargar promociones: {loadError}
          </div>
        ) : (
          <PromotionsView promotions={promotions} />
        )}
      </main>

      <BottomNav currentPath="/promotions" />
    </div>
  )
}
