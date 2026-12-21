'use client'

import { useState, useMemo, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { parseISO, startOfWeek, endOfWeek, format, addDays, addWeeks, addMonths } from 'date-fns'
import { formatInTimeZone } from 'date-fns-tz'
import { es } from 'date-fns/locale'
import type {
  CashRegisterSessionWithDetails,
  ExpenseWithDetails,
  PaymentMethod,
  SalePaymentStatus,
  SaleWithDetails,
} from '@novafit/types'
import { APP_TIMEZONE, toTimezoneYYYYMMDD } from '@novafit/supabase/src/utils/date'
import {
  markSaleAsPaidAction,
  updateSaleAction,
  deleteSaleAction,
  openCashRegisterAction,
  updateOpenCashRegisterAction,
  closeCashRegisterAction,
  reopenCashRegisterAction,
} from '@/app/actions/sales'
import {
  markExpenseAsPaidAction,
  deleteExpenseAction,
} from '@/app/actions/expenses'

type EditableSaleItem = {
  id: string
  productId: string | null
  productName: string
  quantity: string
  unitPrice: string
  unitCost: number
}

type ClientOption = {
  id: string
  member_id: string
  name: string
  username: string
  phone: string | null
}

type StaffOption = {
  id: string
  name: string
  username: string
}

type TopBalanceSection = 'transactions' | 'cash_closures'
type PeriodFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom'
type BalanceTab = 'incomes' | 'outcomes' | 'receivables' | 'payables'

function formatMoney(num: number): string {
  return num.toLocaleString('es-NI', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

function getSaleConceptTitle(sale: SaleWithDetails): string {
  if (sale.receipt_name && sale.receipt_name.trim()) {
    return sale.receipt_name.trim()
  }
  const stamp = formatInTimeZone(sale.sale_date, APP_TIMEZONE, 'ddMMyyHHmm')
  return `Venta ${stamp}`
}

function formatTreintaDateTime(dateInput: string | null | undefined): string {
  if (!dateInput) return 'N/A'
  return formatInTimeZone(dateInput, APP_TIMEZONE, "d 'de' MMM 'de' yyyy H:mm", {
    locale: es,
  })
}

export function BalanceView({
  initialSales,
  initialExpenses,
  paymentMethods,
  initialCashSessions,
  openCashSession,
  otherStaffOpenShift,
  staffList,
  clients,
  defaultTodayYMD,
  canViewFullBalance,
  canEditSales,
  canDeleteSales,
  canCreateExpenses,
  canDeleteExpenses,
  canManageCash,
  canEditCash,
  canReopenCash,
}: {
  initialSales: SaleWithDetails[]
  initialExpenses: ExpenseWithDetails[]
  paymentMethods: PaymentMethod[]
  initialCashSessions: CashRegisterSessionWithDetails[]
  openCashSession: CashRegisterSessionWithDetails | null
  otherStaffOpenShift?: { openedByName: string; openedAt: string } | null
  staffList: StaffOption[]
  clients: ClientOption[]
  defaultTodayYMD: string
  canViewFullBalance: boolean
  canEditSales: boolean
  canDeleteSales: boolean
  canCreateExpenses: boolean
  canDeleteExpenses: boolean
  canManageCash: boolean
  canEditCash: boolean
  canReopenCash: boolean
}) {
  const router = useRouter()

  // Top-level switcher matching Screenshot 1 & 2: [Transacciones] | [Cierres de caja]
  const [topSection, setTopSection] = useState<TopBalanceSection>('transactions')

  // Period frequency filter: locked to daily (today) when user only has cash register access
  const [frequency, setFrequency] = useState<PeriodFrequency>(
    canViewFullBalance ? 'monthly' : 'daily'
  )
  const [selectedDay, setSelectedDay] = useState<string>(defaultTodayYMD)
  const [selectedMonth, setSelectedMonth] = useState<string>(
    defaultTodayYMD.slice(0, 7) // YYYY-MM
  )
  const [selectedYear, setSelectedYear] = useState<string>(
    defaultTodayYMD.slice(0, 4) // YYYY
  )
  const [customStartDate, setCustomStartDate] = useState<string>(
    `${defaultTodayYMD.slice(0, 7)}-01`
  )
  const [customEndDate, setCustomEndDate] = useState<string>(defaultTodayYMD)

  // Additional filters for Transacciones
  const [searchConcept, setSearchConcept] = useState<string>('')
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<string>('all')
  const [isFilterOpen, setIsFilterOpen] = useState<boolean>(false)

  // Inner 4 Tabs inside Transacciones: Ingresos, Egresos, Por cobrar, Por pagar
  const [activeTab, setActiveTab] = useState<BalanceTab>('incomes')

  // Feedback & transitions
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null)
  const [feedbackError, setFeedbackError] = useState<string | null>(null)
  const [isMarkingPaid, startMarkPaidTransition] = useTransition()
  const [selectedSaleDetail, setSelectedSaleDetail] = useState<SaleWithDetails | null>(
    null
  )
  const [selectedExpenseDetail, setSelectedExpenseDetail] =
    useState<ExpenseWithDetails | null>(null)
  const [isConfirmingDeleteExpense, setIsConfirmingDeleteExpense] = useState(false)
  const [isExpenseActionPending, startExpenseActionTransition] = useTransition()

  // Sale Edit & Delete state inside Sale Detail modal
  const [isEditingSale, setIsEditingSale] = useState(false)
  const [isConfirmingDeleteSale, setIsConfirmingDeleteSale] = useState(false)
  const [restoreStockOnDelete, setRestoreStockOnDelete] = useState(true)
  const [saleModalError, setSaleModalError] = useState<string | null>(null)
  const [isSavingSale, startSaveSaleTransition] = useTransition()
  const [isDeletingSale, startDeleteSaleTransition] = useTransition()

  // Edit form fields
  const [editSaleDateYMD, setEditSaleDateYMD] = useState('')
  const [editPaymentStatus, setEditPaymentStatus] = useState<SalePaymentStatus>('paid')
  const [editPaymentMethodId, setEditPaymentMethodId] = useState('')
  const [editCustomPaymentMethod, setEditCustomPaymentMethod] = useState('')
  const [editInstallmentsCount, setEditInstallmentsCount] = useState('1')
  const [editAssignedStaffId, setEditAssignedStaffId] = useState('')
  const [editMemberId, setEditMemberId] = useState('')
  const [editClientSearch, setEditClientSearch] = useState('')
  const [isEditClientListOpen, setIsEditClientListOpen] = useState(false)
  const [editReceiptName, setEditReceiptName] = useState('')
  const [editReceiptDetails, setEditReceiptDetails] = useState('')
  const [editDiscount, setEditDiscount] = useState('0')
  const [editItems, setEditItems] = useState<EditableSaleItem[]>([])

  // Cash Register ("Abrir caja" / "Cerrar caja") modals state
  const [isOpenCashModalOpen, setIsOpenCashModalOpen] = useState(false)
  const [openingAmountStr, setOpeningAmountStr] = useState('0')
  const [openingNotes, setOpeningNotes] = useState('')
  const [openingDateYMD, setOpeningDateYMD] = useState(() =>
    toTimezoneYYYYMMDD(new Date(), APP_TIMEZONE)
  )
  const [isCloseCashModalOpen, setIsCloseCashModalOpen] = useState(false)
  const [countedCashStr, setCountedCashStr] = useState('')
  const [closingNotes, setClosingNotes] = useState('')
  const [isCashPending, startCashTransition] = useTransition()
  const [selectedCashSessionDetail, setSelectedCashSessionDetail] =
    useState<CashRegisterSessionWithDetails | null>(null)
  const [isConfirmingReopenCash, setIsConfirmingReopenCash] = useState(false)

  // Edit Open Cash Register modal state
  const [isEditCashModalOpen, setIsEditCashModalOpen] = useState(false)
  const [editCashOpeningStr, setEditCashOpeningStr] = useState('0')
  const [editCashNotes, setEditCashNotes] = useState('')
  const [editCashOpenedById, setEditCashOpenedById] = useState('')
  const [editCashOpenedByFallback, setEditCashOpenedByFallback] = useState<{
    id: string
    name: string
  } | null>(null)
  const [editCashError, setEditCashError] = useState<string | null>(null)

  // Move the active period one step back (-1) or forward (+1), based on the selected frequency.
  // All values are calendar-day strings, so no timezone conversion is involved.
  const shiftPeriod = (direction: -1 | 1) => {
    if (frequency === 'daily') {
      setSelectedDay(format(addDays(parseISO(selectedDay), direction), 'yyyy-MM-dd'))
    } else if (frequency === 'weekly') {
      setSelectedDay(format(addWeeks(parseISO(selectedDay), direction), 'yyyy-MM-dd'))
    } else if (frequency === 'monthly') {
      setSelectedMonth(format(addMonths(parseISO(`${selectedMonth}-01`), direction), 'yyyy-MM'))
    } else if (frequency === 'yearly') {
      setSelectedYear(String(Number(selectedYear) + direction))
    }
  }

  const periodStepLabel: Record<PeriodFrequency, string> = {
    daily: 'día',
    weekly: 'semana',
    monthly: 'mes',
    yearly: 'año',
    custom: 'periodo',
  }

  // Helper to check if a YYYY-MM-DD falls within the active period filter
  const matchesActivePeriod = useMemo(() => {
    let weekStart = ''
    let weekEnd = ''
    if (frequency === 'weekly' && selectedDay) {
      const parsed = parseISO(selectedDay)
      weekStart = format(startOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd')
      weekEnd = format(endOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd')
    }

    return (ymd: string) => {
      if (frequency === 'daily') return ymd === selectedDay
      if (frequency === 'weekly') return ymd >= weekStart && ymd <= weekEnd
      if (frequency === 'monthly') return ymd.startsWith(selectedMonth)
      if (frequency === 'yearly') return ymd.startsWith(selectedYear)
      if (frequency === 'custom') {
        if (customStartDate && ymd < customStartDate) return false
        if (customEndDate && ymd > customEndDate) return false
        return true
      }
      return true
    }
  }, [
    frequency,
    selectedDay,
    selectedMonth,
    selectedYear,
    customStartDate,
    customEndDate,
  ])

  // Filter sales by the active date period, payment method, and concept search
  const periodFilteredSales = useMemo(() => {
    const q = searchConcept.trim().toLowerCase()

    return initialSales.filter((sale) => {
      const saleYMD = toTimezoneYYYYMMDD(sale.sale_date, APP_TIMEZONE)

      if (!matchesActivePeriod(saleYMD)) return false

      if (selectedPaymentMethodId !== 'all') {
        if (sale.payment_method_id !== selectedPaymentMethodId) return false
      }

      if (q) {
        const conceptTitle = getSaleConceptTitle(sale).toLowerCase()
        const itemsText = sale.items
          .map((i) => i.product_name.toLowerCase())
          .join(' ')
        const clientText = (sale.member?.name || '').toLowerCase()
        const detailsText = (sale.receipt_details || '').toLowerCase()

        if (
          !conceptTitle.includes(q) &&
          !itemsText.includes(q) &&
          !clientText.includes(q) &&
          !detailsText.includes(q)
        ) {
          return false
        }
      }

      return true
    })
  }, [
    initialSales,
    matchesActivePeriod,
    selectedPaymentMethodId,
    searchConcept,
  ])

  // Filter cash register closures by the active date period
  const periodFilteredCashSessions = useMemo(() => {
    return initialCashSessions.filter((session) => {
      const refDate = session.closed_at || session.opened_at
      const ymd = toTimezoneYYYYMMDD(refDate, APP_TIMEZONE)
      return matchesActivePeriod(ymd)
    })
  }, [initialCashSessions, matchesActivePeriod])

  // Filter expenses by the active date period, payment method, and concept search
  const periodFilteredExpenses = useMemo(() => {
    const q = searchConcept.trim().toLowerCase()

    return initialExpenses.filter((exp) => {
      const expYMD = toTimezoneYYYYMMDD(exp.expense_date, APP_TIMEZONE)
      if (!matchesActivePeriod(expYMD)) return false

      if (selectedPaymentMethodId !== 'all') {
        if (exp.payment_method_id !== selectedPaymentMethodId) return false
      }

      if (q) {
        const conceptText = exp.concept.toLowerCase()
        const categoryText = (exp.category?.name || '').toLowerCase()
        const staffText = (exp.assigned_staff?.name || '').toLowerCase()
        const notesText = (exp.notes || '').toLowerCase()
        if (
          !conceptText.includes(q) &&
          !categoryText.includes(q) &&
          !staffText.includes(q) &&
          !notesText.includes(q)
        ) {
          return false
        }
      }

      return true
    })
  }, [initialExpenses, matchesActivePeriod, selectedPaymentMethodId, searchConcept])

  // Live metrics for the currently open cash register shift
  const currentShiftMetrics = useMemo(() => {
    if (!openCashSession) {
      return {
        openingAmount: 0,
        cashSales: 0,
        otherSales: 0,
        totalSales: 0,
        cashExpenses: 0,
        otherExpenses: 0,
        totalExpenses: 0,
        expectedCash: 0,
      }
    }

    const openedAtTime = new Date(openCashSession.opened_at).getTime()
    const openedYMD = toTimezoneYYYYMMDD(openCashSession.opened_at, APP_TIMEZONE)
    let cashSales = 0
    let otherSales = 0
    let cashExpenses = 0
    let otherExpenses = 0

    for (const s of initialSales) {
      if (s.payment_status !== 'paid') continue
      const saleTime = new Date(s.sale_date).getTime()
      const createdTime = new Date(s.created_at).getTime()
      const belongsToShift =
        saleTime >= openedAtTime ||
        (createdTime >= openedAtTime &&
          toTimezoneYYYYMMDD(s.sale_date, APP_TIMEZONE) >= openedYMD)

      if (belongsToShift) {
        const amt = Number(s.total || 0)
        if (s.payment_method?.key === 'cash' || !s.payment_method) {
          cashSales += amt
        } else {
          otherSales += amt
        }
      }
    }

    for (const exp of initialExpenses) {
      if (exp.payment_status !== 'paid') continue
      const expTime = new Date(exp.expense_date).getTime()
      const createdTime = new Date(exp.created_at).getTime()
      const belongsToShift =
        expTime >= openedAtTime ||
        (createdTime >= openedAtTime &&
          toTimezoneYYYYMMDD(exp.expense_date, APP_TIMEZONE) >= openedYMD)

      if (belongsToShift) {
        const amt = Number(exp.total || 0)
        if (exp.payment_method?.key === 'cash' || !exp.payment_method) {
          cashExpenses += amt
        } else {
          otherExpenses += amt
        }
      }
    }

    const openingAmount = Number(openCashSession.opening_amount || 0)
    const expectedCash = Number((openingAmount + cashSales - cashExpenses).toFixed(2))
    return {
      openingAmount,
      cashSales: Number(cashSales.toFixed(2)),
      otherSales: Number(otherSales.toFixed(2)),
      totalSales: Number((cashSales + otherSales).toFixed(2)),
      cashExpenses: Number(cashExpenses.toFixed(2)),
      otherExpenses: Number(otherExpenses.toFixed(2)),
      totalExpenses: Number((cashExpenses + otherExpenses).toFixed(2)),
      expectedCash,
    }
  }, [openCashSession, initialSales, initialExpenses])

  // Split into Ingresos (paid sales), Egresos (paid expenses), Por cobrar (credit sales), Por pagar (credit expenses)
  const incomeSales = useMemo(
    () => periodFilteredSales.filter((s) => s.payment_status === 'paid'),
    [periodFilteredSales]
  )

  const receivableSales = useMemo(
    () => periodFilteredSales.filter((s) => s.payment_status === 'credit'),
    [periodFilteredSales]
  )

  const outcomeExpenses = useMemo(
    () => periodFilteredExpenses.filter((e) => e.payment_status === 'paid'),
    [periodFilteredExpenses]
  )

  const payableExpenses = useMemo(
    () => periodFilteredExpenses.filter((e) => e.payment_status === 'credit'),
    [periodFilteredExpenses]
  )

  const totalIncomes = useMemo(
    () => incomeSales.reduce((acc, s) => acc + Number(s.total || 0), 0),
    [incomeSales]
  )
  const totalOutcomes = useMemo(
    () => outcomeExpenses.reduce((acc, e) => acc + Number(e.total || 0), 0),
    [outcomeExpenses]
  )
  const netBalance = totalIncomes - totalOutcomes
  const totalReceivables = useMemo(
    () => receivableSales.reduce((acc, s) => acc + Number(s.total || 0), 0),
    [receivableSales]
  )
  const totalPayables = useMemo(
    () => payableExpenses.reduce((acc, e) => acc + Number(e.total || 0), 0),
    [payableExpenses]
  )

  const closeSaleDetailModal = () => {
    setSelectedSaleDetail(null)
    setIsEditingSale(false)
    setIsConfirmingDeleteSale(false)
    setSaleModalError(null)
  }

  const startEditingSale = (sale: SaleWithDetails) => {
    setSaleModalError(null)
    setIsConfirmingDeleteSale(false)
    setEditSaleDateYMD(toTimezoneYYYYMMDD(sale.sale_date, APP_TIMEZONE))
    setEditPaymentStatus(sale.payment_status)
    setEditPaymentMethodId(
      sale.payment_method_id || paymentMethods[0]?.id || ''
    )
    setEditCustomPaymentMethod(sale.custom_payment_method || '')
    setEditInstallmentsCount(String(sale.installments_count || 1))
    setEditAssignedStaffId(sale.assigned_staff_id || '')
    setEditMemberId(sale.member_id || '')
    setEditClientSearch('')
    setIsEditClientListOpen(false)
    setEditReceiptName(sale.receipt_name || '')
    setEditReceiptDetails(sale.receipt_details || '')
    setEditDiscount(String(sale.discount ?? 0))
    setEditItems(
      sale.items.map((item) => ({
        id: item.id,
        productId: item.product_id,
        productName: item.product_name,
        quantity: String(item.quantity),
        unitPrice: String(item.unit_price),
        unitCost: Number(item.unit_cost || 0),
      }))
    )
    setIsEditingSale(true)
  }

  const editComputedSubtotal = useMemo(() => {
    return Number(
      editItems
        .reduce((acc, item) => {
          const q = parseFloat(item.quantity) || 0
          const p = parseFloat(item.unitPrice) || 0
          return acc + Math.max(0, q) * Math.max(0, p)
        }, 0)
        .toFixed(2)
    )
  }, [editItems])

  const editComputedDiscount = Math.min(
    editComputedSubtotal,
    Math.max(0, parseFloat(editDiscount) || 0)
  )
  const editComputedTotal = Number(
    Math.max(0, editComputedSubtotal - editComputedDiscount).toFixed(2)
  )
  const editSelectedClient = useMemo(() => {
    if (!editMemberId) return null
    const found = clients.find((c) => c.member_id === editMemberId)
    if (found) return found
    // Client no longer in the active list (e.g. soft-deleted): keep showing the sale's client
    const saleMember = selectedSaleDetail?.member
    if (saleMember && saleMember.member_id === editMemberId) {
      return { ...saleMember, phone: null }
    }
    return null
  }, [clients, editMemberId, selectedSaleDetail])

  const editFilteredClients = useMemo(() => {
    const q = editClientSearch.trim().toLowerCase()
    if (!q) return clients
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q)
    )
  }, [clients, editClientSearch])

  const editSelectedPaymentMethod = paymentMethods.find(
    (pm) => pm.id === editPaymentMethodId
  )

  const handleSaveSaleEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedSaleDetail) return
    setSaleModalError(null)

    if (editItems.length === 0) {
      setSaleModalError('La venta debe tener al menos un ítem.')
      return
    }

    const parsedItems = editItems.map((item) => ({
      productId: item.productId,
      productName: item.productName.trim(),
      quantity: parseFloat(item.quantity),
      unitPrice: parseFloat(item.unitPrice),
      unitCost: item.unitCost,
    }))

    for (const item of parsedItems) {
      if (!item.productName) {
        setSaleModalError('Todos los ítems deben tener un nombre o concepto.')
        return
      }
      if (isNaN(item.quantity) || item.quantity <= 0) {
        setSaleModalError(`La cantidad para "${item.productName}" debe ser mayor a 0.`)
        return
      }
      if (isNaN(item.unitPrice) || item.unitPrice < 0) {
        setSaleModalError(`El precio para "${item.productName}" no puede ser negativo.`)
        return
      }
    }

    startSaveSaleTransition(async () => {
      const res = await updateSaleAction({
        saleId: selectedSaleDetail.id,
        saleDateYMD: editSaleDateYMD,
        paymentStatus: editPaymentStatus,
        installmentsCount: Math.max(1, parseInt(editInstallmentsCount, 10) || 1),
        paymentMethodId: editPaymentMethodId,
        customPaymentMethod:
          editSelectedPaymentMethod?.key === 'other'
            ? editCustomPaymentMethod.trim()
            : undefined,
        assignedStaffId: editAssignedStaffId || null,
        memberId: editMemberId || null,
        discount: Math.max(0, parseFloat(editDiscount) || 0),
        receiptName: editReceiptName.trim() || undefined,
        receiptDetails: editReceiptDetails.trim() || undefined,
        items: parsedItems,
      })

      if (res.error) {
        setSaleModalError(res.error)
      } else {
        closeSaleDetailModal()
        setFeedbackMessage('Venta actualizada correctamente.')
        setTimeout(() => setFeedbackMessage(null), 3500)
        router.refresh()
      }
    })
  }

  const handleDeleteSale = () => {
    if (!selectedSaleDetail) return
    setSaleModalError(null)
    const shouldRestoreStock =
      selectedSaleDetail.sale_type === 'products' ? restoreStockOnDelete : false

    startDeleteSaleTransition(async () => {
      const res = await deleteSaleAction(selectedSaleDetail.id, shouldRestoreStock)
      if (res.error) {
        setSaleModalError(res.error)
      } else {
        closeSaleDetailModal()
        setFeedbackMessage(
          shouldRestoreStock
            ? 'Venta eliminada y stock restaurado al inventario.'
            : 'Venta eliminada correctamente.'
        )
        setTimeout(() => setFeedbackMessage(null), 3500)
        router.refresh()
      }
    })
  }

  const handleMarkExpenseAsPaid = (expenseId: string) => {
    setFeedbackError(null)
    startExpenseActionTransition(async () => {
      const res = await markExpenseAsPaidAction(expenseId)
      if (res.error) {
        setFeedbackError(res.error)
      } else {
        setSelectedExpenseDetail(null)
        setIsConfirmingDeleteExpense(false)
        setFeedbackMessage('Gasto marcado como Pagado y movido a Egresos.')
        setTimeout(() => setFeedbackMessage(null), 3500)
        router.refresh()
      }
    })
  }

  const handleDeleteExpense = (expenseId: string) => {
    setFeedbackError(null)
    startExpenseActionTransition(async () => {
      const res = await deleteExpenseAction(expenseId)
      if (res.error) {
        setFeedbackError(res.error)
      } else {
        setSelectedExpenseDetail(null)
        setIsConfirmingDeleteExpense(false)
        setFeedbackMessage('Gasto eliminado correctamente.')
        setTimeout(() => setFeedbackMessage(null), 3500)
        router.refresh()
      }
    })
  }

  const handleMarkAsPaid = (saleId: string) => {
    setFeedbackError(null)
    startMarkPaidTransition(async () => {
      const res = await markSaleAsPaidAction(saleId)
      if (res.error) {
        setFeedbackError(res.error)
      } else {
        setFeedbackMessage('Venta marcada como Pagada y movida a Ingresos.')
        setTimeout(() => setFeedbackMessage(null), 3500)
        closeSaleDetailModal()
        router.refresh()
      }
    })
  }

  const handleOpenCashRegister = (e: React.FormEvent) => {
    e.preventDefault()
    setFeedbackError(null)
    const amount = parseFloat(openingAmountStr) || 0

    startCashTransition(async () => {
      const res = await openCashRegisterAction(amount, openingNotes, openingDateYMD)
      if (res.error) {
        setFeedbackError(res.error)
      } else {
        setIsOpenCashModalOpen(false)
        setOpeningAmountStr('0')
        setOpeningNotes('')
        setFeedbackMessage('¡Caja abierta correctamente!')
        setTimeout(() => setFeedbackMessage(null), 3500)
        router.refresh()
      }
    })
  }

  const openEditCashModal = (session: CashRegisterSessionWithDetails) => {
    setEditCashError(null)
    setEditCashOpeningStr(String(session.opening_amount ?? 0))
    setEditCashNotes(session.notes || '')
    setEditCashOpenedById(session.opened_by || '')
    setEditCashOpenedByFallback(session.opened_by_staff)
    setSelectedCashSessionDetail(null)
    setIsEditCashModalOpen(true)
  }

  const handleSaveOpenCashEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!openCashSession) return
    setEditCashError(null)

    const opening = parseFloat(editCashOpeningStr)
    if (isNaN(opening) || opening < 0) {
      setEditCashError('La base inicial debe ser un monto mayor o igual a 0.')
      return
    }

    startCashTransition(async () => {
      const res = await updateOpenCashRegisterAction({
        sessionId: openCashSession.id,
        openingAmount: opening,
        notes: editCashNotes,
        openedByStaffId: canViewFullBalance && editCashOpenedById ? editCashOpenedById : null,
      })

      if (res.error) {
        setEditCashError(res.error)
      } else {
        setIsEditCashModalOpen(false)
        setFeedbackMessage('¡Caja abierta actualizada correctamente!')
        setTimeout(() => setFeedbackMessage(null), 3500)
        router.refresh()
      }
    })
  }

  const handleReopenCashRegister = (sessionId: string) => {
    setFeedbackError(null)
    startCashTransition(async () => {
      const res = await reopenCashRegisterAction(sessionId)
      if (res.error) {
        setFeedbackError(res.error)
      } else {
        setIsConfirmingReopenCash(false)
        setSelectedCashSessionDetail(null)
        setFeedbackMessage('¡Caja reabierta correctamente!')
        setTimeout(() => setFeedbackMessage(null), 4000)
        router.refresh()
      }
    })
  }

  const handleCloseCashRegister = (e: React.FormEvent) => {
    e.preventDefault()
    if (!openCashSession) return
    setFeedbackError(null)
    const counted = parseFloat(countedCashStr)
    if (isNaN(counted) || counted < 0) {
      setFeedbackError('Ingresa el monto de efectivo contado en caja.')
      return
    }

    startCashTransition(async () => {
      const res = await closeCashRegisterAction({
        sessionId: openCashSession.id,
        countedCashAmount: counted,
        notes: closingNotes,
      })
      if (res.error) {
        setFeedbackError(res.error)
      } else {
        setIsCloseCashModalOpen(false)
        setCountedCashStr('')
        setClosingNotes('')
        setTopSection('cash_closures')
        setFeedbackMessage('¡Cierre de caja registrado exitosamente!')
        setTimeout(() => setFeedbackMessage(null), 4000)
        router.refresh()
      }
    })
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Top Header matching Treinta: "Balance" on left, "Abrir caja" / "Cerrar caja" on right */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="w-9 h-9 flex items-center justify-center rounded-full bg-surface hover:bg-surface-hover transition-colors text-muted-foreground hover:text-foreground"
            title="Volver al Panel"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight">
                {canViewFullBalance ? 'Balance' : 'Mi Caja'}
              </h1>
              {openCashSession ? (
                <span className="badge badge-active !text-[10px]">
                  ● Caja abierta
                </span>
              ) : otherStaffOpenShift ? (
                <span className="badge badge-warning !text-[10px]">
                  ● Caja ocupada
                </span>
              ) : (
                <span className="badge badge-no-plan !text-[10px]">
                  Caja cerrada
                </span>
              )}
            </div>
            {!canViewFullBalance && (
              <p className="text-xs text-muted-foreground mt-0.5">
                Tus movimientos del día de hoy ({defaultTodayYMD})
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          {openCashSession && canEditCash && (
            <button
              type="button"
              onClick={() => openEditCashModal(openCashSession)}
              className="btn !min-h-10 px-4 text-xs font-bold rounded-full bg-surface hover:bg-surface-hover text-foreground border border-border"
            >
              Editar caja
            </button>
          )}

          {canManageCash && (
            <>
              {openCashSession ? (
                <button
                  type="button"
                  onClick={() => {
                    setFeedbackError(null)
                    setCountedCashStr(String(currentShiftMetrics.expectedCash))
                    setIsCloseCashModalOpen(true)
                  }}
                  className="btn !min-h-10 px-4 text-xs font-bold rounded-full bg-warning text-black hover:bg-warning/90 shadow-lg shadow-warning/20"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  Cerrar caja
                </button>
              ) : !otherStaffOpenShift ? (
                <button
                  type="button"
                  onClick={() => {
                    setFeedbackError(null)
                    setOpeningAmountStr('0')
                    setOpeningDateYMD(toTimezoneYYYYMMDD(new Date(), APP_TIMEZONE))
                    setIsOpenCashModalOpen(true)
                  }}
                  className="btn !min-h-10 px-5 text-xs font-bold rounded-full bg-[#1e2433] hover:bg-[#272f42] text-white border border-white/15 shadow-md"
                >
                  <span className="text-warning">👑</span>
                  Abrir caja
                </button>
              ) : null}
            </>
          )}

          {canCreateExpenses && (
            <Link
              href="/expenses"
              className="btn !min-h-10 px-4 text-xs font-bold rounded-full bg-error/15 text-error border border-error/30 hover:bg-error/25"
            >
              - Nuevo gasto
            </Link>
          )}

          <Link
            href="/sales"
            className="btn btn-primary !min-h-10 px-4 text-xs rounded-full shadow-lg shadow-accent/20"
          >
            + Nueva venta
          </Link>
        </div>
      </header>

      {otherStaffOpenShift && (
        <div className="rounded-2xl bg-warning/10 border border-warning/35 px-4 py-3.5 flex items-start gap-3 text-xs sm:text-sm">
          <span className="text-warning text-base leading-none mt-0.5">⚠️</span>
          <div className="flex flex-col gap-0.5">
            <span className="font-bold text-warning">
              Caja abierta por {otherStaffOpenShift.openedByName}
            </span>
            <span className="text-muted-foreground text-xs">
              Turno abierto el {formatTreintaDateTime(otherStaffOpenShift.openedAt)}. Debe
              cerrarse antes de abrir un nuevo turno.
            </span>
          </div>
        </div>
      )}

      {/* Top Segmented Bar matching Screenshot 2: [Transacciones] | [Cierres de caja] */}
      <div className="grid grid-cols-2 p-1.5 rounded-xl bg-surface border border-border">
        <button
          type="button"
          onClick={() => setTopSection('transactions')}
          className={`py-2.5 px-4 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
            topSection === 'transactions'
              ? 'bg-[#1e2433] text-white shadow-sm border border-white/10'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Transacciones
        </button>
        <button
          type="button"
          onClick={() => setTopSection('cash_closures')}
          className={`py-2.5 px-4 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer flex items-center justify-center gap-2 ${
            topSection === 'cash_closures'
              ? 'bg-[#1e2433] text-white shadow-sm border border-white/10'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <span>Cierres de caja</span>
          {periodFilteredCashSessions.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-[11px]">
              {periodFilteredCashSessions.length}
            </span>
          )}
        </button>
      </div>

      {/* Feedback messages */}
      {feedbackError && (
        <div className="bg-error/15 border border-error/30 text-error px-4 py-3 rounded-xl text-sm flex justify-between items-center">
          <span>{feedbackError}</span>
          <button
            type="button"
            onClick={() => setFeedbackError(null)}
            className="font-bold ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {feedbackMessage && (
        <div className="bg-success/15 border border-success/30 text-success px-4 py-3 rounded-xl text-sm flex justify-between items-center">
          <span>{feedbackMessage}</span>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="font-bold ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* Period & Filter Controls Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        {topSection === 'transactions' && (
          <button
            type="button"
            onClick={() => setIsFilterOpen((prev) => !prev)}
            className={`btn !min-h-11 px-4 text-xs rounded-xl border transition-colors ${
              isFilterOpen || selectedPaymentMethodId !== 'all'
                ? 'bg-accent/20 border-accent text-white'
                : 'btn-ghost border-border'
            }`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="4" x2="20" y1="21" y2="21" />
              <line x1="4" x2="20" y1="14" y2="14" />
              <line x1="4" x2="20" y1="7" y2="7" />
              <circle cx="9" cy="7" r="2" />
              <circle cx="15" cy="14" r="2" />
              <circle cx="11" cy="21" r="2" />
            </svg>
            Filtrar
            {selectedPaymentMethodId !== 'all' && (
              <span className="w-2 h-2 rounded-full bg-accent" />
            )}
          </button>
        )}

        {/* Period Frequency Selector — only for users with full `view_balance` permission */}
        {canViewFullBalance ? (
          <>
            <div className="relative">
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as PeriodFrequency)}
                aria-label="Frecuencia de periodo"
                className="input !min-h-11 !w-auto pr-9 pl-3.5 py-2 text-xs font-semibold rounded-xl appearance-none cursor-pointer"
              >
                <option value="daily">Diario</option>
                <option value="weekly">Semanal</option>
                <option value="monthly">Mensual</option>
                <option value="yearly">Anual</option>
                <option value="custom">Rango personalizado</option>
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground text-[10px]">
                ▼
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {frequency !== 'custom' && (
              <button
                type="button"
                onClick={() => shiftPeriod(-1)}
                aria-label={`Anterior ${periodStepLabel[frequency]}`}
                className="btn btn-ghost border border-border !min-h-11 !w-11 !p-0 rounded-xl shrink-0"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              )}
            {/* Date Picker matching active frequency */}
            {frequency === 'daily' && (
              <input
                type="date"
                value={selectedDay}
                onChange={(e) => setSelectedDay(e.target.value)}
                aria-label="Seleccionar día"
                className="input !min-h-11 !w-auto px-3.5 py-2 text-xs font-medium rounded-xl"
              />
            )}

            {frequency === 'weekly' && (
              <input
                type="date"
                value={selectedDay}
                onChange={(e) => setSelectedDay(e.target.value)}
                aria-label="Seleccionar semana"
                className="input !min-h-11 !w-auto px-3.5 py-2 text-xs font-medium rounded-xl"
              />
            )}

            {frequency === 'monthly' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                aria-label="Seleccionar mes"
                className="input !min-h-11 !w-auto px-3.5 py-2 text-xs font-medium rounded-xl"
              />
            )}

            {frequency === 'yearly' && (
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                aria-label="Seleccionar año"
                className="input !min-h-11 !w-auto px-3.5 py-2 text-xs font-medium rounded-xl cursor-pointer"
              >
                {Array.from(
                  { length: Math.max(2028, Number(selectedYear)) - Math.min(2024, Number(selectedYear)) + 1 },
                  (_, i) => Math.min(2024, Number(selectedYear)) + i
                ).map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
              </select>
            )}

            {frequency === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  aria-label="Fecha inicial"
                  className="input !min-h-11 !w-auto px-3 py-2 text-xs rounded-xl"
                />
                <span className="text-xs text-muted-foreground">a</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  aria-label="Fecha final"
                  className="input !min-h-11 !w-auto px-3 py-2 text-xs rounded-xl"
                />
              </div>
            )}
              {frequency !== 'custom' && (
              <button
                type="button"
                onClick={() => shiftPeriod(1)}
                aria-label={`Siguiente ${periodStepLabel[frequency]}`}
                className="btn btn-ghost border border-border !min-h-11 !w-11 !p-0 rounded-xl shrink-0"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
              )}
            </div>
          </>
        ) : (
          <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-surface border border-border text-xs font-semibold text-muted-foreground">
            <span>Hoy</span>
            <span className="text-foreground">{defaultTodayYMD}</span>
          </div>
        )}

        {topSection === 'transactions' && (
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="text"
              value={searchConcept}
              onChange={(e) => setSearchConcept(e.target.value)}
              placeholder="Buscar concepto..."
              aria-label="Buscar concepto"
              className="input !min-h-11 pl-10 pr-8 py-2 text-xs rounded-xl"
            />
            {searchConcept && (
              <button
                type="button"
                onClick={() => setSearchConcept('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
              >
                ✕
              </button>
            )}
          </div>
        )}
      </div>

      {/* ─── TOP SECTION 1: TRANSACCIONES ─── */}
      {topSection === 'transactions' && (
        <>
          {/* Expandable Payment Method filter pill bar when "Filtrar" is clicked */}
          {isFilterOpen && (
            <div className="glass p-3.5 rounded-2xl border border-border flex flex-wrap items-center gap-2 animate-in fade-in">
              <span className="text-xs font-semibold text-muted-foreground mr-1">
                Medio de pago:
              </span>
              <button
                type="button"
                onClick={() => setSelectedPaymentMethodId('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                  selectedPaymentMethodId === 'all'
                    ? 'bg-accent text-white border-accent'
                    : 'bg-surface border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                Todos
              </button>
              {paymentMethods.map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setSelectedPaymentMethodId(pm.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                    selectedPaymentMethodId === pm.id
                      ? 'bg-accent text-white border-accent'
                      : 'bg-surface border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {pm.name}
                </button>
              ))}
            </div>
          )}

          {/* 3 Summary Cards: Balance, Ventas totales, Gastos totales — only with `view_balance` */}
          {canViewFullBalance && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="glass p-4 rounded-2xl border border-border flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-success/15 text-success flex items-center justify-center shrink-0">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                  <polyline points="16 7 22 7 22 13" />
                </svg>
              </div>
              <div>
                <span className="text-xs font-semibold text-muted-foreground block">
                  Balance
                </span>
                <span className="text-2xl font-black text-foreground">
                  C${formatMoney(netBalance)}
                </span>
              </div>
            </div>

            <div className="glass p-4 rounded-2xl border border-border flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-success/15 text-success flex items-center justify-center shrink-0">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="20" height="12" x="2" y="6" rx="2" />
                  <circle cx="12" cy="12" r="2" />
                  <path d="M6 12h.01M18 12h.01" />
                </svg>
              </div>
              <div>
                <span className="text-xs font-semibold text-muted-foreground block">
                  Ventas totales
                </span>
                <span className="text-2xl font-black text-success">
                  C${formatMoney(totalIncomes)}
                </span>
              </div>
            </div>

            <div className="glass p-4 rounded-2xl border border-border flex items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-error/15 text-error flex items-center justify-center shrink-0">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="20" height="12" x="2" y="6" rx="2" />
                  <circle cx="12" cy="12" r="2" />
                  <path d="M6 12h.01M18 12h.01" />
                </svg>
              </div>
              <div>
                <span className="text-xs font-semibold text-muted-foreground block">
                  Gastos totales
                </span>
                <span className="text-2xl font-black text-error">
                  C${formatMoney(totalOutcomes)}
                </span>
              </div>
            </div>
          </div>
          )}

          {/* 4 Inner Tabs: Ingresos | Egresos | Por cobrar | Por pagar */}
          <div className="glass rounded-2xl border border-border overflow-hidden">
            <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-border bg-white/[0.02]">
              <button
                type="button"
                onClick={() => setActiveTab('incomes')}
                className={`py-3.5 px-4 text-xs sm:text-sm font-bold text-center transition-all cursor-pointer border-b-2 ${
                  activeTab === 'incomes'
                    ? 'border-foreground text-foreground bg-white/[0.04]'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-white/[0.02]'
                }`}
              >
                Ingresos ({incomeSales.length})
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('outcomes')}
                className={`py-3.5 px-4 text-xs sm:text-sm font-bold text-center transition-all cursor-pointer border-b-2 ${
                  activeTab === 'outcomes'
                    ? 'border-error text-error bg-error/10'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-white/[0.02]'
                }`}
              >
                Egresos ({outcomeExpenses.length})
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('receivables')}
                className={`py-3.5 px-4 text-xs sm:text-sm font-bold text-center transition-all cursor-pointer border-b-2 flex items-center justify-center gap-1.5 ${
                  activeTab === 'receivables'
                    ? 'border-warning text-warning bg-warning/10'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-white/[0.02]'
                }`}
              >
                <span>Por cobrar ({receivableSales.length})</span>
                {totalReceivables > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-warning/20 text-warning text-[10px] font-black">
                    C${formatMoney(totalReceivables)}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('payables')}
                className={`py-3.5 px-4 text-xs sm:text-sm font-bold text-center transition-all cursor-pointer border-b-2 flex items-center justify-center gap-1.5 ${
                  activeTab === 'payables'
                    ? 'border-warning text-warning bg-warning/10'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-white/[0.02]'
                }`}
              >
                <span>Por pagar ({payableExpenses.length})</span>
                {totalPayables > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-warning/20 text-warning text-[10px] font-black">
                    C${formatMoney(totalPayables)}
                  </span>
                )}
              </button>
            </div>

            {/* Table Content: Concepto | Valor | Medio de pago | Fecha y hora */}
            <div className="overflow-auto max-h-[68dvh] overscroll-contain">
              <table className="w-full text-left border-separate border-spacing-0 min-w-[680px]">
                <thead>
                  <tr className="text-xs font-semibold text-muted-foreground">
                    <th className="sticky top-0 left-0 z-30 bg-[#141621] border-b border-r border-white/10 py-3.5 px-4 sm:px-5 w-[180px] min-w-[180px] sm:w-auto sm:min-w-[240px] shadow-[4px_0_12px_-4px_rgba(0,0,0,0.65)]">
                      Concepto
                    </th>
                    <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-4 min-w-[120px]">
                      Valor
                    </th>
                    <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-4 min-w-[160px]">
                      Medio de pago
                    </th>
                    <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-5 min-w-[190px]">
                      Fecha y hora
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {activeTab === 'incomes' &&
                    (incomeSales.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-14 px-4 text-center text-muted-foreground text-sm"
                        >
                          No hay ingresos registrados en este periodo.
                        </td>
                      </tr>
                    ) : (
                      incomeSales.map((sale) => (
                        <BalanceSaleRow
                          key={sale.id}
                          sale={sale}
                          isCredit={false}
                          onSelect={() => setSelectedSaleDetail(sale)}
                        />
                      ))
                    ))}

                  {activeTab === 'outcomes' &&
                    (outcomeExpenses.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-14 px-4 text-center text-muted-foreground text-sm"
                        >
                          No hay egresos registrados en este periodo.
                        </td>
                      </tr>
                    ) : (
                      outcomeExpenses.map((exp) => (
                        <BalanceExpenseRow
                          key={exp.id}
                          expense={exp}
                          isCredit={false}
                          onSelect={() => {
                            setIsConfirmingDeleteExpense(false)
                            setSelectedExpenseDetail(exp)
                          }}
                        />
                      ))
                    ))}

                  {activeTab === 'receivables' &&
                    (receivableSales.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-14 px-4 text-center text-muted-foreground text-sm"
                        >
                          No hay ventas al crédito pendientes por cobrar en este periodo.
                        </td>
                      </tr>
                    ) : (
                      receivableSales.map((sale) => (
                        <BalanceSaleRow
                          key={sale.id}
                          sale={sale}
                          isCredit={true}
                          onSelect={() => setSelectedSaleDetail(sale)}
                        />
                      ))
                    ))}

                  {activeTab === 'payables' &&
                    (payableExpenses.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4}
                          className="py-14 px-4 text-center text-muted-foreground text-sm"
                        >
                          No hay cuentas por pagar pendientes en este periodo.
                        </td>
                      </tr>
                    ) : (
                      payableExpenses.map((exp) => (
                        <BalanceExpenseRow
                          key={exp.id}
                          expense={exp}
                          isCredit={true}
                          onSelect={() => {
                            setIsConfirmingDeleteExpense(false)
                            setSelectedExpenseDetail(exp)
                          }}
                        />
                      ))
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ─── TOP SECTION 2: CIERRES DE CAJA ─── */}
      {topSection === 'cash_closures' && (
        <div className="flex flex-col gap-4">
          {/* Active Open Cash Register Shift Banner */}
          {openCashSession && (
            <div className="glass p-5 rounded-2xl border-2 border-success/50 bg-success/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <span className="badge badge-active !text-[10px]">
                    Turno actual en curso
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Abierta el {formatTreintaDateTime(openCashSession.opened_at)} por{' '}
                    <strong className="text-foreground">
                      {openCashSession.opened_by_staff?.name || 'Staff'}
                    </strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-4 mt-2 text-xs">
                  <div>
                    <span className="text-muted-foreground">Base inicial: </span>
                    <strong className="text-foreground">
                      C${formatMoney(currentShiftMetrics.openingAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Ventas efectivo: </span>
                    <strong className="text-success">
                      +C${formatMoney(currentShiftMetrics.cashSales)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Gastos efectivo: </span>
                    <strong className="text-error">
                      -C${formatMoney(currentShiftMetrics.cashExpenses)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Otros medios: </span>
                    <strong className="text-foreground">
                      C${formatMoney(currentShiftMetrics.otherSales)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Efectivo esperado en caja: </span>
                    <strong className="text-base font-black text-white">
                      C${formatMoney(currentShiftMetrics.expectedCash)}
                    </strong>
                  </div>
                </div>
              </div>

              {(canManageCash || canEditCash) && (
                <div className="flex items-center flex-wrap gap-2 shrink-0">
                  {canEditCash && (
                    <button
                      type="button"
                      onClick={() => openEditCashModal(openCashSession)}
                      className="btn !min-h-10 px-4 text-xs font-bold rounded-xl bg-surface hover:bg-surface-hover text-foreground border border-border"
                    >
                      Editar caja
                    </button>
                  )}
                  {canManageCash && (
                    <button
                      type="button"
                      onClick={() => {
                        setFeedbackError(null)
                        setCountedCashStr(String(currentShiftMetrics.expectedCash))
                        setIsCloseCashModalOpen(true)
                      }}
                      className="btn !min-h-10 px-5 text-xs font-bold rounded-xl bg-warning text-black hover:bg-warning/90"
                    >
                      Realizar cierre de caja
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* List of Cash Closures or Empty State matching Screenshot 2 */}
          {periodFilteredCashSessions.length === 0 ? (
            <div className="glass py-20 px-4 rounded-2xl border border-border flex flex-col items-center justify-center text-center gap-3">
              <div className="text-4xl select-none">🔎</div>
              <p className="text-sm text-muted-foreground max-w-md">
                <strong className="text-foreground font-bold">
                  No se encontraron cierres de caja con estos filtros
                </strong>{' '}
                Intenta buscar usando otros criterios
              </p>
              {canManageCash && !openCashSession && !otherStaffOpenShift && (
                <button
                  type="button"
                  onClick={() => {
                    setFeedbackError(null)
                    setOpeningAmountStr('0')
                    setOpeningDateYMD(toTimezoneYYYYMMDD(new Date(), APP_TIMEZONE))
                    setIsOpenCashModalOpen(true)
                  }}
                  className="btn btn-primary !min-h-10 px-5 text-xs rounded-xl mt-2"
                >
                  Abrir caja ahora
                </button>
              )}
            </div>
          ) : (
            <div className="glass rounded-2xl border border-border overflow-hidden">
              <div className="overflow-auto max-h-[68dvh] overscroll-contain">
                <table className="w-full text-left border-separate border-spacing-0 min-w-[820px] text-sm">
                  <thead>
                    <tr className="text-xs font-semibold text-muted-foreground">
                      <th className="sticky top-0 left-0 z-30 bg-[#141621] border-b border-r border-white/10 py-3.5 px-3 sm:px-4 w-[185px] min-w-[185px] sm:w-[220px] sm:min-w-[220px] shadow-[4px_0_12px_-4px_rgba(0,0,0,0.65)]">
                        Estado / Apertura
                      </th>
                      <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-3 min-w-[130px]">
                        Cierre
                      </th>
                      <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-3 min-w-[110px]">
                        Base inicial
                      </th>
                      <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-3 min-w-[125px]">
                        Ventas efectivo
                      </th>
                      <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-3 min-w-[135px]">
                        Efectivo esperado
                      </th>
                      <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-3 min-w-[130px]">
                        Efectivo contado
                      </th>
                      <th className="sticky top-0 z-20 bg-[#141621] border-b border-border py-3.5 px-4 min-w-[115px] text-right">
                        Diferencia
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {periodFilteredCashSessions.map((session) => {
                      const isOpen = session.status === 'open'
                      const diff = Number(session.difference_amount ?? 0)

                      return (
                        <tr
                          key={session.id}
                          onClick={() => setSelectedCashSessionDetail(session)}
                          className="hover:bg-white/[0.03] transition-colors cursor-pointer group"
                        >
                          <td className="sticky left-0 z-10 bg-[#10121b] group-hover:bg-[#171925] transition-colors border-b border-r border-white/10 py-3.5 px-3 sm:px-4 w-[185px] min-w-[185px] sm:w-[220px] sm:min-w-[220px] shadow-[4px_0_12px_-4px_rgba(0,0,0,0.65)]">
                            <div className="flex flex-col gap-0.5">
                              <div className="flex items-center gap-2">
                                {isOpen ? (
                                  <span className="badge badge-active !text-[10px]">
                                    Abierta
                                  </span>
                                ) : (
                                  <span className="badge badge-no-plan !text-[10px]">
                                    Cerrada
                                  </span>
                                )}
                                <span className="font-semibold text-xs">
                                  {formatTreintaDateTime(session.opened_at)}
                                </span>
                              </div>
                              <span className="text-[11px] text-muted-foreground truncate">
                                Abierta por: {session.opened_by_staff?.name || 'Staff'}
                              </span>
                            </div>
                          </td>

                          <td className="border-b border-border py-3.5 px-3 text-xs">
                            {session.closed_at ? (
                              <div className="flex flex-col">
                                <span className="text-foreground font-medium">
                                  {formatTreintaDateTime(session.closed_at)}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  Por: {session.closed_by_staff?.name || 'Staff'}
                                </span>
                              </div>
                            ) : (
                              <span className="text-warning font-semibold">En curso</span>
                            )}
                          </td>

                          <td className="border-b border-border py-3.5 px-3 font-medium tabular-nums whitespace-nowrap">
                            C${formatMoney(session.opening_amount)}
                          </td>

                          <td className="border-b border-border py-3.5 px-3 font-medium text-success tabular-nums whitespace-nowrap">
                            {isOpen
                              ? `C$${formatMoney(currentShiftMetrics.cashSales)}`
                              : `C$${formatMoney(session.cash_sales_total)}`}
                          </td>

                          <td className="border-b border-border py-3.5 px-3 font-bold tabular-nums whitespace-nowrap">
                            {isOpen
                              ? `C$${formatMoney(currentShiftMetrics.expectedCash)}`
                              : `C$${formatMoney(session.expected_cash_amount)}`}
                          </td>

                          <td className="border-b border-border py-3.5 px-3 font-bold tabular-nums whitespace-nowrap">
                            {session.counted_cash_amount !== null
                              ? `C$${formatMoney(session.counted_cash_amount)}`
                              : '—'}
                          </td>

                          <td className="border-b border-border py-3.5 px-4 text-right font-bold tabular-nums whitespace-nowrap">
                            {session.difference_amount !== null ? (
                              <span
                                className={
                                  diff < 0
                                    ? 'text-error'
                                    : diff > 0
                                    ? 'text-warning'
                                    : 'text-success'
                                }
                              >
                                {diff > 0 ? '+' : ''}C${formatMoney(diff)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ─── MODAL: ABRIR CAJA ─── */}
      {isOpenCashModalOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="open-cash-title"
        >
          <div className="bg-[#12131c] border border-border w-full max-w-md rounded-2xl shadow-2xl p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 id="open-cash-title" className="text-lg font-bold">
                  Abrir caja
                </h2>
                <p className="text-xs text-muted-foreground">
                  Ingresa el monto base de efectivo con el que inicias turno
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpenCashModalOpen(false)}
                className="text-muted-foreground hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleOpenCashRegister} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="opening_amount" className="text-sm font-semibold">
                  Base inicial en efectivo (C$) *
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-4 text-base font-bold text-muted-foreground">
                    C$
                  </span>
                  <input
                    id="opening_amount"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={openingAmountStr}
                    onChange={(e) => setOpeningAmountStr(e.target.value)}
                    className="input pl-11 text-lg font-bold"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="opening_date" className="text-sm font-semibold">
                  Fecha de apertura *
                </label>
                <input
                  id="opening_date"
                  type="date"
                  required
                  max={toTimezoneYYYYMMDD(new Date(), APP_TIMEZONE)}
                  value={openingDateYMD}
                  onChange={(e) => setOpeningDateYMD(e.target.value)}
                  className="input text-sm"
                />
                {openingDateYMD &&
                  openingDateYMD !== toTimezoneYYYYMMDD(new Date(), APP_TIMEZONE) && (
                    <p className="text-xs text-muted-foreground">
                      La caja se registrará como abierta desde el inicio de ese día.
                    </p>
                  )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="opening_notes" className="text-sm font-semibold">
                  Observaciones (Opcional)
                </label>
                <textarea
                  id="opening_notes"
                  rows={2}
                  value={openingNotes}
                  onChange={(e) => setOpeningNotes(e.target.value)}
                  placeholder="Ej. Turno de la mañana..."
                  className="input min-h-[70px] py-2.5 text-sm resize-y"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCashPending}
                  onClick={() => setIsOpenCashModalOpen(false)}
                  className="btn btn-ghost flex-1 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCashPending}
                  className="btn btn-primary flex-1 rounded-xl shadow-lg shadow-accent/25"
                >
                  {isCashPending ? 'Abriendo...' : 'Abrir caja'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: EDITAR CAJA ABIERTA ─── */}
      {isEditCashModalOpen && openCashSession && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-cash-title"
        >
          <div className="bg-[#12131c] border border-border w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl shadow-2xl p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 id="edit-cash-title" className="text-lg font-bold">
                  Editar caja abierta
                </h2>
                <p className="text-xs text-muted-foreground">
                  Abierta el {formatTreintaDateTime(openCashSession.opened_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditCashModalOpen(false)}
                className="text-muted-foreground hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            {editCashError && (
              <div className="bg-error/15 border border-error/30 text-error px-3.5 py-2.5 rounded-xl text-xs font-medium">
                {editCashError}
              </div>
            )}

            <form onSubmit={handleSaveOpenCashEdit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="edit_opening_cash" className="text-sm font-semibold">
                  Base inicial en efectivo (C$) *
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-4 text-base font-bold text-muted-foreground">
                    C$
                  </span>
                  <input
                    id="edit_opening_cash"
                    type="number"
                    step="0.01"
                    min="0"
                    inputMode="decimal"
                    required
                    value={editCashOpeningStr}
                    onChange={(e) => setEditCashOpeningStr(e.target.value)}
                    className="input pl-11 text-lg font-bold tabular-nums"
                  />
                </div>
                <div className="flex justify-between text-xs mt-1 px-1">
                  <span className="text-muted-foreground">
                    Nuevo efectivo esperado en caja:
                  </span>
                  <strong className="text-accent tabular-nums">
                    C$
                    {formatMoney(
                      Math.max(0, parseFloat(editCashOpeningStr) || 0) +
                        currentShiftMetrics.cashSales -
                        currentShiftMetrics.cashExpenses
                    )}
                  </strong>
                </div>
              </div>

              {canViewFullBalance && staffList.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="edit_cash_opened_by" className="text-sm font-semibold">
                    Responsable del turno
                  </label>
                  <select
                    id="edit_cash_opened_by"
                    value={editCashOpenedById}
                    onChange={(e) => setEditCashOpenedById(e.target.value)}
                    className="input text-sm cursor-pointer"
                  >
                    {editCashOpenedById &&
                      !staffList.some((st) => st.id === editCashOpenedById) && (
                        <option value={editCashOpenedById}>
                          {editCashOpenedByFallback?.id === editCashOpenedById
                            ? editCashOpenedByFallback.name
                            : 'Empleado'}{' '}
                          (inactivo)
                        </option>
                      )}
                    {staffList.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="edit_cash_notes" className="text-sm font-semibold">
                  Notas (Opcional)
                </label>
                <textarea
                  id="edit_cash_notes"
                  rows={2}
                  value={editCashNotes}
                  onChange={(e) => setEditCashNotes(e.target.value)}
                  placeholder="Observaciones sobre la apertura o ajuste..."
                  className="input min-h-[70px] py-2.5 text-sm resize-y"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCashPending}
                  onClick={() => setIsEditCashModalOpen(false)}
                  className="btn btn-ghost flex-1 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCashPending}
                  className="btn btn-primary flex-1 rounded-xl shadow-lg shadow-accent/25"
                >
                  {isCashPending ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: CERRAR CAJA ─── */}
      {isCloseCashModalOpen && openCashSession && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-cash-title"
        >
          <div className="bg-[#12131c] border border-border w-full max-w-md rounded-2xl shadow-2xl p-6 flex flex-col gap-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 id="close-cash-title" className="text-lg font-bold">
                  Cierre de caja
                </h2>
                <p className="text-xs text-muted-foreground">
                  Abierta el {formatTreintaDateTime(openCashSession.opened_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCloseCashModalOpen(false)}
                className="text-muted-foreground hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            {/* Summary of current shift */}
            <div className="p-4 rounded-2xl bg-black/40 border border-border flex flex-col gap-2 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Base inicial en efectivo:</span>
                <span className="font-semibold text-foreground">
                  C${formatMoney(currentShiftMetrics.openingAmount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  Ventas cobradas en efectivo:
                </span>
                <span className="font-semibold text-success">
                  +C${formatMoney(currentShiftMetrics.cashSales)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  Gastos pagados en efectivo:
                </span>
                <span className="font-semibold text-error">
                  -C${formatMoney(currentShiftMetrics.cashExpenses)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  Ventas por otros medios (Tarjeta, Transferencia, etc.):
                </span>
                <span className="font-semibold text-foreground">
                  C${formatMoney(currentShiftMetrics.otherSales)}
                </span>
              </div>
              <div className="h-px bg-border my-1" />
              <div className="flex justify-between text-sm font-black">
                <span>Efectivo esperado en caja:</span>
                <span className="text-accent">
                  C${formatMoney(currentShiftMetrics.expectedCash)}
                </span>
              </div>
            </div>

            <form onSubmit={handleCloseCashRegister} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="counted_cash" className="text-sm font-semibold">
                  Efectivo real contado en caja (C$) *
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-4 text-base font-bold text-muted-foreground">
                    C$
                  </span>
                  <input
                    id="counted_cash"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={countedCashStr}
                    onChange={(e) => setCountedCashStr(e.target.value)}
                    placeholder="0.00"
                    className="input pl-11 text-lg font-bold"
                  />
                </div>

                {/* Live difference indicator */}
                {countedCashStr !== '' && !isNaN(parseFloat(countedCashStr)) && (
                  <div className="flex justify-between text-xs mt-1 px-1">
                    <span className="text-muted-foreground">Diferencia:</span>
                    {(() => {
                      const diff = Number(
                        (
                          parseFloat(countedCashStr) - currentShiftMetrics.expectedCash
                        ).toFixed(2)
                      )
                      return (
                        <strong
                          className={
                            diff < 0
                              ? 'text-error'
                              : diff > 0
                              ? 'text-warning'
                              : 'text-success'
                          }
                        >
                          {diff > 0 ? '+' : ''}C${formatMoney(diff)}{' '}
                          {diff === 0
                            ? '(Cuadre exacto)'
                            : diff < 0
                            ? '(Faltante)'
                            : '(Sobrante)'}
                        </strong>
                      )
                    })()}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="closing_notes" className="text-sm font-semibold">
                  Notas de cierre (Opcional)
                </label>
                <textarea
                  id="closing_notes"
                  rows={2}
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Observaciones del cierre o justificación de diferencia..."
                  className="input min-h-[70px] py-2.5 text-sm resize-y"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={isCashPending}
                  onClick={() => setIsCloseCashModalOpen(false)}
                  className="btn btn-ghost flex-1 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCashPending}
                  className="btn btn-primary flex-1 rounded-xl shadow-lg shadow-accent/25"
                >
                  {isCashPending ? 'Cerrando caja...' : 'Confirmar cierre'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ─── MODAL: DETALLE DE CIERRE DE CAJA ─── */}
      {selectedCashSessionDetail && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#12131c] border border-border w-full max-w-md rounded-2xl shadow-2xl p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold">Detalle de caja</h3>
                  {selectedCashSessionDetail.status === 'open' ? (
                    <span className="badge badge-active !text-[10px]">Abierta</span>
                  ) : (
                    <span className="badge badge-no-plan !text-[10px]">Cerrada</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Apertura: {formatTreintaDateTime(selectedCashSessionDetail.opened_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCashSessionDetail(null)}
                className="text-muted-foreground hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col gap-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Abierta por:</span>
                <span className="font-semibold">
                  {selectedCashSessionDetail.opened_by_staff?.name || 'Staff'}
                </span>
              </div>
              {selectedCashSessionDetail.closed_at && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Fecha de cierre:</span>
                    <span className="font-semibold">
                      {formatTreintaDateTime(selectedCashSessionDetail.closed_at)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cerrada por:</span>
                    <span className="font-semibold">
                      {selectedCashSessionDetail.closed_by_staff?.name || 'Staff'}
                    </span>
                  </div>
                </>
              )}
              <div className="h-px bg-border my-1" />
              <div className="flex justify-between">
                <span className="text-muted-foreground">Base inicial:</span>
                <span className="font-bold">
                  C${formatMoney(selectedCashSessionDetail.opening_amount)}
                </span>
              </div>
              {(() => {
                const isLiveOpenDetail =
                  selectedCashSessionDetail.status === 'open' &&
                  openCashSession?.id === selectedCashSessionDetail.id
                const detailCashSales = isLiveOpenDetail
                  ? currentShiftMetrics.cashSales
                  : selectedCashSessionDetail.cash_sales_total
                const detailCashExpenses = isLiveOpenDetail
                  ? currentShiftMetrics.cashExpenses
                  : (selectedCashSessionDetail.cash_expenses_total ?? 0)
                const detailOtherSales = isLiveOpenDetail
                  ? currentShiftMetrics.otherSales
                  : selectedCashSessionDetail.other_sales_total
                const detailTotalSales = isLiveOpenDetail
                  ? currentShiftMetrics.totalSales
                  : selectedCashSessionDetail.total_sales
                const detailExpectedCash = isLiveOpenDetail
                  ? currentShiftMetrics.expectedCash
                  : selectedCashSessionDetail.expected_cash_amount

                return (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Ventas en efectivo:</span>
                      <span className="font-bold text-success tabular-nums">
                        +C${formatMoney(detailCashSales)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Gastos en efectivo:</span>
                      <span className="font-bold text-error tabular-nums">
                        -C${formatMoney(detailCashExpenses)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Ventas otros medios:</span>
                      <span className="font-bold tabular-nums">
                        C${formatMoney(detailOtherSales)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Total ventas del turno:</span>
                      <span className="font-bold tabular-nums">
                        C${formatMoney(detailTotalSales)}
                      </span>
                    </div>
                    <div className="h-px bg-border my-1" />
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Efectivo esperado:</span>
                      <span className="font-bold tabular-nums">
                        C${formatMoney(detailExpectedCash)}
                      </span>
                    </div>
                  </>
                )
              })()}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Efectivo contado:</span>
                <span className="font-bold">
                  {selectedCashSessionDetail.counted_cash_amount !== null
                    ? `C$${formatMoney(selectedCashSessionDetail.counted_cash_amount)}`
                    : '—'}
                </span>
              </div>
              {selectedCashSessionDetail.difference_amount !== null && (
                <div className="flex justify-between text-sm font-black pt-1">
                  <span>Diferencia:</span>
                  <span
                    className={
                      selectedCashSessionDetail.difference_amount < 0
                        ? 'text-error'
                        : selectedCashSessionDetail.difference_amount > 0
                        ? 'text-warning'
                        : 'text-success'
                    }
                  >
                    {selectedCashSessionDetail.difference_amount > 0 ? '+' : ''}
                    C${formatMoney(selectedCashSessionDetail.difference_amount)}
                  </span>
                </div>
              )}
              {selectedCashSessionDetail.notes && (
                <div className="flex flex-col gap-1 pt-2">
                  <span className="text-muted-foreground">Notas:</span>
                  <div className="p-2.5 rounded-xl bg-surface border border-border text-foreground">
                    {selectedCashSessionDetail.notes}
                  </div>
                </div>
              )}
            </div>

            {isConfirmingReopenCash && selectedCashSessionDetail.status === 'closed' ? (
              <div className="rounded-xl bg-warning/10 border border-warning/35 p-3.5 flex flex-col gap-3">
                <p className="text-xs font-semibold text-warning">
                  ¿Reabrir este turno de caja? Volverá a estado Abierta y podrás registrar o
                  ajustar movimientos antes de cerrarla nuevamente.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isCashPending}
                    onClick={() => setIsConfirmingReopenCash(false)}
                    className="btn btn-ghost !min-h-9 px-3.5 text-xs rounded-xl"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isCashPending}
                    onClick={() => handleReopenCashRegister(selectedCashSessionDetail.id)}
                    className="btn !min-h-9 px-4 text-xs font-bold rounded-xl bg-warning text-black hover:bg-warning/90"
                  >
                    {isCashPending ? 'Reabriendo...' : 'Sí, reabrir caja'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2 pt-2">
                {selectedCashSessionDetail.status === 'closed' &&
                  canReopenCash &&
                  (openCashSession || otherStaffOpenShift) && (
                    <p className="text-[11px] text-muted-foreground">
                      Cierra la caja abierta actual para poder reabrir este turno.
                    </p>
                  )}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {selectedCashSessionDetail.status === 'open' &&
                      canEditCash &&
                      openCashSession &&
                      openCashSession.id === selectedCashSessionDetail.id && (
                        <button
                          type="button"
                          onClick={() => openEditCashModal(openCashSession)}
                          className="btn btn-primary !min-h-10 px-4 text-xs rounded-xl"
                        >
                          Editar caja
                        </button>
                      )}
                    {selectedCashSessionDetail.status === 'closed' &&
                      canReopenCash &&
                      !openCashSession &&
                      !otherStaffOpenShift && (
                        <button
                          type="button"
                          onClick={() => setIsConfirmingReopenCash(true)}
                          className="btn !min-h-10 px-4 text-xs font-bold rounded-xl bg-warning/15 text-warning border border-warning/35 hover:bg-warning/25"
                        >
                          Reabrir caja
                        </button>
                      )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsConfirmingReopenCash(false)
                      setSelectedCashSessionDetail(null)
                    }}
                    className="btn btn-ghost !min-h-10 px-5 text-xs rounded-xl"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sale Detail / Edit / Delete Modal when a transaction row is clicked */}
      {selectedSaleDetail && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#12131c] border border-border w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl shadow-2xl p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold">
                    {isEditingSale
                      ? 'Editar venta'
                      : getSaleConceptTitle(selectedSaleDetail)}
                  </h3>
                  {!isEditingSale &&
                    (selectedSaleDetail.payment_status === 'credit' ? (
                      <span className="badge badge-warning !text-[10px]">Por cobrar</span>
                    ) : (
                      <span className="badge badge-active !text-[10px]">Pagada</span>
                    ))}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {formatTreintaDateTime(selectedSaleDetail.sale_date)}
                </p>
              </div>
              <button
                type="button"
                onClick={closeSaleDetailModal}
                disabled={isSavingSale || isDeletingSale}
                aria-label="Cerrar"
                className="text-muted-foreground hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            {saleModalError && (
              <div className="bg-error/15 border border-error/30 text-error px-3.5 py-2.5 rounded-xl text-xs font-medium">
                {saleModalError}
              </div>
            )}

            {isEditingSale ? (
              <form onSubmit={handleSaveSaleEdit} className="flex flex-col gap-3.5 text-xs">
                <div className="flex flex-col gap-1">
                  <label className="text-muted-foreground font-semibold">
                    Nombre del comprobante (opcional)
                  </label>
                  <input
                    type="text"
                    value={editReceiptName}
                    onChange={(e) => setEditReceiptName(e.target.value)}
                    placeholder={getSaleConceptTitle(selectedSaleDetail)}
                    className="input !min-h-10 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-muted-foreground font-semibold">Fecha</label>
                    <input
                      type="date"
                      value={editSaleDateYMD}
                      onChange={(e) => setEditSaleDateYMD(e.target.value)}
                      required
                      className="input !min-h-10 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-muted-foreground font-semibold">Estado</label>
                    <select
                      value={editPaymentStatus}
                      onChange={(e) =>
                        setEditPaymentStatus(e.target.value as SalePaymentStatus)
                      }
                      className="input !min-h-10 py-1.5 text-xs"
                    >
                      <option value="paid">Pagada</option>
                      <option value="credit">Por cobrar (Crédito)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-muted-foreground font-semibold">
                      Medio de pago
                    </label>
                    <select
                      value={editPaymentMethodId}
                      onChange={(e) => setEditPaymentMethodId(e.target.value)}
                      required
                      className="input !min-h-10 py-1.5 text-xs"
                    >
                      {paymentMethods.map((pm) => (
                        <option key={pm.id} value={pm.id}>
                          {pm.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-muted-foreground font-semibold">
                      Cantidad de pagos
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={editInstallmentsCount}
                      onChange={(e) => setEditInstallmentsCount(e.target.value)}
                      className="input !min-h-10 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {editSelectedPaymentMethod?.key === 'other' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-muted-foreground font-semibold">
                      Especificar medio de pago
                    </label>
                    <input
                      type="text"
                      value={editCustomPaymentMethod}
                      onChange={(e) => setEditCustomPaymentMethod(e.target.value)}
                      placeholder="Ej. Cheque, transferencia..."
                      className="input !min-h-10 py-1.5 text-xs"
                    />
                  </div>
                )}

                {staffList.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <label className="text-muted-foreground font-semibold">
                      Vendedor asignado
                    </label>
                    <select
                      value={editAssignedStaffId}
                      onChange={(e) => setEditAssignedStaffId(e.target.value)}
                      className="input !min-h-10 py-1.5 text-xs"
                    >
                      {editAssignedStaffId &&
                        !staffList.some((st) => st.id === editAssignedStaffId) && (
                          <option value={editAssignedStaffId}>
                            {selectedSaleDetail.assigned_staff?.id === editAssignedStaffId
                              ? selectedSaleDetail.assigned_staff.name
                              : 'Empleado'}{' '}
                            (inactivo)
                          </option>
                        )}
                      {staffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex flex-col gap-1">
                  <label className="text-muted-foreground font-semibold">Cliente</label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditClientListOpen((prev) => !prev)
                      setEditClientSearch('')
                    }}
                    aria-expanded={isEditClientListOpen}
                    className="input !min-h-10 py-1.5 text-xs text-left flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span
                      className={`truncate ${
                        editSelectedClient ? 'text-foreground font-medium' : 'text-muted-foreground'
                      }`}
                    >
                      {editSelectedClient
                        ? `${editSelectedClient.name} — ${editSelectedClient.username}`
                        : 'Cliente general (Sin seleccionar)'}
                    </span>
                    <span
                      className={`text-muted-foreground transition-transform ${
                        isEditClientListOpen ? 'rotate-180' : ''
                      }`}
                    >
                      ▼
                    </span>
                  </button>
                  {isEditClientListOpen && (
                    <div className="mt-1 bg-[#151722] border border-border-strong rounded-xl overflow-hidden flex flex-col">
                      <div className="p-2 border-b border-border bg-black/30">
                        <input
                          type="text"
                          autoFocus
                          value={editClientSearch}
                          onChange={(e) => setEditClientSearch(e.target.value)}
                          placeholder="Buscar cliente por nombre, código o teléfono..."
                          className="w-full bg-surface border border-border focus:border-accent rounded-lg px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted focus:outline-none"
                        />
                      </div>
                      <div role="listbox" className="max-h-44 overflow-y-auto divide-y divide-white/5">
                        <button
                          type="button"
                          role="option"
                          aria-selected={!editMemberId}
                          onClick={() => {
                            setEditMemberId('')
                            setIsEditClientListOpen(false)
                          }}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between cursor-pointer ${
                            !editMemberId
                              ? 'bg-accent/20 text-accent font-bold'
                              : 'text-muted-foreground hover:bg-white/5 hover:text-foreground'
                          }`}
                        >
                          <span>Cliente general (Sin seleccionar)</span>
                          {!editMemberId && <span>✓</span>}
                        </button>
                        {editFilteredClients.length === 0 ? (
                          <div className="px-3 py-3 text-center text-xs text-muted-foreground">
                            No se encontraron clientes con &ldquo;{editClientSearch}&rdquo;
                          </div>
                        ) : (
                          editFilteredClients.map((client) => {
                            const isSelected = editMemberId === client.member_id
                            return (
                              <button
                                key={client.member_id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  setEditMemberId(client.member_id)
                                  setIsEditClientListOpen(false)
                                }}
                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between cursor-pointer ${
                                  isSelected
                                    ? 'bg-accent/20 text-accent font-bold'
                                    : 'text-foreground hover:bg-white/5'
                                }`}
                              >
                                <div className="flex flex-col min-w-0">
                                  <span className="truncate font-medium">{client.name}</span>
                                  <span className="text-[11px] text-muted-foreground">
                                    {client.username}
                                    {client.phone ? ` • ${client.phone}` : ''}
                                  </span>
                                </div>
                                {isSelected && <span className="ml-2">✓</span>}
                              </button>
                            )
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-border pt-3 flex flex-col gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Ítems de la venta
                  </span>
                  <div className="flex flex-col gap-2 max-h-48 overflow-y-auto pr-0.5">
                    {editItems.map((item, idx) => {
                      const lineTotal =
                        Math.max(0, parseFloat(item.quantity) || 0) *
                        Math.max(0, parseFloat(item.unitPrice) || 0)
                      return (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-xl bg-surface border border-border flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            {selectedSaleDetail.sale_type === 'free' ? (
                              <input
                                type="text"
                                value={item.productName}
                                onChange={(e) =>
                                  setEditItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, productName: e.target.value }
                                        : it
                                    )
                                  )
                                }
                                placeholder="Concepto"
                                className="input !min-h-8 py-1 text-xs flex-1"
                              />
                            ) : (
                              <span className="font-semibold text-foreground truncate">
                                {item.productName}
                              </span>
                            )}
                            {editItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditItems((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                title="Quitar ítem"
                                className="text-muted-foreground hover:text-error px-1.5 py-0.5 rounded transition-colors"
                              >
                                ✕
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-3 gap-2 items-end">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-[10px] text-muted-foreground">
                                Cantidad
                              </span>
                              <input
                                type="number"
                                step="any"
                                min="0.01"
                                value={item.quantity}
                                onChange={(e) =>
                                  setEditItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, quantity: e.target.value }
                                        : it
                                    )
                                  )
                                }
                                className="input !min-h-8 py-1 text-xs"
                              />
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-[10px] text-muted-foreground">
                                Precio (C$)
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={item.unitPrice}
                                onChange={(e) =>
                                  setEditItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, unitPrice: e.target.value }
                                        : it
                                    )
                                  )
                                }
                                className="input !min-h-8 py-1 text-xs"
                              />
                            </div>
                            <div className="text-right pb-1.5">
                              <span className="text-[10px] text-muted-foreground block">
                                Subtotal
                              </span>
                              <span className="font-bold text-foreground">
                                C${formatMoney(lineTotal)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 items-end border-t border-border pt-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-muted-foreground font-semibold">
                      Descuento (C$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editDiscount}
                      onChange={(e) => setEditDiscount(e.target.value)}
                      className="input !min-h-10 py-1.5 text-xs"
                    />
                  </div>
                  <div className="text-right pb-1">
                    <span className="text-[11px] text-muted-foreground block">
                      Total actualizado
                    </span>
                    <span className="text-lg font-black text-success">
                      C${formatMoney(editComputedTotal)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-muted-foreground font-semibold">
                    Detalle del comprobante (opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={editReceiptDetails}
                    onChange={(e) => setEditReceiptDetails(e.target.value)}
                    placeholder="Notas adicionales..."
                    className="input !min-h-[60px] py-2 text-xs resize-none"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={isSavingSale}
                    onClick={() => {
                      setIsEditingSale(false)
                      setSaleModalError(null)
                    }}
                    className="btn btn-ghost !min-h-10 px-4 text-xs rounded-xl"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingSale}
                    className="btn btn-primary !min-h-10 px-5 text-xs rounded-xl"
                  >
                    {isSavingSale ? 'Guardando...' : 'Guardar cambios'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="flex flex-col gap-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cliente:</span>
                    <span className="font-semibold text-foreground">
                      {selectedSaleDetail.member
                        ? `${selectedSaleDetail.member.name} (${selectedSaleDetail.member.username})`
                        : 'Cliente general'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Medio de pago:</span>
                    <span className="font-semibold text-foreground">
                      {selectedSaleDetail.payment_method?.name || 'Efectivo'}
                      {selectedSaleDetail.custom_payment_method
                        ? ` (${selectedSaleDetail.custom_payment_method})`
                        : ''}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cantidad de pagos:</span>
                    <span className="font-semibold text-foreground">
                      {selectedSaleDetail.installments_count}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Vendedor asignado:</span>
                    <span className="font-semibold text-foreground">
                      {selectedSaleDetail.assigned_staff?.name || 'Staff'}
                    </span>
                  </div>
                  {selectedSaleDetail.receipt_details && (
                    <div className="flex flex-col gap-0.5 pt-1">
                      <span className="text-muted-foreground">Detalle del comprobante:</span>
                      <span className="text-foreground bg-surface p-2 rounded-lg border border-border">
                        {selectedSaleDetail.receipt_details}
                      </span>
                    </div>
                  )}
                </div>

                <div className="border-t border-border pt-3 flex flex-col gap-2">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Detalle de venta
                  </span>
                  <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                    {selectedSaleDetail.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between text-xs py-1"
                      >
                        <span>
                          <strong>{item.quantity}x</strong> {item.product_name}
                        </span>
                        <span className="font-semibold">
                          C${formatMoney(item.subtotal)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {selectedSaleDetail.discount > 0 && (
                    <div className="flex justify-between text-xs text-warning pt-1 border-t border-white/5">
                      <span>Descuento</span>
                      <span>-C${formatMoney(selectedSaleDetail.discount)}</span>
                    </div>
                  )}

                  <div className="flex justify-between text-base font-black pt-2 border-t border-border">
                    <span>Total</span>
                    <span className="text-success">
                      C${formatMoney(selectedSaleDetail.total)}
                    </span>
                  </div>
                </div>

                {isConfirmingDeleteSale ? (
                  <div className="rounded-xl bg-error/10 border border-error/30 p-3.5 flex flex-col gap-3">
                    <p className="text-xs font-semibold text-error">
                      ¿Estás seguro de que deseas eliminar esta venta?
                    </p>
                    {selectedSaleDetail.sale_type === 'products' && (
                      <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={restoreStockOnDelete}
                          onChange={(e) => setRestoreStockOnDelete(e.target.checked)}
                          className="w-4 h-4 accent-accent rounded cursor-pointer"
                        />
                        <span>Restaurar stock de productos al inventario</span>
                      </label>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isDeletingSale}
                        onClick={() => {
                          setIsConfirmingDeleteSale(false)
                          setSaleModalError(null)
                        }}
                        className="btn btn-ghost !min-h-9 px-3.5 text-xs rounded-xl"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isDeletingSale}
                        onClick={handleDeleteSale}
                        className="btn btn-error !min-h-9 px-4 text-xs rounded-xl"
                      >
                        {isDeletingSale ? 'Eliminando...' : 'Sí, eliminar'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5 pt-2">
                    {selectedSaleDetail.payment_status === 'credit' && canEditSales && (
                      <button
                        type="button"
                        disabled={isMarkingPaid}
                        onClick={() => handleMarkAsPaid(selectedSaleDetail.id)}
                        className="btn btn-success !min-h-10 px-4 text-xs rounded-xl w-full"
                      >
                        {isMarkingPaid ? 'Procesando...' : '✓ Marcar como cobrada (Pagada)'}
                      </button>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {canEditSales && (
                          <button
                            type="button"
                            onClick={() => startEditingSale(selectedSaleDetail)}
                            className="btn btn-primary !min-h-10 px-4 text-xs rounded-xl"
                          >
                            Editar
                          </button>
                        )}
                        {canDeleteSales && (
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreStockOnDelete(true)
                              setSaleModalError(null)
                              setIsConfirmingDeleteSale(true)
                            }}
                            className="btn !min-h-10 px-4 text-xs rounded-xl bg-error/15 text-error border border-error/30 hover:bg-error/25"
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={closeSaleDetailModal}
                        className="btn btn-ghost !min-h-10 px-5 text-xs rounded-xl"
                      >
                        Cerrar
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {/* Expense Detail / Pay / Delete Modal */}
      {selectedExpenseDetail && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#12131c] border border-border w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl shadow-2xl p-6 flex flex-col gap-4">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-bold">{selectedExpenseDetail.concept}</h3>
                  {selectedExpenseDetail.payment_status === 'credit' ? (
                    <span className="badge badge-warning !text-[10px]">Por pagar</span>
                  ) : (
                    <span className="badge badge-expired !text-[10px]">Pagado</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {formatTreintaDateTime(selectedExpenseDetail.expense_date)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedExpenseDetail(null)
                  setIsConfirmingDeleteExpense(false)
                }}
                className="text-muted-foreground hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col gap-2 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Categoría:</span>
                <span className="font-semibold text-foreground">
                  {selectedExpenseDetail.category?.name || 'Sin categoría'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Medio de pago:</span>
                <span className="font-semibold text-foreground">
                  {selectedExpenseDetail.payment_method?.name || 'Efectivo'}
                  {selectedExpenseDetail.custom_payment_method
                    ? ` (${selectedExpenseDetail.custom_payment_method})`
                    : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Responsable:</span>
                <span className="font-semibold text-foreground">
                  {selectedExpenseDetail.assigned_staff?.name || 'Staff'}
                </span>
              </div>
              {selectedExpenseDetail.notes && (
                <div className="flex flex-col gap-0.5 pt-1">
                  <span className="text-muted-foreground">Comentarios:</span>
                  <span className="text-foreground bg-surface p-2 rounded-lg border border-border">
                    {selectedExpenseDetail.notes}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-between text-base font-black pt-2 border-t border-border">
              <span>Total</span>
              <span className="text-error tabular-nums">
                -C${formatMoney(selectedExpenseDetail.total)}
              </span>
            </div>

            {isConfirmingDeleteExpense ? (
              <div className="rounded-xl bg-error/10 border border-error/30 p-3.5 flex flex-col gap-3">
                <p className="text-xs font-semibold text-error">
                  ¿Estás seguro de que deseas eliminar este gasto?
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={isExpenseActionPending}
                    onClick={() => setIsConfirmingDeleteExpense(false)}
                    className="btn btn-ghost !min-h-9 px-3.5 text-xs rounded-xl"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isExpenseActionPending}
                    onClick={() => handleDeleteExpense(selectedExpenseDetail.id)}
                    className="btn btn-error !min-h-9 px-4 text-xs rounded-xl"
                  >
                    {isExpenseActionPending ? 'Eliminando...' : 'Sí, eliminar'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 pt-2">
                {selectedExpenseDetail.payment_status === 'credit' && canCreateExpenses && (
                  <button
                    type="button"
                    disabled={isExpenseActionPending}
                    onClick={() => handleMarkExpenseAsPaid(selectedExpenseDetail.id)}
                    className="btn btn-success !min-h-10 px-4 text-xs rounded-xl w-full"
                  >
                    {isExpenseActionPending ? 'Procesando...' : '✓ Marcar como pagado'}
                  </button>
                )}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {canCreateExpenses && (
                      <Link
                        href="/expenses"
                        className="btn btn-primary !min-h-10 px-4 text-xs rounded-xl"
                      >
                        Gestionar en Gastos
                      </Link>
                    )}
                    {canDeleteExpenses && (
                      <button
                        type="button"
                        onClick={() => setIsConfirmingDeleteExpense(true)}
                        className="btn !min-h-10 px-4 text-xs rounded-xl bg-error/15 text-error border border-error/30 hover:bg-error/25"
                      >
                        Eliminar
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedExpenseDetail(null)}
                    className="btn btn-ghost !min-h-10 px-5 text-xs rounded-xl"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function BalanceExpenseRow({
  expense,
  isCredit,
  onSelect,
}: {
  expense: ExpenseWithDetails
  isCredit: boolean
  onSelect: () => void
}) {
  return (
    <tr
      onClick={onSelect}
      className="hover:bg-white/[0.03] transition-colors cursor-pointer group"
    >
      <td className="sticky left-0 z-10 bg-[#10121b] group-hover:bg-[#171925] transition-colors border-b border-r border-white/10 py-3.5 px-4 sm:px-5 w-[180px] min-w-[180px] max-w-[180px] sm:w-auto sm:min-w-[240px] sm:max-w-none shadow-[4px_0_12px_-4px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 ${
              isCredit
                ? 'bg-warning/15 text-warning'
                : 'bg-error/15 text-error'
            }`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-semibold text-xs sm:text-sm text-foreground truncate">
              {expense.concept}
            </span>
            <span className="text-[11px] sm:text-xs text-muted-foreground truncate max-w-[120px] sm:max-w-md">
              {expense.category?.name || 'Sin categoría'}
              {expense.assigned_staff ? ` • ${expense.assigned_staff.name}` : ''}
            </span>
          </div>
        </div>
      </td>

      <td className="border-b border-border py-3.5 px-4 font-bold whitespace-nowrap tabular-nums">
        <span className={isCredit ? 'text-warning' : 'text-error'}>
          -C${formatMoney(expense.total)}
        </span>
      </td>

      <td className="border-b border-border py-3.5 px-4 text-foreground whitespace-nowrap">
        {expense.payment_method?.name || 'Efectivo'}
        {expense.custom_payment_method ? ` (${expense.custom_payment_method})` : ''}
      </td>

      <td className="border-b border-border py-3.5 px-5 text-muted-foreground whitespace-nowrap">
        {formatTreintaDateTime(expense.expense_date)}
      </td>
    </tr>
  )
}

function BalanceSaleRow({
  sale,
  isCredit,
  onSelect,
}: {
  sale: SaleWithDetails
  isCredit: boolean
  onSelect: () => void
}) {
  const conceptTitle = getSaleConceptTitle(sale)
  const itemsSummary = sale.items
    .map((i) => `${i.quantity}x ${i.product_name}`)
    .join(', ')

  return (
    <tr
      onClick={onSelect}
      className="hover:bg-white/[0.03] transition-colors cursor-pointer group"
    >
      <td className="sticky left-0 z-10 bg-[#10121b] group-hover:bg-[#171925] transition-colors border-b border-r border-white/10 py-3.5 px-4 sm:px-5 w-[180px] min-w-[180px] max-w-[180px] sm:w-auto sm:min-w-[240px] sm:max-w-none shadow-[4px_0_12px_-4px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 ${
              isCredit
                ? 'bg-warning/15 text-warning'
                : 'bg-success/15 text-success'
            }`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect width="20" height="12" x="2" y="6" rx="2" />
              <circle cx="12" cy="12" r="2" />
              <path d="M6 12h.01M18 12h.01" />
            </svg>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-semibold text-xs sm:text-sm text-foreground truncate">
              {conceptTitle}
            </span>
            <span className="text-[11px] sm:text-xs text-muted-foreground truncate max-w-[120px] sm:max-w-md">
              {itemsSummary}
              {sale.member ? ` • ${sale.member.name}` : ''}
            </span>
          </div>
        </div>
      </td>

      <td className="border-b border-border py-3.5 px-4 font-bold whitespace-nowrap tabular-nums">
        <span className={isCredit ? 'text-warning' : 'text-foreground'}>
          C${formatMoney(sale.total)}
        </span>
      </td>

      <td className="border-b border-border py-3.5 px-4 text-foreground whitespace-nowrap">
        {sale.payment_method?.name || 'Efectivo'}
        {sale.custom_payment_method ? ` (${sale.custom_payment_method})` : ''}
      </td>

      <td className="border-b border-border py-3.5 px-5 text-muted-foreground whitespace-nowrap">
        {formatTreintaDateTime(sale.sale_date)}
      </td>
    </tr>
  )
}
