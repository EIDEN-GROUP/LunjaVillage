/**
 * Guide (tutorial + assistant) translations and tour script.
 * The dashboard itself is English; the guide dock speaks English, French, Arabic (RTL) and Spanish,
 * auto-detected from the browser language and switchable from the widget.
 */

import type { Permission } from '@lunja/contracts';

export type GuideLang = 'en' | 'fr' | 'ar' | 'es';
export type Localized = Record<GuideLang, string>;

export const GUIDE_LANGS: { code: GuideLang; label: string; native: string }[] = [
  { code: 'en', label: 'EN', native: 'English' },
  { code: 'fr', label: 'FR', native: 'Français' },
  { code: 'ar', label: 'AR', native: 'العربية' },
  { code: 'es', label: 'ES', native: 'Español' },
];

export function isGuideLang(value: string | null | undefined): value is GuideLang {
  return value === 'en' || value === 'fr' || value === 'ar' || value === 'es';
}

export function detectGuideLang(): GuideLang {
  try {
    const saved = window.localStorage.getItem('lunja.guide.lang');
    if (isGuideLang(saved)) return saved;
  } catch {
    /* ignore */
  }
  const nav = (navigator.languages?.[0] ?? navigator.language ?? 'en').toLowerCase();
  if (nav.startsWith('fr')) return 'fr';
  if (nav.startsWith('ar')) return 'ar';
  if (nav.startsWith('es')) return 'es';
  return 'en';
}

export function guideDir(lang: GuideLang): 'ltr' | 'rtl' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

export interface GuideUi {
  tutorial: string;
  askAi: string;
  close: string;
  skip: string;
  next: string;
  back: string;
  finish: string;
  stepOf: string;
  gotIt: string;
  showMe: string;
  openPage: string;
  chatTitle: string;
  chatSubtitle: string;
  chatHello: string;
  chatPlaceholder: string;
  send: string;
  suggestionsTitle: string;
  clearChat: string;
  language: string;
  you: string;
  assistant: string;
  closeChat: string;
  fallback: string;
  offlineNote: string;
}

