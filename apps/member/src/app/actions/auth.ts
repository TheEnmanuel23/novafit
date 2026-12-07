'use server'

import { revalidatePath } from 'next/cache'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { getAppDate, toPeriodYYYYMMDD } from '@novafit/supabase/src/utils/date'
import { getMemberById } from '@novafit/supabase/src/queries/members'
import { getMemberPlanHistory } from '@novafit/supabase/src/queries/member-plans'
import { getMemberAttendances } from '@novafit/supabase/src/queries/checkin'
import type { MemberWithStatus } from '@novafit/types'

export type AuthenticatedMember = {
  id: string
  member_id: string
  username: string
  name: string
  phone: string | null
}

export type MemberDashboardData = {
  member: MemberWithStatus & {
    creator?: { name: string } | null
    updater?: { name: string } | null
  }
  planHistory: any[]
  attendances: any[]
  appDateISO: string
}

function getMemberAuthEmail(username: string): string {
  const clean = username.trim().toLowerCase().replace(/\s+/g, '')
  return `${clean}@member.novafit.local`
}

export async function fetchMemberDashboardData(memberId: string): Promise<MemberDashboardData | null> {
  const adminClient = createServiceClient()
  const member = await getMemberById(adminClient, memberId)
  if (!member) return null

  const [planHistory, attendances, appDate] = await Promise.all([
    getMemberPlanHistory(adminClient, member.member_id),
    getMemberAttendances(adminClient, member.member_id),
    getAppDate(),
  ])

  return {
    member: member as MemberDashboardData['member'],
    planHistory,
    attendances,
    appDateISO: appDate.toISOString(),
  }
}

export async function getAuthenticatedMemberDashboard(): Promise<MemberDashboardData | null> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user || !user.email?.endsWith('@member.novafit.local')) {
      return null
    }

    const usernameFromEmail = user.email.replace('@member.novafit.local', '').toUpperCase()
    const adminClient = createServiceClient()

    const { data: memberRow } = await adminClient
      .from('members')
      .select('member_id')
      .eq('username', usernameFromEmail)
      .eq('deleted', false)
      .maybeSingle()

    if (!memberRow) return null
    return await fetchMemberDashboardData(memberRow.member_id)
  } catch (err) {
    console.error('[MemberAuth:getAuthenticatedMemberDashboard] Error:', err)
    return null
  }
}

