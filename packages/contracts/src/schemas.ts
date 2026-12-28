import { z } from 'zod';
import {
  BLOCK_KINDS,
  CONTACT_TOPICS,
  LOCALES,
  MEAL_PLANS,
  ONLINE_PAYMENT_METHODS,
  PAYMENT_METHODS,
  PRIORITIES,
  ROLE_CODES,
  TASK_STATUSES,
  TASK_TYPES,
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  UNIT_STATUSES,
  HOUSEKEEPING_STATUSES,
} from './constants';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const uuid = z.string().regex(UUID_RE, 'Invalid identifier');
export const isoDate = z
  .string()
  .regex(DATE_RE, 'Expected YYYY-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Invalid calendar date');

const email = z.string().trim().toLowerCase().email('Invalid email address');
const phone = z.string().trim().min(5).max(40);
const shortText = (max = 200) => z.string().trim().max(max);
const optText = (max = 2000) => z.string().trim().max(max).optional().nullable();

// ───────────────────────── Public: booking flow ─────────────────────────

export const quoteInputSchema = z.object({
  unitTypeId: uuid,
  ratePlanId: uuid,
  checkIn: isoDate,
  checkOut: isoDate,
  adults: z.coerce.number().int().min(1).max(12),
  children: z.coerce.number().int().min(0).max(8).default(0),
  rooms: z.coerce.number().int().min(1).max(5).default(1),
  promoCode: z.string().trim().max(40).optional().nullable(),
});
export type QuoteInput = z.infer<typeof quoteInputSchema>;

export const guestDetailsSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email,
  phone: phone.optional().nullable().or(z.literal('').transform(() => null)),
  country: z.string().trim().min(2).max(2).toUpperCase().optional().nullable().or(z.literal('').transform(() => null)),
  preferredLanguage: z.enum(LOCALES).default('fr'),
});
export type GuestDetailsInput = z.infer<typeof guestDetailsSchema>;

export const holdInputSchema = quoteInputSchema.extend({
  guest: guestDetailsSchema,
  specialRequests: optText(1000),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});
export type HoldInput = z.infer<typeof holdInputSchema>;

export const createBookingSchema = z.object({
  holdToken: z.string().trim().min(16).max(200),
  paymentMethod: z.enum(ONLINE_PAYMENT_METHODS),
  specialRequests: optText(1000),
  termsAccepted: z.literal(true),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  /** Where the visitor came from (UTM tags, ad click ids, referring site), captured by the website. */
  attribution: z
    .object({
      source: z.string().trim().max(120).optional(),
      medium: z.string().trim().max(120).optional(),
      campaign: z.string().trim().max(200).optional(),
      content: z.string().trim().max(200).optional(),
      term: z.string().trim().max(200).optional(),
      clickId: z.string().trim().max(60).optional(),
      referrer: z.string().trim().max(300).optional(),
      landing: z.string().trim().max(300).optional(),
      firstSeenAt: z.string().trim().max(40).optional(),
      touch: z.enum(['first', 'last']).optional(),
    })
    .partial()
    .optional()
    .catch(undefined),
});
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const publicCancelSchema = z.object({ reason: optText(500) });

export const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email,
  phone: z.string().trim().max(40).optional().nullable().or(z.literal('').transform(() => null)),
  topic: z.enum(CONTACT_TOPICS).default('general'),
  preferredDates: z.string().trim().max(120).optional().nullable(),
  message: z.string().trim().min(10).max(4000),
  locale: z.enum(LOCALES).default('fr'),
});
export type ContactInput = z.infer<typeof contactSchema>;

// ───────────────────────── Auth ─────────────────────────

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(3).max(200),
  password: z.string().min(1).max(200),
  totp: z.string().trim().regex(/^\d{6}$/).optional(),
});
export const mfaVerifySchema = z.object({
  challengeToken: z.string().min(16).max(200),
  code: z.string().trim().regex(/^\d{6}$/),
});
export const mfaEnableSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/) });
export const mfaDisableSchema = z.object({ password: z.string().min(1).max(200) });
export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  jobTitle: z.string().trim().max(60).optional().nullable(),
});

