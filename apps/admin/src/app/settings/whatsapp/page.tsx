import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, hasRole, isGlobalAdmin } from '@novafit/supabase'
import { getWhatsAppMessageReport, getWhatsAppSettings } from '@/app/actions/whatsapp-settings'
import { WhatsAppSettingsForm } from './WhatsAppSettingsForm'
import { WhatsAppMessageReport } from './WhatsAppMessageReport'

export default async function WhatsAppSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>
}) {
  const supabase = await createClient()
  const staff = await getCurrentStaff(supabase)

  const isGlobal = staff ? await isGlobalAdmin(staff) : false
  const canManageSettings = staff ? (await hasRole(staff, 'manage_settings')) || isGlobal : false

  if (!canManageSettings) {
    redirect('/dashboard')
  }

  const { month } = await searchParams
  const [settings, report] = await Promise.all([getWhatsAppSettings(), getWhatsAppMessageReport(month)])

  return (
    <div className="app-container pb-20">
      <header className="page-header flex flex-col items-start gap-1">
        <Link href="/dashboard" className="text-xs text-muted-foreground hover:text-white transition-colors">
          ← Volver
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Avisos por WhatsApp</h1>
        <p className="text-muted-foreground text-sm">
          Configura los recordatorios de vencimiento que se envían a los miembros.
        </p>
      </header>

      <main className="page-content mt-6 flex flex-col gap-6">
        <div className="glass p-6">
          <WhatsAppSettingsForm initialData={settings} />
        </div>
        <WhatsAppMessageReport report={report} />
      </main>
    </div>
  )
}
