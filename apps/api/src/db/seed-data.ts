/** Static content for the synthetic demo dataset (local development and E2E only). Never used by the production bootstrap. */

export const DEMO_PASSWORD = 'LunjaDemo!2026';

export const DEMO_USERS = [
  { email: 'gm@lunja.local', fullName: 'Yasmine El Amrani', role: 'general_manager', phone: '+212 661 000 101' },
  { email: 'reservations@lunja.local', fullName: 'Karim Benali', role: 'reservations_manager', phone: '+212 661 000 102' },
  { email: 'frontdesk@lunja.local', fullName: 'Salma Idrissi', role: 'front_desk', phone: '+212 661 000 103' },
  { email: 'housekeeping@lunja.local', fullName: 'Nadia Ouachou', role: 'housekeeping_supervisor', phone: '+212 661 000 104' },
  { email: 'housekeeper@lunja.local', fullName: 'Fatima Zahra Alaoui', role: 'housekeeper', phone: '+212 661 000 105' },
  { email: 'maintenance@lunja.local', fullName: 'Youssef Bouzid', role: 'maintenance_manager', phone: '+212 661 000 106' },
  { email: 'finance@lunja.local', fullName: 'Omar Tazi', role: 'finance', phone: '+212 661 000 107' },
  { email: 'integrations@lunja.local', fullName: 'Tariq Haddad', role: 'integration_admin', phone: '+212 661 000 108' },
  { email: 'auditor@lunja.local', fullName: 'Claire Fontaine', role: 'auditor', phone: '+212 661 000 109' },
  { email: 'owner@lunja.local', fullName: 'Abdellah Mansouri', role: 'owner', phone: '+212 661 000 110' },
] as const;

export const ROLE_SEED = [
  { code: 'general_manager', name: 'General Manager', description: 'Full property operations, users, settings and audit.' },
  { code: 'reservations_manager', name: 'Reservations Manager', description: 'Reservations, rates, inventory, guests and reports.' },
  { code: 'front_desk', name: 'Front Desk', description: 'Arrivals, departures, check-in/out, payments, guest profiles.' },
  { code: 'housekeeping_supervisor', name: 'Housekeeping Supervisor', description: 'Housekeeping board, tasks, inspections and maintenance reports.' },
  { code: 'housekeeper', name: 'Housekeeper', description: 'Assigned cleaning tasks and unit cleanliness status.' },
  { code: 'maintenance_manager', name: 'Maintenance Manager', description: 'Tickets, repairs and out-of-order inventory.' },
  { code: 'finance', name: 'Finance', description: 'Folios, payments, invoices, cash close, reports and audit.' },
  { code: 'integration_admin', name: 'Integration Administrator', description: 'Channels, listing mappings, sync jobs and iCal feeds.' },
  { code: 'auditor', name: 'Auditor', description: 'Read-only access to operations, finance, reports and audit.' },
  { code: 'owner', name: 'Property Owner', description: 'Read-only overview, reports and audit.' },
] as const;

export interface SeedUnitType {
  id: string;
  code: string;
  slug: string;
  nameFr: string;
  nameEn: string;
  nameAr: string;
  shortFr: string;
  shortEn: string;
  shortAr: string;
  descFr: string;
  descEn: string;
  descAr: string;
  baseRateMinor: number;
  bedrooms: number;
  maxOccupancy: number;
  beds: string;
  sizeSqm: number;
  amenities: string[];
  photos: string[];
  sortOrder: number;
  unitCount: number;
  unitPrefix: string;
  zoneCode: string;
  zoneName: string;
  zoneKind: string;
  buildingCount: number;
  category: 'bungalow' | 'apartment';
}

