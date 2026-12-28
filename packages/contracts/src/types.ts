import type {
  AllocationPoolLevel,
  AllocationTransferStatus,
  BlockKind,
  ContactTopic,
  DeclarationStatus,
  FolioLineKind,
  HousekeepingStatus,
  Locale,
  MealPlan,
  PaymentMethod,
  PaymentStatus,
  Permission,
  Priority,
  ReservationStatus,
  RoleCode,
  TaskStatus,
  TaskType,
  TicketCategory,
  TicketStatus,
  UnitStatus,
} from './constants';

/* ───────────────────────── Envelope ───────────────────────── */

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}
export interface ListMeta {
  total: number;
  page?: number;
  pageSize?: number;
  [key: string]: unknown;
}

export interface LocalizedText {
  fr: string;
  en: string;
  ar: string;
}

/* ───────────────────────── Auth ───────────────────────── */

export interface SessionProperty {
  id: string;
  code: string;
  name: string;
  timezone: string;
  currency: string;
  defaultLocale: Locale;
}
export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  jobTitle: string | null;
  /* null when the person has no photo yet */
  avatarUrl: string | null;
  roles: RoleCode[];
  permissions: Permission[];
  property: SessionProperty;
  mfaEnabled: boolean;
  /** Eiden Group account: may open the supervision space. */
  supervisor?: boolean;
}
export type LoginResponse =
  | { mfaRequired: true; challengeToken: string }
  | { mfaRequired: false; user: SessionUser };

/* ───────────────────────── Public ───────────────────────── */

export interface PublicPropertySettings {
  checkInTime: string;
  checkOutTime: string;
  vatRatePercent: number;
  touristTaxMinor: number;
  depositPercent: number;
  holdTtlMinutes: number;
  freeCancelHours: number;
  bookingWindowDays: number;
  minNights: number;
  maxNights: number;
  legal: { terms: LocalizedText; privacy: LocalizedText; cancellation: LocalizedText };
  invoiceFooter: string | null;
}
export interface PublicProperty {
  property: {
    id: string;
    code: string;
    name: string;
    legalName: string | null;
    addressLine: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    country: string;
    phone: string | null;
    email: string | null;
    latitude: number | null;
    longitude: number | null;
    timezone: string;
    currency: string;
    defaultLocale: Locale;
    supportedLocales: Locale[];
  };
  settings: PublicPropertySettings;
}
export interface PublicUnitType {
  id: string;
  code: string;
  slug: string;
  name: LocalizedText;
  shortDesc: LocalizedText;
  description: LocalizedText;
  capacityAdults: number;
  capacityChildren: number;
  maxOccupancy: number;
  bedrooms: number;
  beds: string | null;
  sizeSqm: number | null;
  amenities: string[];
  photos: string[];
  baseRateMinor: number;
  currency: string;
  unitCount: number;
}
export interface PublicRatePlan {
  id: string;
  code: string;
  name: LocalizedText;
  description: LocalizedText;
  mealPlan: MealPlan;
  modifierPercent: number;
  adjustmentMinor: number;
  refundable: boolean;
  cancellationHours: number;
  penaltyPercent: number;
  minStay: number;
}
export interface CancellationPolicy {
  refundable: boolean;
  cancellationHours: number;
  penaltyPercent: number;
  freeCancelBefore: string | null;
}
export interface NightPrice {
  date: string;
  priceMinor: number;
}
export interface PlanOffer {
  ratePlanId: string;
  code: string;
  name: LocalizedText;
  description: LocalizedText;
  mealPlan: MealPlan;
  refundable: boolean;
  cancellationHours: number;
  available: boolean;
  reason?: string;
  totalMinor: number | null;
  nightlyMinor: number[];
  nightly: NightPrice[];
  roomTotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  touristTaxMinor: number;
}
export interface AvailabilityOffer {
  unitTypeId: string;
  slug: string;
  name: LocalizedText;
  shortDesc: LocalizedText;
  photos: string[];
  maxOccupancy: number;
  available: boolean;
  remaining: number;
  bestTotalMinor: number | null;
  plans: PlanOffer[];
}
export interface AvailabilityResponse {
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  currency: string;
  offers: AvailabilityOffer[];
}
export interface Quote {
  unitTypeId: string;
  ratePlanId: string;
  unitType: { id: string; slug: string; name: LocalizedText };
  ratePlan: { id: string; code: string; name: LocalizedText; mealPlan: MealPlan; refundable: boolean; cancellationHours: number; penaltyPercent: number };
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: number;
  currency: string;
  nightly: NightPrice[];
  roomTotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  touristTaxMinor: number;
  totalMinor: number;
  depositMinor: number;
  promo: { code: string; name: string } | null;
  cancellationPolicy: CancellationPolicy;
  expiresAt: string;
}
export interface PublicHold {
  token: string;
  expiresAt: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: number;
  unitTypeId: string;
  ratePlanId: string;
  unitType: { id: string; slug: string; name: LocalizedText };
  ratePlan: { id: string; code: string; name: LocalizedText; mealPlan: MealPlan; refundable: boolean; cancellationHours: number; penaltyPercent: number };
  currency: string;
  nightly: NightPrice[];
  roomTotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  touristTaxMinor: number;
  totalMinor: number;
  depositMinor: number;
  promo: { code: string; name: string } | null;
  cancellationPolicy: CancellationPolicy;
  guest: { firstName: string; lastName: string; email: string };
  createdAt: string;
}
export interface PublicBooking {
  reference: string;
  publicToken: string;
  status: ReservationStatus;
  paymentStatus: PaymentStatus;
  source: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: number;
  unitType: { id: string; slug: string; name: LocalizedText };
  ratePlan: { id: string; code: string; name: LocalizedText; mealPlan: MealPlan; refundable: boolean; cancellationHours: number; penaltyPercent: number };
  guest: { firstName: string; lastName: string; email: string; phone: string | null; country: string | null };
  currency: string;
  nightly: NightPrice[];
  roomTotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  touristTaxMinor: number;
  extrasMinor: number;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  promoCode: string | null;
  paymentMethod: string | null;
  paymentMethodLabel: string | null;
  specialRequests: string | null;
  cancellationPolicy: CancellationPolicy;
  canCancel: boolean;
  cancelBlockedReason: string | null;
  createdAt: string;
  hotel: { name: string; phone: string | null; email: string | null; addressLine: string | null; city: string | null; checkInTime: string; checkOutTime: string };
}
export interface PublicBookingResult {
  booking: PublicBooking;
  refund?: { amountMinor: number; status: string } | null;
}

