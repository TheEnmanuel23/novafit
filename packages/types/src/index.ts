// ─── Plans ────────────────────────────────────────────────────────────────────

export interface Plan {
  id: string;
  key: string;
  description: string;
  visits_included: number;
  price: number;
  max_balance: number;
  expiration_days: number;
  active: boolean;
  created_at: string;
}

// ─── Members ─────────────────────────────────────────────────────────────────

export interface Member {
  id: string;
  member_id: string;
  name: string;
  phone: string | null;
  email?: string | null;
  address?: string | null;
  date_of_birth?: string | null;
  password_reset_allowed?: boolean;
  whatsapp_opt_in?: boolean;
  whatsapp_reminders?: boolean;
  whatsapp_opt_in_at?: string | null;
  whatsapp_opt_in_source?: 'staff' | 'member' | 'whatsapp' | null;
  username: string; // short unique human-readable ID e.g. "ABCD-1234"
  qr_code: string | null;
  deleted: boolean;
  created_at: string;
  updated_at: string;
}

// ─── Member Plans ─────────────────────────────────────────────────────────────

export type MemberPlanStatus = 'active' | 'expired';

export interface MemberPlan {
  id: string;
  member_id: string;
  plan_id: string;
  visits_purchased: number;
  visits_used: number;
  starts_at?: string;
  expiration_date: string;
  status: MemberPlanStatus;
  /** C$ list price at purchase time; null when bought before amounts were recorded. */
  list_price?: number | null;
  /** C$ actually charged; null when bought before amounts were recorded. */
  amount_charged?: number | null;
  /** list_price - amount_charged, computed by the database. */
  discount_amount?: number | null;
  created_at: string;
  updated_at: string;
}

export interface MemberPlanWithDetails extends MemberPlan {
  plan: Plan;
  visits_remaining: number; // computed: visits_purchased - visits_used
}

// ─── Transactions ─────────────────────────────────────────────────────────────

export interface Transaction {
  id: string;
  member_id: string;
  member_plan_id: string;
  plan_id: string;
  visits_added: number;
  balance_before: number;
  balance_after: number;
  amount_paid: number;
  registered_by: string | null;
  created_at: string;
}

// ─── Attendances ─────────────────────────────────────────────────────────────

export interface Attendance {
  id: string;
  member_id: string;
  member_plan_id: string;
  balance_before: number;
  balance_after: number;
  scanned_at: string;
  registered_by: string | null;
}

// ─── RBAC ────────────────────────────────────────────────────────────────────

export type RoleName =
  | 'manage_members'
  | 'manage_staff'
  | 'manage_settings'
  | 'view_reports'
  | 'process_checkin'
  | 'process_recharge'
  | 'checkin_qr'
  | 'checkin_manual'
  | 'view_products'
  | 'create_products'
  | 'edit_products'
  | 'delete_products'
  | 'view_sales'
  | 'create_sales'
  | 'delete_sales'
  | 'view_expenses'
  | 'create_expenses'
  | 'delete_expenses'
  | 'view_balance'
  | 'manage_cash_register'
  | 'edit_cash_register'
  | 'reopen_cash_register'
  | 'manage_promotions';

export interface Role {
  id: string;
  name: RoleName;
  description: string | null;
  created_at: string;
}

// ─── Inventory ───────────────────────────────────────────────────────────────

export type ProductUnitCategory = 'count' | 'weight' | 'volume' | 'length' | 'area';

export type ProductUnit =
  | 'unit'
  | 'box'
  | 'pack'
  | 'dozen'
  | 'pair'
  | 'kg'
  | 'lb'
  | 'g'
  | 'oz'
  | 'mg'
  | 'l'
  | 'ml'
  | 'gal'
  | 'fl_oz'
  | 'm'
  | 'cm'
  | 'mm'
  | 'in'
  | 'ft'
  | 'yd'
  | 'm2'
  | 'cm2'
  | 'ft2';

