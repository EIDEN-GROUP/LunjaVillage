import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CalendarCog,
  ChevronDown,
  CircleAlert,
  Clock,
  CreditCard,
  FileText,
  History,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  Star,
  UserCheck,
  UserX,
  Wallet,
} from '../components/icons';
import { RESERVATION_STATUSES, type Folio, type FolioLineKind, type InvoiceSummary, type RatePlanAdmin, type ReservationDetail, type ReservationStatus, type UnitTypeAdmin } from '@lunja/contracts';
import { DECLARATION_STATUS_LABELS, FOLIO_LINE_KIND_LABELS } from '../lib/labels-fr';
import { PAYMENT_METHOD_LABELS, RESERVATION_STATUS_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, ApiError, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import {
  DECLARATION_STATUS_LABELS as DECL_LABELS,
} from '../lib/format';
import {
  displayContact,
  formatDate,
  formatDateTime,
  formatMoney,
  localized,
  minorToMadInput,
  parseMadToMinor,
  todayInTz,
} from '../lib/format';
import { useAsync, useClickOutside } from '../lib/hooks';
import { ChannelMark } from './ChannelPanel';
import { InvoiceModal, InvoiceStatusBadge } from '../components/InvoiceModal';
import { ConfirmDialog, Drawer, Modal, useToast } from '../components/overlays';
import {
  AssignUnitDialog,
  CancelDialog,
  CheckInDialog,
  CheckOutDialog,
  NoShowDialog,
  PaymentDialog,
} from '../components/reservation-dialogs';
import {
  Badge,
  Button,
  Card,
  DeclarationStatusBadge,
  DL,
  DLItem,
  ErrorState,
  Field,
  IconButton,
  InfoNote,
  Input,
  PageHeader,
  PaymentStatusBadge,
  ReservationStatusBadge,
  SectionCard,
  Select,
  Skeleton,
  Textarea,
} from '../components/ui';

const TIMELINE_DOT: Record<string, string> = {
  pending: 'bg-warn-600',
  confirmed: 'bg-info-700',
  checked_in: 'bg-success-500',
  checked_out: 'bg-ink-500',
  cancelled: 'bg-danger-600',
  no_show: 'bg-clay-500',
};

export default function ReservationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const user = useSessionUser();
  const { can } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const tz = user.property.timezone;
  const today = todayInTz(tz);

  const { data: detail, error, loading, reload, setData } = useAsync(
    () => api<ReservationDetail>(`/reservations/${id}`),
    [id],
  );

  const [dialog, setDialog] = useState<'checkin' | 'checkout' | 'assign' | 'payment' | 'cancel' | 'noshow' | 'edit' | 'invoice' | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useClickOutside<HTMLDivElement>(() => setMoreOpen(false), moreOpen);
  const [invoiceView, setInvoiceView] = useState<InvoiceSummary | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [lineOpen, setLineOpen] = useState(false);

  const onDone = (d: ReservationDetail) => setData(d);

  if (error && !detail) {
    return (
      <div>
        <Link to="/reservations" className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-ink-500 hover:text-ink-900">
          <ArrowLeft size={14} aria-hidden /> Toutes les réservations
        </Link>
        <Card><ErrorState error={error} onRetry={reload} /></Card>
      </div>
    );
  }

  if (!detail) {
    return (
      <div>
        <Skeleton className="mb-4 h-8 w-64" />
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <div className="grid gap-4 md:grid-cols-2">
              <Skeleton className="h-44 w-full" />
              <Skeleton className="h-44 w-full" />
            </div>
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        </div>
      </div>
    );
  }

  const currency = detail.currency;
  const terminal = detail.status === 'checked_out' || detail.status === 'cancelled' || detail.status === 'no_show';
  const active = detail.status === 'pending' || detail.status === 'confirmed' || detail.status === 'checked_in';
  const issuedInvoice = detail.invoices.find((i) => i.status === 'issued');
  const guestName = `${detail.guest.firstName} ${detail.guest.lastName}`;
  const maskedOnly = !detail.guest.email && !detail.guest.phone;

  const issueInvoice = async () => {
    setIssuing(true);
    try {
      const inv = await api<InvoiceSummary>(`/reservations/${detail.id}/invoice`, { method: 'POST' });
      toast.success(`Facture ${inv.invoiceNumber} créée`, formatMoney(inv.totalMinor, inv.currency));
      setDialog(null);
      setData((prev) => ({ ...(prev as ReservationDetail), invoices: [inv, ...(prev?.invoices ?? [])] }));
      setInvoiceView(inv);
      reload();
    } catch (err) {
      setDialog(null);
      if (err instanceof ApiError && err.code === 'INVOICE_EXISTS') {
        const d = (err.details ?? {}) as { invoiceId?: string; invoiceNumber?: string };
        toast.info(`Cette réservation a déjà une facture${d.invoiceNumber ? ` (${d.invoiceNumber})` : ''}`, 'Ouverture de la facture existante.');
        const existing = detail.invoices.find((i) => i.id === d.invoiceId || (d.invoiceNumber && i.invoiceNumber === d.invoiceNumber));
        if (existing) setInvoiceView(existing);
        reload();
      } else {
        toast.error('Impossible de faire la facture', errorMessage(err));
      }
    } finally {
      setIssuing(false);
    }
  };

  const chKey = /booking/i.test(detail.channelName) ? 'booking' : /expedia/i.test(detail.channelName) ? 'expedia' : 'site';
  const backTo = `/canaux/${chKey}`;
  const STEPS = ['Réservée', 'Arrivée', 'Séjour', 'Départ'];
  const stepIdx = detail.status === 'checked_out' ? 4 : detail.status === 'checked_in' ? 2 : 1;
  const showSteps = detail.status !== 'cancelled' && detail.status !== 'no_show';
  const initials = `${detail.guest.firstName[0] ?? ''}${detail.guest.lastName[0] ?? ''}`.toUpperCase();

  // One main action, depending on where the stay is.
  const main =
    detail.status === 'confirmed' && can('frontdesk:write')
      ? { label: "Enregistrer l'arrivée", icon: LogIn, on: () => setDialog('checkin'), disabled: !detail.canCheckIn, hint: !detail.canCheckIn ? `Possible à partir du ${formatDate(detail.checkIn, { year: true })}` : '' }
      : detail.status === 'checked_in' && can('frontdesk:write')
        ? { label: 'Enregistrer le départ', icon: LogOut, on: () => setDialog('checkout'), disabled: false, hint: '' }
        : active && detail.balanceMinor > 0 && can('finance:write')
          ? { label: `Encaisser ${formatMoney(detail.balanceMinor, currency, { decimals: 'never' })}`, icon: Wallet, on: () => setDialog('payment'), disabled: false, hint: '' }
          : null;

  const Row = ({ icon: Icon, tint, title, sub, chip, right, dashed }: { icon: typeof Plus; tint: string; title: React.ReactNode; sub?: React.ReactNode; chip?: string; right?: React.ReactNode; dashed?: boolean }) => (
    <li className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[20px] p-4 md:flex-nowrap md:px-5', dashed ? 'border-2 border-dashed border-[#C9DFA6] bg-white' : 'bg-canvas')}>
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-ink-900" style={{ background: tint }}>
        <Icon size={20} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 basis-[calc(100%-4rem)] md:basis-auto">
        <span className="flex flex-wrap items-center gap-2 text-[17px] text-ink-900">
          {title}
          {chip ? <span className="rounded-lg bg-[#EEE9FD] px-2 py-0.5 text-[14px] text-[#4B33B8]">{chip}</span> : null}
        </span>
        {sub ? <span className="block text-[15px] text-ink-600">{sub}</span> : null}
      </span>
      {right ? <span className="ml-16 md:ml-0">{right}</span> : null}
    </li>
  );

  const actions: { icon: typeof Plus; title: string; sub: string; on?: () => void; href?: string; danger?: boolean }[] = [
    ...(detail.guest.email ? [{ icon: Mail, title: 'Écrire au client', sub: detail.guest.email, href: `mailto:${detail.guest.email}` }] : []),
    ...(detail.guest.phone ? [{ icon: Phone, title: 'Appeler', sub: detail.guest.phone, href: `tel:${detail.guest.phone}` }] : []),
    ...(can('guests:read') ? [{ icon: UserCheck, title: 'Fiche client', sub: 'Séjours et coordonnées', on: () => navigate(`/guests/${detail.guestId}`) }] : []),
    ...(can('reservations:write') && active ? [{ icon: Pencil, title: 'Modifier', sub: 'Dates, logement, personnes', on: () => setDialog('edit') }] : []),
    ...(active && can('reservations:write') ? [{ icon: CalendarCog, title: 'Attribuer un logement', sub: detail.unit ? `Actuel : ${detail.unit.code}` : 'Pas encore attribué', on: () => setDialog('assign') }] : []),
    ...(can('finance:write')
      ? issuedInvoice
        ? [{ icon: Receipt, title: 'Voir la facture', sub: issuedInvoice.invoiceNumber, on: () => setInvoiceView(issuedInvoice) }]
        : active
          ? [{ icon: Receipt, title: 'Faire la facture', sub: 'Facture au nom du client', on: () => setDialog('invoice') }]
          : []
      : []),
    ...(can('reservations:write') && (detail.status === 'pending' || detail.status === 'confirmed') ? [{ icon: UserX, title: 'Non présenté', sub: 'Le client n’est pas venu', on: () => setDialog('noshow') }] : []),
    ...(can('reservations:cancel') && detail.canCancel ? [{ icon: Ban, title: 'Annuler la réservation', sub: 'Le logement est libéré', on: () => setDialog('cancel'), danger: true }] : []),
  ];

  return (
    <div className="space-y-5">
      <Link to={backTo} className="inline-flex items-center gap-2 text-[15px] font-medium text-ink-600 hover:text-ink-900">
        <ArrowLeft size={17} aria-hidden /> {chKey === 'site' ? 'Site web' : detail.channelName}
      </Link>

      {/* header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[clamp(2rem,3.6vw,3rem)] leading-[1.08] tracking-tight text-ink-900">
            Réservation <span className="text-ink-400">·</span> {guestName}
          </h1>
          <p className="mt-2 text-[17px] text-ink-600">
            {detail.reference} · {localized(detail.unitType.name)} · {detail.channelName}
            {detail.externalRef ? ` n° ${detail.externalRef}` : ''}
          </p>
        </div>
        <span className="inline-flex items-center gap-2.5 rounded-full bg-white px-4 py-2.5 text-[16px] text-ink-800">
          <ChannelMark k={chKey} size={26} /> {chKey === 'site' ? 'Site web Lunja' : detail.channelName}
        </span>
      </div>

      {/* steps */}
      {showSteps ? (
        <ol className="flex flex-wrap items-center gap-3 rounded-[28px] bg-white px-5 py-4 md:gap-4 md:px-7">
          {STEPS.map((t, i) => {
            const done = i < stepIdx;
            const current = i === stepIdx;
            return (
              <li key={t} className="flex flex-1 items-center gap-3 last:flex-none">
                <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full text-[16px]', done ? 'bg-[#D7EDB4] text-ink-900' : current ? 'bg-ink-900 text-white' : 'bg-canvas text-ink-500')}>
                  {done ? '✓' : i + 1}
                </span>
                <span className={cn('text-[17px]', current || done ? 'text-ink-900' : 'text-ink-500')}>{t}</span>
                {i < STEPS.length - 1 ? <span className={cn('hidden h-[3px] flex-1 rounded-full md:block', done ? 'bg-[#B9DD84]' : 'bg-ink-100')} /> : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <InfoNote tone={detail.status === 'cancelled' ? 'danger' : 'warn'} icon={detail.status === 'cancelled' ? Ban : UserX}>
          <strong>{detail.status === 'cancelled' ? 'Réservation annulée' : 'Client non présenté'}</strong>
          {detail.cancelledAt ? `, le ${formatDateTime(detail.cancelledAt, tz)}` : ''}. Le logement a été libéré.
        </InfoNote>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_400px] [&>*]:min-w-0">
        {/* left */}
        <div className="space-y-5">
          <SectionCard
            title="Le séjour"
            subtitle={`Arrivée le ${formatDate(detail.checkIn, { weekday: true, year: true })}, départ le ${formatDate(detail.checkOut, { weekday: true })}`}
            action={can('reservations:write') && active ? <Button size="sm" icon={Pencil} onClick={() => setDialog('edit')}>Modifier</Button> : undefined}
          >
            <ul className="space-y-2.5">
              <Row
                icon={Star}
                tint="#C9BBF7"
                title={localized(detail.unitType.name)}
                chip={localized(detail.ratePlan.name)}
                sub={`${detail.unit ? `Logement ${detail.unit.code}` : 'Logement pas encore attribué'} · ${detail.adults} ${detail.adults === 1 ? 'adulte' : 'adultes'}${detail.children ? `, ${detail.children} enfant(s)` : ''}${detail.rooms > 1 ? ` · ${detail.rooms} logements` : ''}`}
                right={
                  <span className="flex items-center gap-3">
                    <span className="hidden rounded-full bg-white px-3 py-1.5 text-[15px] text-ink-800 sm:inline">{detail.nights} {detail.nights === 1 ? 'nuit' : 'nuits'}</span>
                    <span className="text-[18px] text-ink-900 tabular-nums">{formatMoney(detail.roomTotalMinor, currency)}</span>
                  </span>
                }
              />
              {detail.extrasMinor ? (
                <Row icon={Plus} tint="#E2F0CC" title="Suppléments" sub="Ajoutés pendant le séjour" right={<span className="text-[18px] tabular-nums">{formatMoney(detail.extrasMinor, currency)}</span>} />
              ) : null}
              {detail.discountMinor > 0 ? (
                <Row dashed icon={Receipt} tint="#E2F0CC" title={`Remise${detail.promoCode ? ` · ${detail.promoCode}` : ''}`} sub="Appliquée automatiquement" right={<span className="text-[18px] text-success-700 tabular-nums">−{formatMoney(detail.discountMinor, currency)}</span>} />
              ) : null}
              <Row dashed icon={Receipt} tint="#E2F0CC" title="TVA et taxe de séjour" sub="Comprises dans le total" right={<span className="text-[18px] text-ink-700 tabular-nums">{formatMoney(detail.vatMinor + detail.touristTaxMinor, currency)}</span>} />
              {active && !detail.unit && can('reservations:write') ? (
                <li className="flex flex-wrap items-center gap-4 rounded-[20px] bg-[#F3EFFE] p-4 md:px-5">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white text-[#5b3fd6]"><CalendarCog size={20} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] text-ink-900">À faire : attribuer un logement</span>
                    <span className="block text-[15px] text-ink-600">{detail.availableUnits.length} logements libres de ce type pour ces dates</span>
                  </span>
                  <Button size="sm" onClick={() => setDialog('assign')}>Attribuer</Button>
                </li>
              ) : null}
            </ul>
          </SectionCard>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 [&>*]:min-w-0">
            <SectionCard title="Paiements" subtitle="Le client paie sur place">
              {detail.payments.length === 0 ? (
                <p className="rounded-[20px] bg-canvas px-5 py-4 text-[16px] text-ink-600">Aucun paiement reçu pour l’instant.</p>
              ) : (
                <ul className="space-y-2">
                  {detail.payments.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 rounded-[20px] bg-canvas px-4 py-3">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white"><Wallet size={18} aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] text-ink-900">{PAYMENT_METHOD_LABELS[p.method] ?? p.method}</span>
                        <span className="block text-[14px] text-ink-500">{formatDateTime(p.receivedAt, tz)}</span>
                      </span>
                      <span className={cn('text-[17px] tabular-nums', p.direction === 'refund' ? 'text-info-700' : 'text-success-700')}>
                        {p.direction === 'refund' ? '−' : '+'}{formatMoney(p.amountMinor, p.currency ?? currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {active && detail.balanceMinor > 0 && can('finance:write') ? (
                <Button className="mt-4 w-full" icon={Wallet} onClick={() => setDialog('payment')}>Encaisser un paiement</Button>
              ) : null}
            </SectionCard>

            <SectionCard title="Notes">
              <div className="space-y-3">
                <div className="rounded-[20px] bg-canvas px-5 py-4">
                  <div className="text-[15px] text-ink-500">Demande du client</div>
                  <p className="mt-1 text-[16px] whitespace-pre-line text-ink-900">{detail.specialRequests?.trim() || 'Aucune'}</p>
                </div>
                <div className="rounded-[20px] bg-[#FCF1D2] px-5 py-4">
                  <div className="text-[15px] text-ink-700">Note de l’équipe</div>
                  <p className="mt-1 text-[16px] whitespace-pre-line text-ink-900">{detail.internalNotes?.trim() || 'Aucune'}</p>
                </div>
              </div>
            </SectionCard>
          </div>
        </div>

        {/* right */}
        <div className="space-y-5">
          <div className="rounded-[28px] bg-[#C9BBF7] p-5">
            <div className="flex items-center gap-3 px-1 pb-4">
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-white text-[18px] text-ink-900">{initials}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[20px] text-ink-900">{guestName}</span>
                <span className="block truncate text-[15px] text-ink-700">
                  {detail.guest.country ? `${detail.guest.country} · ` : ''}{detail.nights} {detail.nights === 1 ? 'nuit' : 'nuits'}
                </span>
              </span>
              <ReservationStatusBadge status={detail.status} />
            </div>
            <div className="rounded-[22px] bg-white p-5">
              <dl className="space-y-2 text-[16px]">
                <div className="flex justify-between gap-3"><dt className="text-ink-600">Hébergement</dt><dd className="tabular-nums">{formatMoney(detail.roomTotalMinor, currency)}</dd></div>
                {detail.discountMinor > 0 ? <div className="flex justify-between gap-3"><dt className="text-ink-600">Remise</dt><dd className="text-success-700 tabular-nums">−{formatMoney(detail.discountMinor, currency)}</dd></div> : null}
                <div className="flex justify-between gap-3"><dt className="text-ink-600">TVA</dt><dd className="tabular-nums">{formatMoney(detail.vatMinor, currency)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-ink-600">Taxe de séjour</dt><dd className="tabular-nums">{formatMoney(detail.touristTaxMinor, currency)}</dd></div>
                {detail.extrasMinor ? <div className="flex justify-between gap-3"><dt className="text-ink-600">Suppléments</dt><dd className="tabular-nums">{formatMoney(detail.extrasMinor, currency)}</dd></div> : null}
                <div className="flex justify-between gap-3"><dt className="text-ink-600">Déjà payé</dt><dd className="text-success-700 tabular-nums">{formatMoney(detail.paidMinor, currency)}</dd></div>
              </dl>
              <div className="mt-4 flex items-end justify-between gap-3 border-t border-ink-100 pt-4">
                <span className="text-[17px] text-ink-700">{detail.balanceMinor > 0 ? 'Reste à payer' : 'Total'}</span>
                <span className="text-[clamp(2rem,2.6vw,2.5rem)] leading-none tracking-tight text-ink-900 tabular-nums">
                  {formatMoney(detail.balanceMinor > 0 ? detail.balanceMinor : detail.totalMinor, currency, { decimals: 'never' })}
                </span>
              </div>
            </div>
            {main ? (
              <Button variant="primary" icon={main.icon} disabled={main.disabled} onClick={main.on} className="mt-4 h-14 w-full text-[17px]">
                {main.label}
              </Button>
            ) : null}
            <p className="mt-3 px-1 text-[15px] text-ink-800">
              {main?.hint || (detail.balanceMinor > 0 ? 'Paiement sur place, à l’arrivée ou au départ.' : 'Tout est réglé pour ce séjour.')}
            </p>
          </div>

          <SectionCard title="Contact et actions">
            <ul className="space-y-1">
              {actions.map((a) => {
                const inner = (
                  <>
                    <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-full', a.danger ? 'bg-danger-100 text-danger-700' : 'bg-canvas text-ink-800')}>
                      <a.icon size={19} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className={cn('block text-[16px]', a.danger ? 'text-danger-700' : 'text-ink-900')}>{a.title}</span>
                      <span className="block truncate text-[14px] text-ink-500">{a.sub}</span>
                    </span>
                  </>
                );
                const cls = 'flex w-full items-center gap-3 rounded-[16px] px-2 py-2 text-left transition-colors hover:bg-canvas';
                return (
                  <li key={a.title}>
                    {a.href ? <a href={a.href} className={cls}>{inner}</a> : <button type="button" onClick={a.on} className={cls}>{inner}</button>}
                  </li>
                );
              })}
            </ul>
          </SectionCard>

          <SectionCard title="Historique">
            {detail.statusEvents.length === 0 ? (
              <p className="text-[15px] text-ink-500">Aucun historique.</p>
            ) : (
              <ol className="space-y-3">
                {detail.statusEvents.map((ev) => (
                  <li key={ev.id} className="flex gap-3">
                    <span className={cn('mt-2 h-2.5 w-2.5 shrink-0 rounded-full', TIMELINE_DOT[ev.toStatus] ?? 'bg-ink-400')} aria-hidden />
                    <span>
                      <span className="block text-[16px] text-ink-900">{RESERVATION_STATUS_LABELS[ev.toStatus as ReservationStatus] ?? ev.toStatus}</span>
                      <span className="block text-[14px] text-ink-500">
                        {formatDateTime(ev.createdAt, tz)} · {ev.actorName || (ev.actorType === 'guest' ? 'Client' : ev.actorType === 'connector' ? 'Automatique' : ev.actorType === 'system' ? 'Système' : 'Équipe')}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Dialogs */}
      <CheckInDialog reservation={dialog === 'checkin' ? detail : null} open={dialog === 'checkin'} onClose={() => setDialog(null)} onDone={onDone} />
      <CheckOutDialog reservation={dialog === 'checkout' ? detail : null} open={dialog === 'checkout'} onClose={() => setDialog(null)} onDone={onDone} />
      <AssignUnitDialog reservation={dialog === 'assign' ? detail : null} open={dialog === 'assign'} onClose={() => setDialog(null)} onDone={onDone} />
      <PaymentDialog reservation={dialog === 'payment' ? detail : null} open={dialog === 'payment'} onClose={() => setDialog(null)} onDone={onDone} />
      <CancelDialog reservation={dialog === 'cancel' ? detail : null} open={dialog === 'cancel'} onClose={() => setDialog(null)} onDone={onDone} />
      <NoShowDialog reservation={dialog === 'noshow' ? detail : null} open={dialog === 'noshow'} onClose={() => setDialog(null)} onDone={onDone} />
      {dialog === 'edit' ? <EditReservationDrawer detail={detail} open onClose={() => setDialog(null)} onDone={onDone} /> : null}

      <ConfirmDialog
        open={dialog === 'invoice'}
        onClose={() => setDialog(null)}
        onConfirm={() => void issueInvoice()}
        loading={issuing}
        title="Faire la facture"
        confirmLabel="Faire la facture"
        description={`${detail.reference} · ${guestName}`}
      >
        <p className="text-[15px] text-ink-700">
          Une facture de <strong>{formatMoney(detail.totalMinor, currency)}</strong> sera faite au nom du client (déjà payé : {formatMoney(detail.paidMinor, currency)}). Elle reçoit le numéro suivant et ne peut plus être supprimée, seulement annulée.
        </p>
      </ConfirmDialog>

      <InvoiceModal invoice={invoiceView} open={!!invoiceView} onClose={() => setInvoiceView(null)} propertyName={user.property.name} timezone={tz} />

      {lineOpen && detail.folio ? (
        <AddFolioLineModal
          reservationId={detail.id}
          open
          onClose={() => setLineOpen(false)}
          onDone={(f) => {
            setData((prev) => ({ ...(prev as ReservationDetail), folio: f }));
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function MenuItem({ icon: Icon, children, onClick, tone }: { icon: typeof Plus; children: React.ReactNode; onClick: () => void; tone?: 'danger' }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[15px] font-medium',
        tone === 'danger' ? 'text-danger-700 hover:bg-danger-100/60' : 'text-ink-700 hover:bg-ink-100',
      )}
    >
      <Icon size={15} className={tone === 'danger' ? '' : 'text-ink-400'} aria-hidden /> {children}
    </button>
  );
}

function PriceRow({ label, value, strong, muted, tone }: { label: string; value: string; strong?: boolean; muted?: boolean; tone?: 'success' | 'danger' | 'default' }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={cn('text-ink-600', strong && 'font-medium text-ink-900')}>{label}</dt>
      <dd
        className={cn(
          'tabular-nums',
          strong ? 'text-[15px] font-medium' : 'font-medium',
          tone === 'success' ? 'text-success-700' : tone === 'danger' ? 'text-danger-700' : muted ? 'text-ink-500' : 'text-ink-900',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function FolioSummary({ folio, currency }: { folio: Folio; currency: string }) {
  return (
    <div className="grid grid-cols-2 gap-3 border-t border-ink-200/70 bg-canvas/50 px-4 py-3 text-xs sm:grid-cols-5">
      {[
        { label: 'Total des lignes', value: formatMoney(folio.linesTotalMinor, currency, { decimals: 'always' }) },
        { label: 'Total', value: formatMoney(folio.grossChargesMinor, currency, { decimals: 'always' }) },
        { label: 'Payé', value: formatMoney(folio.paidMinor, currency, { decimals: 'always' }) },
        { label: 'Refunded', value: formatMoney(folio.refundedMinor, currency, { decimals: 'always' }) },
        { label: 'Reste à payer', value: formatMoney(folio.balanceMinor, currency, { decimals: 'always' }) },
      ].map((s) => (
        <div key={s.label}>
          <div className="text-[13px] text-ink-500">{s.label}</div>
          <div className={cn('font-medium tabular-nums', s.label === 'Reste à payer' && folio.balanceMinor > 0 ? 'text-danger-700' : 'text-ink-900')}>{s.value}</div>
        </div>
      ))}
    </div>
  );
}

/* ───────────────────────── Edit drawer ───────────────────────── */

function EditReservationDrawer({ detail, open, onClose, onDone }: { detail: ReservationDetail; open: boolean; onClose: () => void; onDone: (d: ReservationDetail) => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const terminal = detail.status === 'checked_out' || detail.status === 'cancelled' || detail.status === 'no_show';
  const checkedIn = detail.status === 'checked_in';
  const coreLocked = terminal || checkedIn;

  const meta = useAsync(
    async () => {
      const [unitTypes, ratePlans] = await Promise.all([
        api<UnitTypeAdmin[]>('/unit-types'),
        api<RatePlanAdmin[]>('/rates/plans'),
      ]);
      return { unitTypes, ratePlans };
    },
    [],
    { enabled: open && !coreLocked },
  );

  const [checkIn, setCheckIn] = useState(detail.checkIn);
  const [checkOut, setCheckOut] = useState(detail.checkOut);
  const [adults, setAdults] = useState(String(detail.adults));
  const [children, setChildren] = useState(String(detail.children));
  const [unitTypeId, setUnitTypeId] = useState(detail.unitTypeId);
  const [ratePlanId, setRatePlanId] = useState(detail.ratePlanId);
  const [unitId, setUnitId] = useState(detail.unit?.id ?? '');
  const [promoCode, setPromoCode] = useState(detail.promoCode ?? '');
  const [specialRequests, setSpecialRequests] = useState(detail.specialRequests ?? '');
  const [internalNotes, setInternalNotes] = useState(detail.internalNotes ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // If the unit type changes, the current unit no longer applies.
  useEffect(() => {
    if (unitTypeId !== detail.unitTypeId) setUnitId('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitTypeId]);

  const unitOptions = useMemo(() => {
    const list = detail.availableUnits.map((u) => ({ id: u.id, code: u.code }));
    if (detail.unit && !list.some((u) => u.id === detail.unit!.id)) list.unshift({ id: detail.unit.id, code: detail.unit.code });
    return list;
  }, [detail.availableUnits, detail.unit]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const body: Record<string, unknown> = {};
    if (!coreLocked) {
      if (checkIn !== detail.checkIn) body.checkIn = checkIn;
      if (checkOut !== detail.checkOut) body.checkOut = checkOut;
      if (unitTypeId !== detail.unitTypeId) body.unitTypeId = unitTypeId;
      if (ratePlanId !== detail.ratePlanId) body.ratePlanId = ratePlanId;
      const promo = promoCode.trim().toUpperCase();
      if (promo !== (detail.promoCode ?? '')) body.promoCode = promo || null;
    }
    if (!terminal) {
      if (Number(adults) !== detail.adults) body.adults = Number(adults);
      if (Number(children) !== detail.children) body.children = Number(children);
    }
    const originalUnit = detail.unit?.id ?? '';
    if (!terminal && unitId !== originalUnit) body.unitId = unitId || null;
    if (specialRequests.trim() !== (detail.specialRequests ?? '')) body.specialRequests = specialRequests.trim() || null;
    if (internalNotes.trim() !== (detail.internalNotes ?? '')) body.internalNotes = internalNotes.trim() || null;
    if (Object.keys(body).length === 0) {
      toast.info('Rien à enregistrer');
      onClose();
      return;
    }
    if (body.checkOut && (body.checkOut as string) <= (body.checkIn as string ?? detail.checkIn)) {
      setFieldErrors({ checkOut: 'Le départ doit être après l\'arrivée.' });
      return;
    }
    if (reason.trim()) body.reason = reason.trim();
    setSaving(true);
    try {
      const updated = await api<ReservationDetail>(`/reservations/${detail.id}`, { method: 'PATCH', body });
      toast.success('Réservation modifiée', 'Le prix a été recalculé.');
      onDone(updated);
      onClose();
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const unitTypes = (meta.data?.unitTypes ?? []).filter((t) => t.active || t.id === detail.unitTypeId);
  const ratePlans = (meta.data?.ratePlans ?? []).filter((p) => p.active || p.id === detail.ratePlanId);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      busy={saving}
      size="lg"
      title={`Edit ${detail.reference}`}
      description={
        terminal
          ? 'Séjour terminé : seules les demandes et notes peuvent changer.'
          : checkedIn
            ? 'Client arrivé : dates, type de logement et tarif sont bloqués. Le logement, les personnes et les notes peuvent changer.'
            : 'Changer les dates, le logement, le tarif ou le code promo recalcule le prix et la disponibilité.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button variant="primary" type="submit" form="edit-reservation-form" loading={saving}>Enregistrer</Button>
        </>
      }
    >
      <form id="edit-reservation-form" onSubmit={submit} className="space-y-5" noValidate>
        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-medium text-danger-700">{error}</div> : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Arrivée" error={fieldErrors.checkIn} hint={coreLocked ? 'Bloqué pour ce statut.' : undefined}>
            <Input type="date" value={checkIn} disabled={coreLocked} onChange={(e) => setCheckIn(e.target.value)} />
          </Field>
          <Field label="Départ" error={fieldErrors.checkOut}>
            <Input type="date" value={checkOut} min={checkIn} disabled={coreLocked} onChange={(e) => setCheckOut(e.target.value)} />
          </Field>
          <Field label="Type de logement" error={fieldErrors.unitTypeId}>
            <Select value={unitTypeId} disabled={coreLocked || meta.loading} onChange={(e) => setUnitTypeId(e.target.value)}>
              {unitTypes.map((t) => (
                <option key={t.id} value={t.id}>{localized(t.name)}</option>
              ))}
              {unitTypes.length === 0 ? <option value={detail.unitTypeId}>{localized(detail.unitType.name)}</option> : null}
            </Select>
          </Field>
          <Field label="Tarif" error={fieldErrors.ratePlanId}>
            <Select value={ratePlanId} disabled={coreLocked || meta.loading} onChange={(e) => setRatePlanId(e.target.value)}>
              {ratePlans.map((p) => (
                <option key={p.id} value={p.id}>{localized(p.name)}</option>
              ))}
              {ratePlans.length === 0 ? <option value={detail.ratePlanId}>{localized(detail.ratePlan.name)}</option> : null}
            </Select>
          </Field>
          <Field label="Adultes" error={fieldErrors.adults}>
            <Input type="number" min={1} max={12} value={adults} disabled={terminal} onChange={(e) => setAdults(e.target.value)} />
          </Field>
          <Field label="Enfants" error={fieldErrors.children}>
            <Input type="number" min={0} max={8} value={children} disabled={terminal} onChange={(e) => setChildren(e.target.value)} />
          </Field>
          <Field
            label="Logement"
            error={fieldErrors.unitId}
            hint={unitTypeId !== detail.unitTypeId ? 'Type changé : choisissez un logement ou laissez vide.' : 'Seuls les logements libres pour ce séjour sont listés.'}
          >
            <Select value={unitId} disabled={terminal || (meta.loading && false)} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">Unassigned</option>
              {unitOptions.map((u) => (
                <option key={u.id} value={u.id}>Unit {u.code}</option>
              ))}
            </Select>
          </Field>
          <Field label="Code promo" error={fieldErrors.promoCode}>
            <Input value={promoCode} disabled={coreLocked} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder="None" />
          </Field>
        </div>

        <Field label="Demandes du client" error={fieldErrors.specialRequests}>
          <Textarea value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} rows={2} maxLength={1000} />
        </Field>
        <Field label="Notes internes (équipe seulement)" error={fieldErrors.internalNotes}>
          <Textarea value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} rows={3} maxLength={2000} />
        </Field>
        <Field label="Raison du changement (facultatif)" error={fieldErrors.reason}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Guest extended stay by 2 nights" />
        </Field>
      </form>
    </Drawer>
  );
}

/* ───────────────────────── Add folio line ───────────────────────── */

function AddFolioLineModal({ reservationId, open, onClose, onDone }: { reservationId: string; open: boolean; onClose: () => void; onDone: (folio: Folio) => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<FolioLineKind>('extra');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const errs: Record<string, string> = {};
    if (description.trim().length < 2) errs.description = 'Décrivez la ligne.';
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 100) errs.quantity = 'Quantité entre 1 et 100.';
    const price = parseMadToMinor(unitPrice);
    if (price === null) errs.unitPriceMinor = 'Entrez un montant en MAD (négatif pour une remise).';
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setSaving(true);
    try {
      const folio = await api<Folio>(`/finance/folios/${reservationId}/lines`, {
        method: 'POST',
        body: { kind, description: description.trim(), quantity: qty, unitPriceMinor: price },
      });
      toast.success('Ligne ajoutée', `${description.trim()} · ${formatMoney((price ?? 0) * qty)}`);
      onDone(folio);
      onClose();
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      title="Ajouter une ligne"
      description="Un supplément ou une remise met à jour le total et le reste à payer."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button variant="primary" type="submit" form="folio-line-form" loading={saving}>Ajouter une ligne</Button>
        </>
      }
    >
      <form id="folio-line-form" onSubmit={submit} className="space-y-4" noValidate>
        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-medium text-danger-700">{error}</div> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type" error={fieldErrors.kind}>
            <Select value={kind} onChange={(e) => setKind(e.target.value as FolioLineKind)}>
              <option value="extra">Supplément</option>
              <option value="pos">POS</option>
              <option value="adjustment">Adjustment</option>
            </Select>
          </Field>
          <Field label="Quantité" error={fieldErrors.quantity}>
            <Input type="number" min={1} max={100} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
        </div>
        <Field label="Désignation" error={fieldErrors.description} required>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="e.g. Airport transfer, minibar, late check-out" data-autofocus />
        </Field>
        <Field label="Prix unitaire (MAD)" error={fieldErrors.unitPriceMinor} hint="Montant négatif pour une remise." required>
          <Input value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} inputMode="decimal" placeholder="0.00" />
        </Field>
      </form>
    </Modal>
  );
}

// Keep label maps referenced for future-proofing of declaration badges.
void DECLARATION_STATUS_LABELS;
void DECL_LABELS;
