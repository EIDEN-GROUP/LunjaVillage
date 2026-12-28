/* Types and wording for the Eiden Group supervision space. */

export interface SupActor { id: string | null; name: string; email: string; role: string | null; avatarUrl: string | null }
export interface SupEvent {
  id: number;
  at: string;
  action: string;
  actorType: 'user' | 'system' | 'guest' | 'connector' | string;
  actor: SupActor | null;
  entityType: string;
  entityId: string | null;
  reservation: { id: string; reference: string; guestName: string } | null;
  summary: string | null;
  ip: string | null;
  userAgent: string | null;
  newDevice: boolean;
}
export interface SupSession { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastUsedAt: string }
export interface SupPerson {
  id: string;
  name: string;
  email: string;
  jobTitle: string | null;
  role: string | null;
  status: string;
  avatarUrl: string | null;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  actions: number;
  logins: number;
  failedLogins: number;
  lastAction: string | null;
  lastActionAt: string | null;
  sessions: SupSession[];
}
export interface SupAlert { level: 'danger' | 'warn' | 'info'; kind: string; at: string; email: string | null; text: string; ip: string | null }
export interface SupOverview {
  from: string;
  to: string;
  currency: string;
  totals: {
    staffActions: number;
    logins: number;
    failedLogins: number;
    locked: number;
    bookings: number;
    cancellations: number;
    checkIns: number;
    checkOuts: number;
    payments: number;
    invoices: number;
    changes: number;
  };
  byDay: { date: string; staff: number; bookings: number; failed: number }[];
  people: SupPerson[];
  alerts: SupAlert[];
  channels: { code: string; bookings: number; cancelled: number; nights: number; revenueMinor: number }[];
  origins: { source: string; medium: string; campaign: string | null; bookings: number; revenueMinor: number; untracked: number }[];
}

export const CHANNELS = [
  { code: 'website', label: 'Site web', bg: '#C9BBF7', ink: '#2A1C6B' },
  { code: 'booking_com', label: 'Booking.com', bg: '#003A9A', ink: '#FFFFFF' },
  { code: 'expedia', label: 'Expedia', bg: '#FCE7A0', ink: '#4A3A00' },
] as const;

export type Kind = 'all' | 'reservations' | 'team' | 'logins' | 'auto';
export const KINDS: { id: Kind; label: string }[] = [
  { id: 'all', label: 'Tout' },
  { id: 'reservations', label: 'Réservations' },
  { id: 'team', label: 'Équipe' },
  { id: 'logins', label: 'Connexions' },
  { id: 'auto', label: 'Automatique' },
];

/** What happened, as the end of a sentence that starts with the person's name. */
export function verb(e: SupEvent): string {
  const s = e.summary ?? '';
  switch (e.action) {
    case 'auth.login': return 'a ouvert une session';
    case 'auth.logout': return 'a fermé sa session';
    case 'auth.login_failed': return 'a tapé un mot de passe faux';
    case 'auth.account_locked': return 'a eu son compte bloqué 15 minutes (5 mots de passe faux)';
    case 'auth.password_changed': return 'a changé son mot de passe';
    case 'auth.sessions_revoked': return 'a déconnecté ses autres appareils';
    case 'auth.mfa_enabled': return 'a activé la double vérification';
    case 'auth.mfa_disabled': return 'a retiré la double vérification';
    case 'reservation.create': return e.actorType === 'guest' ? 'a réservé sur le site' : 'a créé la réservation';
    case 'reservation.import': return /expedia/i.test(s) ? 'Réservation reçue d’Expedia' : /booking/i.test(s) ? 'Réservation reçue de Booking.com' : 'Réservation importée';
    case 'reservation.import_status_sync': return /cancel/i.test(s) ? 'Annulation reçue du canal' : 'Mise à jour reçue du canal';
    case 'reservation.update': return 'a modifié la réservation';
    case 'reservation.cancel': return 'a annulé la réservation';
    case 'reservation.check_in': return 'a fait l’arrivée de';
    case 'reservation.check_out': return 'a fait le départ de';
    case 'reservation.no_show': return 'a noté l’absence de';
    case 'reservation.payment': return 'a encaissé un paiement pour';
    case 'reservation.invoice': return 'a fait la facture de';
    case 'reservation.assign_unit': return 'a attribué un logement à';
    case 'reservation.expire': return 'Réservation expirée, jamais confirmée';
    case 'invoice.cancel': return 'a annulé une facture';
    case 'folio.line_add': return 'a ajouté une ligne au compte de';
    case 'block.create': return 'a bloqué des dates';
    case 'user.create': return 'a créé un compte pour l’équipe';
    case 'user.update': return 'a modifié un compte de l’équipe';
    case 'user.profile_updated': return 'a modifié son profil';
    case 'user.avatar_updated': return 'a changé sa photo';
    case 'settings.update': return 'a modifié les réglages de l’établissement';
    case 'supervision.logout_user': return 'a déconnecté une personne de tous ses appareils';
    case 'declarations.export': return 'a téléchargé les fiches de police';
    case 'contact.create': return 'Message reçu sur le site';
    case 'contact.update': return 'a traité un message du site';
    case 'webhook.delivery_failed': return 'Envoi automatique vers n8n raté';
    case 'system.alert': return 'Alerte du système';
    default:
      if (e.action.startsWith('import.')) return 'Import automatique des e-mails';
      if (e.action.startsWith('allocation')) return 'a changé les disponibilités';
      return s || e.action;
  }
}

/** Events whose sentence stands alone (no person in front). */
export function standalone(e: SupEvent): boolean {
  return e.actorType !== 'user' && e.action !== 'reservation.create' && !e.action.startsWith('auth.');
}

export function tone(e: SupEvent): 'danger' | 'warn' | 'ok' | 'plain' {
  if (e.action === 'auth.login_failed' || e.action === 'auth.account_locked' || e.action === 'webhook.delivery_failed') return 'danger';
  if (e.action === 'reservation.cancel' || e.action === 'invoice.cancel' || /cancel/i.test(e.summary ?? '') && e.action === 'reservation.import_status_sync') return 'warn';
  if (e.action === 'reservation.create' || e.action === 'reservation.import' || e.action === 'reservation.payment') return 'ok';
  return 'plain';
}

export function deviceName(ua: string | null): string {
  if (!ua || !/Mozilla\//.test(ua)) return 'Appareil inconnu';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'appareil';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navigateur';
  return `${browser} sur ${os}`;
}

export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function dayTitle(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function weekTitle(from: string, to: string): string {
  const a = new Date(`${from}T12:00:00Z`);
  const b = new Date(`${to}T12:00:00Z`);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth();
  const left = a.toLocaleDateString('fr-FR', { day: 'numeric', ...(sameMonth ? {} : { month: 'long' }), timeZone: 'UTC' });
  const right = b.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `du ${left} au ${right}`;
}

/** The kinds of events worth a line in the weekly PDF. */
export const KEY_ACTIONS = new Set([
  'reservation.create', 'reservation.import', 'reservation.cancel', 'reservation.import_status_sync', 'reservation.check_in', 'reservation.check_out',
  'reservation.payment', 'reservation.invoice', 'invoice.cancel', 'reservation.no_show', 'user.create', 'user.update', 'settings.update',
  'auth.account_locked', 'auth.password_changed', 'supervision.logout_user', 'block.create',
]);
