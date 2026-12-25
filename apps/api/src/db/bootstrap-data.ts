/**
 * Static configuration used by the production bootstrap (pnpm db:bootstrap).
 * Only real property configuration lives here: channel registry, channel listing mappings and the baseline
 * legal texts. No guests, reservations, payments or staff users are created by the bootstrap.
 */

export const PROD_LEGAL_TEXTS = {
  termsFr:
    "Les présentes conditions générales régissent les réservations effectuées auprès de Lunja Village. Le prix total affiché comprend l'hébergement, la TVA de 10 % et la taxe de séjour. Le paiement s'effectue à l'arrivée ou par virement bancaire selon l'option choisie lors de la réservation. L'arrivée est possible à partir de 15h00 et le départ doit être effectué avant 11h00. Un document d'identité valide est demandé pour chaque adulte à l'arrivée, conformément à la loi 80-14 relative aux établissements touristiques. Les données personnelles sont traitées conformément à la loi 09-08. Toute annulation doit être effectuée via le lien de gestion de la réservation ou auprès de reservations@lunjavillage.com.",
  termsEn:
    "These booking terms govern reservations made with Lunja Village. The total price shown includes accommodation, 10% VAT and tourist tax. Payment is made on arrival or by bank transfer depending on the option selected at booking. Check-in is from 15:00 and check-out is before 11:00. A valid identity document is required for every adult on arrival, in accordance with Law 80-14 on tourist establishments. Personal data is processed in accordance with Law 09-08. Cancellations must be made through the booking management link or by email to reservations@lunjavillage.com.",
  termsAr:
    "تحكم هذه الشروط العامة الحجوزات التي تتم لدى لونجا فيلاج. يشمل السعر الإجمالي المعروض الإقامة والضريبة على القيمة المضافة بنسبة 10٪ والرسم السياحي. يتم الدفع عند الوصول أو عن طريق التحويل البنكي حسب الخيار المحدد عند الحجز. تسجيل الوصول ابتداءً من الساعة 15:00 والمغادرة قبل الساعة 11:00. يُطلب مستند هوية ساري المفعول لكل شخص بالغ عند الوصول، وفقًا للقانون 80-14 المتعلق بالمؤسسات السياحية. تُعالج البيانات الشخصية وفقًا للقانون 09-08. يجب أن تتم الإلغاءات عبر رابط إدارة الحجز أو عبر البريد الإلكتروني reservations@lunjavillage.com.",
  privacyFr:
    "Lunja Village collecte uniquement les données nécessaires au traitement de votre réservation : identité, coordonnées, dates de séjour et préférences. Ces données ne sont jamais vendues. Les informations d'identité exigées par la réglementation sont conservées douze mois puis supprimées. Vous pouvez demander l'accès, la rectification ou la suppression de vos données en écrivant à reservations@lunjavillage.com. Les communications marketing sont soumises à un consentement séparé.",
  privacyEn:
    "Lunja Village collects only the data needed to process your booking: identity, contact details, stay dates and preferences. This data is never sold. Identity information required by regulation is kept for twelve months and then deleted. You can request access, correction or deletion of your data by writing to reservations@lunjavillage.com. Marketing messages require separate consent.",
  privacyAr:
    "تجمع لونجا فيلاج فقط البيانات اللازمة لمعالجة حجزكم: الهوية، بيانات الاتصال، تواريخ الإقامة والتفضيلات. لا تُباع هذه البيانات أبدًا. تُحفظ معلومات الهوية المطلوبة نظامًا لمدة اثني عشر شهرًا ثم تُحذف. يمكنكم طلب الوصول إلى بياناتكم أو تصحيحها أو حذفها عبر مراسلة reservations@lunjavillage.com. تخضع الرسائل التسويقية لموافقة منفصلة.",
  cancelFr:
    "Annulation gratuite jusqu'à 48 heures avant l'arrivée pour les tarifs remboursables (Flexible, Petit-déjeuner inclus, Demi-pension). Les tarifs non remboursables ne sont ni remboursables ni modifiables. En cas d'annulation tardive ou de non-présentation sur un tarif remboursable, le montant de la première nuit peut être retenu. Les remboursements éventuels sont effectués par le même moyen de paiement que celui utilisé lors de la réservation.",
  cancelEn:
    "Free cancellation up to 48 hours before arrival on refundable rates (Flexible, Bed & Breakfast, Half Board). Non-refundable rates cannot be refunded or changed. For late cancellation or no-show on a refundable rate, the first night may be charged. Any refunds are returned via the same payment method used for the booking.",
  cancelAr:
    "إلغاء مجاني حتى 48 ساعة قبل الوصول للأسعار القابلة للاسترداد (المرن، مع الإفطار، نصف إقامة). الأسعار غير القابلة للاسترداد لا تُرد ولا تُعدّل. في حالة الإلغاء المتأخر أو عدم الحضور للأسعار القابلة للاسترداد، قد يتم احتساب قيمة الليلة الأولى. تتم أي مبالغ مستردة بنفس طريقة الدفع المستخدمة عند الحجز.",
};