export async function registerMemberAccount(formData: FormData): Promise<{
  error?: string
  success?: boolean
  member?: AuthenticatedMember
}> {
  const rawUsername = (formData.get('username') as string) || ''
  const rawName = (formData.get('name') as string) || ''
  const password = (formData.get('password') as string) || ''
  const confirmPassword = (formData.get('confirmPassword') as string) || ''

  const cleanUsername = rawUsername.trim().toUpperCase()
  const cleanName = rawName.trim().replace(/\s+/g, ' ')

  if (!cleanUsername) {
    return { error: 'No se proporcionó un ID de usuario válido en el enlace de registro.' }
  }

  if (!cleanName) {
    return { error: 'Por favor ingresa tu nombre.' }
  }

  if (password.length < 6) {
    return { error: 'La contraseña debe tener al menos 6 caracteres.' }
  }

  if (password !== confirmPassword) {
    return { error: 'Las contraseñas no coinciden.' }
  }

  const adminClient = createServiceClient()

  // 1. Verify the member exists in the database
  const { data: member, error: memberError } = await adminClient
    .from('members')
    .select('id, member_id, username, name, phone, password_reset_allowed')
    .eq('username', cleanUsername)
    .eq('deleted', false)
    .maybeSingle()

  if (memberError) {
    console.error('[MemberAuth:registerMemberAccount] DB Error:', memberError)
    return { error: 'Error al verificar tu cuenta de miembro.' }
  }

  if (!member) {
    return { error: `No se encontró ningún miembro registrado con el ID ${cleanUsername}.` }
  }

  // 2. Create (or update if password_reset_allowed is enabled) the Supabase Auth account
  const email = getMemberAuthEmail(cleanUsername)
  const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      member_id: member.member_id,
      username: member.username,
      role: 'member',
    },
  })

  if (authError || !authData?.user) {
    const isAlreadyRegistered =
      authError?.message?.toLowerCase().includes('already') ||
      authError?.message?.toLowerCase().includes('registered')

    if (isAlreadyRegistered && member.password_reset_allowed) {
      const { data: usersList } = await adminClient.auth.admin.listUsers({ perPage: 1000 })
      const existingAuthUser = usersList?.users?.find(
        (u: any) => u.email?.toLowerCase() === email.toLowerCase()
      )
      if (!existingAuthUser) {
        return { error: 'No se pudo localizar la cuenta para restablecer la contraseña.' }
      }
      const { error: updatePassErr } = await adminClient.auth.admin.updateUserById(
        existingAuthUser.id,
        { password, email_confirm: true }
      )
      if (updatePassErr) {
        return { error: 'No se pudo actualizar la contraseña.' }
      }
    } else if (isAlreadyRegistered) {
      return {
        error: 'Esta cuenta ya fue activada anteriormente. Por favor inicia sesión con tu contraseña o usa "¿Olvidaste tu contraseña?".',
      }
    } else {
      console.error('[MemberAuth:registerMemberAccount] Auth Create Error:', authError)
      return { error: 'No se pudo activar la cuenta. Intenta nuevamente.' }
    }
  }

  // 3. Update member's name in the members table (and clear password_reset_allowed if it was set)
  const appDate = await getAppDate()
  const { data: updatedMember, error: updateError } = await adminClient
    .from('members')
    .update({
      name: cleanName,
      password_reset_allowed: false,
      updated_at: appDate.toISOString(),
    })
    .eq('member_id', member.member_id)
    .select('id, member_id, username, name, phone')
    .single()

  if (updateError) {
    console.error('[MemberAuth:registerMemberAccount] Update Member Error:', updateError)
  }

  return {
    success: true,
    member: (updatedMember || { ...member, name: cleanName }) as AuthenticatedMember,
  }
}

export async function signInMember(formData: FormData): Promise<{
  error?: string
  success?: boolean
  dashboard?: MemberDashboardData
}> {
  const rawUsername = (formData.get('username') as string) || ''
  const password = (formData.get('password') as string) || ''

  const cleanUsername = rawUsername.trim().toUpperCase()

  if (!cleanUsername || !password) {
    return { error: 'Por favor ingresa tu usuario y contraseña.' }
  }

  const adminClient = createServiceClient()

  // 1. Verify the member exists and is active in members table
  const { data: member, error: memberError } = await adminClient
    .from('members')
    .select('id, member_id, username, name, phone')
    .eq('username', cleanUsername)
    .eq('deleted', false)
    .maybeSingle()

  if (memberError) {
    console.error('[MemberAuth:signInMember] DB Error:', memberError)
    return { error: 'Error al verificar las credenciales.' }
  }

  if (!member) {
    return { error: 'Usuario o contraseña incorrectos.' }
  }

  // 2. Authenticate with Supabase Auth using the member's registered password
  const email = getMemberAuthEmail(cleanUsername)
  const supabase = await createClient()

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (authError || !authData?.user) {
    console.warn(`[MemberAuth:signInMember] Failed sign-in for ${cleanUsername}:`, authError?.message)
    return {
      error: 'Usuario o contraseña incorrectos. Si es tu primera vez, activa tu cuenta desde el enlace de registro.',
    }
  }

  // 3. Log client session
  try {
    await adminClient.from('user_sessions').insert({
      auth_user_id: authData.user.id,
      user_type: 'client',
      action: 'login',
    })
  } catch (err) {
    console.error('[MemberAuth:signInMember] Failed to log session:', err)
  }

  const dashboard = await fetchMemberDashboardData(member.member_id)
  if (!dashboard) {
    return { error: 'No se pudo cargar la información del miembro.' }
  }

  revalidatePath('/', 'layout')

  return {
    success: true,
    dashboard,
  }
}