export const SEED_UNIT_TYPES: SeedUnitType[] = [
  {
    id: '10000000-0000-4000-8000-000000000101',
    code: 'BUNG',
    slug: 'bungalow',
    nameFr: 'Bungalow',
    nameEn: 'Bungalow',
    nameAr: 'بنغلاط',
    shortFr: 'Chalet de plain-pied de 75 m², deux chambres et terrasse privée.',
    shortEn: 'Single-storey 75 m² chalet with two bedrooms and a private terrace.',
    shortAr: 'شاليه أرضي بمساحة 75 م²، غرفتا نوم وتراس خاص.',
    descFr: "Situé au rez-de-chaussée, ce chalet lumineux et spacieux de deux chambres comprend un salon séparé avec canapé confortable et télévision à écran plat, une chambre avec lit queen size et une chambre avec lits jumeaux. Il dispose d'une salle de bain avec baignoire, d'une cuisine ouverte entièrement équipée (réfrigérateur, four, machine à café, bouilloire, grille-pain, plaque électrique, vaisselle et couverts) et d'une terrasse privée. Capacité maximale : 4 personnes.",
    descEn: 'Located on the ground floor, this bright and spacious two-bedroom chalet features a separate living room with a comfortable sofa and flat-screen TV, one queen-size bedroom and one twin bedroom. It has a bathroom with bathtub, a fully equipped open kitchen (fridge, oven, coffee machine, kettle, toaster, electric cooktop, dishes and cutlery) and a private terrace. Maximum occupancy: 4 guests.',
    descAr: 'يقع هذا الشاليه في الطابق الأرضي، ويتكون من غرفتي نوم وصالة معيشة منفصلة بأريكة مريحة وتلفاز بشاشة مسطحة، وغرفة بسرير كبير وأخرى بسريرين منفردين، وحمام بحوض استحمام ومطبخ مفتوح مجهز بالكامل وتراس خاص. الطاقة القصوى: 4 أشخاص.',
    baseRateMinor: 68000,
    bedrooms: 2,
    maxOccupancy: 4,
    beds: '1 queen bed + 2 twin beds',
    sizeSqm: 75,
    amenities: ['air_conditioning', 'bathtub', 'coffee_machine', 'kitchen', 'terrace', 'wifi', 'tv', 'safe', 'parking', 'housekeeping'],
    photos: ['/images/bungalow-garden.svg', '/images/bungalow-interior.svg', '/images/resort-pool.svg'],
    sortOrder: 1,
    unitCount: 104,
    unitPrefix: 'B',
    zoneCode: 'Z-B',
    zoneName: 'Bungalows',
    zoneKind: 'garden',
    buildingCount: 12,
    category: 'bungalow',
  },
  {
    id: '10000000-0000-4000-8000-000000000104',
    code: 'APT',
    slug: 'apartment',
    nameFr: 'Appartement',
    nameEn: 'Apartment',
    nameAr: 'شقة',
    shortFr: 'Appart-hôtel de 75 m², deux chambres, cuisine équipée et grand balcon.',
    shortEn: '75 m² apart-hotel with two bedrooms, equipped kitchen and a large balcony.',
    shortAr: 'شقة فندقية بمساحة 75 م²، غرفتا نوم ومطبخ مجهز وشرفة كبيرة.',
    descFr: "L'appartement est idéal pour les familles et les longs séjours : deux chambres, un séjour avec canapé et télévision, une salle de bain avec baignoire, une cuisine entièrement équipée et un grand balcon. Le ménage est assuré trois fois par semaine ; le linge de maison et le parking sont inclus. Capacité maximale : 4 personnes.",
    descEn: 'The apartment is ideal for families and longer stays: two bedrooms, a living area with sofa and TV, a bathroom with bathtub, a fully equipped kitchen and a large balcony. Housekeeping is provided three times a week; linen and parking are included. Maximum occupancy: 4 guests.',
    descAr: 'تعد الشقة مثالية للعائلات والإقامات الطويلة: غرفتا نوم، صالة معيشة بأريكة وتلفاز، حمام بحوض استحمام، مطبخ مجهز بالكامل وشرفة كبيرة. يتم التنظيف ثلاث مرات أسبوعيًا، وتشمل الخدمة البياضات وموقف السيارات. الطاقة القصوى: 4 أشخاص.',
    baseRateMinor: 56000,
    bedrooms: 2,
    maxOccupancy: 4,
    beds: '1 queen bed + 2 twin beds',
    sizeSqm: 75,
    amenities: ['air_conditioning', 'bathtub', 'coffee_machine', 'kitchen', 'terrace', 'wifi', 'tv', 'safe', 'parking', 'housekeeping'],
    photos: ['/images/apartment-garden.svg', '/images/apartment-interior.svg', '/images/resort-pool.svg'],
    sortOrder: 2,
    unitCount: 180,
    unitPrefix: 'A',
    zoneCode: 'Z-A',
    zoneName: 'Appartements',
    zoneKind: 'garden',
    buildingCount: 10,
    category: 'apartment',
  },
];

