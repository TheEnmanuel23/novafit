/**
 * Allow-list of tables/columns exposed through the generic `query_table` tool.
 * Anything not listed here (auth ids, sessions, roles internals) is NOT reachable.
 */
export interface TableDef {
  description: string
  columns: string[]
  /** Has a `deleted` flag → hidden unless include_deleted=true. */
  softDelete?: boolean
  /** Default sort column (desc). */
  orderBy: string
}

const audit = ['created_at', 'updated_at', 'created_by', 'updated_by']

export const TABLES: Record<string, TableDef> = {
  members: {
    description: 'Gym members. Plan state lives in member_plans (use list_members for computed status).',
    columns: ['id', 'member_id', 'name', 'phone', 'email', 'address', 'date_of_birth', 'username', 'whatsapp_opt_in', 'whatsapp_reminders', 'deleted', ...audit],
    softDelete: true,
    orderBy: 'created_at',
  },
  plans: {
    description: 'Plan catalog. key: day | biweek | month | custom. price in C$.',
    columns: ['id', 'key', 'description', 'visits_included', 'price', 'max_balance', 'expiration_days', 'active', 'created_at'],
    orderBy: 'created_at',
  },
  member_plans: {
    description: 'A plan purchased by a member. visits_remaining = visits_purchased - visits_used. starts_at/expiration_date are calendar days stored at UTC midnight. list_price/discount_amount/amount_charged in C$ (NULL on plans bought before 2026-12-23: use transactions.amount_paid).',
    columns: ['id', 'member_id', 'plan_id', 'visits_purchased', 'visits_used', 'starts_at', 'expiration_date', 'status', 'list_price', 'discount_amount', 'amount_charged', 'created_at', 'updated_at', 'created_by', 'updated_by'],
    orderBy: 'created_at',
  },
  attendances: {
    description: 'Every gym check-in (QR/manual). registered_by NULL = kiosk.',
    columns: ['id', 'member_id', 'member_plan_id', 'balance_before', 'balance_after', 'scanned_at', 'registered_by', 'checkin_type'],
    orderBy: 'scanned_at',
  },
  transactions: {
    description: 'Plan purchases/recharges (amount_paid in C$).',
    columns: ['id', 'member_id', 'member_plan_id', 'plan_id', 'visits_added', 'balance_before', 'balance_after', 'amount_paid', 'registered_by', 'created_at'],
    orderBy: 'created_at',
  },
  products: {
    description: 'Inventory products. price/cost in C$.',
    columns: ['id', 'name', 'description', 'sku', 'barcode', 'price', 'cost', 'quantity_available', 'low_stock_threshold', 'unit', 'unit_category', 'category_id', 'show_in_catalog', 'deleted', ...audit],
    softDelete: true,
    orderBy: 'name',
  },
  product_categories: {
    description: 'Product categories.',
    columns: ['id', 'name', 'description', ...audit],
    orderBy: 'name',
  },
  product_history: {
    description: 'Audit trail of product changes (field, old/new value).',
    columns: ['id', 'product_id', 'action', 'field_name', 'old_value', 'new_value', 'changed_by', 'created_at'],
    orderBy: 'created_at',
  },
  payment_methods: {
    description: 'Payment methods (cash, card, bank_transfer, tigo_money, other).',
    columns: ['id', 'key', 'name', 'active', 'sort_order'],
    orderBy: 'sort_order',
  },
  sales: {
    description: 'POS sales header. total in C$. payment_status: paid | credit. member_id = member who bought; member_plan_id = plan paid by the sale.',
    columns: ['id', 'sale_type', 'sale_date', 'payment_status', 'installments_count', 'payment_method_id', 'custom_payment_method', 'assigned_staff_id', 'member_id', 'member_plan_id', 'subtotal', 'discount', 'total', 'receipt_name', 'receipt_details', 'deleted', ...audit],
    softDelete: true,
    orderBy: 'sale_date',
  },
  sale_items: {
    description: 'Line items of a sale (unit_cost enables profit analysis). The member is on sales.member_id, via sale_id.',
    columns: ['id', 'sale_id', 'product_id', 'product_name', 'quantity', 'unit_price', 'unit_cost', 'subtotal', 'created_at'],
    orderBy: 'created_at',
  },
  expenses: {
    description: 'Expenses (gastos). total in C$.',
    columns: ['id', 'category_id', 'concept', 'expense_date', 'payment_status', 'payment_method_id', 'custom_payment_method', 'assigned_staff_id', 'total', 'notes', 'deleted', ...audit],
    softDelete: true,
    orderBy: 'expense_date',
  },
  expense_categories: {
    description: 'Expense categories.',
    columns: ['id', 'name', 'description', 'deleted', ...audit],
    softDelete: true,
    orderBy: 'name',
  },
  cash_register_sessions: {
    description: 'Cash register shifts (cierre de caja).',
    columns: ['id', 'status', 'opening_amount', 'cash_sales_total', 'other_sales_total', 'total_sales', 'cash_expenses_total', 'other_expenses_total', 'total_expenses', 'expected_cash_amount', 'counted_cash_amount', 'difference_amount', 'notes', 'opened_at', 'closed_at', 'opened_by', 'closed_by'],
    orderBy: 'opened_at',
  },
  staff: {
    description: 'Staff accounts (no auth ids exposed).',
    columns: ['id', 'name', 'username', 'email', 'profile_id', 'is_active', 'is_online', 'deleted', 'created_at'],
    softDelete: true,
    orderBy: 'created_at',
  },
  whatsapp_messages: {
    description: 'WhatsApp message log (templates, delivery status).',
    columns: ['id', 'direction', 'member_id', 'member_plan_id', 'kind', 'template_name', 'phone', 'body', 'status', 'delivery_status', 'error', 'deleted', 'created_at'],
    softDelete: true,
    orderBy: 'created_at',
  },
  business_settings: {
    description: 'Business name/phone/address.',
    columns: ['id', 'name', 'phone', 'address', 'updated_at'],
    orderBy: 'updated_at',
  },
}

export const TABLE_NAMES = Object.keys(TABLES) as [string, ...string[]]
