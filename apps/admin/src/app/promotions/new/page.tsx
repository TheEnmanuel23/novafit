import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, hasRole, isGlobalAdmin } from '@novafit/supabase'
import { PromotionForm } from '@/components/PromotionForm'

export default async function NewPromotionPage() {
  const supabase = await createClient()

  const staff = await getCurrentStaff(supabase)
  if (!staff || !((await isGlobalAdmin(staff)) || (await hasRole(staff, 'manage_promotions')))) {
    redirect('/dashboard')
  }

  return (
    <div className="app-container">
      <header className="page-header items-center gap-4 border-b border-border pb-4">
        <Link href="/promotions" className="w-10 h-10 flex items-center justify-center rounded-full bg-surface hover:bg-surface-hover transition-colors" aria-label="Volver">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </Link>
        <div>
          <h1 className="text-xl font-bold">Nueva Promoción</h1>
          <p className="text-muted-foreground text-xs">Crear un descuento reutilizable</p>
        </div>
      </header>

      <main className="page-content mt-6 max-w-md mx-auto w-full pb-24">
        <PromotionForm />
      </main>
    </div>
  )
}
