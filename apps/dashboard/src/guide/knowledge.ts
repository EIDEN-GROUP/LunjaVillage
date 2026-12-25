import type { GuideLang, Localized } from './i18n';

/**
 * Built-in how-to manual for the dashboard assistant.
 *
 * Strictly static: answers come from this file only. The assistant has NO access to the API, database, session,
 * property or guest data — it explains pages, buttons, tabs and setup steps, and can suggest where to look
 * (route + highlight target) without reading anything.
 */
export interface KbEntry {
  id: string;
  route?: string;
  target?: string;
  keywords: string[];
  /** High-signal intent words that strongly favour this entry (e.g. “import”, “csv”, “partner”, “check-in”). */
  boost?: string[];
  title: Localized;
  answer: Localized;
}

export const KB_ENTRIES: KbEntry[] = [
  {
    id: 'getting-started',
    route: '/settings',
    keywords: ['setup', 'set up', 'getting started', 'start', 'begin', 'configure', 'configuration', 'checklist', 'first time', 'new property', 'installation', 'install', 'initial', 'configurer', 'configuration', 'démarrer', 'commencer', 'premiers pas', 'installation', 'إعداد', 'البدء', 'تهيئة', 'ابدأ', 'تشغيل', 'configurar', 'configuración', 'primeros pasos', 'empezar', 'inicio', 'instalar'],
    title: { en: 'Setup checklist', fr: 'Liste de configuration', ar: 'قائمة الإعداد', es: 'Lista de configuración' },
    answer: {
      en: 'Setup checklist for a new property:\n• Settings → My security: change the admin password and enable two-factor authentication.\n• Settings → Users & roles → “New staff user”: one account per person, assign roles.\n• Settings → Property & policies: check times, taxes, deposit and legal texts.\n• Rates: review rate plans and the rate calendar. Inventory: confirm units.\n• Distribution → Channel imports: import OTA reports or set up email capture.\n• Email: EMAIL_DRIVER=smtp + SMTP_URL to send; IMAP_URL (or data/inbox) to receive OTA notifications.\n• Server: pnpm backup / pnpm restore for backups; deploy steps in docs/OPERATIONS.md.',
      fr: 'Liste de configuration pour un nouvel établissement :\n• Paramètres → Ma sécurité : changez le mot de passe admin et activez la double authentification.\n• Paramètres → Utilisateurs et rôles → « Nouvel utilisateur » : un compte par personne, attribuez les rôles.\n• Paramètres → Établissement et politiques : vérifiez horaires, taxes, caution et textes légaux.\n• Tarifs : vérifiez les plans et le calendrier tarifaire. Inventaire : confirmez les logements.\n• Distribution → Imports de canaux : importez les rapports OTA ou configurez la capture e-mail.\n• E-mail : EMAIL_DRIVER=smtp + SMTP_URL pour l’envoi ; IMAP_URL (ou data/inbox) pour recevoir les notifications OTA.\n• Serveur : pnpm backup / pnpm restore pour les sauvegardes ; déploiement dans docs/OPERATIONS.md.',
      ar: 'قائمة الإعداد لمنشأة جديدة:\n• الإعدادات ← أماني: غيّر كلمة مرور المدير وفعّل المصادقة الثنائية.\n• الإعدادات ← المستخدمون والأدوار ← «مستخدم جديد»: حساب واحد لكل شخص مع تحديد الأدوار.\n• الإعدادات ← المنشأة والسياسات: راجع الأوقات والضرائب والوديعة والنصوص القانونية.\n• الأسعار: راجع خطط الأسعار وتقويمها. المخزون: أكّد الوحدات.\n• التوزيع ← استيراد القنوات: استورد تقارير القنوات أو فعّل التقاط البريد.\n• البريد: EMAIL_DRIVER=smtp مع SMTP_URL للإرسال؛ IMAP_URL (أو data/inbox) لاستقبال إشعارات القنوات.\n• الخادم: pnpm backup / pnpm restore للنسخ الاحتياطي؛ خطوات النشر في docs/OPERATIONS.md.',
      es: 'Lista de configuración para un alojamiento nuevo:\n• Configuración → Mi seguridad: cambia la contraseña de administrador y activa la autenticación en dos pasos.\n• Configuración → Usuarios y roles → «Nuevo usuario»: una cuenta por persona y asigna roles.\n• Configuración → Propiedad y políticas: revisa horarios, impuestos, depósito y textos legales.\n• Tarifas: revisa planes y calendario. Inventario: confirma las unidades.\n• Distribución → Importaciones: importa informes OTA o configura la captura de correo.\n• Correo: EMAIL_DRIVER=smtp + SMTP_URL para enviar; IMAP_URL (o data/inbox) para recibir notificaciones OTA.\n• Servidor: pnpm backup / pnpm restore para copias; despliegue en docs/OPERATIONS.md.',
    },
  },
  {
    id: 'reservations',
    route: '/reservations',
    keywords: ['reservation', 'reservations', 'booking', 'bookings', 'new reservation', 'create reservation', 'cancel', 'cancel reservation', 'modify reservation', 'change booking', 'réservation', 'réservations', 'nouvelle réservation', 'annuler', 'annulation', 'modifier', 'حجز', 'حجوزات', 'حجز جديد', 'الغاء', 'إلغاء', 'تعديل', 'reserva', 'reservas', 'nueva reserva', 'cancelar', 'modificar'],
    title: { en: 'Reservations & booking flow', fr: 'Réservations et parcours de réservation', ar: 'الحجوزات ومسار الحجز', es: 'Reservas y flujo de reserva' },
    answer: {
      en: 'Reservations lists every booking across channels. Use the search/filters (reference, guest, status) or click “New reservation” to create a direct or front-desk booking. Open a reservation to:\n• “Record payment” — cash, bank transfer, card terminal, payment link or other (refunds from the same dialog).\n• “Issue invoice” — sequential invoice number, view it in Finance → Invoices.\n• “Edit”, or “More” → “Cancel reservation”.\n• On the arrival day, “Check in” from here or from Front desk → Arrivals.',
      fr: 'Réservations liste toutes les réservations de tous les canaux. Utilisez la recherche/les filtres (référence, client, statut) ou cliquez « Nouvelle réservation » pour créer une réservation directe ou réception. Ouvrez une réservation pour :\n• « Enregistrer un paiement » — espèces, virement, terminal carte, lien de paiement ou autre (remboursements dans la même fenêtre).\n• « Émettre une facture » — numérotation séquentielle, visible dans Finances → Factures.\n• « Modifier », ou « Plus » → « Annuler la réservation ».\n• Le jour de l’arrivée, « Check in » depuis ici ou Réception → Arrivées.',
      ar: 'الحجوزات تعرض كل الحجوزات من جميع القنوات. استخدم البحث/الفلاتر (المرجع، الضيف، الحالة) أو اضغط «حجز جديد» لإنشاء حجز مباشر أو من الاستقبال. افتح الحجز من أجل:\n• «تسجيل دفعة» — نقداً أو تحويلاً بنكياً أو جهاز بطاقة أو رابط دفع أو غير ذلك (الاسترداد من نفس النافذة).\n• «إصدار فاتورة» — رقم تسلسلي، تظهر في المالية ← الفواتير.\n• «تعديل» أو «المزيد» ← «إلغاء الحجز».\n• يوم الوصول، اضغط «Check in» من هنا أو من الاستقبال ← الوصول.',
      es: 'Reservas muestra todas las reservas de todos los canales. Usa la búsqueda/filtros (referencia, huésped, estado) o pulsa «Nueva reserva» para crear una reserva directa o de recepción. Abre una reserva para:\n• «Registrar pago» — efectivo, transferencia, datáfono, enlace de pago u otro (reembolsos en el mismo diálogo).\n• «Emitir factura» — numeración secuencial; se ve en Finanzas → Facturas.\n• «Editar» o «Más» → «Cancelar reserva».\n• El día de llegada, «Check in» desde aquí o desde Recepción → Llegadas.',
    },
  },
  {
    id: 'front-desk',
    route: '/frontdesk',
    keywords: ['front desk', 'frontdesk', 'check in', 'checkin', 'check-in', 'check out', 'checkout', 'check-out', 'arrival', 'arrivals', 'departure', 'departures', 'in-house', 'in house', 'guest declaration', 'stdn', 'police', 'réception', 'arrivée', 'arrivées', 'départ', 'départs', 'enregistrer', 'déclaration', 'استقبال', 'وصول', 'مغادرة', 'تسجيل الوصول', 'تسجيل المغادرة', 'تصريح', 'recepción', 'llegada', 'llegadas', 'salida', 'salidas', 'facturación', 'registro', 'declaración'],
    boost: ['check-in', 'checkin', 'check-out', 'checkout', 'arrival', 'arrivee', 'وصول', 'مغادرة', 'llegada', 'salida'],
    title: { en: 'Front desk — check-in, check-out, declarations', fr: 'Réception — arrivées, départs, déclarations', ar: 'الاستقبال — الوصول والمغادرة والتصريحات', es: 'Recepción — check-in, check-out, declaraciones' },
    answer: {
      en: 'Front desk has four tabs:\n• Arrivals — find the booking and click “Check in”, tick “ID verified”, confirm; a unit is assigned automatically.\n• In-house — click “Check out”; the unit becomes dirty and a departure-cleaning task is created.\n• Departures — guests leaving today.\n• Guest declarations — export the CSV (STDN / police list) for the selected date; the export is audited.\nA booking can only be checked in on or after its arrival date.',
      fr: 'La Réception a quatre onglets :\n• Arrivées — trouvez la réservation et cliquez « Check in », cochez « Pièce d’identité vérifiée », confirmez ; un logement est attribué automatiquement.\n• En séjour — cliquez « Check out » ; le logement devient sale et une tâche de ménage de départ est créée.\n• Départs — clients qui partent aujourd’hui.\n• Déclarations clients — exportez le CSV (STDN / fiche de police) pour la date choisie ; l’export est audité.\nUne réservation ne peut être enregistrée qu’à partir de sa date d’arrivée.',
      ar: 'الاستقبال يحتوي أربعة تبويبات:\n• الوصول — ابحث عن الحجز واضغط «Check in» ثم «تم التحقق من الهوية» وأكّد؛ تُعيَّن الوحدة تلقائياً.\n• النزلاء — اضغط «Check out»؛ تصبح الوحدة متسخة وتُنشأ مهمة تنظيف المغادرة.\n• المغادرة — الضيوف المغادرون اليوم.\n• تصريحات الضيوف — صدّر ملف CSV (STDN / قائمة الشرطة) للتاريخ المحدد؛ التصدير مُسجَّل في التدقيق.\nلا يمكن تسجيل الوصول إلا في تاريخ الوصول أو بعده.',
      es: 'Recepción tiene cuatro pestañas:\n• Llegadas — busca la reserva y pulsa «Check in», marca «Documento verificado» y confirma; la unidad se asigna automáticamente.\n• Alojados — pulsa «Check out»; la unidad pasa a sucia y se crea la limpieza de salida.\n• Salidas — huéspedes que se van hoy.\n• Declaraciones de huéspedes — exporta el CSV (STDN / lista policial) de la fecha elegida; la exportación queda auditada.\nSolo se puede hacer check-in en la fecha de llegada o después.',
    },
  },
  {
    id: 'distribution-imports',
    route: '/distribution?tab=imports',
    keywords: ['import', 'csv', 'import booking.com', 'booking.com csv', 'booking.com reservations', 'expedia csv', 'expedia import', 'airbnb import', 'agoda import', 'accor import', 'ezee import', 'channel imports', 'import reservations', 'load sample csv', 'analyse file', 'extranet', 'report', 'upload', 'file', 'importer', 'importer csv', 'importer réservations', 'importer un fichier', 'importation', 'rapport', 'fichier', 'upload csv', 'subir csv', 'cargar csv', 'cargar archivo', 'importar', 'importo', 'importar reservas', 'importación', 'informe', 'archivo', 'استيراد', 'استورد', 'استيراد الحجوزات', 'استيراد ملف', 'ملف csv', 'تقرير', 'ملف', 'ارفع'],
    boost: ['import', 'imports', 'importing', 'importer', 'importo', 'importar', 'importacion', 'importation', 'csv', 'extranet', 'upload', 'استيراد', 'استورد', 'ملف'],
    title: { en: 'Channel imports — CSV & email', fr: 'Imports de canaux — CSV et e-mail', ar: 'استيراد القنوات — CSV والبريد', es: 'Importaciones — CSV y correo' },
    answer: {
      en: 'Distribution → Channel imports handles every OTA: Booking.com, Expedia, Airbnb, Agoda, Accor and Yanolja/eZee.\n• Pick the channel under “Import from” (a warning reminds you when it is not connected live).\n• “Choose CSV file” or “Load sample CSV” (3 test bookings) → “Analyse file”.\n• Check the column mapping + default unit type/rate plan, review issues/duplicates → “Import N reservations”.\n• Re-importing the same file is safe (duplicates skipped); cancellations in later reports update existing bookings.\n• Below, “Or track an email from …” parses a pasted or .eml confirmation/cancellation (“Analyse email” → “Import this booking” / “Apply cancellation”).',
      fr: 'Distribution → Imports de canaux gère tous les OTA : Booking.com, Expedia, Airbnb, Agoda, Accor et Yanolja/eZee.\n• Choisissez le canal sous « Importer depuis » (un avertissement rappelle s’il n’est pas connecté en direct).\n• « Choisir un fichier CSV » ou « Charger un CSV d’exemple » (3 réservations test) → « Analyser le fichier ».\n• Vérifiez la correspondance des colonnes + type de logement/plan par défaut, les erreurs/doublons → « Importer N réservations ».\n• Réimporter le même fichier est sans risque (doublons ignorés) ; les annulations des rapports suivants mettent à jour les réservations.\n• Plus bas, « Suivre un e-mail de … » analyse un e-mail collé ou .eml (« Analyser l’e-mail » → « Importer cette réservation » / « Appliquer l’annulation »).',
      ar: 'التوزيع ← استيراد القنوات يعالج كل القنوات: Booking.com وExpedia وAirbnb وAgoda وAccor وYanolja/eZee.\n• اختر القناة من «استيراد من» (يظهر تنبيه عندما لا تكون متصلة مباشرة).\n• «اختيار ملف CSV» أو «تحميل ملف CSV تجريبي» (3 حجوزات) ← «تحليل الملف».\n• راجع ربط الأعمدة ونوع الوحدة/خطة السعر الافتراضية والأخطاء والتكرارات ← «استيراد N حجزاً».\n• إعادة استيراد نفس الملف آمنة (تُتجاهل التكرارات)؛ والإلغاءات في التقارير اللاحقة تحدّث الحجوزات.\n• في الأسفل، «تتبّع بريد من …» يحلل بريداً ملصقاً أو ملف .eml («تحليل البريد» ← «استيراد هذا الحجز» / «تطبيق الإلغاء»).',
      es: 'Distribución → Importaciones de canales gestiona todos los OTA: Booking.com, Expedia, Airbnb, Agoda, Accor y Yanolja/eZee.\n• Elige el canal en «Importar desde» (un aviso recuerda si no está conectado en directo).\n• «Elegir archivo CSV» o «Cargar CSV de ejemplo» (3 reservas de prueba) → «Analizar archivo».\n• Revisa el mapeo de columnas + tipo de unidad/plan por defecto, errores/duplicados → «Importar N reservas».\n• Reimportar el mismo archivo es seguro (se omiten duplicados); las cancelaciones de informes posteriores actualizan las reservas.\n• Abajo, «Seguir un correo de …» analiza un correo pegado o .eml («Analizar correo» → «Importar esta reserva» / «Aplicar cancelación»).',
    },
  },
  {
    id: 'partner-api',
    route: '/distribution',
    keywords: ['partner api', 'api', 'partner', 'partnership', 'enable api', 'disable api', 'check partner', 'credentials', 'client id', 'client secret', 'api token', 'connect api', 'live sync', 'sync', 'api partenaire', 'activer api', 'identifiants', 'synchronisation', 'واجهة برمجية', 'api', 'شريك', 'شراكة', 'تفعيل', 'بيانات الاعتماد', 'api de socio', 'socio', 'activar api', 'credenciales', 'sincronización'],
    boost: ['partner', 'partnership', 'api', 'partenaire', 'socio', 'شريك', 'شراكة', 'credentials', 'identifiants', 'token', 'بيانات الاعتماد'],
    title: { en: 'Optional Partner API (partner-only)', fr: 'API partenaire optionnelle (partenaires uniquement)', ar: 'واجهة الشركاء API (للشركاء فقط)', es: 'API de socio opcional (solo socios)' },
    answer: {
      en: 'OTA APIs are partner-only, so live sync is off by default (sync returns 409 CONNECTOR_NOT_APPROVED). To enable the optional Partner API:\n• Put the partner credentials in the API server .env (e.g. BOOKING_COM_API_CLIENT_ID and BOOKING_COM_API_CLIENT_SECRET; add *_API_TOKEN_URL when your partner account issues one) and restart the API.\n• Distribution → Channels & health → “Partner API” on the channel card: read the docs link, requirements, auth and published rate limits, check the ✓/✕ env checklist, enter an optional partner ID.\n• “Enable Partner API” is only clickable when all required variables are present (otherwise 422 PARTNER_CREDENTIALS_MISSING lists them).\n• “Check partner API” runs the documented token exchange and records the result in Sync jobs; the access token is never stored.\n• “Disable Partner API” returns the channel to manual import/email mode.',
      fr: 'Les API OTA sont réservées aux partenaires : la synchro directe est désactivée par défaut (409 CONNECTOR_NOT_APPROVED). Pour activer l’API partenaire optionnelle :\n• Mettez les identifiants partenaires dans le .env du serveur API (ex. BOOKING_COM_API_CLIENT_ID et BOOKING_COM_API_CLIENT_SECRET ; ajoutez *_API_TOKEN_URL si votre compte partenaire en fournit une) et redémarrez l’API.\n• Distribution → Canaux et santé → « Partner API » sur la carte du canal : lien vers la doc, prérequis, authentification et limites publiées, liste ✓/✕ des variables, ID partenaire facultatif.\n• « Activer Partner API » n’est cliquable que si toutes les variables sont présentes (sinon 422 PARTNER_CREDENTIALS_MISSING les liste).\n• « Vérifier Partner API » exécute l’échange de jeton officiel et enregistre le résultat dans Tâches de synchro ; le jeton n’est jamais stocké.\n• « Désactiver Partner API » remet le canal en import CSV/e-mail manuel.',
      ar: 'واجهات القنوات مخصّصة للشركاء فقط، لذا المزامنة المباشرة متوقفة افتراضياً (409 CONNECTOR_NOT_APPROVED). لتفعيل Partner API الاختيارية:\n• ضع بيانات اعتماد الشريك في ملف .env على خادم الـ API (مثل BOOKING_COM_API_CLIENT_ID وBOOKING_COM_API_CLIENT_SECRET؛ وأضف *_API_TOKEN_URL إذا وفّرها حساب الشريك) ثم أعد تشغيل الـ API.\n• التوزيع ← القنوات والحالة ← «Partner API» على بطاقة القناة: رابط التوثيق، المتطلبات، المصادقة، الحدود المنشورة، قائمة ✓/✕ للمتغيرات، ومعرّف شريك اختياري.\n• زر «Enable Partner API» يعمل فقط عند توفر كل المتغيرات (وإلا يعيد 422 PARTNER_CREDENTIALS_MISSING مع أسمائها).\n• «Check partner API» ينفّذ تبادل الرمز الرسمي ويسجّل النتيجة في مهام المزامنة؛ ولا يُخزَّن الرمز أبداً.\n• «Disable Partner API» يعيد القناة إلى الاستيراد اليدوي/البريد.',
      es: 'Las API de los OTA son solo para socios, así que la sincronización directa está apagada por defecto (409 CONNECTOR_NOT_APPROVED). Para activar la API de socio opcional:\n• Pon las credenciales de socio en el .env del servidor API (p. ej. BOOKING_COM_API_CLIENT_ID y BOOKING_COM_API_CLIENT_SECRET; añade *_API_TOKEN_URL si tu cuenta de socio emite uno) y reinicia la API.\n• Distribución → Canales y estado → «Partner API» en la tarjeta del canal: enlace a la documentación, requisitos, autenticación, límites publicados, lista ✓/✕ de variables e ID de socio opcional.\n• «Activar Partner API» solo se habilita con todas las variables presentes (si no, 422 PARTNER_CREDENTIALS_MISSING las lista).\n• «Comprobar Partner API» ejecuta el intercambio de token oficial y registra el resultado en Trabajos de sincronización; el token nunca se guarda.\n• «Desactivar Partner API» devuelve el canal al modo manual de CSV/correo.',
    },
  },
  {
    id: 'email-capture',
    route: '/distribution?tab=imports',
    keywords: ['email', 'e-mail', 'imap', 'inbox', 'mailbox', 'smtp', 'notification email', 'track email', 'outlook', 'gmail', 'capture', 'courriel', 'boîte mail', 'boîte aux lettres', 'messagerie', 'notification', 'بريد', 'البريد', 'صندوق البريد', 'إشعار', 'correo', 'buzón', 'notificación'],
    boost: ['imap', 'smtp', 'mailbox', 'inbox', 'boite mail', 'buzon', 'صندوق البريد', 'notification'],
    title: { en: 'Email capture & sending', fr: 'Capture et envoi d’e-mails', ar: 'التقاط وإرسال البريد', es: 'Captura y envío de correo' },
    answer: {
      en: 'OTA notification emails (Booking.com, Expedia, Airbnb, Agoda, Accor, eZee) can enter four ways — all deduplicated by Message-ID and booking number:\n• Dashboard: Distribution → Channel imports → “Or track an email from …” (paste or .eml → “Analyse email” → “Import this booking”).\n• Server folder: drop .eml/.txt into data/inbox; the worker imports every tick.\n• IMAP: set IMAP_URL (e.g. imaps://user:app-password@imap.gmail.com:993?mailbox=INBOX) in .env; the worker polls UNSEEN mail from OTA senders every 120 s. Outlook/Microsoft 365 needs OAuth2 → use the n8n trigger.\n• Automation: POST /api/v1/automation/inbox/ota (bearer AUTOMATION_TOKEN) with { raw } or { from, subject, text }.\nSending: EMAIL_DRIVER=outbox writes .eml files to data/outbox; EMAIL_DRIVER=smtp with SMTP_URL sends real emails.',
      fr: 'Les e-mails de notification OTA (Booking.com, Expedia, Airbnb, Agoda, Accor, eZee) entrent de quatre façons — dédupliqués par Message-ID et numéro de réservation :\n• Tableau de bord : Distribution → Imports de canaux → « Suivre un e-mail de … » (coller ou .eml → « Analyser l’e-mail » → « Importer cette réservation »).\n• Dossier serveur : déposez .eml/.txt dans data/inbox ; le worker les importe à chaque cycle.\n• IMAP : définissez IMAP_URL (ex. imaps://user:app-password@imap.gmail.com:993?mailbox=INBOX) dans .env ; le worker interroge les messages NON LUS des expéditeurs OTA toutes les 120 s. Outlook/Microsoft 365 exige OAuth2 → utilisez le déclencheur n8n.\n• Automatisation : POST /api/v1/automation/inbox/ota (jeton AUTOMATION_TOKEN) avec { raw } ou { from, subject, text }.\nEnvoi : EMAIL_DRIVER=outbox écrit des .eml dans data/outbox ; EMAIL_DRIVER=smtp + SMTP_URL envoie réellement.',
      ar: 'تُدخل إشعارات القنوات (Booking.com وExpedia وAirbnb وAgoda وAccor وeZee) بأربع طرق — مع منع التكرار عبر Message-ID ورقم الحجز:\n• اللوحة: التوزيع ← استيراد القنوات ← «تتبّع بريد من …» (لصق أو .eml ← «تحليل البريد» ← «استيراد هذا الحجز»).\n• مجلد الخادم: ضع ملفات .eml/.txt في data/inbox؛ يستوردها العامل في كل دورة.\n• IMAP: اضبط IMAP_URL (مثل imaps://user:app-password@imap.gmail.com:993?mailbox=INBOX) في .env؛ يستعلم العامل عن الرسائل غير المقروءة من مرسلي القنوات كل 120 ثانية. Outlook/Microsoft 365 يتطلب OAuth2 ← استخدم مشغّل n8n.\n• الأتمتة: POST /api/v1/automation/inbox/ota (برمز AUTOMATION_TOKEN) مع { raw } أو { from, subject, text }.\nالإرسال: EMAIL_DRIVER=outbox يكتب ملفات .eml في data/outbox؛ وEMAIL_DRIVER=smtp مع SMTP_URL يرسل فعلياً.',
      es: 'Los correos de notificación OTA (Booking.com, Expedia, Airbnb, Agoda, Accor, eZee) entran de cuatro formas — deduplicados por Message-ID y número de reserva:\n• Panel: Distribución → Importaciones → «Seguir un correo de …» (pegar o .eml → «Analizar correo» → «Importar esta reserva»).\n• Carpeta del servidor: deja .eml/.txt en data/inbox; el worker los importa en cada ciclo.\n• IMAP: define IMAP_URL (p. ej. imaps://user:app-password@imap.gmail.com:993?mailbox=INBOX) en .env; el worker consulta correos NO LEÍDOS de remitentes OTA cada 120 s. Outlook/Microsoft 365 requiere OAuth2 → usa el disparador de n8n.\n• Automatización: POST /api/v1/automation/inbox/ota (token AUTOMATION_TOKEN) con { raw } o { from, subject, text }.\nEnvío: EMAIL_DRIVER=outbox escribe .eml en data/outbox; EMAIL_DRIVER=smtp con SMTP_URL envía de verdad.',
    },
  },
  {
    id: 'finance',
    route: '/finance',
    keywords: ['finance', 'payment', 'payments', 'invoice', 'invoices', 'refund', 'cash', 'cash shift', 'ledger', 'receipt', 'payout', 'finances', 'paiement', 'paiements', 'facture', 'factures', 'remboursement', 'caisse', 'مالية', 'المالية', 'دفع', 'مدفوعات', 'فاتورة', 'فواتير', 'استرداد', 'صندوق', 'finanzas', 'pago', 'pagos', 'factura', 'facturas', 'reembolso', 'caja', 'turno'],
    title: { en: 'Finance — payments, invoices, cash', fr: 'Finances — paiements, factures, caisse', ar: 'المالية — المدفوعات والفواتير والصندوق', es: 'Finanzas — pagos, facturas, caja' },
    answer: {
      en: 'Finance has three tabs: “Payments ledger”, “Invoices” and “Cash shifts”, plus period totals and “Reports & exports”.\n• Record a payment on the reservation: open it → “Record payment” → amount, method (cash, bank transfer, card terminal, payment link, other), reference. Refunds use the same dialog (direction refund).\n• Issue the invoice from the reservation: “Issue invoice” (sequential number). View/download it in Finance → Invoices → “View”.\n• Cash shifts track cash movements; open shifts appear in the Cash shifts tab.\n• The website does not take card payments yet — guests pay at the property or by bank transfer.',
      fr: 'Finances a trois onglets : « Journal des paiements », « Factures » et « Caisses », plus les totaux par période et « Rapports et exports ».\n• Enregistrez un paiement sur la réservation : ouvrez-la → « Enregistrer un paiement » → montant, méthode (espèces, virement, terminal carte, lien de paiement, autre), référence. Les remboursements utilisent la même fenêtre (sens remboursement).\n• Émettez la facture depuis la réservation : « Émettre une facture » (numéro séquentiel). Consultez-la dans Finances → Factures → « Voir ».\n• Les caisses suivent les mouvements d’espèces ; les caisses ouvertes apparaissent dans l’onglet Caisses.\n• Le site n’encaisse pas encore les cartes — le client paie à l’établissement ou par virement.',
      ar: 'المالية تضم ثلاثة تبويبات: «سجل المدفوعات» و«الفواتير» و«ورديات الصندوق»، مع إجماليات الفترة و«التقارير والتصدير».\n• سجّل دفعة على الحجز: افتحه ← «تسجيل دفعة» ← المبلغ، الطريقة (نقداً، تحويل بنكي، جهاز بطاقة، رابط دفع، أخرى)، المرجع. الاسترداد من نفس النافذة.\n• أصدر الفاتورة من الحجز: «إصدار فاتورة» (رقم تسلسلي). اعرضها في المالية ← الفواتير ← «عرض».\n• ورديات الصندوق تتابع حركة النقد؛ الورديات المفتوحة تظهر في تبويب الصندوق.\n• الموقع لا يستقبل بطاقات بعد — يدفع الضيف في المنشأة أو بتحويل بنكي.',
      es: 'Finanzas tiene tres pestañas: «Libro de pagos», «Facturas» y «Turnos de caja», además de totales del periodo y «Informes y exportaciones».\n• Registra un pago en la reserva: ábrela → «Registrar pago» → importe, método (efectivo, transferencia, datáfono, enlace de pago, otro), referencia. Los reembolsos usan el mismo diálogo.\n• Emite la factura desde la reserva: «Emitir factura» (número secuencial). Consúltala en Finanzas → Facturas → «Ver».\n• Los turnos de caja registran movimientos de efectivo; los abiertos aparecen en la pestaña Caja.\n• La web aún no cobra con tarjeta — el huésped paga en el alojamiento o por transferencia.',
    },
  },
  {
    id: 'settings-users',
    route: '/settings',
    keywords: ['user', 'users', 'staff', 'staff user', 'new user', 'account', 'accounts', 'role', 'roles', 'permission', 'permissions', 'team', 'employee', 'utilisateur', 'utilisateurs', 'personnel', 'équipe', 'rôle', 'rôles', 'compte', 'مستخدم', 'مستخدمين', 'موظف', 'موظفين', 'دور', 'أدوار', 'حساب', 'usuario', 'usuarios', 'personal', 'equipo', 'rol', 'roles', 'cuenta'],
    title: { en: 'Staff users & roles', fr: 'Utilisateurs et rôles', ar: 'المستخدمون والأدوار', es: 'Usuarios y roles' },
    answer: {
      en: 'Settings → Users & roles lists staff accounts.\n• “New staff user” creates one account per person: name, email, temporary password, roles.\n• Role templates are fixed permission sets (General Manager, Owner, Reservations manager, Front desk, Housekeeping supervisor, Housekeeper, Maintenance, Finance, Integration admin, Auditor). A user can hold several roles.\n• Use the row actions to edit, disable or reset a password — disabling or resetting immediately revokes all sessions.\n• Permissions are enforced server-side; the menu only shows what your roles allow.',
      fr: 'Paramètres → Utilisateurs et rôles liste les comptes du personnel.\n• « Nouvel utilisateur » crée un compte par personne : nom, e-mail, mot de passe temporaire, rôles.\n• Les modèles de rôles sont des ensembles de permissions fixes (Directeur général, Propriétaire, Responsable réservations, Réception, Gouvernante, Femme/Valet de chambre, Maintenance, Finances, Admin intégrations, Auditeur). Un utilisateur peut cumuler plusieurs rôles.\n• Actions de ligne : modifier, désactiver ou réinitialiser le mot de passe — désactiver ou réinitialiser révoque immédiatement toutes les sessions.\n• Les permissions sont appliquées côté serveur ; le menu n’affiche que ce que vos rôles autorisent.',
      ar: 'الإعدادات ← المستخدمون والأدوار تعرض حسابات الموظفين.\n• «مستخدم جديد» ينشئ حساباً لكل شخص: الاسم، البريد، كلمة مرور مؤقتة، الأدوار.\n• قوالب الأدوار مجموعات صلاحيات ثابتة (المدير العام، المالك، مدير الحجوزات، الاستقبال، مشرفة التدبير، عامل التدبير، الصيانة، المالية، مدير التكامل، المدقق). يمكن للمستخدم حمل عدة أدوار.\n• استخدم إجراءات الصف لتعديل أو تعطيل المستخدم أو إعادة تعيين كلمة المرور — التعطيل أو الإعادة يلغي كل الجلسات فوراً.\n• الصلاحيات مفروضة على الخادم؛ والقائمة تعرض فقط ما تسمح به أدوارك.',
      es: 'Configuración → Usuarios y roles lista las cuentas del personal.\n• «Nuevo usuario» crea una cuenta por persona: nombre, correo, contraseña temporal y roles.\n• Las plantillas de rol son conjuntos fijos de permisos (Director general, Propietario, Responsable de reservas, Recepción, Gobernanta, Camarero/a, Mantenimiento, Finanzas, Admin de integraciones, Auditor). Un usuario puede tener varios roles.\n• Las acciones de fila permiten editar, desactivar o restablecer la contraseña — desactivar o restablecer revoca todas las sesiones al instante.\n• Los permisos se aplican en el servidor; el menú solo muestra lo permitido por tus roles.',
    },
  },
  {
    id: 'security-mfa',
    route: '/settings',
    keywords: ['mfa', '2fa', 'totp', 'two factor', 'two-factor', 'authenticator', 'password', 'change password', 'security', 'my security', 'login', 'sign in', 'lockout', 'locked', 'double authentification', 'mot de passe', 'sécurité', 'connexion', 'مصادقة ثنائية', 'كلمة المرور', 'الأمان', 'تسجيل الدخول', 'autenticación', 'contraseña', 'seguridad', 'iniciar sesión'],
    title: { en: 'Security — password & two-factor', fr: 'Sécurité — mot de passe et 2FA', ar: 'الأمان — كلمة المرور والمصادقة الثنائية', es: 'Seguridad — contraseña y 2FA' },
    answer: {
      en: 'Settings → My security (or “Security” in your account menu):\n• “Two-factor authentication (TOTP)” — set it up, scan the QR/URI in Google Authenticator, 1Password, Authy or iCloud Passwords, then confirm. A 6-digit code is asked at sign-in afterwards.\n• “Change password” — at least 10 characters; changing it signs out every other session.\n• Locked out? After repeated failed attempts the account is temporarily locked; another administrator can reset your password in Users & roles.',
      fr: 'Paramètres → Ma sécurité (ou « Sécurité » dans le menu du compte) :\n• « Authentification à deux facteurs (TOTP) » — configurez-la, scannez le QR/URI dans Google Authenticator, 1Password, Authy ou iCloud Mots de passe, puis confirmez. Un code à 6 chiffres sera demandé à la connexion.\n• « Changer le mot de passe » — au moins 10 caractères ; le changer déconnecte toutes les autres sessions.\n• Bloqué ? Après plusieurs échecs le compte est temporairement verrouillé ; un autre administrateur peut réinitialiser votre mot de passe dans Utilisateurs et rôles.',
      ar: 'الإعدادات ← أماني (أو «الأمان» في قائمة الحساب):\n• «المصادقة الثنائية (TOTP)» — فعّلها وامسح رمز QR/URI بتطبيق Google Authenticator أو 1Password أو Authy أو iCloud Passwords ثم أكّد. سيُطلب رمز من 6 أرقام عند تسجيل الدخول.\n• «تغيير كلمة المرور» — 10 أحرف على الأقل؛ تغييرها يخرج كل الجلسات الأخرى.\n• هل حسابك مقفل؟ بعد محاولات فاشلة متكررة يُقفل مؤقتاً؛ ويمكن لمدير آخر إعادة تعيين كلمة مرورك من المستخدمون والأدوار.',
      es: 'Configuración → Mi seguridad (o «Seguridad» en el menú de cuenta):\n• «Autenticación en dos pasos (TOTP)» — actívala, escanea el QR/URI en Google Authenticator, 1Password, Authy o iCloud Passwords y confirma. Después se pide un código de 6 dígitos al iniciar sesión.\n• «Cambiar contraseña» — mínimo 10 caracteres; cambiarla cierra todas las demás sesiones.\n• ¿Bloqueado? Tras varios intentos fallidos la cuenta se bloquea temporalmente; otro administrador puede restablecer tu contraseña en Usuarios y roles.',
    },
  },
  {
    id: 'overview',
    route: '/',
    keywords: ['overview', 'dashboard', 'home', 'kpi', 'kpis', 'occupancy', 'adr', 'revpar', 'revenue', 'alerts', 'summary', 'vue d’ensemble', 'tableau de bord', 'accueil', 'occupation', 'revenus', 'نظرة عامة', 'لوحة التحكم', 'الإشغال', 'الإيرادات', 'resumen', 'panel', 'inicio', 'ocupación', 'ingresos'],
    title: { en: 'Overview — daily dashboard', fr: 'Vue d’ensemble — tableau de bord', ar: 'النظرة العامة — لوحة التحكم', es: 'Resumen — panel diario' },
    answer: {
      en: 'Overview is the home screen: occupancy today, ADR, RevPAR, room revenue, collected/outstanding, arrivals, departures, in-house guests, housekeeping pending, open maintenance and unpaid reservations. Use 7 / 30 / 90 days to change the period. Shortcuts at the top: “New reservation”, “Front desk”, “Reports”. A fresh property shows the “Getting started” checklist.',
      fr: 'Vue d’ensemble est l’écran d’accueil : occupation du jour, ADR, RevPAR, revenus, encaissé/impayé, arrivées, départs, clients en séjour, ménage en attente, maintenance ouverte et réservations impayées. Utilisez 7 / 30 / 90 jours pour la période. Raccourcis en haut : « Nouvelle réservation », « Réception », « Rapports ». Un établissement neuf affiche la liste « Pour démarrer ».',
      ar: 'النظرة العامة هي الشاشة الرئيسية: إشغال اليوم، متوسط السعر، RevPAR، إيرادات الغرف، المحصّل/المستحق، الوصول، المغادرة، النزلاء، التنظيف المعلّق، الصيانة المفتوحة والحجوزات غير المدفوعة. غيّر الفترة عبر 7 / 30 / 90 يوماً. اختصارات الأعلى: «حجز جديد»، «الاستقبال»، «التقارير». تظهر للمنشأة الجديدة قائمة «البدء».',
      es: 'Resumen es la pantalla de inicio: ocupación de hoy, ADR, RevPAR, ingresos, cobrado/pendiente, llegadas, salidas, huéspedes alojados, limpieza pendiente, mantenimiento abierto y reservas impagadas. Cambia el periodo con 7 / 30 / 90 días. Accesos arriba: «Nueva reserva», «Recepción», «Informes». Un alojamiento nuevo muestra la lista «Primeros pasos».',
    },
  },
  {
    id: 'housekeeping',
    route: '/housekeeping',
    keywords: ['housekeeping', 'cleaning', 'clean', 'dirty', 'room status', 'task', 'tasks', 'governante', 'ménage', 'nettoyage', 'propre', 'sale', 'tâche', 'تدبير منزلي', 'تنظيف', 'نظافة', 'مهمة', 'مهام', 'limpieza', 'limpiar', 'sucia', 'tarea', 'tareas'],
    title: { en: 'Housekeeping', fr: 'Gouvernante', ar: 'التدبير المنزلي', es: 'Limpieza' },
    answer: {
      en: 'Housekeeping shows the room-status board (Dirty, In progress, Clean, Inspected) and cleaning tasks for the selected day. Use “Add housekeeping task” for extras (e.g. deep clean). A check-out automatically creates a departure-cleaning task for that unit.',
      fr: 'Gouvernante affiche le plan des statuts (Sale, En cours, Propre, Inspecté) et les tâches de ménage du jour choisi. Utilisez « Ajouter une tâche » pour les extras (ex. grand nettoyage). Un check-out crée automatiquement une tâche de ménage de départ pour ce logement.',
      ar: 'التدبير المنزلي يعرض لوحة حالة الغرف (متسخة، قيد التنظيف، نظيفة، مفحوصة) ومهام التنظيف لليوم المحدد. استخدم «إضافة مهمة تنظيف» للمهام الإضافية (مثل التنظيف العميق). تسجيل المغادرة ينشئ تلقائياً مهمة تنظيف للمغادرة.',
      es: 'Limpieza muestra el tablero de estado (Sucia, En curso, Limpia, Inspeccionada) y las tareas del día elegido. Usa «Añadir tarea de limpieza» para extras (p. ej. limpieza a fondo). El check-out crea automáticamente una tarea de limpieza de salida.',
    },
  },
  {
    id: 'maintenance',
    route: '/maintenance',
    keywords: ['maintenance', 'repair', 'ticket', 'tickets', 'broken', 'out of order', 'fix', 'technician', 'maintenance', 'réparation', 'panne', 'ticket', 'hors service', 'صيانة', 'إصلاح', 'عطل', 'تذكرة', 'manteimiento', 'mantenimiento', 'reparación', 'avería', 'ticket'],
    title: { en: 'Maintenance', fr: 'Maintenance', ar: 'الصيانة', es: 'Mantenimiento' },
    answer: {
      en: 'Maintenance lists repair tickets. Create one with “New ticket” (title, unit, priority, description). When resolving a ticket you can tick “block inventory” with an end date so the unit is not sold while out of order; the block appears in Inventory.',
      fr: 'Maintenance liste les tickets de réparation. Créez-en un avec « Nouveau ticket » (titre, logement, priorité, description). En résolvant un ticket, cochez « bloquer l’inventaire » avec une date de fin pour ne pas vendre le logement hors service ; le blocage apparaît dans Inventaire.',
      ar: 'الصيانة تعرض تذاكر الإصلاح. أنشئ تذكرة عبر «تذكرة جديدة» (العنوان، الوحدة، الأولوية، الوصف). عند حل التذكرة يمكنك تحديد «حجب المخزون» مع تاريخ انتهاء حتى لا تُباع الوحدة أثناء العطل؛ يظهر الحجب في المخزون.',
      es: 'Mantenimiento lista los tickets de reparación. Crea uno con «Nuevo ticket» (título, unidad, prioridad, descripción). Al resolver un ticket puedes marcar «bloquear inventario» con fecha fin para no vender la unidad fuera de servicio; el bloqueo aparece en Inventario.',
    },
  },
  {
    id: 'rates',
    route: '/rates',
    keywords: ['rate', 'rates', 'price', 'prices', 'pricing', 'rate plan', 'rate calendar', 'tariff', 'tarif', 'tarifs', 'prix', 'plan tarifaire', 'calendrier tarifaire', 'سعر', 'أسعار', 'أعدل', 'عدّل', 'غيّر', 'خطة السعر', 'تقويم الأسعار', 'tarifa', 'tarifas', 'precio', 'plan de tarifa', 'calendario'],
    title: { en: 'Rates & rate calendar', fr: 'Tarifs et calendrier tarifaire', ar: 'الأسعار وتقويم الأسعار', es: 'Tarifas y calendario' },
    answer: {
      en: 'Rates (“Rates & offers”) manages the rate plans (Flexible, Non-refundable, Breakfast included, Half Board) and the rate calendar. Pick a unit type, rate plan and date range to bulk-edit, or click a single day. Every change is audited; confirmed bookings keep the price snapshot they were booked at.',
      fr: 'Tarifs (« Tarifs et offres ») gère les plans tarifaires (Flexible, Non remboursable, Petit-déjeuner inclus, Demi-pension) et le calendrier tarifaire. Choisissez type de logement, plan et période pour une modification en masse, ou cliquez un jour. Chaque changement est audité ; les réservations confirmées gardent leur prix.',
      ar: 'الأسعار («الأسعار والعروض») تدير خطط الأسعار (مرن، غير قابل للاسترداد، مع الإفطار، نصف إقامة) وتقويم الأسعار. اختر نوع الوحدة وخطة السعر ونطاق التاريخ للتعديل الجماعي أو اضغط يوماً واحداً. كل تغيير مُسجَّل؛ وتحتفظ الحجوزات المؤكدة بسعرها.',
      es: 'Tarifas («Tarifas y ofertas») gestiona los planes (Flexible, No reembolsable, Desayuno incluido, Media pensión) y el calendario. Elige tipo de unidad, plan y rango de fechas para editar en bloque, o pulsa un día. Cada cambio se audita; las reservas confirmadas conservan su precio.',
    },
  },
  {
    id: 'inventory',
    route: '/inventory',
    keywords: ['inventory', 'unit', 'units', 'room', 'rooms', 'block', 'blocks', 'availability', 'out of order', 'stop sell', 'inventaire', 'logement', 'logements', 'blocage', 'disponibilité', 'مخزون', 'وحدة', 'وحدات', 'حجب', 'توفر', 'inventario', 'unidad', 'unidades', 'bloqueo', 'disponibilidad'],
    title: { en: 'Inventory — units & blocks', fr: 'Inventaire — logements et blocages', ar: 'المخزون — الوحدات والحجوبات', es: 'Inventario — unidades y bloqueos' },
    answer: {
      en: 'Inventory shows units per category, their status and availability blocks. Create a block (Blocks → “New block”) to stop selling a unit or category for a date range — over-allocation is rejected with a conflict. Blocks also come from maintenance tickets resolved with “block inventory”.',
      fr: 'Inventaire montre les logements par catégorie, leur statut et les blocages de disponibilité. Créez un blocage (Blocages → « Nouveau blocage ») pour arrêter la vente d’un logement ou d’une catégorie sur une période — la surallocation est refusée. Les blocages viennent aussi des tickets de maintenance résolus avec « bloquer l’inventaire ».',
      ar: 'المخزون يعرض الوحدات حسب الفئة وحالتها وحجوبات التوفر. أنشئ حجباً (الحجوبات ← «حجب جديد») لإيقاف بيع وحدة أو فئة لفترة — ويُرفض البيع الزائد. تأتي الحجوبات أيضاً من تذاكر الصيانة المحلولة مع «حجب المخزون».',
      es: 'Inventario muestra las unidades por categoría, su estado y los bloqueos de disponibilidad. Crea un bloqueo (Bloqueos → «Nuevo bloqueo») para dejar de vender una unidad o categoría en un rango de fechas — la sobreasignación se rechaza. También llegan de tickets de mantenimiento resueltos con «bloquear inventario».',
    },
  },
  {
    id: 'allocation',
    route: '/allocation',
    keywords: ['allocation', 'pool', 'pools', 'allocation plan', 'edit plan', 'transfer', 'suggestion', 'operating model b', 'channel allocation', 'allocation', 'répartition', 'pool', 'transfert', 'suggestion', 'modèle b', 'تخصيص', 'مجمع', 'مجامع', 'تحويل', 'اقتراح', 'asignación', 'pool', 'transferencia', 'sugerencia', 'modelo b'],
    title: { en: 'Allocation — pools & transfers', fr: 'Allocation — pools et transferts', ar: 'التخصيص — المجمعات والتحويلات', es: 'Asignación — pools y transferencias' },
    answer: {
      en: 'Allocation (Operating Model B) splits category-nights between the direct family (website + front desk + phone) and each OTA pool.\n• Click “Edit plan” to set direct pool, OTA pools and direct safety stock for a category and date range.\n• Pools show allocated / booked / held / free; pace levels trigger at 70 % (alert), 85 % (transfer suggested) and 95 % (critical).\n• “Propose” a transfer from the suggested donor pool; a manager approves, edits quantity or rejects. Large transfers need GM/Owner approval.\n• “Transfer policy & thresholds” holds the kill switch and limits.',
      fr: 'Allocation (Modèle opérationnel B) répartit les nuits-catégories entre la famille directe (site + réception + téléphone) et chaque pool OTA.\n• « Modifier le plan » définit pool direct, pools OTA et stock de sécurité direct pour une catégorie et une période.\n• Les pools affichent alloué / réservé / retenu / libre ; les seuils se déclenchent à 70 % (alerte), 85 % (transfert suggéré) et 95 % (critique).\n• « Proposer » un transfert depuis le pool donneur suggéré ; un responsable approuve, modifie la quantité ou refuse. Les gros transferts exigent le DG/Owner.\n• « Politique et seuils » contient l’interrupteur d’arrêt et les limites.',
      ar: 'التخصيص (نموذج التشغيل B) يقسّم ليالي الفئات بين العائلة المباشرة (الموقع + الاستقبال + الهاتف) وكل مجمع قناة.\n• اضغط «تعديل الخطة» لتحديد المجمع المباشر ومجمعات القنوات ومخزون الأمان المباشر لفئة ونطاق تاريخ.\n• تعرض المجمعات المخصّص / المحجوز / المعلّق / المتاح؛ وتنبيهات الوتيرة عند 70٪ (تنبيه) و85٪ (اقتراح تحويل) و95٪ (حرج).\n• «اقتراح» تحويل من المجمع المانح المقترح؛ يوافق المدير أو يعدّل الكمية أو يرفض. التحويلات الكبيرة تحتاج موافقة المدير العام/المالك.\n• «سياسة التحويل والحدود» تحتوي مفتاح الإيقاف والحدود.',
      es: 'Asignación (Modelo operativo B) reparte noches-categoría entre la familia directa (web + recepción + teléfono) y cada pool OTA.\n• «Editar plan» define el pool directo, los pools OTA y el stock de seguridad directo para una categoría y fechas.\n• Los pools muestran asignado / reservado / retenido / libre; los niveles saltan al 70 % (alerta), 85 % (transferencia sugerida) y 95 % (crítico).\n• «Proponer» una transferencia desde el pool donante sugerido; un responsable aprueba, edita la cantidad o rechaza. Las grandes requieren aprobación del GM/Propietario.\n• «Política y umbrales» contiene el interruptor de emergencia y los límites.',
    },
  },
  {
    id: 'reports',
    route: '/reports',
    keywords: ['report', 'reports', 'export', 'exports', 'statistics', 'stats', 'analytics', 'revenue by channel', 'rapport', 'rapports', 'export', 'statistiques', 'تقارير', 'تقرير', 'تصدير', 'إحصائيات', 'informes', 'informe', 'exportar', 'estadísticas'],
    title: { en: 'Reports & exports', fr: 'Rapports et exports', ar: 'التقارير والتصدير', es: 'Informes y exportaciones' },
    answer: {
      en: 'Reports shows KPIs with “Metric definitions”, revenue by channel, built-in reports for the chosen period and CSV exports. Finance → “Reports & exports” is the shortcut. Every export is generated from live data by the API when you click it.',
      fr: 'Rapports affiche les KPI avec les « Définitions des métriques », le chiffre d’affaires par canal, les rapports intégrés pour la période choisie et les exports CSV. Finances → « Rapports et exports » est le raccourci. Chaque export est généré depuis les données en direct par l’API au clic.',
      ar: 'التقارير تعرض المؤشرات مع «تعريفات المقاييس»، الإيرادات حسب القناة، تقارير جاهزة للفترة المحددة وتصدير CSV. المالية ← «التقارير والتصدير» اختصار. كل تصدير يُنشئه الـ API من البيانات الحية عند الضغط.',
      es: 'Informes muestra KPIs con «Definiciones de métricas», ingresos por canal, informes integrados del periodo elegido y exportaciones CSV. Finanzas → «Informes y exportaciones» es el atajo. Cada exportación la genera la API con datos en vivo al pulsar.',
    },
  },
  {
    id: 'calendar',
    route: '/reservations/calendar',
    keywords: ['calendar', 'timeline', 'planning', 'calendrier', 'planning', 'تقويم', 'جدول', 'calendario', 'planificación'],
    title: { en: 'Reservations calendar', fr: 'Calendrier des réservations', ar: 'تقويم الحجوزات', es: 'Calendario de reservas' },
    answer: {
      en: 'Reservations → Calendar (or “Calendar” in the sidebar) shows bookings on a timeline by unit/category. Click a booking to open its detail.',
      fr: 'Réservations → Calendrier (ou « Calendrier » dans la barre latérale) affiche les réservations sur une chronologie par logement/catégorie. Cliquez une réservation pour l’ouvrir.',
      ar: 'الحجوزات ← التقويم (أو «التقويم» في القائمة الجانبية) يعرض الحجوزات على خط زمني حسب الوحدة/الفئة. اضغط أي حجز لفتح تفاصيله.',
      es: 'Reservas → Calendario (o «Calendario» en la barra lateral) muestra las reservas en una línea temporal por unidad/categoría. Pulsa una reserva para abrirla.',
    },
  },
  {
    id: 'guests',
    route: '/guests',
    keywords: ['guest', 'guests', 'customer', 'customers', 'profile', 'client', 'clients', 'fiche client', 'ضيوف', 'ضيف', 'نزيل', 'ملف', 'huésped', 'huéspedes', 'cliente', 'perfil'],
    title: { en: 'Guests', fr: 'Clients', ar: 'الضيوف', es: 'Huéspedes' },
    answer: {
      en: 'Guests lists guest profiles and their stay history. Open a profile to see contact details, notes and reservations. Identity documents are stored masked and only shown to roles with the PII permission.',
      fr: 'Clients liste les fiches clients et leur historique de séjour. Ouvrez une fiche pour voir coordonnées, notes et réservations. Les pièces d’identité sont stockées masquées et visibles seulement par les rôles ayant la permission PII.',
      ar: 'الضيوف تعرض ملفات الضيوف وسجل إقامتهم. افتح الملف لرؤية بيانات الاتصال والملاحظات والحجوزات. وثائق الهوية مخزّنة مقنّعة وتظهر فقط للأدوار التي تملك صلاحية البيانات الشخصية.',
      es: 'Huéspedes lista los perfiles y su historial de estancias. Abre un perfil para ver contacto, notas y reservas. Los documentos de identidad se guardan enmascarados y solo los ven roles con permiso de datos personales.',
    },
  },
  {
    id: 'messages',
    route: '/contact-messages',
    keywords: ['message', 'messages', 'contact', 'contact form', 'inbox', 'website message', 'messages', 'formulaire de contact', 'رسائل', 'رسالة', 'تواصل', 'mensaje', 'mensajes', 'contacto', 'formulario'],
    title: { en: 'Messages — website contact form', fr: 'Messages — formulaire de contact', ar: 'الرسائل — نموذج التواصل', es: 'Mensajes — formulario de contacto' },
    answer: {
      en: 'Messages shows submissions from the public website’s contact form. Open one to read it and mark it handled.',
      fr: 'Messages affiche les envois du formulaire de contact du site public. Ouvrez-en un pour le lire et le marquer comme traité.',
      ar: 'الرسائل تعرض ما أُرسل من نموذج التواصل في الموقع العام. افتح الرسالة لقراءتها وتعليمها كمعالجة.',
      es: 'Mensajes muestra los envíos del formulario de contacto de la web pública. Abre uno para leerlo y marcarlo como atendido.',
    },
  },
  {
    id: 'search',
    keywords: ['search', 'find', 'global search', 'command palette', 'ctrl k', 'cmd k', 'recherche', 'rechercher', 'trouver', 'بحث', 'ابحث', 'buscar', 'búsqueda'],
    title: { en: 'Global search', fr: 'Recherche globale', ar: 'البحث الشامل', es: 'Búsqueda global' },
    answer: {
      en: 'Press ⌘K (Mac) or Ctrl+K, or click “Search anything…” in the top bar. Type a reservation reference, guest name, unit code or maintenance ticket title and press Enter to open the result.',
      fr: 'Appuyez sur ⌘K (Mac) ou Ctrl+K, ou cliquez « Rechercher… » dans la barre du haut. Tapez une référence de réservation, un nom de client, un code de logement ou un titre de ticket puis Entrée pour ouvrir le résultat.',
      ar: 'اضغط ⌘K (Mac) أو Ctrl+K، أو اضغط «ابحث عن أي شيء…» في الشريط العلوي. اكتب مرجع الحجز أو اسم الضيف أو رمز الوحدة أو عنوان تذكرة الصيانة ثم Enter لفتح النتيجة.',
      es: 'Pulsa ⌘K (Mac) o Ctrl+K, o haz clic en «Buscar cualquier cosa…» en la barra superior. Escribe una referencia de reserva, huésped, código de unidad o título de ticket y pulsa Enter para abrir el resultado.',
    },
  },
  {
    id: 'channels-tabs',
    route: '/distribution',
    keywords: ['listing mapping', 'mapping', 'room mapping', 'sync jobs', 'ical', 'ical feeds', 'webhooks', 'webhook', 'channel health', 'distribution tabs', 'correspondance', 'annuaire', 'flux ical', 'webhooks', 'santé des canaux', 'ربط الإعلانات', 'مزامنة', 'ويب هوك', 'خلاصات', 'mapeo', 'sincronización', 'webhooks', 'feeds ical'],
    title: { en: 'Distribution tabs — mapping, iCal, webhooks', fr: 'Onglets Distribution — mapping, iCal, webhooks', ar: 'تبويبات التوزيع — الربط وiCal والويب هوك', es: 'Pestañas de Distribución — mapeo, iCal, webhooks' },
    answer: {
      en: 'Distribution tabs:\n• Channels & health — every channel card with plan status, “Import … reservations”, “Partner API” and (mock only) “Sync now”.\n• Listing mapping — map each channel’s room name to one of your unit types (5 mappings per OTA seeded by default; add or edit rows).\n• Sync jobs — history of sync / partner API checks.\n• iCal feeds — export read-only calendar URLs to share with OTAs.\n• Webhooks — outbound events (reservation.*, payment.recorded…) sent to your n8n with HMAC signature; create, test and inspect deliveries.\n• Channel imports — CSV and email imports for all six OTAs.',
      fr: 'Onglets Distribution :\n• Canaux et santé — chaque carte canal avec statut, « Importer … réservations », « Partner API » et (mock seulement) « Synchroniser ».\n• Correspondance des annonces — associez le nom de chambre de chaque canal à un type de logement (5 correspondances par OTA par défaut ; ajoutez/modifiez).\n• Tâches de synchro — historique des synchros / vérifications Partner API.\n• Flux iCal — exportez des URL de calendrier en lecture seule pour les OTA.\n• Webhooks — événements sortants (reservation.*, payment.recorded…) envoyés à n8n avec signature HMAC ; créez, testez et suivez les livraisons.\n• Imports de canaux — import CSV et e-mail pour les six OTA.',
      ar: 'تبويبات التوزيع:\n• القنوات والحالة — بطاقة لكل قناة مع حالة الخطة و«استيراد … حجوزات» و«Partner API» و«Sync now» (للاختبار فقط).\n• ربط الإعلانات — اربط اسم الغرفة في كل قناة بأحد أنواع الوحدات (5 روابط لكل قناة افتراضياً؛ أضف أو عدّل).\n• مهام المزامنة — سجل المزامنة وفحوص Partner API.\n• خلاصات iCal — روابط تقويم للقراءة فقط لمشاركتها مع القنوات.\n• الويب هوك — أحداث صادرة (reservation.* وpayment.recorded…) إلى n8n بتوقيع HMAC؛ أنشئ واختبر وتابع التسليم.\n• استيراد القنوات — استيراد CSV والبريد لكل القنوات الست.',
      es: 'Pestañas de Distribución:\n• Canales y estado — tarjeta por canal con estado, «Importar … reservas», «Partner API» y (solo mock) «Sincronizar ahora».\n• Mapeo de anuncios — asocia el nombre de habitación de cada canal a un tipo de unidad (5 mapeos por OTA por defecto; añade o edita).\n• Trabajos de sincronización — historial de sincronizaciones / comprobaciones Partner API.\n• Feeds iCal — exporta URLs de calendario de solo lectura para los OTA.\n• Webhooks — eventos salientes (reservation.*, payment.recorded…) a tu n8n con firma HMAC; crea, prueba y revisa entregas.\n• Importaciones — CSV y correo para los seis OTA.',
    },
  },
  {
    id: 'access-roles',
    route: '/settings',
    keywords: ['permission denied', 'access', 'role', 'permissions', 'cannot see', 'cannot open', 'forbidden', 'why can i not', 'accès', 'refusé', 'autorisation', 'صلاحية', 'صلاحيات', 'ممنوع', 'لا أرى', 'acceso', 'permiso', 'denegado', 'no puedo ver'],
    title: { en: 'Access & permissions', fr: 'Accès et permissions', ar: 'الوصول والصلاحيات', es: 'Acceso y permisos' },
    answer: {
      en: 'Access is role-based and enforced server-side. Ten role templates exist (General Manager, Owner, Reservations manager, Front desk, Housekeeping supervisor, Housekeeper, Maintenance, Finance, Integration admin, Auditor). If a menu item or button is missing, your roles do not include that permission — a GM can adjust roles in Settings → Users & roles. A Housekeeper, for example, sees a minimal menu and no Finance.',
      fr: 'L’accès est basé sur les rôles et appliqué côté serveur. Dix modèles existent (Directeur général, Propriétaire, Responsable réservations, Réception, Gouvernante, Femme/Valet de chambre, Maintenance, Finances, Admin intégrations, Auditeur). Si un menu ou bouton manque, vos rôles n’ont pas cette permission — un DG peut ajuster les rôles dans Paramètres → Utilisateurs et rôles. Une femme/valet de chambre voit un menu minimal sans Finances.',
      ar: 'الوصول مبني على الأدوار ومفروض على الخادم. توجد عشرة قوالب أدوار (المدير العام، المالك، مدير الحجوزات، الاستقبال، مشرفة التدبير، عامل التدبير، الصيانة، المالية، مدير التكامل، المدقق). إذا غاب عنصر من القائمة أو زر، فأدوارك لا تتضمن تلك الصلاحية — يمكن للمدير العام تعديلها من الإعدادات ← المستخدمون والأدوار.',
      es: 'El acceso se basa en roles y se aplica en el servidor. Hay diez plantillas (Director general, Propietario, Responsable de reservas, Recepción, Gobernanta, Camarero/a, Mantenimiento, Finanzas, Admin de integraciones, Auditor). Si falta un menú o botón, tus roles no tienen ese permiso — un GM puede cambiarlo en Configuración → Usuarios y roles.',
    },
  },
  {
    id: 'data-backup',
    keywords: ['backup', 'backups', 'restore', 'snapshot', 'database', 'deploy', 'deployment', 'production', 'server', 'pnpm', 'sauvegarde', 'restaurer', 'base de données', 'déploiement', 'serveur', 'نسخ احتياطي', 'استعادة', 'قاعدة البيانات', 'نشر', 'خادم', 'copia de seguridad', 'restaurar', 'base de datos', 'despliegue', 'servidor'],
    title: { en: 'Backups & server operations', fr: 'Sauvegardes et opérations serveur', ar: 'النسخ الاحتياطي وعمليات الخادم', es: 'Copias de seguridad y servidor' },
    answer: {
      en: 'Operator commands on the server: “pnpm backup” writes a compressed pg_dump to backups/, “pnpm restore <file>” restores it, “pnpm db:reset” rebuilds the clean production baseline and “pnpm verify” runs typecheck + API tests + E2E + builds. Production deploy steps (Caddy, systemd, .env) are in deploy/README.md and docs/OPERATIONS.md.',
      fr: 'Commandes opérateur sur le serveur : « pnpm backup » crée un pg_dump compressé dans backups/, « pnpm restore <fichier> » le restaure, « pnpm db:reset » reconstruit la base de production propre et « pnpm verify » lance typecheck + tests API + E2E + builds. Le déploiement (Caddy, systemd, .env) est dans deploy/README.md et docs/OPERATIONS.md.',
      ar: 'أوامر المشغّل على الخادم: «pnpm backup» ينشئ pg_dump مضغوطاً في backups/، و«pnpm restore <ملف>» يستعيده، و«pnpm db:reset» يعيد بناء قاعدة الإنتاج النظيفة، و«pnpm verify» يشغّل الفحص والاختبارات والبناء. خطوات النشر (Caddy وsystemd و.env) في deploy/README.md وdocs/OPERATIONS.md.',
      es: 'Comandos del operador en el servidor: «pnpm backup» crea un pg_dump comprimido en backups/, «pnpm restore <archivo>» lo restaura, «pnpm db:reset» reconstruye la base de producción limpia y «pnpm verify» ejecuta typecheck + tests API + E2E + builds. El despliegue (Caddy, systemd, .env) está en deploy/README.md y docs/OPERATIONS.md.',
    },
  },
];

