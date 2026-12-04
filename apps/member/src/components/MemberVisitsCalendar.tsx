'use client'

import { useMemo, useState } from 'react'
import {
  APP_TIMEZONE,
  calcExpirationDate,
  formatTimeOnly,
  toPeriodYYYYMMDD,
  toTimezoneYYYYMMDD,
} from '@novafit/supabase/src/utils/date'
import type { MemberWithStatus } from '@novafit/types'
import { CalendarIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon } from './Icons'

export interface MemberAttendanceItem {
  id: string
  scanned_at: string
  balance_before: number
  balance_after: number
  checkin_type?: string | null
  member_plan?: {
    id?: string
    plan_id?: string
    plan?: {
      id?: string
      description?: string
    } | null
  } | null
}

interface GroupedVisitDay {
  ymd: string
  times: string[]
  planName: string
  totalEntries: number
}

const WEEKDAY_LABELS = [
  { short: 'Lun', full: 'Lunes' },
  { short: 'Mar', full: 'Martes' },
  { short: 'Mié', full: 'Miércoles' },
  { short: 'Jue', full: 'Jueves' },
  { short: 'Vie', full: 'Viernes' },
  { short: 'Sáb', full: 'Sábado' },
  { short: 'Dom', full: 'Domingo' },
] as const

const MONTHS_SHORT_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const

const MONTHS_LONG_ES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const

const WEEKDAYS_UTC_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const

function parseYmdParts(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split('-').map(Number)
  return {
    year: y || 2026,
    month: m || 1,
    day: d || 1,
  }
}

function ymdToUtcDate(ymd: string): Date {
  const { year, month, day } = parseYmdParts(ymd)
  return new Date(Date.UTC(year, month - 1, day))
}

function formatYmdShort(ymd: string): string {
  if (!ymd) return 'N/A'
  const { year, month, day } = parseYmdParts(ymd)
  const monthLabel = MONTHS_SHORT_ES[month - 1] ?? ''
  return `${day} ${monthLabel} ${year}`
}

function formatYmdBadge(ymd: string): string {
  if (!ymd) return ''
  const { month, day } = parseYmdParts(ymd)
  const monthLabel = (MONTHS_SHORT_ES[month - 1] ?? '').toUpperCase()
  return `${String(day).padStart(2, '0')} ${monthLabel}`
}

function capitalizeFirst(text: string): string {
  if (!text) return text
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function formatYmdLong(ymd: string): string {
  if (!ymd) return ''
  const { year, month, day } = parseYmdParts(ymd)
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  const weekday = WEEKDAYS_UTC_ES[utcDay] ?? ''
  const monthName = MONTHS_LONG_ES[month - 1] ?? ''
  return `${weekday}, ${day} de ${monthName} de ${year}`
}

function diffCalendarDays(targetYmd: string, baseYmd: string): number {
  if (!targetYmd || !baseYmd) return 0
  const targetMs = ymdToUtcDate(targetYmd).getTime()
  const baseMs = ymdToUtcDate(baseYmd).getTime()
  return Math.round((targetMs - baseMs) / 86_400_000)
}

function getRelativeDayBadge(diffDays: number, kind: 'cutoff' | 'expiration'): string {
  if (diffDays === 0) {
    return kind === 'expiration' ? 'Vence hoy' : 'Es hoy'
  }
  if (diffDays === 1) {
    return kind === 'expiration' ? 'Vence mañana' : 'Mañana'
  }
  if (diffDays > 1) {
    return kind === 'expiration' ? `Quedan ${diffDays} días` : `En ${diffDays} días`
  }
  if (diffDays === -1) {
    return kind === 'expiration' ? 'Venció ayer' : 'Fue ayer'
  }
  return kind === 'expiration' ? 'Plazo cumplido' : 'Corte cumplido'
}

function buildMonthCells(year: number, month: number): Array<{ day: number; ymd: string } | null> {
  const firstDayUtc = new Date(Date.UTC(year, month - 1, 1))
  // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const leadingEmptyCount = (firstDayUtc.getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()

  const cells: Array<{ day: number; ymd: string } | null> = []
  for (let i = 0; i < leadingEmptyCount; i++) {
    cells.push(null)
  }

  const mm = String(month).padStart(2, '0')
  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, '0')
    cells.push({ day, ymd: `${year}-${mm}-${dd}` })
  }

  while (cells.length % 7 !== 0) {
    cells.push(null)
  }

  return cells
}