export interface ProductCategory {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface ProductImage {
  id: string;
  product_id: string;
  image_url: string;
  display_order: number;
  created_at: string;
  created_by: string | null;
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  price: number;
  cost: number;
  quantity_available: number;
  low_stock_threshold: number;
  unit: ProductUnit | string;
  unit_category: ProductUnitCategory | string;
  category_id: string | null;
  show_in_catalog: boolean;
  deleted: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface ProductWithDetails extends Product {
  category: ProductCategory | null;
  images: ProductImage[];
}

export type ProductHistoryAction = 'created' | 'updated' | 'deleted';

export interface ProductHistory {
  id: string;
  product_id: string;
  action: ProductHistoryAction;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  changed_by: string | null;
  created_at: string;
  staff?: {
    id: string;
    name: string;
    username: string;
  } | null;
}

export interface Profile {
  id: string;
  name: string;
  description: string | null;
  is_system: boolean;
  created_at: string;
}

export interface ProfileRole {
  id: string;
  profile_id: string;
  role_id: string;
}

// ─── Staff ────────────────────────────────────────────────────────────────────

export interface Staff {
  id: string;
  auth_user_id: string;
  name: string;
  username: string;
  email: string;
  profile_id: string;
  deleted: boolean;
  is_active: boolean;
  is_online: boolean;
  created_at: string;
  updated_at: string;
}

export interface StaffWithProfile extends Staff {
  profile: Profile & { roles: Role[] };
}

// ─── Composite / UI helpers ───────────────────────────────────────────────────

export type MemberStatus = 'active' | 'expired' | 'low_balance' | 'scheduled' | 'no_plan';

export interface MemberWithStatus extends Member {
  active_plan: MemberPlanWithDetails | null;
  scheduled_plans?: MemberPlanWithDetails[];
  status: MemberStatus;
}

// ─── Check-in result ─────────────────────────────────────────────────────────

export type CheckInResultType = 'success' | 'no_plan' | 'expired' | 'no_visits';

export interface CheckInResult {
  type: CheckInResultType;
  member?: Member;
  balance_before?: number;
  balance_after?: number;
  expiration_date?: string;
  message: string;
}

// ─── Sales ───────────────────────────────────────────────────────────────────

export interface PaymentMethod {
  id: string;
  key: string;
  name: string;
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export type SaleType = 'products' | 'free';
export type SalePaymentStatus = 'paid' | 'credit';

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  subtotal: number;
  created_at: string;
  created_by: string | null;
}

export interface Sale {
  id: string;
  sale_type: SaleType;
  sale_date: string;
  payment_status: SalePaymentStatus;
  installments_count: number;
  payment_method_id: string | null;
  custom_payment_method: string | null;
  assigned_staff_id: string | null;
  member_id: string | null;
  subtotal: number;
  discount: number;
  total: number;
  receipt_name: string | null;
  receipt_details: string | null;
  promotion_id?: string | null;
  /** Plan paid by this sale, when it was registered while assigning a plan. */
  member_plan_id?: string | null;
  deleted: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface SaleWithDetails extends Sale {
  items: SaleItem[];
  payment_method: PaymentMethod | null;
  assigned_staff: { id: string; name: string; username: string } | null;
  creator: { id: string; name: string; username: string } | null;
  member: { id: string; member_id: string; name: string; username: string } | null;
  promotion?: { id: string; title: string } | null;
}

// ─── Cash Register Sessions (Cierres de caja) ────────────────────────────────

export type CashRegisterStatus = 'open' | 'closed';

export interface CashRegisterSession {
  id: string;
  status: CashRegisterStatus;
  opening_amount: number;
  cash_sales_total: number;
  other_sales_total: number;
  total_sales: number;
  cash_expenses_total: number;
  other_expenses_total: number;
  total_expenses: number;
  expected_cash_amount: number;
  counted_cash_amount: number | null;
  difference_amount: number | null;
  notes: string | null;
  opened_at: string;
  closed_at: string | null;
  opened_by: string | null;
  closed_by: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface CashRegisterSessionWithDetails extends CashRegisterSession {
  opened_by_staff: { id: string; name: string; username: string } | null;
  closed_by_staff: { id: string; name: string; username: string } | null;
}

// ─── Expenses (Gastos) ───────────────────────────────────────────────────────

export type ExpensePaymentStatus = 'paid' | 'credit';

export interface ExpenseCategory {
  id: string;
  name: string;
  description: string | null;
  deleted: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface Expense {
  id: string;
  category_id: string | null;
  concept: string;
  expense_date: string;
  payment_status: ExpensePaymentStatus;
  payment_method_id: string | null;
  custom_payment_method: string | null;
  assigned_staff_id: string | null;
  total: number;
  notes: string | null;
  deleted: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface ExpenseWithDetails extends Expense {
  category: ExpenseCategory | null;
  payment_method: PaymentMethod | null;
  assigned_staff: { id: string; name: string; username: string } | null;
  creator: { id: string; name: string; username: string } | null;
}

// ─── Database Gen Types ───────────────────────────────────────────────────────

export type { Database } from './database.types';

// ─── Promotions ──────────────────────────────────────────────────────────────

export type PromotionDiscountType = 'percent' | 'amount';

export interface Promotion {
  id: string;
  title: string;
  description: string | null;
  discount_type: PromotionDiscountType;
  discount_value: number;
  active: boolean;
  deleted: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface PromotionWithAudit extends Promotion {
  creator?: { id: string; name: string } | null;
  updater?: { id: string; name: string } | null;
}