import { OTA_PROFILES } from '../lib/ota-channels.js';

const OTA_MANUAL_ERROR = {
  booking_com: OTA_PROFILES.booking_com.manualLastError,
  expedia: OTA_PROFILES.expedia.manualLastError,
  airbnb: OTA_PROFILES.airbnb.manualLastError,
  agoda: OTA_PROFILES.agoda.manualLastError,
  accor: OTA_PROFILES.accor.manualLastError,
  yanolja_ezee: OTA_PROFILES.yanolja_ezee.manualLastError,
};

/** Production channel registry: direct channels active, OTAs honest (manual import by default, optional partner API). */
export const PROD_CHANNELS = [
  { id: '30000000-0000-4000-8000-000000000501', code: 'website', name: 'Direct website', kind: 'direct', commissionPercent: 0, connectorType: 'none', sortOrder: 1, accountStatus: 'active', lastError: null as string | null },
  { id: '30000000-0000-4000-8000-000000000502', code: 'front_desk', name: 'Front desk', kind: 'manual', commissionPercent: 0, connectorType: 'none', sortOrder: 2, accountStatus: 'active', lastError: null },
  { id: '30000000-0000-4000-8000-000000000503', code: 'phone', name: 'Phone / email', kind: 'manual', commissionPercent: 0, connectorType: 'none', sortOrder: 3, accountStatus: 'active', lastError: null },
  { id: '30000000-0000-4000-8000-000000000505', code: 'booking_com', name: 'Booking.com', kind: 'ota', commissionPercent: 15, connectorType: 'none', sortOrder: 5, accountStatus: 'pending_approval', lastError: OTA_MANUAL_ERROR.booking_com },
  { id: '30000000-0000-4000-8000-000000000506', code: 'expedia', name: 'Expedia', kind: 'ota', commissionPercent: 15, connectorType: 'none', sortOrder: 6, accountStatus: 'pending_approval', lastError: OTA_MANUAL_ERROR.expedia },
  { id: '30000000-0000-4000-8000-000000000507', code: 'airbnb', name: 'Airbnb', kind: 'ota', commissionPercent: 15, connectorType: 'none', sortOrder: 7, accountStatus: 'pending_approval', lastError: OTA_MANUAL_ERROR.airbnb },
  { id: '30000000-0000-4000-8000-000000000508', code: 'agoda', name: 'Agoda', kind: 'ota', commissionPercent: 17, connectorType: 'none', sortOrder: 8, accountStatus: 'pending_approval', lastError: OTA_MANUAL_ERROR.agoda },
  { id: '30000000-0000-4000-8000-000000000509', code: 'accor', name: 'Accor (C477)', kind: 'ota', commissionPercent: 10, connectorType: 'none', sortOrder: 9, accountStatus: 'pending_approval', lastError: OTA_MANUAL_ERROR.accor },
  { id: '30000000-0000-4000-8000-000000000510', code: 'yanolja_ezee', name: 'Yanolja / IPMS247 (legacy)', kind: 'ota', commissionPercent: 12, connectorType: 'none', sortOrder: 10, accountStatus: 'pending_approval', lastError: OTA_MANUAL_ERROR.yanolja_ezee },
] as const;

