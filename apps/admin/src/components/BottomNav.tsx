import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { getCurrentStaff, hasRole, isGlobalAdmin } from '@novafit/supabase'

export async function BottomNav({ currentPath }: { currentPath: string }) {
  const supabase = await createClient()
  const staff = await getCurrentStaff(supabase)

  if (!staff) return null

  const isGlobal = await isGlobalAdmin(staff)
  const canManageMembers = (await hasRole(staff, 'manage_members')) || isGlobal
  const canManageStaff = (await hasRole(staff, 'manage_staff')) || isGlobal
  const canManageSettings = (await hasRole(staff, 'manage_settings')) || isGlobal
  const canAccessInventory =
    isGlobal ||
    (await hasRole(staff, 'view_products')) ||
    (await hasRole(staff, 'create_products')) ||
    (await hasRole(staff, 'edit_products')) ||
    (await hasRole(staff, 'delete_products'))
  const canAccessSales =
    isGlobal ||
    (await hasRole(staff, 'view_sales')) ||
    (await hasRole(staff, 'create_sales')) ||
    (await hasRole(staff, 'delete_sales'))
  const canViewBalance = isGlobal || (await hasRole(staff, 'view_balance'))
  const canManageCash =
    isGlobal ||
    (await hasRole(staff, 'manage_cash_register')) ||
    (await hasRole(staff, 'edit_cash_register')) ||
    (await hasRole(staff, 'reopen_cash_register'))
  const canAccessBalance = canViewBalance || canManageCash
  const isKioskOnly =
    !isGlobal &&
    !canManageMembers &&
    !canManageStaff &&
    !canManageSettings &&
    !canAccessInventory &&
    !canAccessSales &&
    !canAccessBalance

  // Kiosk-only users get a stripped-down nav with just the checkin link
  if (isKioskOnly) {
    return (
      <nav className="bottom-nav">
        <Link href="/checkin" className={`bottom-nav-item ${currentPath.startsWith('/checkin') ? 'active' : ''}`}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect width="5" height="5" x="7" y="7"/><rect width="5" height="5" x="12" y="12"/></svg>
          Kiosco
        </Link>
      </nav>
    )
  }

  return (
    <nav className="bottom-nav">
      <Link href="/dashboard" className={`bottom-nav-item ${currentPath.startsWith('/dashboard') ? 'active' : ''}`}>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>
        Panel
      </Link>
      
      {canManageMembers && (
        <>
          <Link href="/members" className={`bottom-nav-item ${currentPath.startsWith('/members') ? 'active' : ''}`}>
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            Miembros
          </Link>
          <Link href="/attendances" className={`bottom-nav-item ${currentPath.startsWith('/attendances') ? 'active' : ''}`}>
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
            Asistencias
          </Link>
        </>
      )}

      {canAccessSales && (
        <Link href="/sales" className={`bottom-nav-item ${currentPath.startsWith('/sales') ? 'active' : ''}`}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>
          Ventas
        </Link>
      )}

      {canAccessBalance && (
        <Link href="/balance" className={`bottom-nav-item ${currentPath.startsWith('/balance') ? 'active' : ''}`}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>
          {canViewBalance ? 'Balance' : 'Mi Caja'}
        </Link>
      )}

      {canAccessInventory && (
        <Link href="/inventory" className={`bottom-nav-item ${currentPath.startsWith('/inventory') ? 'active' : ''}`}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16.5 9.4 7.55 4.24"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" x2="12" y1="22" y2="12"/></svg>
          Inventario
        </Link>
      )}

      {canManageStaff && (
        <Link href="/staff" className={`bottom-nav-item ${currentPath.startsWith('/staff') ? 'active' : ''}`}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          Staff
        </Link>
      )}
    </nav>
  )
}