/* A square photo the browser already resized, sent as a data URL (PNG, JPEG or WebP, 600 KB max). */
export const avatarUploadSchema = z.object({
  image: z.string().max(820_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(10).max(200),
});

// ───────────────────────── Reservations (staff) ─────────────────────────

export const reservationCreateSchema = z.object({
  guest: guestDetailsSchema.extend({
    marketingConsent: z.boolean().default(false),
    notes: optText(1000),
  }),
  unitTypeId: uuid,
  ratePlanId: uuid,
  checkIn: isoDate,
  checkOut: isoDate,
  adults: z.coerce.number().int().min(1).max(12),
  children: z.coerce.number().int().min(0).max(8).default(0),
  rooms: z.coerce.number().int().min(1).max(5).default(1),
  channelCode: z.string().trim().min(2).max(40).default('front_desk'),
  externalRef: optText(120),
  status: z.enum(['confirmed', 'pending']).default('confirmed'),
  unitId: uuid.optional().nullable(),
  promoCode: z.string().trim().max(40).optional().nullable(),
  specialRequests: optText(1000),
  internalNotes: optText(2000),
  // Staff rate override: explicit total in minor units (requires a reason, audited)
  overrideTotalMinor: z.coerce.number().int().min(0).optional(),
  overrideReason: optText(300),
  paymentMethod: z.enum(PAYMENT_METHODS).optional().nullable(),
  amountPaidMinor: z.coerce.number().int().min(0).optional(),
  paymentReference: optText(120),
});
export type ReservationCreateInput = z.infer<typeof reservationCreateSchema>;

export const reservationUpdateSchema = z.object({
  unitTypeId: uuid.optional(),
  ratePlanId: uuid.optional(),
  checkIn: isoDate.optional(),
  checkOut: isoDate.optional(),
  adults: z.coerce.number().int().min(1).max(12).optional(),
  children: z.coerce.number().int().min(0).max(8).optional(),
  promoCode: z.string().trim().max(40).optional().nullable(),
  specialRequests: optText(1000),
  internalNotes: optText(2000),
  unitId: uuid.optional().nullable(),
  reason: optText(300),
});
export type ReservationUpdateInput = z.infer<typeof reservationUpdateSchema>;

export const reservationCancelSchema = z.object({
  reason: z.string().trim().min(2).max(500),
  waivePenalty: z.boolean().default(false),
  refundAmountMinor: z.coerce.number().int().min(0).optional(),
});
export const assignUnitSchema = z.object({ unitId: uuid });
export const reasonSchema = z.object({ reason: optText(500) });
export const checkInSchema = z.object({
  unitId: uuid.optional().nullable(),
  idVerified: z.boolean().default(false),
  notes: optText(500),
});
export const checkOutSchema = z.object({ notes: optText(500) });
export const paymentInputSchema = z.object({
  amountMinor: z.coerce.number().int().positive(),
  method: z.enum(PAYMENT_METHODS),
  direction: z.enum(['payment', 'refund']).default('payment'),
  reference: optText(160),
  notes: optText(500),
});
export type PaymentInput = z.infer<typeof paymentInputSchema>;
export const folioLineInputSchema = z.object({
  kind: z.enum(['extra', 'adjustment', 'pos', 'room', 'vat', 'tourist_tax']).default('extra'),
  description: z.string().trim().min(2).max(200),
  quantity: z.coerce.number().int().min(1).max(100).default(1),
  unitPriceMinor: z.coerce.number().int().min(-100_000_000).max(100_000_000),
});
export type FolioLineInput = z.infer<typeof folioLineInputSchema>;

// ───────────────────────── Inventory & rates ─────────────────────────

export const blockCreateSchema = z
  .object({
    unitTypeId: uuid,
    unitId: uuid.optional().nullable(),
    startDate: isoDate,
    endDate: isoDate,
    kind: z.enum(BLOCK_KINDS).default('other'),
    reason: z.string().trim().min(2).max(300),
  })
  .refine((v) => v.endDate > v.startDate, { message: 'endDate must be after startDate', path: ['endDate'] });
export const unitTypeUpdateSchema = z.object({
  nameFr: z.string().trim().min(2).max(120).optional(),
  nameEn: z.string().trim().min(2).max(120).optional(),
  nameAr: z.string().trim().min(2).max(120).optional(),
  shortDescFr: optText(400),
  shortDescEn: optText(400),
  shortDescAr: optText(400),
  descriptionFr: optText(4000),
  descriptionEn: optText(4000),
  descriptionAr: optText(4000),
  capacityAdults: z.coerce.number().int().min(1).max(12).optional(),
  capacityChildren: z.coerce.number().int().min(0).max(8).optional(),
  maxOccupancy: z.coerce.number().int().min(1).max(12).optional(),
  baseRateMinor: z.coerce.number().int().min(0).optional(),
  extraAdultMinor: z.coerce.number().int().min(0).optional(),
  amenities: z.array(z.string().trim().max(40)).max(30).optional(),
  photos: z.array(z.string().trim().max(300)).max(20).optional(),
  active: z.boolean().optional(),
});
export const unitUpdateSchema = z.object({
  status: z.enum(UNIT_STATUSES).optional(),
  housekeepingStatus: z.enum(HOUSEKEEPING_STATUSES).optional(),
  notesInternal: optText(1000),
  viewName: optText(80),
  floor: optText(40),
});
export const ratePlanCreateSchema = z.object({
  code: z.string().trim().regex(/^[a-z0-9_]{2,30}$/),
  nameFr: z.string().trim().min(2).max(80),
  nameEn: z.string().trim().min(2).max(80),
  nameAr: z.string().trim().min(2).max(80),
  descriptionFr: optText(600),
  descriptionEn: optText(600),
  descriptionAr: optText(600),
  mealPlan: z.enum(MEAL_PLANS).default('room_only'),
  modifierPercent: z.coerce.number().min(-90).max(200).default(0),
  adjustmentMinor: z.coerce.number().int().min(-10_000_000).max(10_000_000).default(0),
  refundable: z.boolean().default(true),
  cancellationHours: z.coerce.number().int().min(0).max(720).default(48),
  penaltyPercent: z.coerce.number().min(0).max(100).default(0),
  minStay: z.coerce.number().int().min(1).max(60).default(1),
  active: z.boolean().default(true),
});
export const ratePlanUpdateSchema = ratePlanCreateSchema.partial().omit({ code: true });
export const rateCalendarSetSchema = z
  .object({
    unitTypeId: uuid,
    ratePlanId: uuid,
    dateFrom: isoDate,
    dateTo: isoDate,
    reset: z.boolean().default(false),
    priceMinor: z.coerce.number().int().min(0).max(100_000_000).optional(),
    closed: z.boolean().optional(),
    minStay: z.coerce.number().int().min(1).max(60).optional().nullable(),
    maxStay: z.coerce.number().int().min(1).max(120).optional().nullable(),
    closedToArrival: z.boolean().optional(),
    closedToDeparture: z.boolean().optional(),
  })
  .refine((v) => v.dateTo >= v.dateFrom, { message: 'dateTo must be on or after dateFrom', path: ['dateTo'] })
  .refine((v) => v.reset || v.priceMinor !== undefined || v.closed !== undefined, {
    message: 'Provide priceMinor / closed or set reset=true',
    path: ['priceMinor'],
  });
export const promotionInputSchema = z.object({
  code: z.string().trim().min(2).max(30).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(100),
  description: optText(400),
  discountType: z.enum(['percent', 'fixed']),
  discountValue: z.coerce.number().int().positive(),
  validFrom: isoDate.optional().nullable(),
  validTo: isoDate.optional().nullable(),
  minNights: z.coerce.number().int().min(1).max(60).default(1),
  maxUses: z.coerce.number().int().min(1).optional().nullable(),
  active: z.boolean().default(true),
});

// ───────────────────────── Operations ─────────────────────────

export const housekeepingTaskCreateSchema = z.object({
  unitId: uuid,
  taskType: z.enum(TASK_TYPES).default('departure_clean'),
  priority: z.enum(PRIORITIES).default('normal'),
  dueDate: isoDate.optional(),
  assignedTo: uuid.optional().nullable(),
  notes: optText(1000),
});
export const housekeepingTaskUpdateSchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  assignedTo: uuid.optional().nullable(),
  priority: z.enum(PRIORITIES).optional(),
  notes: optText(1000),
});
export const maintenanceCreateSchema = z.object({
  unitId: uuid.optional().nullable(),
  location: optText(120),
  title: z.string().trim().min(3).max(160),
  description: optText(2000),
  category: z.enum(TICKET_CATEGORIES).default('other'),
  priority: z.enum(PRIORITIES).default('normal'),
  dueDate: isoDate.optional().nullable(),
});
export const maintenanceUpdateSchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  assignedTo: uuid.optional().nullable(),
  priority: z.enum(PRIORITIES).optional(),
  costMinor: z.coerce.number().int().min(0).optional(),
  resolutionNotes: optText(2000),
  dueDate: isoDate.optional().nullable(),
  blockInventory: z.boolean().optional(),
  blockEndDate: isoDate.optional().nullable(),
});
export const cashShiftOpenSchema = z.object({ openingFloatMinor: z.coerce.number().int().min(0).default(0) });
export const cashShiftCloseSchema = z.object({
  countedCashMinor: z.coerce.number().int().min(0),
  notes: optText(500),
});