export const GUIDE_UI: Record<GuideLang, GuideUi> = {
  en: {
    tutorial: 'Tutorial',
    askAi: 'Ask Helper',
    close: 'Close',
    skip: 'Skip tour',
    next: 'Next',
    back: 'Back',
    finish: 'Finish',
    stepOf: 'Step {n} of {total}',
    gotIt: 'Got it',
    showMe: 'Show me',
    openPage: 'Open page',
    chatTitle: 'Helper assistant',
    chatSubtitle: 'How-to guide · no access to your data',
    chatHello: 'Hello! I explain how Lunja OS works — pages, buttons, tabs and setup. I cannot see or change your hotel data. What would you like to know?',
    chatPlaceholder: 'Ask how to use the system…',
    send: 'Send',
    suggestionsTitle: 'Try asking',
    clearChat: 'Clear chat',
    language: 'Language',
    you: 'You',
    assistant: 'Assistant',
    closeChat: 'Close assistant',
    fallback: 'I did not find this in the built-in manual. I can only explain how the system works (I have no access to your data). Try one of the suggested questions, or ask about a page, a button or a setup step.',
    offlineNote: 'Offline how-to guide — answers come from a built-in manual; it never reads or changes your hotel data.',
  },
  fr: {
    tutorial: 'Tutoriel',
    askAi: 'Demander à Helper',
    close: 'Fermer',
    skip: 'Passer le tutoriel',
    next: 'Suivant',
    back: 'Retour',
    finish: 'Terminer',
    stepOf: 'Étape {n} sur {total}',
    gotIt: 'Compris',
    showMe: 'Montre-moi',
    openPage: 'Ouvrir la page',
    chatTitle: 'Assistant Helper',
    chatSubtitle: 'Guide d’utilisation · aucun accès à vos données',
    chatHello: 'Bonjour ! J’explique le fonctionnement de Lunja OS — pages, boutons, onglets et configuration. Je ne peux ni voir ni modifier vos données d’hôtel. Que voulez-vous savoir ?',
    chatPlaceholder: 'Demandez comment utiliser le système…',
    send: 'Envoyer',
    suggestionsTitle: 'Essayez de demander',
    clearChat: 'Effacer la conversation',
    language: 'Langue',
    you: 'Vous',
    assistant: 'Assistant',
    closeChat: 'Fermer l’assistant',
    fallback: 'Je n’ai pas trouvé cette question dans le manuel intégré. Je peux seulement expliquer le fonctionnement du système (je n’ai pas accès à vos données). Essayez une question suggérée ou demandez une page, un bouton ou une étape de configuration.',
    offlineNote: 'Guide hors ligne — les réponses viennent d’un manuel intégré ; il ne lit ni ne modifie jamais vos données.',
  },
  ar: {
    tutorial: 'جولة تعريفية',
    askAi: 'اسأل Helper',
    close: 'إغلاق',
    skip: 'تخطي الجولة',
    next: 'التالي',
    back: 'السابق',
    finish: 'إنهاء',
    stepOf: 'الخطوة {n} من {total}',
    gotIt: 'فهمت',
    showMe: 'أرني',
    openPage: 'افتح الصفحة',
    chatTitle: 'مساعد Helper',
    chatSubtitle: 'دليل الاستخدام · بدون وصول إلى بياناتك',
    chatHello: 'مرحباً! أشرح لك كيفية عمل نظام لونجا — الصفحات والأزرار والتبويبات والإعداد. لا أستطيع رؤية بيانات فندقك أو تغييرها. بماذا تحتاج مساعدة؟',
    chatPlaceholder: 'اسأل عن طريقة استخدام النظام…',
    send: 'إرسال',
    suggestionsTitle: 'جرّب أن تسأل',
    clearChat: 'مسح المحادثة',
    language: 'اللغة',
    you: 'أنت',
    assistant: 'المساعد',
    closeChat: 'إغلاق المساعد',
    fallback: 'لم أجد هذا السؤال في الدليل المدمج. أستطيع فقط شرح طريقة عمل النظام (ليس لدي صلاحية الوصول إلى بياناتك). جرّب أحد الأسئلة المقترحة أو اسأل عن صفحة أو زر أو خطوة إعداد.',
    offlineNote: 'دليل يعمل دون اتصال — الإجابات من دليل مدمج؛ لا يقرأ بيانات فندقك ولا يغيّرها أبداً.',
  },
  es: {
    tutorial: 'Tutorial',
    askAi: 'Preguntar a Helper',
    close: 'Cerrar',
    skip: 'Saltar tutorial',
    next: 'Siguiente',
    back: 'Atrás',
    finish: 'Finalizar',
    stepOf: 'Paso {n} de {total}',
    gotIt: 'Entendido',
    showMe: 'Muéstrame',
    openPage: 'Abrir página',
    chatTitle: 'Asistente Helper',
    chatSubtitle: 'Guía de uso · sin acceso a tus datos',
    chatHello: '¡Hola! Te explico cómo funciona Lunja OS: páginas, botones, pestañas y configuración. No puedo ver ni modificar los datos de tu hotel. ¿Qué quieres saber?',
    chatPlaceholder: 'Pregunta cómo usar el sistema…',
    send: 'Enviar',
    suggestionsTitle: 'Prueba a preguntar',
    clearChat: 'Borrar conversación',
    language: 'Idioma',
    you: 'Tú',
    assistant: 'Asistente',
    closeChat: 'Cerrar asistente',
    fallback: 'No he encontrado esta pregunta en el manual integrado. Solo puedo explicar cómo funciona el sistema (no tengo acceso a tus datos). Prueba una pregunta sugerida o pregunta por una página, un botón o un paso de configuración.',
    offlineNote: 'Guía sin conexión: las respuestas salen de un manual integrado; nunca lee ni modifica los datos de tu hotel.',
  },
};