export async function signOutMember(): Promise<void> {
  const supabase = await createClient()
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (user) {
      const adminClient = createServiceClient()
      await adminClient.from('user_sessions').insert({
        auth_user_id: user.id,
        user_type: 'client',
        action: 'logout',
      })
    }
  } catch (err) {
    console.error('[MemberAuth:signOutMember] Failed to log session:', err)
  }

  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
}

export async function updateMyMemberProfile(formData: FormData): Promise<{
  error?: string
  success?: boolean
  dashboard?: MemberDashboardData
}> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user || !user.email?.endsWith('@member.novafit.local')) {
      return { error: 'Sesión no válida. Por favor inicia sesión nuevamente.' }
    }

    const usernameFromEmail = user.email.replace('@member.novafit.local', '').toUpperCase()
    const rawName = (formData.get('name') as string) || ''
    const rawPhone = (formData.get('phone') as string) || ''
    const rawEmail = (formData.get('email') as string) || ''
    const rawAddress = (formData.get('address') as string) || ''
    const rawDob = (formData.get('date_of_birth') as string) || ''

    const cleanName = rawName.trim().replace(/\s+/g, ' ')
    const cleanPhone = rawPhone.trim() || null
    const cleanEmail = rawEmail.trim().toLowerCase() || null
    const cleanAddress = rawAddress.trim().replace(/\s+/g, ' ') || null
    const cleanDob = rawDob.trim() || null

    if (!cleanName) {
      return { error: 'El nombre es obligatorio.' }
    }

    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { error: 'Por favor ingresa un correo electrónico válido.' }
    }

    if (cleanDob && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDob)) {
      return { error: 'Formato de fecha de nacimiento inválido.' }
    }

    const adminClient = createServiceClient()
    const { data: memberRow, error: lookupError } = await adminClient
      .from('members')
      .select('member_id')
      .eq('username', usernameFromEmail)
      .eq('deleted', false)
      .maybeSingle()

    if (lookupError || !memberRow) {
      return { error: 'No se encontró tu perfil de miembro.' }
    }

    const appDate = await getAppDate()
    const { error: updateError } = await adminClient
      .from('members')
      .update({
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        address: cleanAddress,
        date_of_birth: cleanDob,
        updated_at: appDate.toISOString(),
      })
      .eq('member_id', memberRow.member_id)

    if (updateError) {
      console.error('[MemberAuth:updateMyMemberProfile] Update error:', updateError)
      return { error: 'No se pudieron guardar los cambios. Intenta nuevamente.' }
    }

    const dashboard = await fetchMemberDashboardData(memberRow.member_id)
    if (!dashboard) {
      return { error: 'Error al recargar la información actualizada.' }
    }

    revalidatePath('/', 'layout')

    return {
      success: true,
      dashboard,
    }
  } catch (err) {
    console.error('[MemberAuth:updateMyMemberProfile] Unexpected error:', err)
    return { error: 'Ocurrió un error inesperado al actualizar tu perfil.' }
  }
}

/**
 * Lets the signed-in member turn WhatsApp plan-expiry reminders on or off.
 * Purchase/renewal confirmations are not affected (they stop only with BAJA).
 */
export async function updateMyWhatsAppReminders(enabled: boolean): Promise<{ success?: true; error?: string }> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user || !user.email?.endsWith('@member.novafit.local')) {
      return { error: 'Sesión no válida. Por favor inicia sesión nuevamente.' }
    }

    const username = user.email.replace('@member.novafit.local', '').toUpperCase()
    const appDate = await getAppDate()
    const adminClient = createServiceClient()
    const { data, error } = await adminClient
      .from('members')
      .update({ whatsapp_reminders: enabled, updated_at: appDate.toISOString() })
      .eq('username', username)
      .eq('deleted', false)
      .select('member_id')
      .maybeSingle()

    if (error || !data) {
      console.error('[MemberAuth:updateMyWhatsAppReminders] Update error:', error)
      return { error: 'No se pudo guardar tu preferencia. Intenta nuevamente.' }
    }

    revalidatePath('/', 'layout')
    return { success: true }
  } catch (err) {
    console.error('[MemberAuth:updateMyWhatsAppReminders] Unexpected error:', err)
    return { error: 'Ocurrió un error inesperado. Intenta nuevamente.' }
  }
}