// ───────────────────────── Admin ─────────────────────────

export const userCreateSchema = z.object({
  email,
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable().or(z.literal('').transform(() => null)),
  password: z.string().min(10).max(200),
  roleCodes: z.array(z.enum(ROLE_CODES)).min(1).max(4),
  status: z.enum(['active', 'disabled']).default('active'),
});
export const userUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(40).optional().nullable(),
  status: z.enum(['active', 'disabled']).optional(),
  roleCodes: z.array(z.enum(ROLE_CODES)).min(1).max(4).optional(),
  newPassword: z.string().min(10).max(200).optional(),
});
export const settingsUpdateSchema = z.object({
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  vatRatePercent: z.coerce.number().min(0).max(30).optional(),
  touristTaxMinor: z.coerce.number().int().min(0).max(100_000).optional(),
  depositPercent: z.coerce.number().min(0).max(100).optional(),
  holdTtlMinutes: z.coerce.number().int().min(5).max(120).optional(),
  pendingBookingTtlHours: z.coerce.number().int().min(1).max(168).optional(),
  freeCancelHours: z.coerce.number().int().min(0).max(720).optional(),
  bookingWindowDays: z.coerce.number().int().min(1).max(730).optional(),
  minNights: z.coerce.number().int().min(1).max(30).optional(),
  maxNights: z.coerce.number().int().min(1).max(60).optional(),
  maxGuestsPerBooking: z.coerce.number().int().min(1).max(30).optional(),
  invoiceSeries: z.string().trim().min(1).max(10).optional(),
  invoiceFooter: optText(1000),
  termsFr: optText(20000),
  termsEn: optText(20000),
  termsAr: optText(20000),
  privacyFr: optText(20000),
  privacyEn: optText(20000),
  privacyAr: optText(20000),
  cancellationPolicyFr: optText(20000),
  cancellationPolicyEn: optText(20000),
  cancellationPolicyAr: optText(20000),
});
export const propertyUpdateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  legalName: optText(160),
  addressLine: optText(200),
  city: optText(80),
  region: optText(80),
  postalCode: optText(20),
  phone: optText(40),
  email: optText(160),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});