const KB_BY_ID = new Map(KB_ENTRIES.map((e) => [e.id, e]));

export function entryById(id: string): KbEntry | undefined {
  return KB_BY_ID.get(id);
}

/** Suggested questions shown as chips in the chat. */
export const CHIP_IDS = ['getting-started', 'distribution-imports', 'front-desk', 'reservations', 'partner-api', 'finance', 'email-capture', 'settings-users'];

export const GREETING_TEXT: Localized = {
  en: 'Hello! I explain how Lunja OS works — pages, buttons, tabs and setup. I cannot see or change your hotel data. What would you like to know?',
  fr: 'Bonjour ! J’explique le fonctionnement de Lunja OS — pages, boutons, onglets et configuration. Je ne peux ni voir ni modifier vos données d’hôtel. Que voulez-vous savoir ?',
  ar: 'مرحباً! أشرح لك كيفية عمل نظام لونجا — الصفحات والأزرار والتبويبات والإعداد. لا أستطيع رؤية بيانات فندقك أو تغييرها. بماذا تحتاج مساعدة؟',
  es: '¡Hola! Te explico cómo funciona Lunja OS: páginas, botones, pestañas y configuración. No puedo ver ni modificar los datos de tu hotel. ¿Qué quieres saber?',
};

export const THANKS_TEXT: Localized = {
  en: 'You’re welcome! Ask me anytime about a page, a button or a setup step.',
  fr: 'Avec plaisir ! Posez-moi une question à tout moment sur une page, un bouton ou une étape de configuration.',
  ar: 'على الرحب والسعة! اسألني في أي وقت عن صفحة أو زر أو خطوة إعداد.',
  es: '¡De nada! Pregúntame cuando quieras por una página, un botón o un paso de configuración.',
};