export async function checkPasswordResetEligibility(rawUsername: string): Promise<{
  error?: string
  mode?: 'admin_unlocked' | 'self_service'
  username?: string
  name?: string
}> {
  const cleanUsername = (rawUsername || '').trim().toUpperCase()
  if (!cleanUsername) {
    return { error: 'Por favor ingresa tu ID de usuario NovaFit.' }
  }

  const adminClient = createServiceClient()
  const { data: member, error } = await adminClient
    .from('members')
    .select('member_id, username, name, phone, date_of_birth, password_reset_allowed')
    .eq('username', cleanUsername)
    .eq('deleted', false)
    .maybeSingle()

  if (error) {
    console.error('[MemberAuth:checkPasswordResetEligibility] Error:', error)
    return { error: 'Error al verificar tu cuenta.' }
  }

  if (!member) {
    return { error: 'No se encontró ningún miembro activo con ese ID de usuario.' }
  }

  // Option 2: 1-Click Admin Unlock is active
  if (member.password_reset_allowed) {
    return {
      mode: 'admin_unlocked',
      username: member.username,
      name: member.name,
    }
  }

  // Option 1: Self-service via Phone + Date of Birth
  if (member.phone && member.date_of_birth) {
    return {
      mode: 'self_service',
      username: member.username,
      name: member.name,
    }
  }

  return {
    error:
      'Tu cuenta aún no tiene Teléfono y Fecha de Nacimiento configurados para recuperación automática. Pide en recepción que autoricen el cambio de tu contraseña con un clic.',
  }
}

