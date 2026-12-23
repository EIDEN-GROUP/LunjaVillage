/**
 * Shared enumerations, role definitions and the server-enforced permission matrix.
 * Imported by the API, the dashboard and the website (server bundles it via Vite).
 */

export const PERMISSIONS = [
  'overview:read',
  'reservations:read',
  'reservations:write',
  'reservations:cancel',
  'inventory:read',
  'inventory:write',
  'rates:read',
  'rates:write',
  'guests:read',
  'guests:write',
  'guests:pii',
  'frontdesk:read',
  'frontdesk:write',
  'housekeeping:read',
  'housekeeping:write',
  'maintenance:read',
  'maintenance:write',
  'finance:read',
  'finance:write',
  'channels:read',
  'channels:write',
  'allocations:read',
  'allocations:write',
  'allocations:approve',
  'reports:read',
  'reports:export',
  'users:manage',
  'settings:manage',
  'audit:read',
  'notifications:read',
  'search:use',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_CODES = [
  'general_manager',
  'reservations_manager',
  'front_desk',
  'housekeeping_supervisor',
  'housekeeper',
  'maintenance_manager',
  'finance',
  'integration_admin',
  'auditor',
  'owner',
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const ROLE_LABELS: Record<RoleCode, string> = {
  general_manager: 'General Manager',
  reservations_manager: 'Reservations Manager',
  front_desk: 'Front Desk',
  housekeeping_supervisor: 'Housekeeping Supervisor',
  housekeeper: 'Housekeeper',
  maintenance_manager: 'Maintenance Manager',
  finance: 'Finance',
  integration_admin: 'Integration Administrator',
  auditor: 'Auditor',
  owner: 'Property Owner',
};

const ALL: Permission[] = [...PERMISSIONS];
const WITHOUT = (...excluded: Permission[]): Permission[] => ALL.filter((p) => !excluded.includes(p));

export const ROLE_PERMISSIONS: Record<RoleCode, Permission[]> = {
  general_manager: ALL,
  reservations_manager: [
    'overview:read',
    'reservations:read',
    'reservations:write',
    'reservations:cancel',
    'inventory:read',
    'inventory:write',
    'rates:read',
    'rates:write',
    'guests:read',
    'guests:write',
    'guests:pii',
    'frontdesk:read',
    'housekeeping:read',
    'maintenance:read',
    'maintenance:write',
    'reports:read',
    'reports:export',
    'channels:read',
    'audit:read',
    'notifications:read',
    'search:use',
    'allocations:read',
    'allocations:write',
    'allocations:approve',
  ],
  front_desk: [
    'overview:read',
    'reservations:read',
    'reservations:write',
    'reservations:cancel',
    'inventory:read',
    'rates:read',
    'guests:read',
    'guests:write',
    'guests:pii',
    'frontdesk:read',
    'frontdesk:write',
    'housekeeping:read',
    'maintenance:read',
    'maintenance:write',
    'finance:read',
    'finance:write',
    'notifications:read',
    'search:use',
  ],
  housekeeping_supervisor: [
    'overview:read',
    'reservations:read',
    'inventory:read',
    'guests:read',
    'housekeeping:read',
    'housekeeping:write',
    'maintenance:read',
    'maintenance:write',
    'notifications:read',
    'search:use',
  ],
  housekeeper: ['housekeeping:read', 'housekeeping:write', 'notifications:read'],
  maintenance_manager: [
    'overview:read',
    'reservations:read',
    'inventory:read',
    'inventory:write',
    'guests:read',
    'housekeeping:read',
    'maintenance:read',
    'maintenance:write',
    'notifications:read',
    'search:use',
  ],
  finance: [
    'overview:read',
    'reservations:read',
    'guests:read',
    'frontdesk:read',
    'finance:read',
    'finance:write',
    'reports:read',
    'reports:export',
    'audit:read',
    'notifications:read',
    'search:use',
  ],
  integration_admin: [
    'overview:read',
    'reservations:read',
    'inventory:read',
    'rates:read',
    'channels:read',
    'channels:write',
    'reports:read',
    'audit:read',
    'notifications:read',
    'search:use',
    'allocations:read',
    'allocations:write',
  ],
  auditor: [
    'overview:read',
    'reservations:read',
    'guests:read',
    'inventory:read',
    'rates:read',
    'frontdesk:read',
    'housekeeping:read',
    'maintenance:read',
    'finance:read',
    'channels:read',
    'reports:read',
    'reports:export',
    'audit:read',
    'notifications:read',
    'search:use',
    'allocations:read',
  ],
  owner: [
    'overview:read',
    'reservations:read',
    'finance:read',
    'reports:read',
    'reports:export',
    'audit:read',
    'notifications:read',
    'search:use',
    'allocations:read',
    'allocations:approve',
  ],
};

/** Unused helper exported for documentation tests. */
export const PERMISSIONS_NOT_GRANTED_TO = (role: RoleCode): Permission[] => WITHOUT(...ROLE_PERMISSIONS[role]);

export function permissionsForRoles(roles: string[]): Permission[] {
  const set = new Set<Permission>();
  for (const r of roles) {
    const list = ROLE_PERMISSIONS[r as RoleCode];
    if (list) for (const p of list) set.add(p);
  }
  return [...set].sort();
}

// ───────────────────────── Domain enums ─────────────────────────

export const RESERVATION_STATUSES = [
  'pending',
  'confirmed',
  'checked_in',
  'checked_out',
  'cancelled',
  'no_show',
] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  checked_out: 'Checked out',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

/** Statuses that consume inventory for the nights of the stay. */
export const INVENTORY_CONSUMING_STATUSES: ReservationStatus[] = ['pending', 'confirmed', 'checked_in'];

export const PAYMENT_STATUSES = ['unpaid', 'partial', 'paid', 'partially_refunded', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Unpaid',
  partial: 'Partially paid',
  paid: 'Paid',
  partially_refunded: 'Partially refunded',
  refunded: 'Refunded',
};

export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card_terminal', 'payment_link', 'ota_collect', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  card_terminal: 'Card terminal',
  payment_link: 'Payment link',
  ota_collect: 'OTA collect',
  other: 'Other',
};

export const ONLINE_PAYMENT_METHODS = ['pay_at_property', 'bank_transfer'] as const;
export type OnlinePaymentMethod = (typeof ONLINE_PAYMENT_METHODS)[number];

export const UNIT_STATUSES = ['active', 'inactive', 'out_of_order', 'maintenance', 'owner_use', 'renovation'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  out_of_order: 'Out of order',
  maintenance: 'Maintenance',
  owner_use: 'Owner use',
  renovation: 'Renovation',
};

export const HOUSEKEEPING_STATUSES = [
  'clean',
  'dirty',
  'in_progress',
  'inspected',
  'do_not_disturb',
  'out_of_service',
] as const;
export type HousekeepingStatus = (typeof HOUSEKEEPING_STATUSES)[number];

export const HOUSEKEEPING_STATUS_LABELS: Record<HousekeepingStatus, string> = {
  clean: 'Clean',
  dirty: 'Dirty',
  in_progress: 'In progress',
  inspected: 'Inspected',
  do_not_disturb: 'Do not disturb',
  out_of_service: 'Out of service',
};

export const BLOCK_KINDS = ['maintenance', 'owner_use', 'out_of_order', 'renovation', 'other'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const TASK_TYPES = ['departure_clean', 'stayover', 'deep_clean', 'inspection', 'turndown', 'repair_followup'] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  departure_clean: 'Departure clean',
  stayover: 'Stayover',
  deep_clean: 'Deep clean',
  inspection: 'Inspection',
  turndown: 'Turndown',
  repair_followup: 'Repair follow-up',
};

export const TASK_STATUSES = ['pending', 'in_progress', 'done', 'inspected', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TICKET_CATEGORIES = ['plumbing', 'electrical', 'hvac', 'furniture', 'pool', 'it', 'safety', 'other'] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const MEAL_PLANS = ['room_only', 'breakfast', 'half_board', 'full_board'] as const;
export type MealPlan = (typeof MEAL_PLANS)[number];
export const MEAL_PLAN_LABELS: Record<MealPlan, string> = {
  room_only: 'Room only',
  breakfast: 'Breakfast included',
  half_board: 'Half board',
  full_board: 'Full board',
};

export const FOLIO_LINE_KINDS = ['room', 'vat', 'tourist_tax', 'extra', 'adjustment', 'pos'] as const;
export type FolioLineKind = (typeof FOLIO_LINE_KINDS)[number];

export const CONTACT_TOPICS = ['general', 'wedding', 'yoga', 'events', 'nomads', 'group', 'press'] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const DECLARATION_STATUSES = ['pending', 'exported', 'reconciled', 'not_required'] as const;
export type DeclarationStatus = (typeof DECLARATION_STATUSES)[number];

export const LOCALES = ['fr', 'en', 'ar'] as const;
export type Locale = (typeof LOCALES)[number];

/** Human labels for the unit-type amenity keys stored in JSON. */
export const AMENITY_KEYS = [
  'air_conditioning',
  'bathtub',
  'coffee_machine',
  'kitchen',
  'terrace',
  'wifi',
  'tv',
  'safe',
  'parking',
  'pool_access',
  'housekeeping',
  'sea_view',
  'garden_view',
  'pool_view',
  'heating',
] as const;

// ───────────────────────── Extra display labels ─────────────────────────

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const DECLARATION_STATUS_LABELS: Record<DeclarationStatus, string> = {
  pending: 'Pending',
  exported: 'Exported',
  reconciled: 'Reconciled',
  not_required: 'Not required',
};

export const FOLIO_LINE_KIND_LABELS: Record<FolioLineKind, string> = {
  room: 'Room',
  vat: 'VAT',
  tourist_tax: 'Tourist tax',
  extra: 'Extra',
  adjustment: 'Adjustment',
  pos: 'POS',
};

export const CHANNEL_HEALTH_LABELS: Record<'healthy' | 'mock' | 'pending' | 'disabled' | 'error' | 'stale', string> = {
  healthy: 'Healthy',
  mock: 'Mock connector',
  pending: 'Pending approval',
  disabled: 'Disabled',
  error: 'Error',
  stale: 'Stale',
};

// ───────────────────────── Outbound webhooks (n8n automation) ─────────────────────────

export const WEBHOOK_EVENTS = [
  'reservation.created',
  'reservation.updated',
  'reservation.cancelled',
  'reservation.checked_in',
  'reservation.checked_out',
  'reservation.no_show',
  'payment.recorded',
  'webhook.test',
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

export const WEBHOOK_EVENT_LABELS: Record<WebhookEventType, string> = {
  'reservation.created': 'Reservation created (direct, manual or channel)',
  'reservation.updated': 'Reservation amended',
  'reservation.cancelled': 'Reservation cancelled / expired',
  'reservation.checked_in': 'Guest checked in',
  'reservation.checked_out': 'Guest checked out',
  'reservation.no_show': 'Reservation marked no-show',
  'payment.recorded': 'Payment or refund recorded',
  'webhook.test': 'Test event sent from the dashboard',
};


/* ───────────────────────── Operating Model B — channel allocation pools ───────────────────────── */

export const ALLOCATION_POOL_LEVELS = ['normal', 'warning', 'suggest', 'critical', 'stop_sell'] as const;
export type AllocationPoolLevel = (typeof ALLOCATION_POOL_LEVELS)[number];
export const ALLOCATION_POOL_LEVEL_LABELS: Record<AllocationPoolLevel, string> = {
  normal: 'Normal',
  warning: 'Filling fast (≥ 70%)',
  suggest: 'Transfer suggested (≥ 85%)',
  critical: 'Critical — stop-sell or urgent transfer (≥ 95%)',
  stop_sell: 'Pool closed (0 allocated)',
};

export const ALLOCATION_TRANSFER_STATUSES = ['proposed', 'applied', 'rejected', 'cancelled'] as const;
export type AllocationTransferStatus = (typeof ALLOCATION_TRANSFER_STATUSES)[number];
export const ALLOCATION_TRANSFER_STATUS_LABELS: Record<AllocationTransferStatus, string> = {
  proposed: 'Awaiting approval',
  applied: 'Applied',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export const ALLOCATION_DEFAULT_RANGE_DAYS = 14;
export const ALLOCATION_MAX_RANGE_DAYS = 62;
