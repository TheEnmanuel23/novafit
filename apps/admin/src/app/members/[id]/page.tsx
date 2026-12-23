import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, hasRole, getActivePromotions } from '@novafit/supabase'
import { getMemberById, findLikelySameMembers } from '@novafit/supabase/src/queries/members'
import { getActivePlans } from '@novafit/supabase/src/queries/plans'
import { getMemberPlanHistory } from '@novafit/supabase/src/queries/member-plans'
import { getMemberAttendances } from '@novafit/supabase/src/queries/checkin'
import { EditMemberModal } from '@/components/EditMemberModal'
import { DeactivateMemberButton } from '@/components/DeactivateMemberButton'
import { AssignPlanModal } from '@/components/AssignPlanModal'
import { getPaymentMethods } from '@novafit/supabase/src/queries/sales'
import { canRegisterSales } from '@/lib/plan-sale'
import { ActivatePlanButton } from '@/components/ActivatePlanButton'
import { isPlanExpired } from '@novafit/supabase/src/utils/member'
import { getAppDate } from '@novafit/supabase/src/utils/date'
import { EditPlanModal } from '@/components/EditPlanModal'
import { ShareMemberAppModal } from '@/components/ShareMemberAppModal'
import { AuthorizePasswordResetButton } from '@/components/AuthorizePasswordResetButton'
import { SendWhatsAppStatusButton } from '@/components/SendWhatsAppStatusButton'
import { MemberProfileCards } from '@novafit/ui'

export default async function MemberDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()

  // RBAC Check
  const currentUser = await getCurrentStaff(supabase)
  if (!currentUser || !(await hasRole(currentUser, 'manage_members'))) {
    redirect('/dashboard')
  }

  // Use the ID from the URL to fetch the member
  // If the link uses member.id instead of member.member_id, we fetch accordingly.
  // We'll try fetching by member_id, but if it doesn't match, we fallback to id.
  let member = await getMemberById(supabase, id)
  if (!member) {
    // fallback to querying by PK if the URL actually contained the primary key
    const { data } = await supabase
      .from('members')
      .select('member_id')
      .eq('id', id)
      .maybeSingle()
    if (data) {
      member = await getMemberById(supabase, data.member_id)
    }
  }

  if (!member) {
    notFound()
  }

  const plans = await getActivePlans(supabase)
  const [paymentMethods, canRegisterSale, promotions] = await Promise.all([
    getPaymentMethods(supabase),
    canRegisterSales(currentUser),
    getActivePromotions(supabase),
  ])
  const planHistory = await getMemberPlanHistory(supabase, member.member_id)
  const attendances = await getMemberAttendances(supabase, member.member_id)
  const possibleDuplicates = await findLikelySameMembers(supabase, {
    name: member.name,
    phone: member.phone,
    excludeMemberId: member.member_id,
  })
  const appDate = await getAppDate()
  const scheduledPlans = member.scheduled_plans ?? []
  const latestPlanExpiration =
    scheduledPlans.length > 0
      ? scheduledPlans[scheduledPlans.length - 1]?.expiration_date
      : member.active_plan?.expiration_date

  return (
    <div className="app-container">
      <header className="page-header items-center gap-4 border-b border-border pb-4">
        <Link href="/members" className="w-10 h-10 flex items-center justify-center rounded-full bg-surface hover:bg-surface-hover transition-colors">
          <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </Link>
        <div className="flex-1">
          <h1 className="text-xl font-bold">{member.name}</h1>
          <p className="text-muted-foreground text-xs">{member.username}</p>
        </div>
        <div className="flex items-center gap-2 ml-auto">
          <AuthorizePasswordResetButton
            memberId={member.member_id}
            isAllowed={Boolean(member.password_reset_allowed)}
          />
          <SendWhatsAppStatusButton
            memberId={member.member_id}
            optedIn={Boolean(member.whatsapp_opt_in)}
            hasPhone={Boolean(member.phone)}
          />
          <ShareMemberAppModal member={member} />
          <EditMemberModal member={member} />
          <DeactivateMemberButton memberId={member.member_id} />
        </div>
      </header>

      <main className="page-content mt-6 flex flex-col gap-6">
        {possibleDuplicates.length > 0 && (
          <section className="rounded-xl bg-warning/10 border border-warning/30 p-4 flex flex-col gap-2 text-sm">
            <h2 className="font-semibold text-warning">Posible cuenta duplicada</h2>
            <p className="text-xs text-muted-foreground">
              Estas cuentas tienen el mismo nombre o teléfono. Si son la misma persona, usa solo una para sus planes y visitas.
            </p>
            <ul className="flex flex-col gap-1.5">
              {possibleDuplicates.slice(0, 10).map((d) => (
                <li key={d.member_id}>
                  <Link href={`/members/${d.member_id}`} className="font-medium hover:text-accent transition-colors">
                    {d.name} <span className="text-xs text-muted-foreground">{d.username}{d.phone ? ` • ${d.phone}` : ''}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {possibleDuplicates.length > 10 && (
              <p className="text-xs text-muted-foreground">y {possibleDuplicates.length - 10} más.</p>
            )}
          </section>
        )}
        <MemberProfileCards
          member={member}
          planHistory={planHistory}
          attendances={attendances}
          appDate={appDate}
          activePlanHeaderActions={
            member.active_plan ? (
              <>
                <EditPlanModal memberPlan={member.active_plan} memberId={member.member_id} />
                <AssignPlanModal
                  memberId={member.member_id}
                  plans={plans}
                  paymentMethods={paymentMethods}
                  canRegisterSale={canRegisterSale}
                  promotions={promotions}
                  currentRollover={member.active_plan.visits_remaining}
                  currentPlanExpiration={latestPlanExpiration}
                />
              </>
            ) : undefined
          }
          emptyPlanDescription={
            scheduledPlans.length > 0
              ? 'Este miembro tiene un plan programado para iniciar próximamente. Puedes activarlo ahora o asignar otro plan.'
              : 'Este miembro no tiene un plan activo. Asigna uno nuevo para continuar.'
          }
          emptyPlanActions={
            <AssignPlanModal
              memberId={member.member_id}
              plans={plans}
              paymentMethods={paymentMethods}
              canRegisterSale={canRegisterSale}
              promotions={promotions}
              currentRollover={0}
              currentPlanExpiration={latestPlanExpiration}
            />
          }
          renderScheduledPlanActions={(sp) => (
            <>
              <ActivatePlanButton
                planId={sp.id}
                memberId={member.member_id}
                hasActivePlan={Boolean(member.active_plan)}
              />
              <EditPlanModal memberPlan={sp} memberId={member.member_id} />
            </>
          )}
          renderHistoryPlanActions={(mp) =>
            !isPlanExpired(mp, appDate) ? (
              <EditPlanModal memberPlan={mp} memberId={member.member_id} />
            ) : null
          }
        />
      </main>
    </div>
  )
}