/** Booking.com room-name → unit type mappings (used by the manual-mode reservations importer). */
export const PROD_LISTINGS = [
  { channelCode: 'booking_com', unitTypeCode: 'BUNG-GDN', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Garden View', externalRateName: 'Room Only / Breakfast', notes: 'Booking.com room name.' },
  { channelCode: 'booking_com', unitTypeCode: 'BUNG-POOL', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Pool View', externalRateName: 'Room Only / Breakfast', notes: 'Booking.com room name.' },
  { channelCode: 'booking_com', unitTypeCode: 'BUNG-SEA', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Sea View', externalRateName: 'Room Only / Breakfast', notes: 'Booking.com room name.' },
  { channelCode: 'booking_com', unitTypeCode: 'APT-GDN', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Garden View', externalRateName: 'Room Only / Breakfast', notes: 'Booking.com room name.' },
  { channelCode: 'booking_com', unitTypeCode: 'APT-SEA', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Sea View', externalRateName: 'Room Only / Breakfast', notes: 'Booking.com room name.' },
  // Expedia — room names as they appear in the Partner Central reservations report. Rename them in
  // Distribution → Listing mapping if the live Expedia listing uses different room names.
  { channelCode: 'expedia', unitTypeCode: 'BUNG-GDN', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Garden View', externalRateName: 'Room Only', notes: 'Expedia room name (adjust to Partner Central if different).' },
  { channelCode: 'expedia', unitTypeCode: 'BUNG-POOL', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Pool View', externalRateName: 'Room Only', notes: 'Expedia room name (adjust to Partner Central if different).' },
  { channelCode: 'expedia', unitTypeCode: 'BUNG-SEA', externalListingId: 'lunja-village', externalRoomName: 'Bungalow-Sea View', externalRateName: 'Room Only', notes: 'Expedia room name (adjust to Partner Central if different).' },
  { channelCode: 'expedia', unitTypeCode: 'APT-GDN', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Garden View', externalRateName: 'Room Only', notes: 'Expedia room name (adjust to Partner Central if different).' },
  { channelCode: 'expedia', unitTypeCode: 'APT-SEA', externalListingId: 'lunja-village', externalRoomName: 'Apartment-Sea View', externalRateName: 'Room Only', notes: 'Expedia room name (adjust to Partner Central if different).' },
  // Airbnb, Agoda, Accor and Yanolja/eZee use the same 5 canonical room names so manual CSV/email imports map
  // cleanly out of the box. Rename in Distribution → Listing mapping to match each live listing.
  ...(['airbnb', 'agoda', 'accor', 'yanolja_ezee'] as const).flatMap((channelCode) => {
    const externalListingId = channelCode === 'accor' ? 'C477' : channelCode === 'yanolja_ezee' ? '46558' : 'lunja-village';
    const rows: { channelCode: string; unitTypeCode: string; externalListingId: string; externalRoomName: string; externalRateName: string | null; notes: string }[] = [
      { unitTypeCode: 'BUNG-GDN', externalRoomName: 'Bungalow-Garden View' },
      { unitTypeCode: 'BUNG-POOL', externalRoomName: 'Bungalow-Pool View' },
      { unitTypeCode: 'BUNG-SEA', externalRoomName: 'Bungalow-Sea View' },
      { unitTypeCode: 'APT-GDN', externalRoomName: 'Apartment-Garden View' },
      { unitTypeCode: 'APT-SEA', externalRoomName: 'Apartment-Sea View' },
    ].map((r) => ({
      channelCode,
      unitTypeCode: r.unitTypeCode,
      externalListingId,
      externalRoomName: r.externalRoomName,
      externalRateName: 'Room Only',
      notes: 'Canonical room name — adjust to the live listing if different.',
    }));
    return rows;
  }),
] as const;