export async function resetMemberPassword(formData: FormData): Promise<{
  error?: string
  success?: boolean
  dashboard?: MemberDashboardData
}> {
  const rawUsername = (formData.get('username') as string) || ''
  const rawPhone = (formData.get('phone') as string) || ''
  const rawDob = (formData.get('date_of_birth') as string) || ''
  const password = (formData.get('password') as string) || ''
  const confirmPassword = (formData.get('confirmPassword') as string) || ''

  const cleanUsername = rawUsername.trim().toUpperCase()

  if (!cleanUsername) {
    return { error: 'ID de usuario inválido.' }
  }

  if (password.length < 6) {
    return { error: 'La nueva contraseña debe tener al menos 6 caracteres.' }
  }

  if (password !== confirmPassword) {
    return { error: 'Las contraseñas no coinciden.' }
  }

  const adminClient = createServiceClient()
  const { data: member, error: memberError } = await adminClient
    .from('members')
    .select('member_id, username, name, phone, date_of_birth, password_reset_allowed')
    .eq('username', cleanUsername)
    .eq('deleted', false)
    .maybeSingle()

  if (memberError || !member) {
    return { error: 'No se encontró la cuenta del miembro.' }
  }

  const isAdminUnlocked = Boolean(member.password_reset_allowed)

  if (!isAdminUnlocked) {
    if (!member.phone || !member.date_of_birth) {
      return {
        error:
          'No tienes Teléfono y Fecha de Nacimiento registrados. Solicita autorización en recepción.',
      }
    }

    const normalizeDigits = (val: string) => val.replace(/\D/g, '')
    const expectedPhoneDigits = normalizeDigits(member.phone)
    const providedPhoneDigits = normalizeDigits(rawPhone)
    const expectedDob = toPeriodYYYYMMDD(member.date_of_birth)
    const providedDob = rawDob.trim()

    if (
      !providedPhoneDigits ||
      providedPhoneDigits !== expectedPhoneDigits ||
      providedDob !== expectedDob
    ) {
      return {
        error: 'El teléfono o la fecha de nacimiento no coinciden con nuestros registros.',
      }
    }
  }

  // Locate or create the Supabase Auth user for this member
  const email = getMemberAuthEmail(cleanUsername)
  const { data: usersList, error: listError } = await adminClient.auth.admin.listUsers({
    perPage: 1000,
  })

  if (listError) {
    console.error('[MemberAuth:resetMemberPassword] listUsers error:', listError)
    return { error: 'No se pudo actualizar la contraseña. Intenta nuevamente.' }
  }

  const existingAuthUser = usersList?.users?.find(
    (u: any) => u.email?.toLowerCase() === email.toLowerCase()
  )

  if (existingAuthUser) {
    const { error: updateAuthError } = await adminClient.auth.admin.updateUserById(
      existingAuthUser.id,
      {
        password,
        email_confirm: true,
      }
    )
    if (updateAuthError) {
      console.error('[MemberAuth:resetMemberPassword] updateUserById error:', updateAuthError)
      return { error: 'Error al guardar la nueva contraseña.' }
    }
  } else {
    const { error: createAuthError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        member_id: member.member_id,
        username: member.username,
        role: 'member',
      },
    })
    if (createAuthError) {
      console.error('[MemberAuth:resetMemberPassword] createUser error:', createAuthError)
      return { error: 'Error al activar la nueva contraseña.' }
    }
  }

  // Consume the 1-click admin unlock flag if it was used
  if (isAdminUnlocked) {
    const appDate = await getAppDate()
    await adminClient
      .from('members')
      .update({
        password_reset_allowed: false,
        updated_at: appDate.toISOString(),
      })
      .eq('member_id', member.member_id)
  }

  // Automatically sign the member in with their new password
  const supabase = await createClient()
  const { data: signInData } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (signInData?.user) {
    try {
      await adminClient.from('user_sessions').insert({
        auth_user_id: signInData.user.id,
        user_type: 'client',
        action: 'login',
      })
    } catch {
      // ignore session log error
    }
  }

  const dashboard = await fetchMemberDashboardData(member.member_id)
  if (!dashboard) {
    return { error: 'Contraseña actualizada, pero no se pudo cargar el perfil. Inicia sesión.' }
  }

  revalidatePath('/', 'layout')

  return {
    success: true,
    dashboard,
  }
}

export async function changeMyMemberPassword(formData: FormData): Promise<{
  error?: string
  success?: boolean
}> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user || !user.email?.endsWith('@member.novafit.local')) {
      return { error: 'Sesión no válida. Por favor inicia sesión nuevamente.' }
    }

    const currentPassword = (formData.get('currentPassword') as string) || ''
    const newPassword = (formData.get('newPassword') as string) || ''
    const confirmPassword = (formData.get('confirmPassword') as string) || ''

    if (!currentPassword) {
      return { error: 'Por favor ingresa tu contraseña actual.' }
    }

    if (newPassword.length < 6) {
      return { error: 'La nueva contraseña debe tener al menos 6 caracteres.' }
    }

    if (newPassword !== confirmPassword) {
      return { error: 'Las contraseñas nuevas no coinciden.' }
    }

    // Verify current password first
    const { error: verifyError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    })

    if (verifyError) {
      return { error: 'Tu contraseña actual es incorrecta.' }
    }

    // Update to the new password
    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    })

    if (updateError) {
      console.error('[MemberAuth:changeMyMemberPassword] Update error:', updateError)
      return { error: 'No se pudo actualizar la contraseña. Intenta nuevamente.' }
    }

    return { success: true }
  } catch (err) {
    console.error('[MemberAuth:changeMyMemberPassword] Unexpected error:', err)
    return { error: 'Ocurrió un error inesperado al cambiar la contraseña.' }
  }
}