/* ───────────────────────── Staff: guests & reservations ───────────────────────── */

export interface GuestSummary {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  emailMasked: string | null;
  phone: string | null;
  phoneMasked: string | null;
  country: string | null;
  preferredLanguage: string;
  vip: boolean;
  marketingConsent: boolean;
  documentType: string | null;
  documentNumberMasked: string | null;
  documentNationality: string | null;
  notes: string | null;
  createdAt: string;
  stays?: number;
  totalSpentMinor?: number;
  lastStayCheckIn?: string | null;
}
export interface GuestHistoryRow {
  id: string;
  reference: string;
  status: ReservationStatus;
  paymentStatus: PaymentStatus;
  checkIn: string;
  checkOut: string;
  nights: number;
  unitTypeName: LocalizedText;
  channelCode: string;
  totalMinor: number;
  currency: string;
}
export interface GuestDetail extends GuestSummary {
  addressLine: string | null;
  city: string | null;
  postalCode: string | null;
  updatedAt: string;
  reservations: GuestHistoryRow[];
}

export interface ReservationGuest {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  emailMasked: string | null;
  phone: string | null;
  phoneMasked: string | null;
  country: string | null;
}
export interface ReservationSummary {
  id: string;
  reference: string;
  status: ReservationStatus;
  paymentStatus: PaymentStatus;
  source: string;
  channelId: string;
  channelCode: string;
  channelName: string;
  externalRef: string | null;
  guest: ReservationGuest;
  unitTypeId: string;
  unitType: { id: string; code: string; slug: string; name: LocalizedText };
  unit: { id: string; code: string } | null;
  ratePlanId: string;
  ratePlan: { id: string; code: string; name: LocalizedText };
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: number;
  currency: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  createdAt: string;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  cancelledAt: string | null;
  specialRequests?: string | null;
  internalNotes?: string | null;
}
export interface ReservationStatusEvent {
  id: number;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  actorType: string;
  actorName: string | null;
  createdAt: string;
}
export interface FolioLine {
  id: string;
  kind: FolioLineKind;
  description: string;
  quantity: number;
  unitPriceMinor: number;
  amountMinor: number;
  stayDate: string | null;
  createdAt: string;
  postedBy: string | null;
}
export interface Payment {
  id: string;
  reservationId: string;
  folioId: string | null;
  reservationReference?: string | null;
  guestName?: string | null;
  direction: 'payment' | 'refund';
  method: PaymentMethod;
  amountMinor: number;
  currency: string;
  status: 'pending' | 'completed' | 'failed';
  reference: string | null;
  notes: string | null;
  receivedAt: string;
  recordedBy: string | null;
  recordedByName?: string | null;
  cashShiftId: string | null;
  createdAt: string;
}
export interface Folio {
  id: string;
  reservationId: string;
  status: 'open' | 'closed';
  createdAt: string;
  closedAt: string | null;
  lines: FolioLine[];
  linesTotalMinor: number;
  grossChargesMinor: number;
  paidMinor: number;
  refundedMinor: number;
  netPaidMinor: number;
  balanceMinor: number;
}
export interface InvoiceSummary {
  id: string;
  invoiceNumber: string;
  series: string;
  number: number;
  reservationId: string;
  reservationReference?: string | null;
  guestName?: string | null;
  issuedAt: string;
  issuedByName?: string | null;
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  touristTaxMinor: number;
  totalMinor: number;
  paidMinor: number;
  status: 'issued' | 'cancelled';
  customerName: string;
  customerAddress: string | null;
  customerEmail: string | null;
  customerCountry: string | null;
  lines: { description: string; quantity: number; unitPriceMinor: number; amountMinor: number }[];
  legalFooter: string | null;
}
export interface ReservationDetail extends ReservationSummary {
  guestId: string;
  ratePlanId: string;
  nightly: NightPrice[];
  roomTotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  touristTaxMinor: number;
  extrasMinor: number;
  commissionMinor: number;
  promoCode: string | null;
  priceSnapshot: unknown;
  publicToken: string | null;
  termsAcceptedAt: string | null;
  declarationStatus: DeclarationStatus;
  createdBy: { id: string; fullName: string } | null;
  statusEvents: ReservationStatusEvent[];
  folio: Folio | null;
  payments: Payment[];
  invoices: InvoiceSummary[];
  availableUnits: { id: string; code: string }[];
  canCheckIn: boolean;
  canCheckOut: boolean;
  canCancel: boolean;
  holdId: string | null;
}