export const mockInboundSchema = z.object({
  channelCode: z.string().trim().min(2).max(40).default('mock_ota'),
  externalRef: z.string().trim().min(3).max(60).optional(),
  unitTypeId: uuid,
  ratePlanId: uuid,
  checkIn: isoDate,
  checkOut: isoDate,
  adults: z.coerce.number().int().min(1).max(12),
  children: z.coerce.number().int().min(0).max(8).default(0),
  guestFirstName: z.string().trim().min(1).max(80),
  guestLastName: z.string().trim().min(1).max(80),
  guestEmail: email,
  guestPhone: z.string().trim().max(40).optional().nullable(),
});
export const listingCreateSchema = z.object({
  channelCode: z.string().trim().min(2).max(40),
  unitTypeId: uuid,
  externalListingId: optText(120),
  externalRoomName: z.string().trim().min(1).max(160),
  externalRateName: optText(160),
  active: z.boolean().default(true),
  notes: optText(500),
});
export const listingUpdateSchema = z.object({
  externalListingId: optText(120),
  externalRoomName: z.string().trim().min(1).max(160).optional(),
  externalRateName: optText(160),
  unitTypeId: uuid.optional(),
  active: z.boolean().optional(),
  notes: optText(500),
});
export const icalCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  unitTypeId: uuid.optional().nullable(),
  channelCode: z.string().trim().min(2).max(40).optional().nullable(),
});

