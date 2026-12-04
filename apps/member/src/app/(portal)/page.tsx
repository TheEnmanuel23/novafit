import type { Metadata } from 'next'
import { getTodayYYYYMMDD } from '@novafit/supabase/src/utils/date'
import { MemberScheduledPlansCard } from '@novafit/ui'
import { MemberAuthScreen } from '@/components/MemberAuthScreen'
import { MemberVisitsCalendar } from '@/components/MemberVisitsCalendar'
import { RecoveryInfoBanner } from '@/components/RecoveryInfoBanner'
import { getCurrentMember, getMemberHomePageData } from '@/lib/member-session'

export const metadata: Metadata = {
  title: 'Mi Plan y Visitas | NovaFit',
}

interface HomePageProps {
  searchParams: Promise<{ id?: string; username?: string }>
}

export default async function MemberHomePage({ searchParams }: HomePageProps) {
  const member = await getCurrentMember()

  if (!member) {
    const params = await searchParams
    const initialUsername = params.id || params.username || ''
    return <MemberAuthScreen initialUsername={initialUsername} />
  }

  const { attendances, appDate } = await getMemberHomePageData(member.member_id)
  const todayYmd = getTodayYYYYMMDD(appDate)
  const scheduledPlans = member.scheduled_plans ?? []

  return (
    <>
      <h1 className="sr-only">Mi Plan y Visitas</h1>

      <RecoveryInfoBanner member={member} />

      {scheduledPlans.length > 0 && <MemberScheduledPlansCard scheduledPlans={scheduledPlans} />}

      <MemberVisitsCalendar
        member={member}
        attendances={attendances}
        todayYmd={todayYmd}
        emptyStateDescription={
          scheduledPlans.length > 0
            ? 'Tienes un plan programado para iniciar próximamente. Mientras tanto puedes revisar tus visitas en el calendario.'
            : 'No tienes un plan activo en este momento. Consulta en recepción para asignar o renovar tu plan.'
        }
      />
    </>
  )
}