/* ───────────────────────── Staff: inventory & rates ───────────────────────── */

export interface UnitTypeAdmin extends Omit<PublicUnitType, 'currency'> {
  active: boolean;
  allocationMode: 'pooled' | 'physical';
  extraAdultMinor: number;
  sortOrder: number;
  unitsTotal: number;
  unitsActive: number;
  unitsOutOfOrder: number;
  unitsBlockedNow: number;
}
export interface UnitAdmin {
  id: string;
  code: string;
  unitTypeId: string;
  unitTypeCode: string;
  unitTypeName: LocalizedText;
  zoneId: string | null;
  zoneName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floor: string | null;
  viewName: string | null;
  status: UnitStatus;
  housekeepingStatus: HousekeepingStatus;
  notesInternal: string | null;
  currentStay: { reservationId: string; reference: string; guestName: string; checkIn: string; checkOut: string; status: ReservationStatus } | null;
  upcomingBlock: { id: string; startDate: string; endDate: string; kind: BlockKind; reason: string | null } | null;
}
export interface BlockRow {
  id: string;
  unitTypeId: string;
  unitTypeName: LocalizedText;
  unitId: string | null;
  unitCode: string | null;
  startDate: string;
  endDate: string;
  kind: BlockKind;
  reason: string | null;
  source: string;
  createdBy: string | null;
  createdAt: string;
}
export interface AvailabilityNight {
  date: string;
  sellable: number;
  blocked: number;
  booked: number;
  held: number;
  available: number;
}
export interface TypeAvailability {
  unitTypeId: string;
  code: string;
  name: LocalizedText;
  totalUnits: number;
  nights: AvailabilityNight[];
  minAvailable: number;
}
export interface RatePlanAdmin {
  id: string;
  code: string;
  name: LocalizedText;
  description: LocalizedText;
  mealPlan: MealPlan;
  modifierPercent: number;
  adjustmentMinor: number;
  refundable: boolean;
  cancellationHours: number;
  penaltyPercent: number;
  minStay: number;
  active: boolean;
  sortOrder: number;
}
export interface RateCalendarCell {
  date: string;
  priceMinor: number;
  computedPriceMinor: number;
  isOverride: boolean;
  closed: boolean;
  minStay: number | null;
  maxStay: number | null;
  closedToArrival: boolean;
  closedToDeparture: boolean;
}
export interface RateCalendarRow {
  unitTypeId: string;
  unitTypeSlug: string;
  ratePlanId: string;
  ratePlanCode: string;
  baseRateMinor: number;
  cells: RateCalendarCell[];
}
export interface PromotionRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  validFrom: string | null;
  validTo: string | null;
  minNights: number;
  maxUses: number | null;
  usedCount: number;
  active: boolean;
}
export interface CalendarReservationChip {
  id: string;
  reference: string;
  guestName: string;
  status: ReservationStatus;
  paymentStatus: PaymentStatus;
  channelCode: string;
  checkIn: string;
  checkOut: string;
  checkedOutAt?: string | null;
}
export interface ReservationCalendarDay {
  date: string;
  sold: number;
  arrivals: number;
  departures: number;
  occupancyPercent: number;
  reservations: CalendarReservationChip[];
}
export interface ReservationCalendarRow {
  unitTypeId: string;
  code: string;
  slug: string;
  name: LocalizedText;
  totalUnits: number;
  days: ReservationCalendarDay[];
}
export interface ReservationCalendar {
  from: string;
  to: string;
  dates: string[];
  totals: { date: string; sold: number; totalUnits: number; occupancyPercent: number; arrivals: number; departures: number }[];
  rows: ReservationCalendarRow[];
}