const GREETING_RE = /\b(hello|hi|hey|bonjour|salut|bonsoir|hola|مرحبا|مرحباً|اهلا|أهلا|السلام|سلام)\b/i;
const THANKS_RE = /\b(thanks|thank you|merci|gracias|شكرا|شكراً|مشكور)\b/i;

const STOPWORDS = new Set([
  'how', 'do', 'to', 'the', 'a', 'an', 'of', 'in', 'on', 'for', 'is', 'are', 'can', 'i', 'my', 'me', 'it', 'this', 'that', 'with', 'and', 'or', 'from', 'at', 'where', 'what', 'which', 'use', 'using', 'does', 'work', 'works', 'there', 'any', 'about', 'please',
  'je', 'comment', 'le', 'la', 'les', 'de', 'des', 'du', 'un', 'une', 'et', 'est', 'pour', 'que', 'qui', 'dans', 'sur', 'mon', 'ma', 'mes', 'ce', 'cette', 'ou', 'où', 'puis', 'faire', 'avec', 'quel', 'quelle', 'sont', 'être', 'au', 'aux', 'en', 'se', 'on', 'peut', 'comment',
  'كيف', 'ما', 'ماذا', 'هل', 'في', 'من', 'على', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'التي', 'الذي', 'انا', 'أنا', 'اريد', 'أريد', 'كيفية', 'طريقة', 'الى', 'او', 'أو', 'حيث', 'هو', 'هي',
  'como', 'cómo', 'que', 'qué', 'el', 'la', 'los', 'las', 'de', 'del', 'para', 'por', 'con', 'una', 'un', 'mi', 'mis', 'es', 'son', 'se', 'puedo', 'donde', 'dónde', 'y', 'o', 'en', 'al', 'lo',
]);