export interface TourStep {
  id: string;
  title: Localized;
  body: Localized;
  /** Route to open before highlighting (optional). */
  route?: string;
  /** `data-tour` attribute of the element to spotlight (defaults to the page content). */
  target?: string;
  /** Permission(s) required to view this step — inaccessible steps are skipped. */
  permission?: Permission | Permission[];
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: { en: 'Welcome to Lunja OS 👋', fr: 'Bienvenue sur Lunja OS 👋', ar: 'مرحباً بك في لونجا OS 👋', es: 'Bienvenido a Lunja OS 👋' },
    body: {
      en: 'This short tour shows where everything lives and how to set up the hotel. Use Next / Back, press Esc or “Skip tour” at any time, and reopen it later from the Tutorial button at the bottom-right corner.',
      fr: 'Ce court tutoriel montre où se trouve chaque chose et comment configurer l’hôtel. Utilisez Suivant / Retour, appuyez sur Échap ou « Passer le tutoriel » à tout moment, et rouvrez-le plus tard depuis le bouton Tutoriel en bas à droite.',
      ar: 'تعرض هذه الجولة المختصرة أماكن الميزات وكيفية إعداد الفندق. استخدم التالي / السابق، أو اضغط Esc أو «تخطي الجولة» في أي وقت، ويمكنك إعادة فتحها لاحقاً من زر الجولة التعريفية في أسفل اليمين.',
      es: 'Este breve tutorial muestra dónde está todo y cómo configurar el hotel. Usa Siguiente / Atrás, pulsa Esc o «Saltar tutorial» cuando quieras y vuelve a abrirlo desde el botón Tutorial en la esquina inferior derecha.',
    },
  },
  {
    id: 'sidebar',
    target: 'nav-sidebar',
    title: { en: 'Navigation', fr: 'Navigation', ar: 'التنقل', es: 'Navegación' },
    body: {
      en: 'The left sidebar groups every screen: Operations (Overview, Front desk, Housekeeping, Maintenance), Bookings (Reservations, Calendar, Guests), Revenue (Rates, Inventory, Finance, Distribution, Allocation, Reports) and Property (Messages, Settings). Only sections allowed by your role are shown.',
      fr: 'La barre latérale regroupe tous les écrans : Opérations (Vue d’ensemble, Réception, Gouvernante, Maintenance), Réservations (Réservations, Calendrier, Clients), Revenus (Tarifs, Inventaire, Finances, Distribution, Allocation, Rapports) et Établissement (Messages, Paramètres). Seules les sections autorisées par votre rôle apparaissent.',
      ar: 'تجمع القائمة الجانبية كل الشاشات: العمليات (النظرة العامة، الاستقبال، التدبير المنزلي، الصيانة)، الحجوزات (الحجوزات، التقويم، الضيوف)، الإيرادات (الأسعار، المخزون، المالية، التوزيع، التخصيص، التقارير)، والمنشأة (الرسائل، الإعدادات). تظهر فقط الأقسام المسموح بها لدورك.',
      es: 'La barra lateral agrupa todas las pantallas: Operaciones (Resumen, Recepción, Limpieza, Mantenimiento), Reservas (Reservas, Calendario, Huéspedes), Ingresos (Tarifas, Inventario, Finanzas, Distribución, Asignación, Informes) y Propiedad (Mensajes, Configuración). Solo se muestran las secciones permitidas para tu rol.',
    },
  },
  {
    id: 'topbar',
    target: 'topbar-tools',
    title: { en: 'Search, notifications & account', fr: 'Recherche, notifications et compte', ar: 'البحث والإشعارات والحساب', es: 'Búsqueda, notificaciones y cuenta' },
    body: {
      en: 'Top-right: global search (or ⌘K / Ctrl+K) finds reservations, guests, units and tickets; the bell shows staff notifications and alerts; the account menu lets you open settings or sign out.',
      fr: 'En haut à droite : la recherche globale (ou ⌘K / Ctrl+K) trouve réservations, clients, logements et tickets ; la cloche affiche les notifications et alertes ; le menu du compte permet d’ouvrir les paramètres ou de se déconnecter.',
      ar: 'في أعلى اليمين: البحث الشامل (أو ⌘K / Ctrl+K) يجد الحجوزات والضيوف والوحدات والتذاكر؛ الجرس يعرض الإشعارات والتنبيهات؛ وقائمة الحساب تتيح فتح الإعدادات أو تسجيل الخروج.',
      es: 'Arriba a la derecha: la búsqueda global (o ⌘K / Ctrl+K) encuentra reservas, huéspedes, unidades y tickets; la campana muestra notificaciones y alertas; el menú de cuenta permite abrir ajustes o cerrar sesión.',
    },
  },
  {
    id: 'overview',
    permission: 'overview:read',
    route: '/',
    target: 'page-content',
    title: { en: 'Overview — your daily dashboard', fr: 'Vue d’ensemble — votre tableau de bord', ar: 'النظرة العامة — لوحة التحكم اليومية', es: 'Resumen — tu panel diario' },
    body: {
      en: 'Check occupancy, ADR, RevPAR, revenue, arrivals/departures and alerts at a glance. Switch the period (7 / 30 / 90 days). A fresh property shows a “Getting started” checklist here; “New reservation” and “Front desk” shortcuts are at the top.',
      fr: 'Consultez occupation, ADR, RevPAR, revenus, arrivées/départs et alertes en un coup d’œil. Changez la période (7 / 30 / 90 jours). Un établissement neuf affiche une liste « Pour démarrer » ; les raccourcis « Nouvelle réservation » et « Réception » sont en haut.',
      ar: 'اطّلع على الإشغال ومتوسط السعر وRevPAR والإيرادات والوصول/المغادرة والتنبيهات بلمحة واحدة. غيّر الفترة (7 / 30 / 90 يوماً). تظهر للمنشأة الجديدة قائمة «البدء»؛ واختصارات «حجز جديد» و«الاستقبال» في الأعلى.',
      es: 'Consulta ocupación, ADR, RevPAR, ingresos, llegadas/salidas y alertas de un vistazo. Cambia el periodo (7 / 30 / 90 días). Un alojamiento nuevo muestra una lista «Primeros pasos»; los accesos «Nueva reserva» y «Recepción» están arriba.',
    },
  },
  {
    id: 'reservations',
    permission: 'reservations:read',
    route: '/reservations',
    target: 'page-content',
    title: { en: 'Reservations & booking flow', fr: 'Réservations et parcours de réservation', ar: 'الحجوزات ومسار الحجز', es: 'Reservas y flujo de reserva' },
    body: {
      en: 'Search and filter every booking; “New reservation” creates a direct/front-desk booking. Open a reservation to record a payment, issue an invoice, check the guest in or out, edit it or cancel it (More → Cancel reservation).',
      fr: 'Recherchez et filtrez toutes les réservations ; « Nouvelle réservation » crée une réservation directe/réception. Ouvrez une réservation pour enregistrer un paiement, émettre une facture, faire l’arrivée ou le départ, la modifier ou l’annuler (Plus → Annuler la réservation).',
      ar: 'ابحث وصفِّ كل الحجوزات؛ «حجز جديد» ينشئ حجزاً مباشراً أو من الاستقبال. افتح الحجز لتسجيل دفعة أو إصدار فاتورة أو تسجيل الوصول/المغادرة أو التعديل أو الإلغاء (المزيد ← إلغاء الحجز).',
      es: 'Busca y filtra todas las reservas; «Nueva reserva» crea una reserva directa/recepción. Abre una reserva para registrar un pago, emitir una factura, hacer el check-in o check-out, editarla o cancelarla (Más → Cancelar reserva).',
    },
  },
  {
    id: 'frontdesk',
    permission: 'frontdesk:read',
    route: '/frontdesk',
    target: 'page-content',
    title: { en: 'Front desk — arrivals, in-house, departures', fr: 'Réception — arrivées, en séjour, départs', ar: 'الاستقبال — الوصول، النزلاء، المغادرة', es: 'Recepción — llegadas, alojados, salidas' },
    body: {
      en: 'Arrivals: click “Check in”, verify the ID and confirm — a unit is assigned automatically. In-house: “Check out” frees the unit and creates the departure-cleaning task. Guest declarations exports the police (STDN) list.',
      fr: 'Arrivées : cliquez « Check in », vérifiez la pièce d’identité et confirmez — un logement est attribué automatiquement. En séjour : « Check out » libère le logement et crée le ménage de départ. Déclarations clients exporte la liste STDN.',
      ar: 'الوصول: اضغط «Check in» وتحقق من الهوية وأكّد — تُعيَّن الوحدة تلقائياً. النزلاء: «Check out» يحرّر الوحدة وينشئ مهمة تنظيف المغادرة. تصريحات الضيوف تصدّر قائمة STDN.',
      es: 'Llegadas: pulsa «Check in», verifica el documento y confirma: se asigna una unidad automáticamente. Alojados: «Check out» libera la unidad y crea la limpieza de salida. Declaraciones de huéspedes exporta la lista STDN.',
    },
  },
  {
    id: 'housekeeping',
    permission: 'housekeeping:read',
    route: '/housekeeping',
    target: 'page-content',
    title: { en: 'Housekeeping & maintenance', fr: 'Gouvernante et maintenance', ar: 'التدبير المنزلي والصيانة', es: 'Limpieza y mantenimiento' },
    body: {
      en: 'Housekeeping shows the room-status board and cleaning tasks by day; use “Add housekeeping task” for extras. Maintenance tracks repairs — resolving a ticket can block the unit from sale.',
      fr: 'Gouvernante affiche le plan des chambres et les tâches de ménage par jour ; « Ajouter une tâche » pour les extras. Maintenance suit les réparations — résoudre un ticket peut bloquer le logement à la vente.',
      ar: 'التدبير المنزلي يعرض لوحة حالة الغرف ومهام التنظيف حسب اليوم؛ استخدم «إضافة مهمة تنظيف» للمهام الإضافية. الصيانة تتابع الإصلاحات — حل التذكرة يمكن أن يحجب الوحدة من البيع.',
      es: 'Limpieza muestra el tablero de estado de habitaciones y las tareas por día; usa «Añadir tarea de limpieza» para extras. Mantenimiento gestiona reparaciones: resolver un ticket puede bloquear la unidad a la venta.',
    },
  },
  {
    id: 'rates',
    permission: 'rates:read',
    route: '/rates',
    target: 'page-content',
    title: { en: 'Rates & inventory', fr: 'Tarifs et inventaire', ar: 'الأسعار والمخزون', es: 'Tarifas e inventario' },
    body: {
      en: 'Rates: rate plans and the rate calendar — pick category, plan and dates to bulk-edit or click a day; confirmed bookings keep their price snapshot. Inventory: units, availability blocks (Out of order) and unit status.',
      fr: 'Tarifs : plans tarifaires et calendrier — choisissez catégorie, plan et dates pour modifier en masse ou cliquez un jour ; les réservations confirmées gardent leur prix. Inventaire : logements, blocages de disponibilité (Hors service) et statut.',
      ar: 'الأسعار: خطط الأسعار وتقويم الأسعار — اختر الفئة والخطة والتواريخ للتعديل الجماعي أو اضغط يوماً؛ تحتفظ الحجوزات المؤكدة بسعرها. المخزون: الوحدات وحجوزات الإيقاف (خارج الخدمة) وحالة الوحدات.',
      es: 'Tarifas: planes y calendario de tarifas: elige categoría, plan y fechas para editar en bloque o pulsa un día; las reservas confirmadas conservan su precio. Inventario: unidades, bloqueos de disponibilidad (Fuera de servicio) y estado.',
    },
  },
  {
    id: 'distribution',
    permission: 'channels:read',
    route: '/distribution',
    target: 'page-content',
    title: { en: 'Distribution — OTA channels', fr: 'Distribution — canaux OTA', ar: 'التوزيع — قنوات الحجز', es: 'Distribución — canales OTA' },
    body: {
      en: 'Channels & health, Listing mapping, Sync jobs, iCal feeds, Webhooks and Channel imports. Every OTA (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee) works in manual CSV/email mode; a Partner API can be enabled per channel only with a partner agreement and server credentials.',
      fr: 'Canaux et santé, Correspondance des annonces, Tâches de synchro, Flux iCal, Webhooks et Imports de canaux. Chaque OTA (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee) fonctionne en import CSV/e-mail manuel ; une API partenaire ne s’active que par canal, avec un accord partenaire et des identifiants serveur.',
      ar: 'القنوات والحالة، ربط الإعلانات، مهام المزامنة، خلاصات iCal، الويب هوكس، واستيراد القنوات. كل قناة (Booking.com وExpedia وAirbnb وAgoda وAccor وYanolja/eZee) تعمل بالاستيراد اليدوي CSV/البريد؛ ولا يمكن تفعيل Partner API إلا باتفاق شراكة وبيانات اعتماد على الخادم.',
      es: 'Canales y estado, Mapeo de anuncios, Trabajos de sincronización, Feeds iCal, Webhooks e Importaciones. Cada OTA (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee) funciona en modo manual CSV/correo; la Partner API solo se activa por canal con acuerdo de socio y credenciales en el servidor.',
    },
  },
  {
    id: 'allocation',
    permission: 'allocations:read',
    route: '/allocation',
    target: 'page-content',
    title: { en: 'Allocation — Operating Model B', fr: 'Allocation — Modèle opérationnel B', ar: 'التخصيص — نموذج التشغيل B', es: 'Asignación — Modelo operativo B' },
    body: {
      en: 'Split category-dates between direct inventory and OTA pools with “Edit plan”. Pace alerts fire at 70 / 85 / 95 %. Transfer suggestions name a donor pool; transfers are only proposed and need staff approval (large ones need GM/Owner).',
      fr: 'Répartissez les catégories-dates entre inventaire direct et pools OTA avec « Modifier le plan ». Les alertes se déclenchent à 70 / 85 / 95 %. Les suggestions désignent un pool donneur ; les transferts sont proposés puis approuvés par un responsable (les gros transferts par le DG/Owner).',
      ar: 'قسّم الفئات والتواريخ بين المخزون المباشر ومجمعات القنوات عبر «تعديل الخطة». تنطلق التنبيهات عند 70 / 85 / 95٪. تقترح التحويلات مجمعاً مانحاً؛ والتحويلات تُقترح فقط وتحتاج موافقة الموظفين (الكبيرة تحتاج المدير العام/المالك).',
      es: 'Reparte categorías-fechas entre inventario directo y pools OTA con «Editar plan». Las alertas saltan al 70 / 85 / 95 %. Las sugerencias indican un pool donante; las transferencias solo se proponen y requieren aprobación del personal (las grandes, del GM/Propietario).',
    },
  },
  {
    id: 'finance',
    permission: 'finance:read',
    route: '/finance',
    target: 'page-content',
    title: { en: 'Finance & reports', fr: 'Finances et rapports', ar: 'المالية والتقارير', es: 'Finanzas e informes' },
    body: {
      en: 'Finance: Payments ledger, Invoices and Cash shifts, plus period totals and “Reports & exports”. Payments are recorded on the reservation (cash, bank transfer, card terminal); invoices get a sequential number. Reports gives revenue by channel and exports.',
      fr: 'Finances : journal des paiements, factures et caisses, totaux par période et « Rapports et exports ». Les paiements se saisissent sur la réservation (espèces, virement, terminal carte) ; les factures sont numérotées. Rapports donne le chiffre d’affaires par canal et les exports.',
      ar: 'المالية: سجل المدفوعات والفواتير وورديات الصندوق، مع إجماليات الفترة و«التقارير والتصدير». تُسجَّل المدفوعات على الحجز (نقداً، تحويل بنكي، جهاز بطاقة)؛ وتُرقَّم الفواتير تسلسلياً. التقارير تعرض الإيرادات حسب القناة والتصدير.',
      es: 'Finanzas: libro de pagos, facturas y turnos de caja, con totales del periodo y «Informes y exportaciones». Los pagos se registran en la reserva (efectivo, transferencia, datáfono); las facturas se numeran. Informes muestra ingresos por canal y exportaciones.',
    },
  },
  {
    id: 'settings',
    permission: ['settings:manage', 'users:manage', 'audit:read'],
    route: '/settings',
    target: 'page-content',
    title: { en: 'Settings — setup & security', fr: 'Paramètres — configuration et sécurité', ar: 'الإعدادات — الإعداد والأمان', es: 'Configuración — ajustes y seguridad' },
    body: {
      en: 'Property & policies, Users & roles (“New staff user”, role templates), Audit log and My security (change password + enable two-factor authentication). Start here after installation: password/MFA → staff accounts → property policies → rates → channels.',
      fr: 'Établissement et politiques, Utilisateurs et rôles (« Nouvel utilisateur », modèles de rôles), Journal d’audit et Ma sécurité (mot de passe + double authentification). Commencez ici après l’installation : mot de passe/2FA → comptes du personnel → politiques → tarifs → canaux.',
      ar: 'بيانات المنشأة والسياسات، المستخدمون والأدوار («مستخدم جديد»، قوالب الأدوار)، سجل التدقيق، وأماني (تغيير كلمة المرور وتفعيل المصادقة الثنائية). ابدأ هنا بعد التثبيت: كلمة المرور/2FA ← حسابات الموظفين ← السياسات ← الأسعار ← القنوات.',
      es: 'Propiedad y políticas, Usuarios y roles («Nuevo usuario», plantillas de rol), Registro de auditoría y Mi seguridad (contraseña + autenticación en dos pasos). Empieza aquí tras instalar: contraseña/2FA → cuentas del personal → políticas → tarifas → canales.',
    },
  },
  {
    id: 'finish',
    title: { en: 'You’re all set 🎉', fr: 'Vous êtes prêt 🎉', ar: 'كل شيء جاهز 🎉', es: 'Todo listo 🎉' },
    body: {
      en: 'Reopen this tour anytime from “Tutorial”, or ask the assistant via “Ask Helper” — both are at the bottom-right corner. The assistant explains pages, buttons and setup in your language and never touches your data.',
      fr: 'Rouvrez ce tutoriel à tout moment via « Tutoriel » ou interrogez l’assistant via « Demander à Helper » — les deux sont en bas à droite. L’assistant explique pages, boutons et configuration dans votre langue et ne touche jamais à vos données.',
      ar: 'يمكنك إعادة فتح هذه الجولة في أي وقت من «جولة تعريفية» أو سؤال المساعد عبر «اسأل Helper» — كلاهما في أسفل اليمين. يشرح المساعد الصفحات والأزرار والإعداد بلغتك ولا يلمس بياناتك أبداً.',
      es: 'Vuelve a abrir este tutorial cuando quieras desde «Tutorial» o pregunta al asistente con «Preguntar a Helper»: ambos están en la esquina inferior derecha. El asistente explica páginas, botones y configuración en tu idioma y nunca toca tus datos.',
    },
  },
];