/* ───────────────────────── Staff: operations ───────────────────────── */

export interface FrontDeskLists {
  date: string;
  arrivals: ReservationSummary[];
  inHouse: ReservationSummary[];
  departures: ReservationSummary[];
}
export interface GuestDeclarationRow {
  reservationId: string;
  reference: string;
  guestName: string;
  nationality: string | null;
  documentType: string | null;
  documentNumberMasked: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  declarationStatus: DeclarationStatus;
  unitTypeCode: string;
}
export interface HousekeepingTask {
  id: string;
  unitId: string;
  unitCode: string;
  unitTypeName: LocalizedText;
  taskType: TaskType;
  status: TaskStatus;
  priority: Priority;
  dueDate: string;
  assignedTo: string | null;
  assignedToName: string | null;
  reservationId: string | null;
  reservationReference: string | null;
  notes: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  inspectedAt: string | null;
}
export interface HousekeepingUnitCard {
  unitId: string;
  code: string;
  unitTypeName: LocalizedText;
  zoneName: string | null;
  housekeepingStatus: HousekeepingStatus;
  unitStatus: UnitStatus;
  activeTask: { id: string; taskType: TaskType; status: TaskStatus; priority: Priority; assignedToName: string | null } | null;
  arrivalToday: string | null;
  departureToday: string | null;
  stayoverToday: boolean;
}
export interface HousekeepingBoard {
  date: string;
  units: HousekeepingUnitCard[];
  tasks: HousekeepingTask[];
  staff: { id: string; fullName: string }[];
}
export interface MaintenanceTicket {
  id: string;
  unitId: string | null;
  unitCode: string | null;
  unitTypeName: LocalizedText | null;
  location: string | null;
  title: string;
  description: string | null;
  category: TicketCategory;
  priority: Priority;
  status: TicketStatus;
  reportedBy: string | null;
  reportedByName: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  costMinor: number;
  resolutionNotes: string | null;
  blockId: string | null;
  dueDate: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/* ───────────────────────── Staff: finance ───────────────────────── */

export interface FinanceSummary {
  period: { from: string; to: string };
  roomRevenueMinor: number;
  collectedMinor: number;
  refundsMinor: number;
  outstandingMinor: number;
  outstandingCount: number;
  openFolios: number;
  paymentsByMethod: { method: PaymentMethod; totalMinor: number; count: number }[];
  recentPayments: Payment[];
  invoicesIssued: number;
  invoicesTotalMinor: number;
}
export interface CashShift {
  id: string;
  status: 'open' | 'closed';
  openedByName: string | null;
  openedAt: string;
  openingFloatMinor: number;
  closedByName: string | null;
  closedAt: string | null;
  expectedCashMinor: number | null;
  countedCashMinor: number | null;
  differenceMinor: number | null;
  notes: string | null;
  paymentsCount: number;
  paymentsTotalMinor: number;
}

/* ───────────────────────── Staff: channels & integrations ───────────────────────── */

export type ChannelHealth = 'healthy' | 'mock' | 'pending' | 'disabled' | 'error' | 'stale';
export type OtaChannelCode = 'booking_com' | 'expedia' | 'airbnb' | 'agoda' | 'accor' | 'yanolja_ezee';

/** OTA channel integration details: manual import guidance + optional partner-only API status. */
export interface ChannelOtaInfo {
  slug: string;
  label: string;
  exportPath: string;
  emailSupported: boolean;
  sampleSender: string;
  sampleSubject: string;
  sampleBookingNumber: string;
  numberLabel: string;
  senderDomains: string[];
  api: {
    partnerOnly: true;
    network: string;
    protocol: string;
    auth: string;
    docsUrl: string;
    baseUrl: string | null;
    tokenUrl: string | null;
    requirements: string;
    rateLimits: string;
    notes: string;
    requiredEnv: string[];
    missingEnv: string[];
    credentialsConfigured: boolean;
    enabled: boolean;
    partnerId: string | null;
    enabledAt: string | null;
    lastCheck: { at: string; ok: boolean; message: string } | null;
  };
}

export interface ChannelRow {
  id: string;
  code: string;
  name: string;
  kind: 'direct' | 'manual' | 'ota' | 'connector';
  commissionPercent: number;
  connectorType: 'none' | 'mock' | 'ical' | 'api';
  active: boolean;
  accountStatus: string;
  lastSyncAt: string | null;
  lastError: string | null;
  health: ChannelHealth;
  listingsCount: number;
  reservationsCount?: number;
  configFlag?: boolean;
  /** Present for OTA channels only (manual import guidance + optional partner API state). */
  ota?: ChannelOtaInfo | null;
}
export interface ChannelListing {
  id: string;
  channelId: string;
  channelCode: string;
  channelName: string;
  unitTypeId: string;
  unitTypeName: LocalizedText;
  externalListingId: string | null;
  externalRoomName: string;
  externalRateName: string | null;
  active: boolean;
  notes: string | null;
}
export interface SyncJob {
  id: string;
  channelId: string;
  channelCode: string;
  channelName: string;
  direction: 'inbound' | 'outbound';
  operation: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'skipped';
  payload: unknown;
  result: unknown;
  attempts: number;
  lastError: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}
export interface WebhookEvent {
  id: string;
  provider: string;
  eventId: string;
  status: 'received' | 'processed' | 'duplicate' | 'rejected' | 'failed';
  receivedAt: string;
  processedAt: string | null;
  error: string | null;
}
export interface IcalFeed {
  id: string;
  name: string;
  direction: 'import' | 'export';
  token: string;
  unitTypeId: string | null;
  unitTypeName: LocalizedText | null;
  channelCode: string | null;
  active: boolean;
  lastPolledAt: string | null;
  lastStatus: string | null;
  url: string;
}

/* ───────────────────────── Staff: reports, overview, admin ───────────────────────── */

export interface ReportSummary {
  period: { from: string; to: string };
  generatedAt: string;
  currency: string;
  kpis: {
    roomNightsSold: number;
    roomNightsAvailable: number;
    occupancyPercent: number;
    roomRevenueMinor: number;
    adrMinor: number;
    revparMinor: number;
    totalRevenueMinor: number;
    collectedMinor: number;
    outstandingMinor: number;
    bookings: number;
    cancelled: number;
    noShows: number;
    cancellationPercent: number;
    avgLeadTimeDays: number;
    avgLengthOfStay: number;
  };
  revenueByChannel: {
    channelCode: string;
    channelName: string;
    bookings: number;
    roomNights: number;
    roomRevenueMinor: number;
    commissionMinor: number;
    netRevenueMinor: number;
    sharePercent: number;
  }[];
  revenueByUnitType: { unitTypeId: string; code: string; name: LocalizedText; bookings: number; roomNights: number; roomRevenueMinor: number; adrMinor: number }[];
  revenueByRatePlan: { ratePlanCode: string; name: LocalizedText; bookings: number; revenueMinor: number }[];
  daily: { date: string; occupancyPercent: number; roomRevenueMinor: number; arrivals: number; departures: number }[];
  definitions: Record<string, string>;
}
export interface AlertItem {
  kind: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  link?: string | null;
}
export interface OverviewData {
  date: string;
  period: { from: string; to: string };
  propertyName: string;
  kpis: {
    occupancyPercent: number;
    unitsSold: number;
    unitsAvailable: number;
    adrMinor: number;
    revparMinor: number;
    roomRevenueMinor: number;
    collectedMinor: number;
    outstandingMinor: number;
    arrivalsToday: number;
    departuresToday: number;
    inHouseToday: number;
    confirmedFuture: number;
    cancelledPeriod: number;
    noShowPeriod: number;
    unpaidCount: number;
    housekeepingPending: number;
    maintenanceOpen: number;
  };
  revenueSeries: { date: string; revenueMinor: number; occupancyPercent: number }[];
  channelMix: { channelCode: string; channelName: string; bookings: number; revenueMinor: number }[];
  arrivalsList: ReservationSummary[];
  departuresList: ReservationSummary[];
  housekeeping: { dirty: number; inProgress: number; clean: number; inspected: number; outOfService: number };
  alerts: AlertItem[];
  outstandingList: ReservationSummary[];
}
export interface UserAdmin {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  jobTitle: string | null;
  avatarUrl: string | null;
  status: 'active' | 'disabled';
  roles: RoleCode[];
  roleLabels: string[];
  lastLoginAt: string | null;
  mfaEnabled: boolean;
  createdAt: string;
}
export interface UserSession {
  id: string;
  current: boolean;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
}
export interface AuditEvent {
  id: number;
  actorEmail: string | null;
  actorType: string;
  action: string;
  entityType: string;
  entityId: string | null;
  summary: string | null;
  diff: unknown;
  ip: string | null;
  createdAt: string;
}
export interface NotificationRow {
  id: string;
  kind: string;
  severity: 'info' | 'success' | 'warning' | 'critical';
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}
export interface PropertySettingsAdmin {
  property: {
    id: string;
    code: string;
    name: string;
    legalName: string | null;
    addressLine: string | null;
    city: string | null;
    region: string | null;
    postalCode: string | null;
    country: string;
    phone: string | null;
    email: string | null;
    currency: string;
    timezone: string;
    defaultLocale: string;
    supportedLocales: string[];
  };
  settings: {
    checkInTime: string;
    checkOutTime: string;
    vatRatePercent: number;
    touristTaxMinor: number;
    depositPercent: number;
    holdTtlMinutes: number;
    pendingBookingTtlHours: number;
    freeCancelHours: number;
    bookingWindowDays: number;
    minNights: number;
    maxNights: number;
    maxGuestsPerBooking: number;
    invoiceSeries: string;
    invoiceFooter: string | null;
    mfaEnforcedRoles: string[];
    cardGatewayEnabled: boolean;
    termsFr: string | null;
    termsEn: string | null;
    termsAr: string | null;
    privacyFr: string | null;
    privacyEn: string | null;
    privacyAr: string | null;
    cancellationPolicyFr: string | null;
    cancellationPolicyEn: string | null;
    cancellationPolicyAr: string | null;
    updatedAt: string;
  };
}
export interface ContactMessageRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  topic: ContactTopic;
  preferredDates: string | null;
  message: string;
  locale: string;
  status: 'new' | 'in_progress' | 'resolved' | 'spam';
  createdAt: string;
  handledAt: string | null;
}
export interface SearchResults {
  reservations: ReservationSummary[];
  guests: GuestSummary[];
  units: { id: string; code: string; unitTypeName: LocalizedText; status: UnitStatus }[];
  tickets: { id: string; title: string; status: TicketStatus }[];
}

