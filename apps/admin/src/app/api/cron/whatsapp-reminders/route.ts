import { NextResponse, type NextRequest } from 'next/server'
import { sendExpiryReminders } from '@/lib/whatsapp/plan-notifications'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Daily WhatsApp expiry reminders. Called by Vercel Cron (see vercel.json),
 * which sends `Authorization: Bearer $CRON_SECRET`.
 * Add `?dryRun=1` to preview the recipients without sending.
 */
export async function GET(request: NextRequest) {
  const secret = process.env['CRON_SECRET']
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    // ?dryRun=1 lists who would be reminded without sending anything
    const dryRun = ['1', 'true'].includes(request.nextUrl.searchParams.get('dryRun') ?? '')
    const summary = await sendExpiryReminders({ dryRun })
    return NextResponse.json(summary)
  } catch (error: unknown) {
    console.error('[Cron:whatsapp-reminders] Failed:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Error' }, { status: 500 })
  }
}