// ───────────────────────── Outbound webhooks (n8n) ─────────────────────────

export const webhookEventNameSchema = z.enum([
  'reservation.created',
  'reservation.updated',
  'reservation.cancelled',
  'reservation.checked_in',
  'reservation.checked_out',
  'reservation.no_show',
  'payment.recorded',
  'webhook.test',
  '*',
]);

const webhookUrlSchema = z
  .string()
  .trim()
  .min(8)
  .max(500)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Enter a valid http:// or https:// URL');

export const webhookEndpointCreateSchema = z.object({
  name: z.string().trim().min(2).max(100),
  url: webhookUrlSchema,
  events: z.array(webhookEventNameSchema).min(1).max(10).default(['*']),
  description: z.string().trim().max(300).optional().nullable(),
  active: z.boolean().default(true),
});
export type WebhookEndpointCreateInput = z.infer<typeof webhookEndpointCreateSchema>;

export const webhookEndpointUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  url: webhookUrlSchema.optional(),
  events: z.array(webhookEventNameSchema).min(1).max(10).optional(),
  description: z.string().trim().max(300).optional().nullable(),
  active: z.boolean().optional(),
});

// ───────────────────────── Booking.com manual-mode importer ─────────────────────────

export const importMappingSchema = z.record(z.string().min(1).max(40), z.coerce.number().int().min(-1).max(200));

export const bookingComPreviewSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
  mapping: importMappingSchema.optional(),
  defaultUnitTypeId: uuid.optional().nullable(),
  defaultRatePlanId: uuid.optional().nullable(),
});

export const bookingComCommitSchema = z.object({
  csv: z.string().min(1).max(2_000_000),
  mapping: importMappingSchema.optional(),
  defaultUnitTypeId: uuid,
  defaultRatePlanId: uuid,
  skipInvalid: z.boolean().default(true),
});
export type BookingComPreviewInput = z.infer<typeof bookingComPreviewSchema>;
export type BookingComCommitInput = z.infer<typeof bookingComCommitSchema>;


// ───────────────────────── Operating Model B — channel allocation pools ─────────────────────────

export const allocationSettingsUpdateSchema = z.object({
  transfersEnabled: z.boolean().optional(),
  largeTransferThreshold: z.coerce.number().int().min(0).max(1000).optional(),
  directSafetyStock: z.coerce.number().int().min(0).max(1000).optional(),
  warnPercent: z.coerce.number().int().min(1).max(100).optional(),
  suggestPercent: z.coerce.number().int().min(1).max(100).optional(),
  criticalPercent: z.coerce.number().int().min(1).max(100).optional(),
});
export type AllocationSettingsUpdateInput = z.infer<typeof allocationSettingsUpdateSchema>;