/* ───────────────────────── Outbound webhooks (n8n) ───────────────────────── */

export interface WebhookEndpoint {
  id: string;
  name: string;
  url: string;
  events: string[];
  description: string | null;
  active: boolean;
  /** Last 4 characters of the signing secret — the raw secret is only shown once at creation. */
  secretMasked: string;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  deliveredCount?: number;
  pendingCount?: number;
  failedCount?: number;
}
/** Returned only from POST /webhooks/endpoints (contains the raw signing secret once). */
export interface WebhookEndpointCreated extends WebhookEndpoint {
  secret: string;
}
export interface WebhookDelivery {
  id: string;
  endpointId: string;
  endpointName: string;
  endpointUrl: string;
  eventId: string;
  eventType: string;
  payload: unknown;
  status: 'pending' | 'succeeded' | 'failed';
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lastAttemptAt: string | null;
  deliveredAt: string | null;
  httpStatus: number | null;
  lastError: string | null;
  durationMs: number | null;
  createdAt: string;
}

/* ───────────────────────── Booking.com manual-mode importer ───────────────────────── */

export interface ImportFieldOption {
  key: string;
  label: string;
  required: boolean;
  hint?: string;
}
export interface BookingComPreviewRow {
  line: number;
  bookingNumber: string;
  status: string;
  mappedStatus: 'confirmed' | 'cancelled' | 'no_show' | 'pending' | null;
  guestName: string;
  email: string | null;
  phone: string | null;
  checkIn: string | null;
  checkOut: string | null;
  nights: number | null;
  roomType: string;
  ratePlan: string | null;
  adults: number;
  children: number;
  rooms: number;
  totalMinor: number | null;
  currency: string;
  commissionMinor: number | null;
  duplicate: boolean;
  issues: string[];
  warnings: string[];
  mappedUnitTypeId: string | null;
  mappedUnitTypeName: LocalizedText | null;
  mappedRatePlanId: string | null;
  mappedRatePlanName: LocalizedText | null;
}
export interface BookingComImportPreview {
  columns: string[];
  delimiter: string;
  totalRows: number;
  validRows: number;
  duplicateRows: number;
  errorRows: number;
  warningRows: number;
  fields: ImportFieldOption[];
  mapping: Record<string, number>;
  defaultUnitTypeId: string | null;
  defaultRatePlanId: string | null;
  rows: BookingComPreviewRow[];
  truncated: boolean;
}
export interface BookingComImportResultRow {
  line: number;
  bookingNumber: string;
  status: 'imported' | 'duplicate' | 'error';
  mappedStatus?: string;
  reservationId?: string;
  reference?: string;
  overbooked?: boolean;
  message?: string;
}
export interface BookingComImportResult {
  total: number;
  imported: number;
  duplicates: number;
  failed: number;
  overbooked: number;
  results: BookingComImportResultRow[];
}


