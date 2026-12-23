'use server'

import { redirect } from 'next/navigation'
import { createServerClient } from '@novafit/supabase/src/server'

/**
 * Approve or deny an OAuth authorization request (e.g. Claude connecting to the NovaFit MCP server).
 * A Server Action, so Next.js applies its Origin/CSRF checks; Supabase ties the request to the
 * signed-in user's session.
 */
export async function decideAuthorizationAction(formData: FormData) {
  const authorizationId = formData.get('authorization_id')
  const decision = formData.get('decision')
  if (typeof authorizationId !== 'string' || !authorizationId) redirect('/oauth/consent?error=missing')

  const supabase = await createServerClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect('/login')

  const result =
    decision === 'approve'
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })

  if (result.error || !result.data?.redirect_url) {
    console.error('[OAuthConsent] decision failed:', result.error?.message)
    redirect(`/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}&error=failed`)
  }
  console.info(`[OAuthConsent] ${decision === 'approve' ? 'approved' : 'denied'} by ${userData.user.id}`)
  redirect(result.data.redirect_url)
}