export const SEED_RATE_PLANS = [
  {
    id: '20000000-0000-4000-8000-000000000201',
    code: 'flex',
    nameFr: 'Flexible — Chambre seule',
    nameEn: 'Flexible — Room only',
    nameAr: 'مرن — بدون إفطار',
    descFr: 'Annulation gratuite jusqu’à 48 heures avant l’arrivée. Paiement à l’hôtel.',
    descEn: 'Free cancellation up to 48 hours before arrival. Pay at the property.',
    descAr: 'إلغاء مجاني حتى 48 ساعة قبل الوصول. الدفع عند الوصول.',
    mealPlan: 'room_only',
    modifierPercent: 0,
    adjustmentMinor: 0,
    refundable: true,
    cancellationHours: 48,
    penaltyPercent: 0,
    minStay: 1,
    sortOrder: 1,
  },
  {
    id: '20000000-0000-4000-8000-000000000202',
    code: 'nonref',
    nameFr: 'Non remboursable — Chambre seule',
    nameEn: 'Non-refundable — Room only',
    nameAr: 'غير قابل للاسترداد — بدون إفطار',
    descFr: 'Le meilleur prix, sans remboursement en cas d’annulation ou de non-présentation.',
    descEn: 'Our best price, non-refundable in case of cancellation or no-show.',
    descAr: 'أفضل سعر، غير قابل للاسترداد في حالة الإلغاء أو عدم الحضور.',
    mealPlan: 'room_only',
    modifierPercent: -10,
    adjustmentMinor: 0,
    refundable: false,
    cancellationHours: 0,
    penaltyPercent: 100,
    minStay: 1,
    sortOrder: 2,
  },
  {
    id: '20000000-0000-4000-8000-000000000203',
    code: 'bb',
    nameFr: 'Petit-déjeuner inclus',
    nameEn: 'Bed & Breakfast',
    nameAr: 'مع الإفطار',
    descFr: 'Nuit + petit-déjeuner buffet servi au restaurant principal. Annulation gratuite 48 h avant l’arrivée.',
    descEn: 'Room plus buffet breakfast at the main restaurant. Free cancellation 48 h before arrival.',
    descAr: 'إقامة مع إفطار بوفيه في المطعم الرئيسي. إلغاء مجاني 48 ساعة قبل الوصول.',
    mealPlan: 'breakfast',
    modifierPercent: 0,
    adjustmentMinor: 12000,
    refundable: true,
    cancellationHours: 48,
    penaltyPercent: 0,
    minStay: 1,
    sortOrder: 3,
  },
  {
    id: '20000000-0000-4000-8000-000000000204',
    code: 'hb',
    nameFr: 'Demi-pension',
    nameEn: 'Half Board',
    nameAr: 'نصف إقامة',
    descFr: 'Nuit + petit-déjeuner et dîner au restaurant principal. Annulation gratuite 48 h avant l’arrivée.',
    descEn: 'Room plus breakfast and dinner at the main restaurant. Free cancellation 48 h before arrival.',
    descAr: 'إقامة مع الإفطار والعشاء في المطعم الرئيسي. إلغاء مجاني 48 ساعة قبل الوصول.',
    mealPlan: 'half_board',
    modifierPercent: 0,
    adjustmentMinor: 32000,
    refundable: true,
    cancellationHours: 48,
    penaltyPercent: 0,
    minStay: 1,
    sortOrder: 4,
  },
];