/* ───────────────────────── Operating Model B — channel allocation pools ───────────────────────── */

export interface AllocationSettings {
  transfersEnabled: boolean;
  largeTransferThreshold: number;
  directSafetyStock: number;
  warnPercent: number;
  suggestPercent: number;
  criticalPercent: number;
  updatedAt: string | null;
}
export interface AllocationChannelOption {
  /** Anchor channel of the pool (direct family → the direct website channel). */
  channelId: string;
  channelCode: string;
  channelName: string;
  kind: 'direct' | 'manual' | 'ota' | 'connector';
  isDirect: boolean;
  /** Channel codes whose bookings/holds consume this pool (direct pool = website + front desk + phone). */
  memberCodes: string[];
  accountStatus: string;
  /** True when the channel account is disabled / in error / not connected → transfers are stopped. */
  disconnected: boolean;
}
export interface AllocationPoolRow {
  channelId: string;
  channelCode: string;
  channelName: string;
  isDirect: boolean;
  disconnected: boolean;
  allocated: number;
  booked: number;
  held: number;
  consumed: number;
  free: number;
  /** Free units that may be moved out (free − direct safety stock for the direct pool). */
  transferable: number;
  usagePercent: number | null;
  level: AllocationPoolLevel;
  alert: string | null;
  version: number;
}
export interface AllocationTypeDay {
  unitTypeId: string;
  unitTypeCode: string;
  unitTypeName: LocalizedText;
  date: string;
  mode: 'shared' | 'allocated';
  activeUnits: number;
  blocked: number;
  sellable: number;
  allocatedTotal: number;
  unallocated: number;
  overAllocated: boolean;
  directSafetyStock: number;
  dayVersion: number;
  pools: AllocationPoolRow[];
}
export interface AllocationBoardDay {
  date: string;
  types: AllocationTypeDay[];
}
export interface AllocationBoard {
  from: string;
  to: string;
  settings: AllocationSettings;
  channels: AllocationChannelOption[];
  days: AllocationBoardDay[];
}
export interface AllocationSuggestion {
  unitTypeId: string;
  unitTypeCode: string;
  unitTypeName: LocalizedText;
  date: string;
  fromChannelCode: string;
  fromChannelName: string;
  fromAvailable: number;
  toChannelCode: string;
  toChannelName: string;
  quantity: number;
  usagePercent: number;
  level: 'suggest' | 'critical';
  message: string;
}
export interface AllocationTransferNight {
  date: string;
  fromAllocated: number;
  fromConsumed: number;
  fromSafety: number;
  fromFree: number;
  toAllocated: number;
}
export interface AllocationTransferCalculation {
  minFree: number;
  quantity: number;
  nights: AllocationTransferNight[];
}
export interface AllocationTransferAppliedNight {
  date: string;
  fromAllocatedBefore: number;
  fromAllocatedAfter: number;
  toAllocatedBefore: number;
  toAllocatedAfter: number;
  fromVersion: number;
  toVersion: number;
}
export interface AllocationTransfer {
  id: string;
  unitTypeId: string;
  unitTypeCode: string;
  unitTypeName: LocalizedText;
  fromChannelId: string;
  fromChannelCode: string;
  fromChannelName: string;
  toChannelId: string;
  toChannelCode: string;
  toChannelName: string;
  startDate: string;
  endDate: string;
  nights: number;
  quantity: number;
  status: AllocationTransferStatus;
  note: string | null;
  reason: string | null;
  calculation: AllocationTransferCalculation | null;
  applied: AllocationTransferAppliedNight[] | null;
  requiresManagerApproval: boolean;
  createdByName: string | null;
  createdAt: string;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
}
export interface AllocationPlanResult {
  unitTypeId: string;
  from: string;
  to: string;
  days: number;
  pools: { channelCode: string; channelName: string; units: number }[];
  unallocatedPerNight: number;
  directSafetyStock: number;
}