export function MemberVisitsCalendar({
  member,
  attendances,
  todayYmd,
  emptyStateDescription,
}: {
  member: MemberWithStatus
  attendances: MemberAttendanceItem[]
  todayYmd: string
  emptyStateDescription?: string
}) {
  const initialParts = parseYmdParts(todayYmd)
  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>({
    year: initialParts.year,
    month: initialParts.month,
  })
  const [selectedYmd, setSelectedYmd] = useState<string>(todayYmd)
  const [listFilter, setListFilter] = useState<'all' | 'month'>('all')
  const [visibleLimit, setVisibleLimit] = useState<number>(12)

  const activePlan = member.active_plan

  // Compute plan start, cut-off (Fecha de corte), and expiration (Vencimiento) in UTC period YYYY-MM-DD
  const planDates = useMemo(() => {
    if (!activePlan) {
      return {
        startsAtYmd: '',
        cutoffYmd: '',
        expirationYmd: '',
      }
    }

    const startsAtYmd = toPeriodYYYYMMDD(activePlan.starts_at)
    const expirationYmd = toPeriodYYYYMMDD(activePlan.expiration_date)
    const baseDays =
      activePlan.plan?.key === 'day'
        ? activePlan.visits_purchased || activePlan.plan?.visits_included || 1
        : activePlan.plan?.visits_included

    const cutoffDate =
      activePlan.starts_at && baseDays
        ? calcExpirationDate(activePlan.starts_at, baseDays)
        : activePlan.expiration_date
    const cutoffYmd = toPeriodYYYYMMDD(cutoffDate)

    return {
      startsAtYmd,
      cutoffYmd,
      expirationYmd,
    }
  }, [activePlan])

  // Group attendances by Nicaragua calendar day (America/Managua)
  const { visitsByDay, groupedDays } = useMemo(() => {
    const map = new Map<string, GroupedVisitDay>()

    // Sort ascending first so times inside each day read chronologically
    const chronological = [...attendances].sort((a, b) =>
      a.scanned_at.localeCompare(b.scanned_at)
    )

    for (const att of chronological) {
      if (!att.scanned_at) continue
      const ymd = toTimezoneYYYYMMDD(att.scanned_at, APP_TIMEZONE)
      const timeLabel = formatTimeOnly(att.scanned_at)
      const planDesc = att.member_plan?.plan?.description || activePlan?.plan?.description || 'Visita al gimnasio'

      const existing = map.get(ymd)
      if (existing) {
        existing.times.push(timeLabel)
        existing.totalEntries += 1
      } else {
        map.set(ymd, {
          ymd,
          times: [timeLabel],
          planName: planDesc,
          totalEntries: 1,
        })
      }
    }

    const daysDesc = Array.from(map.values()).sort((a, b) => b.ymd.localeCompare(a.ymd))
    return { visitsByDay: map, groupedDays: daysDesc }
  }, [attendances, activePlan?.plan?.description])

  const viewYearMonthPrefix = `${viewMonth.year}-${String(viewMonth.month).padStart(2, '0')}`
  const monthCells = useMemo(
    () => buildMonthCells(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month]
  )

  const monthHeaderLabel = useMemo(() => {
    const monthName = MONTHS_LONG_ES[viewMonth.month - 1] ?? ''
    return `${capitalizeFirst(monthName)} ${viewMonth.year}`
  }, [viewMonth.year, viewMonth.month])

  const monthNameOnly = useMemo(() => {
    const monthName = MONTHS_LONG_ES[viewMonth.month - 1] ?? ''
    return capitalizeFirst(monthName)
  }, [viewMonth.month])

  const monthGroupedDays = useMemo(
    () => groupedDays.filter((d) => d.ymd.startsWith(viewYearMonthPrefix)),
    [groupedDays, viewYearMonthPrefix]
  )

  const isViewingTodayMonth =
    viewMonth.year === initialParts.year && viewMonth.month === initialParts.month

  const jumpToYmd = (ymd: string) => {
    if (!ymd) return
    const parts = parseYmdParts(ymd)
    setViewMonth({ year: parts.year, month: parts.month })
    setSelectedYmd(ymd)
  }

  const handlePrevMonth = () => {
    setViewMonth((prev) =>
      prev.month === 1 ? { year: prev.year - 1, month: 12 } : { year: prev.year, month: prev.month - 1 }
    )
  }

  const handleNextMonth = () => {
    setViewMonth((prev) =>
      prev.month === 12 ? { year: prev.year + 1, month: 1 } : { year: prev.year, month: prev.month + 1 }
    )
  }

  const visitsPurchased = activePlan?.visits_purchased ?? 0
  const visitsUsed = activePlan?.visits_used ?? 0
  const visitsRemaining = Math.max(0, activePlan?.visits_remaining ?? visitsPurchased - visitsUsed)
  const remainingRatio =
    visitsPurchased > 0 ? Math.min(100, Math.max(0, Math.round((visitsRemaining / visitsPurchased) * 100))) : 0

  const cutoffDiff = planDates.cutoffYmd ? diffCalendarDays(planDates.cutoffYmd, todayYmd) : null
  const expirationDiff = planDates.expirationYmd
    ? diffCalendarDays(planDates.expirationYmd, todayYmd)
    : null

  const selectedVisit = selectedYmd ? visitsByDay.get(selectedYmd) : undefined
  const isSelectedToday = selectedYmd === todayYmd
  const isSelectedStart = Boolean(planDates.startsAtYmd && selectedYmd === planDates.startsAtYmd)
  const isSelectedCutoff = Boolean(planDates.cutoffYmd && selectedYmd === planDates.cutoffYmd)
  const isSelectedExpiration = Boolean(
    planDates.expirationYmd && selectedYmd === planDates.expirationYmd
  )
  const isSelectedInPlanWindow = Boolean(
    planDates.startsAtYmd &&
      planDates.expirationYmd &&
      selectedYmd >= planDates.startsAtYmd &&
      selectedYmd <= planDates.expirationYmd
  )

  const displayedVisitDays = listFilter === 'month' ? monthGroupedDays : groupedDays
  const paginatedVisitDays = displayedVisitDays.slice(0, visibleLimit)

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Plan Summary: Pending Visits, Cut-off Date & Expiration Date */}
      {activePlan ? (
        <section className="glass rounded-[18px] overflow-visible" aria-label="Pase de miembro">
          {/* Ticket stub: member + plan + status stamp */}
          <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="label-mono truncate">Pase de miembro · {member.username}</p>
              <p className="text-[28px] display text-ink leading-none mt-2 truncate">{member.name}</p>
              <h2 className="text-sm font-medium text-muted-foreground mt-1.5 [text-wrap:balance]">
                {activePlan.plan?.description || 'Plan de Entrenamiento'}
              </h2>
            </div>

            <span
              className={`stamp shrink-0 mt-1 ${visitsRemaining <= 3 ? 'text-warning' : 'text-success'}`}
            >
              {visitsRemaining === 0 ? 'Último día' : visitsRemaining <= 3 ? 'Pocos días' : 'Activo'}
            </span>
          </div>

          <div className="ticket-perf" aria-hidden="true" />

          {/* Counters: remaining / used / purchased */}
          <div className="px-5 pt-4 pb-3 grid grid-cols-3 gap-2">
            <div>
              <p className="label-mono">Restantes</p>
              <p className="text-[40px] display leading-none text-accent tabular-nums mt-1">
                {visitsRemaining}
              </p>
              <p className="sr-only">{visitsRemaining === 1 ? 'día disponible' : 'días disponibles'}</p>
            </div>
            <div>
              <p className="label-mono">Usadas</p>
              <p className="text-[40px] display leading-none text-ink tabular-nums mt-1">
                {String(visitsUsed).padStart(2, '0')}
              </p>
            </div>
            <div>
              <p className="label-mono">Total</p>
              <p className="text-[40px] display leading-none text-ink/40 tabular-nums mt-1">
                {String(visitsPurchased).padStart(2, '0')}
              </p>
            </div>
          </div>

          <div className="px-5 pb-4">
            <div
              className="grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${Math.max(1, Math.min(visitsPurchased, 31))}, minmax(0, 1fr))` }}
              role="progressbar"
              aria-label="Días disponibles del plan"
              aria-valuenow={visitsRemaining}
              aria-valuemin={0}
              aria-valuemax={Math.max(1, visitsPurchased)}
            >
              {visitsPurchased > 0 && visitsPurchased <= 31 ? (
                Array.from({ length: visitsPurchased }, (_, i) => (
                  <span
                    key={i}
                    aria-hidden="true"
                    className={`h-2 rounded-[2px] ${i < visitsUsed ? 'bg-ink' : 'bg-ink/10'}`}
                  />
                ))
              ) : (
                <span aria-hidden="true" className="progress-bar">
                  <span className="progress-fill block bg-ink" style={{ width: `${100 - remainingRatio}%` }} />
                </span>
              )}
            </div>
          </div>

          {/* Key dates (tap to jump on calendar) */}
          <div className="border-t-2 border-dashed border-border grid grid-cols-3 divide-x-2 divide-dashed divide-border">
            {[
              planDates.startsAtYmd && {
                ymd: planDates.startsAtYmd,
                label: 'Inicio',
                tone: 'text-muted',
                note: null as string | null,
              },
              planDates.cutoffYmd && {
                ymd: planDates.cutoffYmd,
                label: 'Corte',
                tone: 'text-warning',
                note: cutoffDiff !== null ? getRelativeDayBadge(cutoffDiff, 'cutoff') : null,
              },
              planDates.expirationYmd && {
                ymd: planDates.expirationYmd,
                label: 'Vence',
                tone: 'text-accent',
                note: expirationDiff !== null ? getRelativeDayBadge(expirationDiff, 'expiration') : null,
              },
            ]
              .filter((d): d is { ymd: string; label: string; tone: string; note: string | null } => Boolean(d))
              .map((d) => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => jumpToYmd(d.ymd)}
                  className="px-3 py-3 min-h-16 text-left hover:bg-background/60 transition-colors first:rounded-bl-[18px] last:rounded-br-[18px]"
                >
                  <span className={`label-mono block ${d.tone}`}>{d.label}</span>
                  <span className="block text-sm font-extrabold text-ink tabular-nums mt-1 uppercase">
                    {formatYmdShort(d.ymd)}
                  </span>
                  {d.note && <span className="block text-[11px] text-muted-foreground mt-0.5">{d.note}</span>}
                </button>
              ))}
          </div>
        </section>
      ) : (
        <section className="glass p-6 rounded-2xl flex flex-col items-center justify-center gap-2.5 text-center">
          <div className="w-11 h-11 rounded-2xl bg-ink/5 border border-ink/10 flex items-center justify-center text-muted-foreground">
            <CalendarIcon size={20} />
          </div>
          <h2 className="text-lg font-bold text-ink [text-wrap:balance]">Sin Plan Activo Hoy</h2>
          <p className="text-sm text-muted-foreground max-w-sm [text-wrap:pretty]">
            {emptyStateDescription ||
              'No tienes un plan activo en este momento. Consulta en recepción para asignar o renovar tu plan.'}
          </p>
        </section>
      )}

      {/* 2. Interactive Visit Calendar — "stamp card" */}
      <section className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-2 flex-wrap border-b-2 border-ink pb-2">
          <div>
            <h2 className="text-[22px] display text-ink leading-none">Calendario de visitas</h2>
            <p className="label-mono mt-1.5 tabular-nums">
              {monthGroupedDays.length}{' '}
              {monthGroupedDays.length === 1 ? 'día asistido' : 'días asistidos'} en {monthNameOnly}
            </p>
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            {!isViewingTodayMonth && (
              <button
                type="button"
                onClick={() => jumpToYmd(todayYmd)}
                className="min-h-10 px-3 rounded-[10px] border-[1.5px] border-accent text-accent font-mono text-xs font-bold uppercase tracking-wider hover:bg-accent-subtle transition-colors"
              >
                Hoy
              </button>
            )}
            <div className="flex items-center gap-1 bg-surface p-1 rounded-[10px] border border-border">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Mes anterior"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-muted-foreground hover:text-ink hover:bg-ink/10 transition-colors"
              >
                <ChevronLeftIcon size={16} />
              </button>
              <span className="px-2 font-mono text-xs font-bold uppercase text-ink min-w-[7.5rem] text-center tabular-nums">
                {monthHeaderLabel}
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Mes siguiente"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-muted-foreground hover:text-ink hover:bg-ink/10 transition-colors"
              >
                <ChevronRightIcon size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 gap-1.5 text-center" aria-hidden="true">
          {WEEKDAY_LABELS.map((wd) => (
            <div
              key={wd.short}
              className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground py-1 font-mono"
            >
              {wd.short}
            </div>
          ))}
        </div>

        {/* Month Day Cells */}
        <div className="grid grid-cols-7 gap-1.5">
          {monthCells.map((cell, idx) => {
            if (!cell) {
              return <div key={`empty-${idx}`} className="aspect-square" aria-hidden="true" />
            }

            const { day, ymd } = cell
            const visitInfo = visitsByDay.get(ymd)
            const isVisited = Boolean(visitInfo)
            const isToday = ymd === todayYmd
            const isSelected = ymd === selectedYmd
            const isCutoff = Boolean(planDates.cutoffYmd && ymd === planDates.cutoffYmd)
            const isExpiration = Boolean(planDates.expirationYmd && ymd === planDates.expirationYmd)
            const isInRegularWindow = Boolean(
              planDates.startsAtYmd &&
                planDates.cutoffYmd &&
                ymd >= planDates.startsAtYmd &&
                ymd <= planDates.cutoffYmd
            )
            const isInGraceWindow = Boolean(
              planDates.cutoffYmd &&
                planDates.expirationYmd &&
                ymd > planDates.cutoffYmd &&
                ymd <= planDates.expirationYmd
            )

            // Build accessible label in Spanish describing all markers on this day
            const ariaParts = [formatYmdLong(ymd)]
            if (isToday) ariaParts.push('Hoy')
            if (isVisited) ariaParts.push('Asististe')
            if (isCutoff) ariaParts.push('Fecha de corte')
            if (isExpiration) ariaParts.push('Fecha de vencimiento')

            // Out-of-plan days sit on bare paper; plan days (start → expiration) are filled gray; visits are navy stamps
            let cellStyle = 'rounded-lg bg-transparent border-transparent text-muted hover:bg-surface/70'
            if (isInRegularWindow) {
              cellStyle = 'rounded-lg bg-[#D9D9D9] border-[#BDBDBD] text-ink hover:bg-[#CECECE]'
            }
            if (isInGraceWindow) {
              cellStyle = 'rounded-lg bg-[#E8E8E8] border-dashed border-[#ADADAD] text-ink hover:bg-[#DEDEDE]'
            }
            if (isCutoff && !isVisited) {
              cellStyle = 'rounded-lg bg-[#D9D9D9] border-2 border-dashed border-warning text-ink'
            }
            if (isExpiration && !isVisited) {
              cellStyle = 'rounded-lg bg-[#E8E8E8] border-2 border-dashed border-accent text-accent'
            }
            if (isVisited) {
              cellStyle = 'rounded-full bg-ink border-ink text-background hover:bg-[#13296A]'
            }

            const ringClasses = [
              isToday ? 'ring-2 ring-accent ring-offset-2 ring-offset-background' : '',
              isSelected && !isToday ? 'ring-2 ring-ink/40 ring-offset-1 ring-offset-background' : '',
            ]
              .filter(Boolean)
              .join(' ')

            return (
              <button
                key={ymd}
                type="button"
                onClick={() => setSelectedYmd(ymd)}
                aria-label={ariaParts.join(', ')}
                aria-pressed={isSelected}
                className={`relative aspect-square min-h-10 border flex flex-col items-center justify-center transition-all select-none tabular-nums font-mono ${cellStyle} ${ringClasses}`}
              >
                <span className={`text-xs sm:text-sm leading-none ${isVisited || isToday || isCutoff || isExpiration ? 'font-bold' : 'font-medium'}`}>
                  {day}
                </span>

                {/* Bottom markers for Visited, Cut-off, and Expiration */}
                <span aria-hidden="true" className="mt-1 flex items-center justify-center gap-0.5 h-3">
                  {isVisited && <CheckIcon size={10} strokeWidth={3.2} />}
                  {isCutoff && (
                    <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                  )}
                  {isExpiration && (
                    <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                  )}
                </span>
              </button>
            )
          })}
        </div>

        {/* Calendar Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="w-3.5 h-3.5 rounded-full bg-ink text-background inline-flex items-center justify-center"
            >
              <CheckIcon size={9} strokeWidth={3.2} />
            </span>
            Asististe
          </span>

          {planDates.cutoffYmd && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3 h-3 rounded-[3px] border-2 border-dashed border-warning" />
              Fecha de corte
            </span>
          )}

          {planDates.expirationYmd && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3 h-3 rounded-[3px] border-2 border-dashed border-accent" />
              Vencimiento
            </span>
          )}

          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="w-3 h-3 rounded-full ring-2 ring-accent inline-block"
            />
            Hoy
          </span>

          {activePlan && (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="w-3 h-3 rounded-[3px] bg-[#D9D9D9] border border-[#BDBDBD] inline-block"
              />
              Vigencia del plan
            </span>
          )}
        </div>

        {/* Selected Day Friendly Context Box */}
        {selectedYmd && (
          <div className="p-3.5 rounded-xl bg-surface border border-border flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs sm:text-sm font-bold text-ink">{formatYmdLong(selectedYmd)}</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                {isSelectedToday && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-accent/20 text-accent border border-accent/30 font-mono">
                    Hoy
                  </span>
                )}
                {selectedVisit && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-ink text-background border border-ink font-mono">
                    Asististe
                  </span>
                )}
                {isSelectedStart && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-ink/10 text-ink/85 border border-ink/15 font-mono">
                    Inicio de plan
                  </span>
                )}
                {isSelectedCutoff && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-warning/20 text-warning border border-warning/30 font-mono">
                    Fecha de corte
                  </span>
                )}
                {isSelectedExpiration && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-accent-subtle text-accent border border-accent/30 font-mono">
                    Vencimiento
                  </span>
                )}
              </div>
            </div>

            {selectedVisit ? (
              <p className="text-xs text-muted-foreground">
                Hora de llegada:{' '}
                <span className="text-ink/90 font-semibold tabular-nums">
                  {selectedVisit.times.join(' · ')}
                </span>{' '}
                <span className="text-ink/60">({selectedVisit.planName})</span>
              </p>
            ) : isSelectedExpiration ? (
              <p className="text-xs text-muted-foreground">
                Último día límite para utilizar tus días disponibles ({visitsRemaining} pendientes).
              </p>
            ) : isSelectedCutoff ? (
              <p className="text-xs text-muted-foreground">
                Fecha de corte regular de tu ciclo actual.
                {planDates.expirationYmd && planDates.expirationYmd > planDates.cutoffYmd
                  ? ` Puedes usar días pendientes hasta el ${formatYmdShort(planDates.expirationYmd)}.`
                  : ''}
              </p>
            ) : isSelectedInPlanWindow && selectedYmd >= todayYmd && visitsRemaining > 0 ? (
              <p className="text-xs text-muted-foreground">
                Día disponible dentro de tu plan activo ({visitsRemaining}{' '}
                {visitsRemaining === 1 ? 'día pendiente' : 'días pendientes'}).
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">Sin visita registrada en esta fecha.</p>
            )}
          </div>
        )}
      </section>

      {/* 3. Friendly Chronological Visit List */}
      <section className="glass p-5 sm:p-6 rounded-2xl flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-[22px] display text-ink leading-none">Tus visitas</h2>
            <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
              {groupedDays.length}{' '}
              {groupedDays.length === 1 ? 'día entrenado registrado' : 'días entrenados registrados'}
            </p>
          </div>

          {groupedDays.length > 0 && (
            <div className="inline-flex items-center p-1 rounded-[10px] bg-background border border-border">
              <button
                type="button"
                onClick={() => setListFilter('all')}
                aria-pressed={listFilter === 'all'}
                className={`min-h-9 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  listFilter === 'all'
                    ? 'bg-ink text-background'
                    : 'text-muted-foreground hover:text-ink'
                }`}
              >
                Recientes ({groupedDays.length})
              </button>
              <button
                type="button"
                onClick={() => setListFilter('month')}
                aria-pressed={listFilter === 'month'}
                className={`min-h-9 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  listFilter === 'month'
                    ? 'bg-ink text-background'
                    : 'text-muted-foreground hover:text-ink'
                }`}
              >
                {monthNameOnly} ({monthGroupedDays.length})
              </button>
            </div>
          )}
        </div>

        {displayedVisitDays.length === 0 ? (
          <div className="p-6 rounded-xl border-2 border-dashed border-border text-center flex flex-col items-center gap-2">
            <ClockIcon size={20} className="text-muted-foreground" />
            <p className="text-sm font-medium text-ink/85">
              {listFilter === 'month'
                ? `Aún no registras visitas en ${monthNameOnly.toLowerCase()}.`
                : 'Aún no tienes visitas registradas.'}
            </p>
            <p className="text-xs text-muted-foreground max-w-xs [text-wrap:pretty]">
              Cuando presentes tu código QR en recepción, cada día entrenado aparecerá marcado aquí y en tu calendario.
            </p>
          </div>
        ) : (
          <ul role="list" className="flex flex-col gap-2.5 list-none">
            {paginatedVisitDays.map((item) => {
              const badgeLabel = formatYmdBadge(item.ymd)
              const isRowSelected = item.ymd === selectedYmd

              return (
                <li key={item.ymd}>
                  <button
                    type="button"
                    onClick={() => jumpToYmd(item.ymd)}
                    className={`w-full p-3.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-3 ${
                      isRowSelected
                        ? 'bg-success/15 border-success/40'
                        : 'bg-shade/25 hover:bg-ink/[0.06] border-ink/5'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-full bg-ink text-background font-mono flex flex-col items-center justify-center shrink-0">
                        <CheckIcon size={14} strokeWidth={2.8} />
                        <span className="text-[10px] font-extrabold tracking-tight leading-tight mt-0.5 tabular-nums">
                          {badgeLabel}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-ink truncate">
                            {formatYmdLong(item.ymd)}
                          </p>
                          {item.ymd === todayYmd && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-accent/20 text-accent">
                              Hoy
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {item.planName}
                          {item.totalEntries > 1 ? ` • ${item.totalEntries} ingresos ese día` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ink/5 border border-ink/10 text-xs font-semibold text-ink/90 tabular-nums">
                        {item.times[0]}
                      </span>
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}

        {displayedVisitDays.length > visibleLimit && (
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + 15)}
            className="btn btn-ghost min-h-11 rounded-xl text-xs font-semibold w-full"
          >
            Ver más visitas ({displayedVisitDays.length - visibleLimit} restantes)
          </button>
        )}
      </section>
    </div>
  )
}