const AR_DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;

export function normalizeGuideText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(AR_DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface GuideReply {
  kind: 'entry' | 'greeting' | 'thanks' | 'fallback';
  entry?: KbEntry;
  /** Localized fallback/extra text for greeting / thanks / fallback. */
  text?: string;
}

/** Strips a leading Arabic definite article so “الأسعار” matches “أسعار”. */
function stripArabicAl(word: string): string {
  return word.length > 3 && word.startsWith('ال') ? word.slice(2) : word;
}

function buildQueryVariants(q: string): { variants: string[]; tokens: string[] } {
  const words = q.split(' ').filter(Boolean);
  const variants = new Set<string>([` ${q} `]);
  if (words.some((w) => /[\u0600-\u06FF]/.test(w))) {
    const alt = words.map(stripArabicAl).join(' ');
    variants.add(` ${alt} `);
  }
  const tokens = new Set<string>();
  for (const v of variants) {
    for (const t of v.trim().split(' ')) {
      if (t.length < 3 || STOPWORDS.has(t)) continue;
      tokens.add(t);
      tokens.add(stripArabicAl(t));
    }
  }
  return { variants: [...variants], tokens: [...tokens] };
}

function hasWordOrPhrase(paddedVariants: string[], tokens: string[], term: string): boolean {
  if (!term) return false;
  const words = term.split(' ').filter(Boolean);
  if (words.length === 1) {
    return tokens.includes(words[0]);
  }
  if (paddedVariants.some((pv) => pv.includes(` ${term} `))) return true;
  if (words.some((w) => /[\u0600-\u06FF]/.test(w))) {
    const stripped = words.map(stripArabicAl).join(' ');
    if (paddedVariants.some((pv) => pv.includes(` ${stripped} `))) return true;
  }
  return false;
}

/** Finds the most relevant manual entry for the question. Entirely local — no network, no data access. */
export function answerQuestion(question: string, lang: GuideLang): GuideReply {
  const raw = question.trim();
  if (!raw) return { kind: 'fallback' };
  const q = normalizeGuideText(raw);
  if (!q) return { kind: 'fallback' };
  if (GREETING_RE.test(raw) && q.split(' ').length <= 4) return { kind: 'greeting', text: GREETING_TEXT[lang] };
  if (THANKS_RE.test(raw) && q.split(' ').length <= 5) return { kind: 'thanks', text: THANKS_TEXT[lang] };

  const { variants, tokens } = buildQueryVariants(q);
  let best: { entry: KbEntry; score: number } | null = null;

  for (const entry of KB_ENTRIES) {
    let score = 0;
    const seenKeywords = new Set<string>();
    for (const kw of entry.keywords) {
      const k = normalizeGuideText(kw);
      if (!k || seenKeywords.has(k)) continue;
      seenKeywords.add(k);
      const words = k.split(' ').filter(Boolean);
      if (hasWordOrPhrase(variants, tokens, k)) {
        if (words.length === 1) score += 2.5 + Math.min(0.8, k.length / 25);
        else score += 3 + k.length / 10 + Math.max(0, words.length - 1) * 2;
      }
    }
    // Intent boost (high-signal topic words in any language).
    if (entry.boost) {
      for (const b of entry.boost) {
        const nb = normalizeGuideText(b);
        if (nb && hasWordOrPhrase(variants, tokens, nb)) {
          score += 8;
          break;
        }
      }
    }
    // Title words matching the question (localized + English), counted once per distinct word.
    const titleTokens = new Set<string>();
    for (const t of `${entry.title[lang]} ${entry.title.en}`.split(/[^A-Za-zÀ-ÿ\u0600-\u06FF0-9]+/)) {
      const nt = normalizeGuideText(t);
      if (nt.length >= 4 && !STOPWORDS.has(nt)) {
        titleTokens.add(nt);
        titleTokens.add(stripArabicAl(nt));
      }
    }
    for (const nt of titleTokens) {
      if (tokens.some((tok) => tok === nt || (nt.length >= 4 && tok === `${nt}s`) || (tok.length >= 4 && `${tok}s` === nt))) score += 1.2;
    }
    // Entry id words (e.g. "partner api", "front desk").
    for (const t of entry.id.split('-')) {
      if (t.length >= 4 && tokens.includes(t)) score += 0.6;
    }
    if (score > 0 && (!best || score > best.score)) best = { entry, score };
  }

  if (best && best.score >= 2.4) return { kind: 'entry', entry: best.entry };
  return { kind: 'fallback' };
}
