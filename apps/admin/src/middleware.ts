import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { safeNextPath } from '@/lib/safe-next'

// Public routes that don't require authentication
// /api/cron and /api/whatsapp authenticate with their own secrets (CRON_SECRET, Meta signature)
const PUBLIC_ROUTES = ['/login', '/signup', '/checkin', '/forgot-password', '/auth/callback', '/api/cron', '/api/whatsapp']

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // IMPORTANT: do not add any logic between createServerClient and supabase.auth.getUser()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const pathname = request.nextUrl.pathname

  // Allow public routes
  const isPublic = PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route + '/')
  )

  console.log(`Middleware: ${pathname} - isPublic: ${isPublic} - user: ${!!user}`)

  if (!user && !isPublic) {
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/login'
    // Come back to the OAuth consent screen after signing in (connecting Claude to the MCP server).
    const next = safeNextPath(request.nextUrl.pathname + request.nextUrl.search)
    loginUrl.search = ''
    if (next) loginUrl.searchParams.set('next', next)
    console.log(`Middleware redirecting to loginUrl: ${loginUrl.toString()}`)
    return NextResponse.redirect(loginUrl)
  }

  // If signed in, verify the staff account is still active (immediately kicks out deactivated staff on any device)
  if (user && pathname !== '/login' && pathname !== '/signup' && !pathname.startsWith('/auth/')) {
    const { data: staffRow } = await supabase
      .from('staff')
      .select('is_active, deleted')
      .eq('auth_user_id', user.id)
      .maybeSingle()

    if (!staffRow || staffRow.deleted || staffRow.is_active === false) {
      await supabase.auth.signOut()
      const loginUrl = request.nextUrl.clone()
      loginUrl.pathname = '/login'
      loginUrl.searchParams.set('deactivated', '1')
      const redirectResponse = NextResponse.redirect(loginUrl)
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        redirectResponse.cookies.set(cookie.name, cookie.value, cookie)
      })
      return redirectResponse
    }
  }

  // If logged in and hitting /login or /signup, redirect to dashboard
  if (user && (pathname === '/login' || pathname === '/signup')) {
    const dashboardUrl = request.nextUrl.clone()
    dashboardUrl.pathname = '/dashboard'
    return NextResponse.redirect(dashboardUrl)
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
