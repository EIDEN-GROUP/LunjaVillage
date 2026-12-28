/* French labels for the staff dashboard (the shared contracts keep English for the API). */
import type { AllocationPoolLevel, AllocationTransferStatus, HousekeepingStatus, MealPlan, PaymentMethod, PaymentStatus, ReservationStatus, RoleCode, TaskType, UnitStatus } from '@lunja/contracts';
export { CHANNEL_HEALTH_LABELS, DECLARATION_STATUS_LABELS, FOLIO_LINE_KIND_LABELS, PRIORITY_LABELS, TICKET_STATUS_LABELS } from './format';

export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  pending: 'En attente',
  confirmed: 'Confirmée',
  checked_in: 'Arrivé',
  checked_out: 'Parti',
  cancelled: 'Annulée',
  no_show: 'Non présenté',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Non payé',
  partial: 'Payé en partie',
  paid: 'Payé',
  partially_refunded: 'Remboursé en partie',
  refunded: 'Remboursé',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  bank_transfer: 'Virement',
  card_terminal: 'Carte (terminal)',
  payment_link: 'Lien de paiement',
  ota_collect: 'Encaissé par la plateforme',
  other: 'Autre',
};

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  active: 'Disponible',
  inactive: 'Inactif',
  out_of_order: 'Hors service',
  maintenance: 'Maintenance',
  owner_use: 'Usage propriétaire',
  renovation: 'Rénovation',
};

export const HOUSEKEEPING_STATUS_LABELS: Record<HousekeepingStatus, string> = {
  clean: 'Propre',
  dirty: 'À nettoyer',
  in_progress: 'En cours',
  inspected: 'Contrôlé',
  do_not_disturb: 'Ne pas déranger',
  out_of_service: 'Hors service',
};

export const MEAL_PLAN_LABELS: Record<MealPlan, string> = {
  room_only: 'Logement seul',
  breakfast: 'Petit-déjeuner inclus',
  half_board: 'Demi-pension',
  full_board: 'Pension complète',
};

export const ROLE_LABELS: Record<RoleCode, string> = {
  general_manager: 'Direction',
  reservations_manager: 'Réservations',
  front_desk: 'Réception',
  housekeeping_supervisor: 'Gouvernante',
  housekeeper: 'Femme / valet de chambre',
  maintenance_manager: 'Responsable maintenance',
  finance: 'Finances',
  integration_admin: 'Administrateur technique',
  auditor: 'Auditeur',
  owner: 'Propriétaire',
} as Record<RoleCode, string>;

/* The four roles offered when creating or editing an account. The other role codes still exist
   (housekeeping, maintenance, finance…) and come back when their screens return to the menu. */
export const OFFERED_ROLES: { code: RoleCode; label: string; text: string }[] = [
  { code: 'general_manager', label: 'Direction', text: 'Tout : réservations, prix, disponibilités, canaux, équipe et réglages.' },
  { code: 'reservations_manager', label: 'Réservations', text: 'Réservations, prix, disponibilités et canaux Booking.com et Expedia.' },
  { code: 'front_desk', label: 'Réception', text: 'Arrivées et départs du jour, réservations et fiches clients.' },
  { code: 'owner', label: 'Propriétaire', text: 'Voit tout, ne modifie rien.' },
];

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  departure_clean: 'Ménage de départ',
  stayover: 'Ménage en séjour',
  deep_clean: 'Grand ménage',
  inspection: 'Contrôle',
  turndown: 'Couverture du soir',
  repair_followup: 'Suite de réparation',
} as Record<TaskType, string>;

export const ALLOCATION_POOL_LEVEL_LABELS: Record<AllocationPoolLevel, string> = {
  normal: 'Normal',
  warning: 'Se remplit vite (70 % et plus)',
  suggest: 'Transfert conseillé (85 % et plus)',
  critical: 'Presque complet (95 % et plus)',
  stop_sell: 'Fermé (aucun logement)',
} as Record<AllocationPoolLevel, string>;

export const ALLOCATION_TRANSFER_STATUS_LABELS: Record<AllocationTransferStatus, string> = {
  proposed: 'À valider',
  applied: 'Effectué',
  rejected: 'Refusé',
  cancelled: 'Annulé',
} as Record<AllocationTransferStatus, string>;