export const SEED_CHANNELS = [
  { id: '30000000-0000-4000-8000-000000000501', code: 'website', name: 'Direct website', kind: 'direct', commissionPercent: 0, connectorType: 'none', sortOrder: 1, accountStatus: 'active', lastError: null as string | null },
  { id: '30000000-0000-4000-8000-000000000502', code: 'front_desk', name: 'Front desk', kind: 'manual', commissionPercent: 0, connectorType: 'none', sortOrder: 2, accountStatus: 'active', lastError: null },
  { id: '30000000-0000-4000-8000-000000000503', code: 'phone', name: 'Phone / email', kind: 'manual', commissionPercent: 0, connectorType: 'none', sortOrder: 3, accountStatus: 'active', lastError: null },
  { id: '30000000-0000-4000-8000-000000000504', code: 'mock_ota', name: 'Mock OTA (test connector)', kind: 'connector', commissionPercent: 12, connectorType: 'mock', sortOrder: 4, accountStatus: 'mock', lastError: null },
  { id: '30000000-0000-4000-8000-000000000505', code: 'booking_com', name: 'Booking.com', kind: 'ota', commissionPercent: 15, connectorType: 'none', sortOrder: 5, accountStatus: 'pending_approval', lastError: 'New connectivity providers are paused. No live connection — manual mode: import the Extranet reservations report (Distribution → Import).' },
  { id: '30000000-0000-4000-8000-000000000506', code: 'expedia', name: 'Expedia', kind: 'ota', commissionPercent: 15, connectorType: 'none', sortOrder: 6, accountStatus: 'pending_approval', lastError: 'Technology-partner approval required. No live connection.' },
  { id: '30000000-0000-4000-8000-000000000507', code: 'airbnb', name: 'Airbnb', kind: 'ota', commissionPercent: 15, connectorType: 'none', sortOrder: 7, accountStatus: 'pending_approval', lastError: 'Partner programme only. iCal export can be used for mapped categories.' },
  { id: '30000000-0000-4000-8000-000000000508', code: 'agoda', name: 'Agoda', kind: 'ota', commissionPercent: 17, connectorType: 'none', sortOrder: 8, accountStatus: 'pending_approval', lastError: 'Partner review required. No live connection.' },
  { id: '30000000-0000-4000-8000-000000000509', code: 'accor', name: 'Accor (C477)', kind: 'ota', commissionPercent: 10, connectorType: 'none', sortOrder: 9, accountStatus: 'pending_approval', lastError: 'Contract-dependent CRS. Not connected.' },
  { id: '30000000-0000-4000-8000-000000000510', code: 'yanolja_ezee', name: 'Yanolja / IPMS247 (legacy)', kind: 'ota', commissionPercent: 12, connectorType: 'none', sortOrder: 10, accountStatus: 'pending_approval', lastError: 'Legacy booking engine returned no availability. API is a paid add-on. Not connected.' },
];