export const allocationBoardQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  unitTypeId: uuid.optional(),
});
export type AllocationBoardQuery = z.infer<typeof allocationBoardQuerySchema>;

const allocationPoolInputSchema = z.object({
  channelCode: z.string().trim().min(1).max(40),
  units: z.coerce.number().int().min(0).max(100000),
});

export const allocationPlanSchema = z
  .object({
    unitTypeId: uuid,
    from: isoDate,
    to: isoDate,
    pools: z.array(allocationPoolInputSchema).min(1).max(30),
    directSafetyStock: z.coerce.number().int().min(0).max(1000).optional(),
  })
  .refine((v) => v.from < v.to, { message: 'The end date must be after the start date', path: ['to'] });
export type AllocationPlanInput = z.infer<typeof allocationPlanSchema>;

export const allocationPlanDeleteSchema = z
  .object({ unitTypeId: uuid, from: isoDate, to: isoDate })
  .refine((v) => v.from < v.to, { message: 'The end date must be after the start date', path: ['to'] });
export type AllocationPlanDeleteInput = z.infer<typeof allocationPlanDeleteSchema>;

export const allocationTransferCreateSchema = z
  .object({
    unitTypeId: uuid,
    fromChannelCode: z.string().trim().min(1).max(40),
    toChannelCode: z.string().trim().min(1).max(40),
    startDate: isoDate,
    endDate: isoDate,
    quantity: z.coerce.number().int().min(1).max(10000),
    note: z.string().trim().max(300).optional().nullable(),
  })
  .refine((v) => v.startDate < v.endDate, { message: 'The end date must be after the start date', path: ['endDate'] })
  .refine((v) => v.fromChannelCode !== v.toChannelCode, { message: 'Source and destination pools must differ', path: ['toChannelCode'] });
export type AllocationTransferCreateInput = z.infer<typeof allocationTransferCreateSchema>;

export const allocationTransferApproveSchema = z
  .object({
    quantity: z.coerce.number().int().min(1).max(10000).optional(),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    fromChannelCode: z.string().trim().min(1).max(40).optional(),
    toChannelCode: z.string().trim().min(1).max(40).optional(),
    note: z.string().trim().max(300).optional().nullable(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.startDate < v.endDate, { message: 'The end date must be after the start date', path: ['endDate'] });
export type AllocationTransferApproveInput = z.infer<typeof allocationTransferApproveSchema>;

export const allocationTransferRejectSchema = z.object({
  reason: z.string().trim().max(300).optional().nullable(),
});

// ───────────────────────── Booking.com email tracking (inbound notifications) ─────────────────────────

export const bookingComEmailSchema = z.object({
  raw: z.string().trim().min(20).max(400_000),
  defaultUnitTypeId: uuid.optional().nullable(),
  defaultRatePlanId: uuid.optional().nullable(),
});
export type BookingComEmailInput = z.infer<typeof bookingComEmailSchema>;

export const bookingComEmailAutomationSchema = z
  .object({
    raw: z.string().trim().min(20).max(400_000).optional(),
    from: z.string().trim().max(300).optional(),
    subject: z.string().trim().max(500).optional(),
    text: z.string().trim().min(10).max(400_000).optional(),
    defaultUnitTypeId: uuid.optional().nullable(),
    defaultRatePlanId: uuid.optional().nullable(),
  })
  .refine((v) => Boolean(v.raw || v.text), { message: 'Provide raw (full email source) or text (email body)', path: ['raw'] });
export type BookingComEmailAutomationInput = z.infer<typeof bookingComEmailAutomationSchema>;

export const partnerApiUpdateSchema = z.object({
  enabled: z.boolean(),
  partnerId: z.string().trim().max(120).optional().nullable(),
});
export type PartnerApiUpdateInput = z.infer<typeof partnerApiUpdateSchema>;