/* ───────────────────────── Booking.com email tracking (inbound notifications) ───────────────────────── */

export interface BookingComEmailParsed {
  /** OTA the notification came from (detected from the sender/subject/body). */
  channel: OtaChannelCode;
  messageId: string;
  from: string;
  subject: string;
  date: string | null;
  /** confirmation (new booking / modification treated as confirmed) · cancellation · unknown */
  kind: 'confirmation' | 'cancellation' | 'modification' | 'unknown';
  /** Mapped booking status: confirmed · cancelled · unknown */
  status: 'confirmed' | 'cancelled' | 'unknown';
  bookingNumber: string;
  guestName: string;
  email: string;
  phone: string;
  checkIn: string;
  checkOut: string;
  roomType: string;
  ratePlan: string;
  adults: number | null;
  children: number | null;
  rooms: number | null;
  totalMinor: number | null;
  commissionMinor: number | null;
  currency: string;
  recognized: boolean;
  issues: string[];
}

export interface BookingComEmailPreview {
  parsed: BookingComEmailParsed;
  kind: BookingComEmailParsed['kind'];
  mappedUnitTypeName: LocalizedText | null;
  mappedRatePlanName: LocalizedText | null;
  /** True when the booking already exists locally (confirmation of a known booking or cancellation of a known booking). */
  duplicate: boolean;
  existing: { id: string; reference: string; status: string } | null;
  /** True when committing this email will do something useful (import a booking, cancel an existing one, update status). */
  ready: boolean;
  /** Blocking problems (the email cannot be imported while non-empty). */
  issues: string[];
  /** Non-blocking notes (e.g. no booking date in the email, platform price used). */
  warnings: string[];
  alreadyProcessed: boolean;
  message: string | null;
}

export interface BookingComEmailImportOutcome {
  ok: boolean;
  /** True when this exact email (Message-ID) was already handled earlier. */
  alreadyProcessed: boolean;
  status: 'processed' | 'duplicate' | 'failed';
  importStatus: 'imported' | 'duplicate' | 'error' | null;
  kind: BookingComEmailParsed['kind'];
  bookingNumber: string;
  reservationId: string | null;
  reference: string | null;
  overbooked: boolean;
  message: string | null;
  parsed: BookingComEmailParsed;
}

export interface EmailImportRecord {
  id: string;
  channelCode: OtaChannelCode;
  messageId: string | null;
  source: 'api' | 'inbox' | 'automation' | 'imap';
  fromEmail: string | null;
  subject: string | null;
  kind: 'confirmation' | 'cancellation' | 'modification' | 'unknown';
  bookingNumber: string | null;
  status: 'processed' | 'duplicate' | 'failed' | 'ignored';
  importStatus: 'imported' | 'duplicate' | 'error' | null;
  reservationId: string | null;
  reference: string | null;
  message: string | null;
  createdAt: string;
  createdByName: string | null;
}