export const SEED_LISTINGS: { channelCode: string; unitTypeCode: string; externalListingId: string; externalRoomName: string; externalRateName: string | null; notes: string }[] = [
  // Booking.com — 5 room types (from research notes)
  { channelCode: 'booking_com', unitTypeCode: 'BUNG-GDN', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Garden View', externalRateName: 'Room Only / Breakfast', notes: 'Public room name on Booking.com.' },
  { channelCode: 'booking_com', unitTypeCode: 'BUNG-POOL', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Pool View', externalRateName: 'Room Only / Breakfast', notes: 'Public room name on Booking.com.' },
  { channelCode: 'booking_com', unitTypeCode: 'BUNG-SEA', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Sea View', externalRateName: 'Room Only / Breakfast', notes: 'Public room name on Booking.com.' },
  { channelCode: 'booking_com', unitTypeCode: 'APT-GDN', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Garden View', externalRateName: 'Room Only / Breakfast', notes: 'Public room name on Booking.com.' },
  { channelCode: 'booking_com', unitTypeCode: 'APT-SEA', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Sea View', externalRateName: 'Room Only / Breakfast', notes: 'Public room name on Booking.com.' },
  // Expedia — 5 room types (same canonical names; adjust in Partner Central if different)
  { channelCode: 'expedia', unitTypeCode: 'BUNG-GDN', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Garden View', externalRateName: 'Room Only', notes: 'Expedia room name.' },
  { channelCode: 'expedia', unitTypeCode: 'BUNG-POOL', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Pool View', externalRateName: 'Room Only', notes: 'Expedia room name.' },
  { channelCode: 'expedia', unitTypeCode: 'BUNG-SEA', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Sea View', externalRateName: 'Room Only', notes: 'Expedia room name.' },
  { channelCode: 'expedia', unitTypeCode: 'APT-GDN', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Garden View', externalRateName: 'Room Only', notes: 'Expedia room name.' },
  { channelCode: 'expedia', unitTypeCode: 'APT-SEA', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Sea View', externalRateName: 'Room Only', notes: 'Expedia room name.' },
  // Airbnb — 5 room types (canonical names; adjust in the Airbnb listing if different)
  { channelCode: 'airbnb', unitTypeCode: 'BUNG-GDN', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Garden View', externalRateName: 'Room Only', notes: 'Airbnb room name.' },
  { channelCode: 'airbnb', unitTypeCode: 'BUNG-POOL', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Pool View', externalRateName: 'Room Only', notes: 'Airbnb room name.' },
  { channelCode: 'airbnb', unitTypeCode: 'BUNG-SEA', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Sea View', externalRateName: 'Room Only', notes: 'Airbnb room name.' },
  { channelCode: 'airbnb', unitTypeCode: 'APT-GDN', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Garden View', externalRateName: 'Room Only', notes: 'Airbnb room name.' },
  { channelCode: 'airbnb', unitTypeCode: 'APT-SEA', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Sea View', externalRateName: 'Room Only', notes: 'Airbnb room name.' },
  // Agoda — 5 room types
  { channelCode: 'agoda', unitTypeCode: 'BUNG-GDN', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Garden View', externalRateName: 'Room Only', notes: 'Agoda room name.' },
  { channelCode: 'agoda', unitTypeCode: 'BUNG-POOL', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Pool View', externalRateName: 'Room Only', notes: 'Agoda room name.' },
  { channelCode: 'agoda', unitTypeCode: 'BUNG-SEA', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Sea View', externalRateName: 'Room Only', notes: 'Agoda room name.' },
  { channelCode: 'agoda', unitTypeCode: 'APT-GDN', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Garden View', externalRateName: 'Room Only', notes: 'Agoda room name.' },
  { channelCode: 'agoda', unitTypeCode: 'APT-SEA', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Sea View', externalRateName: 'Room Only', notes: 'Agoda room name.' },
  // Accor C477 — 5 room types
  { channelCode: 'accor', unitTypeCode: 'BUNG-GDN', externalListingId: 'C477', externalRoomName: '2-bedroom bungalow', externalRateName: null, notes: 'Accor C477 room type.' },
  { channelCode: 'accor', unitTypeCode: 'BUNG-POOL', externalListingId: 'C477', externalRoomName: 'Bungalow pool view', externalRateName: null, notes: 'Accor C477 room type.' },
  { channelCode: 'accor', unitTypeCode: 'BUNG-SEA', externalListingId: 'C477', externalRoomName: 'Bungalow sea view', externalRateName: null, notes: 'Accor C477 room type.' },
  { channelCode: 'accor', unitTypeCode: 'APT-GDN', externalListingId: 'C477', externalRoomName: '2-bedroom apartment', externalRateName: null, notes: 'Accor C477 room type.' },
  { channelCode: 'accor', unitTypeCode: 'APT-SEA', externalListingId: 'C477', externalRoomName: 'Apartment sea view', externalRateName: null, notes: 'Accor C477 room type.' },
  // Legacy eZee / IPMS247 — 3 room types
  { channelCode: 'yanolja_ezee', unitTypeCode: 'BUNG-GDN', externalListingId: '46558', externalRoomName: 'Bungalow 4 personnes', externalRateName: 'logement uniquement', notes: 'Legacy engine groups all bungalows under one type.' },
  { channelCode: 'yanolja_ezee', unitTypeCode: 'APT-GDN', externalListingId: '46558', externalRoomName: 'Appart-Hotel 4 personnes', externalRateName: 'Room Only', notes: 'Legacy engine type.' },
  { channelCode: 'yanolja_ezee', unitTypeCode: 'APT-SEA', externalListingId: '46558', externalRoomName: 'Appartement supérieur vue mer', externalRateName: 'Room Only', notes: 'Legacy engine lists max occupancy 6 — our canonical type is 4.' },
  // Mock OTA connector (test only)
  { channelCode: 'mock_ota', unitTypeCode: 'BUNG-GDN', externalListingId: 'MOCK-LV-01', externalRoomName: 'Bungalow Jardin (mock)', externalRateName: 'Mock Standard', notes: 'Used by the mock inbound booking test.' },
  { channelCode: 'mock_ota', unitTypeCode: 'BUNG-POOL', externalListingId: 'MOCK-LV-02', externalRoomName: 'Bungalow Piscine (mock)', externalRateName: 'Mock Standard', notes: 'Used by the mock inbound booking test.' },
  { channelCode: 'mock_ota', unitTypeCode: 'BUNG-SEA', externalListingId: 'MOCK-LV-03', externalRoomName: 'Bungalow Mer (mock)', externalRateName: 'Mock Standard', notes: 'Used by the mock inbound booking test.' },
  { channelCode: 'mock_ota', unitTypeCode: 'APT-GDN', externalListingId: 'MOCK-LV-04', externalRoomName: 'Appartement Jardin (mock)', externalRateName: 'Mock Standard', notes: 'Used by the mock inbound booking test.' },
  { channelCode: 'mock_ota', unitTypeCode: 'APT-SEA', externalListingId: 'MOCK-LV-05', externalRoomName: 'Appartement Mer (mock)', externalRateName: 'Mock Standard', notes: 'Used by the mock inbound booking test.' },
];

export const SEED_PROMOTIONS = [
  { code: 'LUNJA10', name: 'Long stay — 10% off', description: '10% off stays of 3 nights or more.', discountType: 'percent', discountValue: 10, minNights: 3, maxUses: null as number | null },
  { code: 'EARLYBIRD', name: 'Early booking — MAD 300 off', description: 'MAD 300 off stays of 5 nights or more.', discountType: 'fixed', discountValue: 30000, minNights: 5, maxUses: null as number | null },
  { code: 'SUMMER15', name: 'Summer 15%', description: '15% off stays of 4 nights or more for high-season arrivals.', discountType: 'percent', discountValue: 15, minNights: 4, maxUses: 200 as number | null },
];

export { PROD_LEGAL_TEXTS as LEGAL_TEXTS } from './bootstrap-data.js';

export const GUEST_FIRST_NAMES = ['Amine', 'Sofia', 'Lucas', 'Emma', 'Youssef', 'Camille', 'Daniel', 'Ines', 'Thomas', 'Aya', 'Mehdi', 'Chloé', 'Oliver', 'Nora', 'Hugo', 'Leila', 'Adam', 'Manon', 'Elias', 'Sarah', 'Romain', 'Zineb', 'Julien', 'Maya', 'Karim', 'Clara', 'Nabil', 'Hannah', 'Ismael', 'Léa', 'Omar', 'Anna', 'Rachid', 'Elena', 'Samir', 'Laura', 'Idriss', 'Julia', 'Hamza', 'Eva', 'Mounir', 'Alice', 'Tarik', 'Charlotte', 'Walid', 'Lucie', 'Anas', 'Sophie', 'Bilal', 'Marion'];
export const GUEST_LAST_NAMES = ['El Fassi', 'Martin', 'Bennani', 'Schmidt', 'Alaoui', 'Dubois', 'Wilson', 'Tazi', 'Bernard', 'Haddad', 'Moreau', 'Smith', 'Chraibi', 'Laurent', 'Brown', 'Bourkia', 'Garcia', 'Lefèvre', 'Idrissi', 'Meyer', 'Roux', 'Berrada', 'Fontaine', 'Amrani', 'Lopez', 'Simon', 'Kabbaj', 'Weber', 'Naciri', 'Girard', 'Rossi', 'Mansour', 'Fournier', 'Petit', 'Saidi', 'Mercier', 'Bennis', 'Clark', 'Ziani', 'Blanc', 'Aït Ali', 'Guerin', 'Fassi', 'Ramos', 'Bennani', 'Lemoine', 'Ouali', 'Taylor', 'Khalil', 'Perrin'];
export const GUEST_COUNTRIES = ['MA', 'MA', 'MA', 'FR', 'FR', 'FR', 'GB', 'ES', 'DE', 'BE', 'NL', 'US', 'PT', 'IT'];
