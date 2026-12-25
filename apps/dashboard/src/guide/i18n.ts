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
  // The dashboard is in French, so the guide speaks French unless the user picks another language.
  return 'fr';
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
    askAi: 'Une question ?',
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
  { id: 'welcome', title: { en: 'Bienvenue', fr: 'Bienvenue', ar: 'Bienvenue', es: 'Bienvenue' }, body: { en: 'Une visite rapide : à chaque étape, la partie de l’écran concernée s’allume. Suivant pour continuer, Échap pour arrêter.', fr: 'Une visite rapide : à chaque étape, la partie de l’écran concernée s’allume. Suivant pour continuer, Échap pour arrêter.', ar: 'Une visite rapide : à chaque étape, la partie de l’écran concernée s’allume. Suivant pour continuer, Échap pour arrêter.', es: 'Une visite rapide : à chaque étape, la partie de l’écran concernée s’allume. Suivant pour continuer, Échap pour arrêter.' } },
  { id: 'today', title: { en: 'Aujourd’hui', fr: 'Aujourd’hui', ar: 'Aujourd’hui', es: 'Aujourd’hui' }, body: { en: 'Votre point de départ chaque matin : clients sur place, arrivées et départs du jour, logements libres.', fr: 'Votre point de départ chaque matin : clients sur place, arrivées et départs du jour, logements libres.', ar: 'Votre point de départ chaque matin : clients sur place, arrivées et départs du jour, logements libres.', es: 'Votre point de départ chaque matin : clients sur place, arrivées et départs du jour, logements libres.' }, target: 'nav-overview', permission: 'overview:read' },
  { id: 'new', title: { en: 'Nouvelle réservation', fr: 'Nouvelle réservation', ar: 'Nouvelle réservation', es: 'Nouvelle réservation' }, body: { en: 'Ce bouton noir crée une réservation pour un client qui appelle ou qui se présente à la réception.', fr: 'Ce bouton noir crée une réservation pour un client qui appelle ou qui se présente à la réception.', ar: 'Ce bouton noir crée une réservation pour un client qui appelle ou qui se présente à la réception.', es: 'Ce bouton noir crée une réservation pour un client qui appelle ou qui se présente à la réception.' }, target: 'new-booking', permission: 'reservations:write' },
  { id: 'search', title: { en: 'Rechercher', fr: 'Rechercher', ar: 'Rechercher', es: 'Rechercher' }, body: { en: 'Tapez le nom, le téléphone ou le numéro de réservation pour retrouver un client en quelques secondes.', fr: 'Tapez le nom, le téléphone ou le numéro de réservation pour retrouver un client en quelques secondes.', ar: 'Tapez le nom, le téléphone ou le numéro de réservation pour retrouver un client en quelques secondes.', es: 'Tapez le nom, le téléphone ou le numéro de réservation pour retrouver un client en quelques secondes.' }, target: 'global-search', permission: 'search:use' },
  { id: 'res', title: { en: 'Réservations', fr: 'Réservations', ar: 'Réservations', es: 'Réservations' }, body: { en: 'Toutes les réservations, tous canaux confondus. Cliquez sur une ligne pour voir le détail, encaisser ou enregistrer l’arrivée.', fr: 'Toutes les réservations, tous canaux confondus. Cliquez sur une ligne pour voir le détail, encaisser ou enregistrer l’arrivée.', ar: 'Toutes les réservations, tous canaux confondus. Cliquez sur une ligne pour voir le détail, encaisser ou enregistrer l’arrivée.', es: 'Toutes les réservations, tous canaux confondus. Cliquez sur une ligne pour voir le détail, encaisser ou enregistrer l’arrivée.' }, target: 'nav-reservations', permission: 'reservations:read' },
  { id: 'cal', title: { en: 'Calendrier', fr: 'Calendrier', ar: 'Calendrier', es: 'Calendrier' }, body: { en: 'Les séjours jour par jour. En haut, un onglet par canal : Site web, Booking.com ou Expedia.', fr: 'Les séjours jour par jour. En haut, un onglet par canal : Site web, Booking.com ou Expedia.', ar: 'Les séjours jour par jour. En haut, un onglet par canal : Site web, Booking.com ou Expedia.', es: 'Les séjours jour par jour. En haut, un onglet par canal : Site web, Booking.com ou Expedia.' }, target: 'nav-reservations-calendar', permission: 'reservations:read' },
  { id: 'fd', title: { en: 'Arrivées et départs', fr: 'Arrivées et départs', ar: 'Arrivées et départs', es: 'Arrivées et départs' }, body: { en: 'La liste du jour pour la réception : qui arrive, qui part.', fr: 'La liste du jour pour la réception : qui arrive, qui part.', ar: 'La liste du jour pour la réception : qui arrive, qui part.', es: 'La liste du jour pour la réception : qui arrive, qui part.' }, target: 'nav-frontdesk', permission: 'frontdesk:read' },
  { id: 'alloc', title: { en: 'Disponibilités', fr: 'Disponibilités', ar: 'Disponibilités', es: 'Disponibilités' }, body: { en: 'Combien de logements sont libres ce soir, et la part de chaque canal.', fr: 'Combien de logements sont libres ce soir, et la part de chaque canal.', ar: 'Combien de logements sont libres ce soir, et la part de chaque canal.', es: 'Combien de logements sont libres ce soir, et la part de chaque canal.' }, target: 'nav-allocation', permission: 'allocations:read' },
  { id: 'site', title: { en: 'Site web', fr: 'Site web', ar: 'Site web', es: 'Site web' }, body: { en: 'Les réservations venues de votre site.', fr: 'Les réservations venues de votre site.', ar: 'Les réservations venues de votre site.', es: 'Les réservations venues de votre site.' }, target: 'nav-canaux-site', permission: 'reservations:read' },
  { id: 'bk', title: { en: 'Booking.com', fr: 'Booking.com', ar: 'Booking.com', es: 'Booking.com' }, body: { en: 'Les réservations Booking.com, arrivées automatiquement par e-mail via n8n.', fr: 'Les réservations Booking.com, arrivées automatiquement par e-mail via n8n.', ar: 'Les réservations Booking.com, arrivées automatiquement par e-mail via n8n.', es: 'Les réservations Booking.com, arrivées automatiquement par e-mail via n8n.' }, target: 'nav-canaux-booking', permission: 'reservations:read' },
  { id: 'ex', title: { en: 'Expedia', fr: 'Expedia', ar: 'Expedia', es: 'Expedia' }, body: { en: 'Les réservations Expedia, arrivées de la même façon.', fr: 'Les réservations Expedia, arrivées de la même façon.', ar: 'Les réservations Expedia, arrivées de la même façon.', es: 'Les réservations Expedia, arrivées de la même façon.' }, target: 'nav-canaux-expedia', permission: 'reservations:read' },
  { id: 'set', title: { en: 'Réglages', fr: 'Réglages', ar: 'Réglages', es: 'Réglages' }, body: { en: 'L’établissement, l’équipe, la connexion n8n et votre mot de passe.', fr: 'L’établissement, l’équipe, la connexion n8n et votre mot de passe.', ar: 'L’établissement, l’équipe, la connexion n8n et votre mot de passe.', es: 'L’établissement, l’équipe, la connexion n8n et votre mot de passe.' }, target: 'nav-settings', permission: ['settings:manage', 'users:manage'] },
  { id: 'help', title: { en: 'Besoin d’aide ?', fr: 'Besoin d’aide ?', ar: 'Besoin d’aide ?', es: 'Besoin d’aide ?' }, body: { en: 'Relancez cette visite ou posez une question à tout moment, ici en haut.', fr: 'Relancez cette visite ou posez une question à tout moment, ici en haut.', ar: 'Relancez cette visite ou posez une question à tout moment, ici en haut.', es: 'Relancez cette visite ou posez une question à tout moment, ici en haut.' }, target: 'guide-buttons' },
];
