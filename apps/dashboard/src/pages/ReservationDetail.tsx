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
} from 'lucide-react';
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
        <Link to="/reservations" className="mb-4 inline-flex items-center gap-1.5 text-xs font-bold text-ink-500 hover:text-ink-900">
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
      toast.success(`Invoice ${inv.invoiceNumber} issued`, formatMoney(inv.totalMinor, inv.currency));
      setDialog(null);
      setData((prev) => ({ ...(prev as ReservationDetail), invoices: [inv, ...(prev?.invoices ?? [])] }));
      setInvoiceView(inv);
      reload();
    } catch (err) {
      setDialog(null);
      if (err instanceof ApiError && err.code === 'INVOICE_EXISTS') {
        const d = (err.details ?? {}) as { invoiceId?: string; invoiceNumber?: string };
        toast.info(`Invoice already exists${d.invoiceNumber ? ` — ${d.invoiceNumber}` : ''}`, 'Ouverture de la facture existante.');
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

  return (
    <div>
      <Link to="/reservations" className="mb-3 inline-flex items-center gap-1.5 text-xs font-bold text-ink-500 hover:text-ink-900">
        <ArrowLeft size={14} aria-hidden /> Toutes les réservations
      </Link>

      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono">{detail.reference}</span>
            <ReservationStatusBadge status={detail.status} />
            <PaymentStatusBadge status={detail.paymentStatus} />
          </span>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-ink-700">{guestName}</span>
            <span aria-hidden>·</span>
            <span>{localized(detail.unitType.name)}</span>
            <span aria-hidden>·</span>
            <span>{formatDate(detail.checkIn)} → {formatDate(detail.checkOut, { year: true })}</span>
            <span aria-hidden>·</span>
            <span>{detail.channelName}</span>
          </span>
        }
        actions={
          <>
            {detail.status === 'confirmed' && can('frontdesk:write') ? (
              <Button
                variant="primary"
                icon={LogIn}
                disabled={!detail.canCheckIn}
                title={!detail.canCheckIn ? `Check-in opens on ${formatDate(detail.checkIn, { year: true })}` : undefined}
                onClick={() => setDialog('checkin')}
              >
                Enregistrer l'arrivée
              </Button>
            ) : null}
            {detail.status === 'checked_in' && can('frontdesk:write') ? (
              <Button variant="primary" icon={LogOut} onClick={() => setDialog('checkout')}>Enregistrer le départ</Button>
            ) : null}
            {active && can('finance:write') ? (
              <Button icon={Wallet} onClick={() => setDialog('payment')}>Encaisser</Button>
            ) : null}
            {can('reservations:write') ? (
              <Button icon={Pencil} onClick={() => setDialog('edit')}>Modifier</Button>
            ) : null}
            {(can('reservations:write') || can('reservations:cancel') || can('finance:write')) ? (
              <div className="relative" ref={moreRef}>
                <Button icon={ChevronDown} onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} aria-haspopup="menu">Plus</Button>
                {moreOpen ? (
                  <div role="menu" className="animate-pop absolute right-0 z-30 mt-1.5 w-60 overflow-hidden rounded-xl border border-ink-200 bg-white p-1.5 shadow-xl">
                    {active && can('reservations:write') ? (
                      <MenuItem icon={UserCheck} onClick={() => { setMoreOpen(false); setDialog('assign'); }}>Attribuer un logement</MenuItem>
                    ) : null}
                    {active && can('finance:write') ? (
                      issuedInvoice ? (
                        <MenuItem icon={Receipt} onClick={() => { setMoreOpen(false); setInvoiceView(issuedInvoice); }}>View invoice {issuedInvoice.invoiceNumber}</MenuItem>
                      ) : (
                        <MenuItem icon={Receipt} onClick={() => { setMoreOpen(false); setDialog('invoice'); }}>Faire la facture</MenuItem>
                      )
                    ) : null}
                    {can('reservations:write') && (detail.status === 'pending' || detail.status === 'confirmed') ? (
                      <MenuItem icon={UserX} onClick={() => { setMoreOpen(false); setDialog('noshow'); }}>Marquer non présenté</MenuItem>
                    ) : null}
                    {can('reservations:cancel') && detail.canCancel ? (
                      <MenuItem icon={Ban} tone="danger" onClick={() => { setMoreOpen(false); setDialog('cancel'); }}>Annuler la réservation</MenuItem>
                    ) : null}
                    {!can('reservations:write') && !can('reservations:cancel') && !can('finance:write') ? (
                      <div className="px-2.5 py-2 text-xs text-ink-500">Aucune autre action pour votre rôle.</div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        }
      />

      {/* Status banners */}
      {detail.status === 'checked_out' ? (
        <InfoNote tone="success" className="mb-4" icon={LogOut}>
          <strong>Séjour terminé.</strong> Checked out {detail.checkedOutAt ? formatDateTime(detail.checkedOutAt, tz) : ''} · Folio {detail.folio?.status === 'closed' ? 'closed' : 'open'} · Paid {formatMoney(detail.paidMinor, currency)} of {formatMoney(detail.totalMinor, currency)}.
        </InfoNote>
      ) : detail.status === 'cancelled' ? (
        <InfoNote tone="danger" className="mb-4" icon={Ban}>
          <strong>Réservation annulée</strong>{detail.cancelledAt ? ` on ${formatDateTime(detail.cancelledAt, tz)}` : ''}. Inventory has been released; any refund is recorded in the payments below.
        </InfoNote>
      ) : detail.status === 'no_show' ? (
        <InfoNote tone="warn" className="mb-4" icon={UserX}>
          <strong>Client non présenté.</strong> Le logement a été libéré.
        </InfoNote>
      ) : detail.status === 'checked_in' ? (
        <InfoNote tone="info" className="mb-4" icon={LogIn}>
          <strong>Le client est arrivé</strong>{detail.checkedInAt ? ` since ${formatDateTime(detail.checkedInAt, tz)}` : ''}{detail.unit ? ` · Unit ${detail.unit.code}` : ' · No unit assigned'} · Departure {formatDate(detail.checkOut, { year: true })}.
        </InfoNote>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <div className="grid gap-4 md:grid-cols-2">
            {/* Guest card */}
            <SectionCard
              title="Client"
              action={
                can('guests:read') ? (
                  <Link to={`/guests/${detail.guestId}`} className="text-xs font-bold text-primary-700 hover:underline">Fiche client</Link>
                ) : undefined
              }
            >
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-50 text-sm font-extrabold text-primary-700 ring-1 ring-primary-100">
                  {detail.guest.firstName[0]?.toUpperCase()}{detail.guest.lastName[0]?.toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[15px] font-extrabold tracking-tight text-ink-900">{guestName}</span>
                    {detail.guest.country ? <Badge tone="neutral" icon={MapPin}>{detail.guest.country}</Badge> : null}
                  </div>
                  <div className="mt-1.5 space-y-1 text-[15px] text-ink-700">
                    <div className="flex items-center gap-1.5">
                      <Mail size={13} className="text-ink-400" aria-hidden />
                      <span className="break-all">{displayContact(detail.guest.email, detail.guest.emailMasked)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Phone size={13} className="text-ink-400" aria-hidden />
                      <span>{displayContact(detail.guest.phone, detail.guest.phoneMasked)}</span>
                    </div>
                  </div>
                  {maskedOnly ? (
                    <p className="mt-2 text-[13px] text-ink-500">Contact details are masked for your role.</p>
                  ) : null}
                </div>
              </div>
            </SectionCard>

            {/* Stay card */}
            <SectionCard title="Séjour">
              <DL cols={2}>
                <DLItem label="Type de logement">{localized(detail.unitType.name)} <span className="text-ink-400">({detail.unitType.code})</span></DLItem>
                <DLItem label="Logement">{detail.unit ? `Unit ${detail.unit.code}` : <span className="text-ink-500">Non attribué</span>}</DLItem>
                <DLItem label="Arrivée">{formatDate(detail.checkIn, { year: true })}</DLItem>
                <DLItem label="Départ">{formatDate(detail.checkOut, { year: true })}</DLItem>
                <DLItem label="Nuits / personnes">{detail.nights} {detail.nights === 1 ? 'nuit' : 'nuits'} · {detail.adults} {detail.adults === 1 ? 'adulte' : 'adultes'}{detail.children > 0 ? `, ${detail.children} enfant(s)` : ''}{detail.rooms > 1 ? ` · ${detail.rooms} logements` : ''}</DLItem>
                <DLItem label="Tarif">{localized(detail.ratePlan.name)}</DLItem>
                <DLItem label="Canal">{detail.channelName} <span className="text-ink-400">· {detail.source}</span>{detail.externalRef ? <div className="font-mono text-[13px] text-ink-500">{detail.externalRef}</div> : null}</DLItem>
                <DLItem label="Créée">{formatDateTime(detail.createdAt, tz)}{detail.createdBy ? <div className="text-[13px] text-ink-500">by {detail.createdBy.fullName}</div> : <div className="text-[13px] text-ink-500">en ligne / système</div>}</DLItem>
              </DL>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink-200/60 pt-3">
                <span className="text-[13px] font-semibold text-ink-500">Fiches de police</span>
                <DeclarationStatusBadge status={detail.declarationStatus} />
              </div>
            </SectionCard>
          </div>

          {/* Price breakdown */}
          <SectionCard title="Détail du prix" subtitle="Montants en MAD, TVA et taxe de séjour comprises">
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <div className="mb-2 text-[13px] font-bold tracking-wide text-ink-500 uppercase">Prix par nuit</div>
                {detail.nightly.length === 0 ? (
                  <p className="text-xs text-ink-500">Pas de détail par nuit.</p>
                ) : (
                  <ul className="divide-y divide-ink-100 text-[15px]">
                    {detail.nightly.map((n) => (
                      <li key={n.date} className="flex items-center justify-between py-1.5">
                        <span className="text-ink-600">{formatDate(n.date)}</span>
                        <span className="font-semibold text-ink-900 tabular-nums">{formatMoney(n.priceMinor, currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <dl className="space-y-1.5 text-[15px]">
                <PriceRow label="Hébergement" value={formatMoney(detail.roomTotalMinor, currency)} />
                {detail.discountMinor > 0 ? <PriceRow label={`Discount${detail.promoCode ? ` (${detail.promoCode})` : ''}`} value={`− ${formatMoney(detail.discountMinor, currency)}`} tone="success" /> : null}
                <PriceRow label="TVA" value={formatMoney(detail.vatMinor, currency)} />
                <PriceRow label="Taxe de séjour" value={formatMoney(detail.touristTaxMinor, currency)} />
                <PriceRow label="Suppléments et ajustements" value={formatMoney(detail.extrasMinor, currency)} />
                <div className="border-t border-ink-200 pt-1.5">
                  <PriceRow label="Total" value={formatMoney(detail.totalMinor, currency)} strong />
                </div>
                <PriceRow label="Payé" value={formatMoney(detail.paidMinor, currency)} tone="success" />
                <PriceRow label="Reste à payer" value={formatMoney(detail.balanceMinor, currency)} strong tone={detail.balanceMinor > 0 ? 'danger' : 'default'} />
                {detail.commissionMinor > 0 ? (
                  <PriceRow label={`Channel commission (${detail.channelName})`} value={formatMoney(detail.commissionMinor, currency)} muted />
                ) : null}
                {detail.promoCode ? (
                  <div className="pt-1 text-[13px] text-ink-500">Promo code applied: <span className="font-mono font-bold text-ink-700">{detail.promoCode}</span></div>
                ) : null}
              </dl>
            </div>
          </SectionCard>

          {/* Folio */}
          <SectionCard
            title="Folio"
            subtitle={detail.folio ? `Status: ${detail.folio.status} · Lines total ${formatMoney(detail.folio.linesTotalMinor, currency)} · Net paid ${formatMoney(detail.folio.netPaidMinor, currency)}` : 'Aucun compte ouvert pour cette réservation'}
            action={
              detail.folio && active && can('finance:write') ? (
                <Button size="sm" icon={Plus} onClick={() => setLineOpen(true)}>Ajouter une ligne</Button>
              ) : undefined
            }
            noPadding
          >
            {detail.folio ? (
              <>
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[600px] border-collapse">
                    <thead>
                      <tr>
                        <th className="th">Type</th>
                        <th className="th">Désignation</th>
                        <th className="th text-right">Qty</th>
                        <th className="th text-right">Unit price</th>
                        <th className="th text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.folio.lines.map((l) => (
                        <tr key={l.id}>
                          <td className="td"><Badge tone="neutral">{FOLIO_LINE_KIND_LABELS[l.kind] ?? l.kind}</Badge></td>
                          <td className="td">
                            <div className="text-ink-800">{l.description}</div>
                            {l.stayDate ? <div className="text-[13px] text-ink-500">{formatDate(l.stayDate)}</div> : null}
                          </td>
                          <td className="td text-right tabular-nums">{l.quantity}</td>
                          <td className="td text-right tabular-nums">{formatMoney(l.unitPriceMinor, currency, { decimals: 'always' })}</td>
                          <td className={cn('td text-right font-semibold tabular-nums', l.amountMinor < 0 ? 'text-success-700' : 'text-ink-900')}>{formatMoney(l.amountMinor, currency, { decimals: 'always' })}</td>
                        </tr>
                      ))}
                      {detail.folio.lines.length === 0 ? (
                        <tr><td colSpan={5} className="td text-center text-ink-500">Aucune ligne pour l'instant.</td></tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
                <FolioSummary folio={detail.folio} currency={currency} />
              </>
            ) : (
              <p className="px-4 py-8 text-center text-[15px] text-ink-500">Pas de compte.</p>
            )}
          </SectionCard>

          {/* Payments */}
          <SectionCard title="Payments & refunds" subtitle={`${detail.payments.length} ${detail.payments.length === 1 ? 'entry' : 'entries'}`} noPadding>
            {detail.payments.length === 0 ? (
              <p className="px-4 py-8 text-center text-[15px] text-ink-500">Aucun paiement pour l'instant.</p>
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Received</th>
                      <th className="th">Direction</th>
                      <th className="th">Mode</th>
                      <th className="th text-right">Montant</th>
                      <th className="th">Référence</th>
                      <th className="th">Recorded by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.payments.map((p) => (
                      <tr key={p.id}>
                        <td className="td whitespace-nowrap">{formatDateTime(p.receivedAt, tz)}</td>
                        <td className="td">
                          {p.direction === 'refund' ? <Badge tone="info" icon={CreditCard}>Rembourser</Badge> : <Badge tone="success" icon={Wallet}>Payment</Badge>}
                        </td>
                        <td className="td">{PAYMENT_METHOD_LABELS[p.method] ?? p.method}</td>
                        <td className={cn('td text-right font-bold tabular-nums', p.direction === 'refund' ? 'text-info-700' : 'text-success-700')}>
                          {p.direction === 'refund' ? '−' : '+'}{formatMoney(p.amountMinor, p.currency ?? currency, { decimals: 'always' })}
                        </td>
                        <td className="td">
                          <div className="font-mono text-xs text-ink-700">{p.reference || '—'}</div>
                          {p.notes ? <div className="text-[13px] text-ink-500">{p.notes}</div> : null}
                        </td>
                        <td className="td">{p.recordedByName || 'System'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* Invoices */}
          <SectionCard title="Factures" noPadding action={
            active && can('finance:write') && !issuedInvoice ? (
              <Button size="sm" variant="primary" icon={Receipt} onClick={() => setDialog('invoice')}>Faire la facture</Button>
            ) : undefined
          }>
            {detail.invoices.length === 0 ? (
              <p className="px-4 py-8 text-center text-[15px] text-ink-500">Aucune facture pour cette réservation.</p>
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Facture</th>
                      <th className="th">Issued</th>
                      <th className="th">Statut</th>
                      <th className="th text-right">Total</th>
                      <th className="th text-right">Payé</th>
                      <th className="th text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="td font-mono text-xs font-bold text-ink-900">{inv.invoiceNumber}</td>
                        <td className="td whitespace-nowrap">{formatDateTime(inv.issuedAt, tz)}{inv.issuedByName ? <div className="text-[13px] text-ink-500">by {inv.issuedByName}</div> : null}</td>
                        <td className="td"><InvoiceStatusBadge status={inv.status} /></td>
                        <td className="td text-right font-semibold tabular-nums">{formatMoney(inv.totalMinor, inv.currency, { decimals: 'always' })}</td>
                        <td className="td text-right tabular-nums">{formatMoney(inv.paidMinor, inv.currency, { decimals: 'always' })}</td>
                        <td className="td text-right">
                          <Button size="xs" icon={FileText} onClick={() => setInvoiceView(inv)}>View</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>

        {/* Side column */}
        <div className="min-w-0 space-y-4">
          <Card className="p-4">
            <div className="text-[13px] font-bold tracking-[0.12em] text-ink-500 uppercase">Paiement</div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <div>
                <div className="text-[13px] text-ink-500">Total</div>
                <div className="text-[15px] font-extrabold text-ink-900 tabular-nums">{formatMoney(detail.totalMinor, currency)}</div>
              </div>
              <div>
                <div className="text-[13px] text-ink-500">Payé</div>
                <div className="text-[15px] font-extrabold text-success-700 tabular-nums">{formatMoney(detail.paidMinor, currency)}</div>
              </div>
              <div>
                <div className="text-[13px] text-ink-500">Reste à payer</div>
                <div className={cn('text-[15px] font-extrabold tabular-nums', detail.balanceMinor > 0 ? 'text-danger-700' : 'text-ink-900')}>{formatMoney(detail.balanceMinor, currency)}</div>
              </div>
            </div>
            {active && detail.balanceMinor > 0 && can('finance:write') ? (
              <Button size="sm" variant="primary" icon={Wallet} className="mt-3 w-full" onClick={() => setDialog('payment')}>Encaisser</Button>
            ) : null}
            {active && detail.balanceMinor > 0 && !can('finance:write') ? (
              <p className="mt-3 text-[13px] text-ink-500">Votre rôle ne permet pas d'encaisser.</p>
            ) : null}
          </Card>

          <SectionCard title="Notes">
            <div className="space-y-3">
              <div>
                <div className="text-[13px] font-bold tracking-wide text-ink-500 uppercase">Demandes du client</div>
                <p className="mt-1 text-[15px] whitespace-pre-line text-ink-800">{detail.specialRequests?.trim() || <span className="text-ink-400">Aucune</span>}</p>
              </div>
              <div className="rounded-lg border border-warn-100 bg-warn-100/40 p-2.5">
                <div className="text-[13px] font-bold tracking-wide text-warn-700 uppercase">Notes internes · équipe seulement</div>
                <p className="mt-1 text-[15px] whitespace-pre-line text-ink-800">{detail.internalNotes?.trim() || <span className="text-ink-400">Aucune</span>}</p>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Historique" subtitle={`${detail.statusEvents.length} ${detail.statusEvents.length === 1 ? 'étape' : 'étapes'}`}>
            {detail.statusEvents.length === 0 ? (
              <p className="text-[15px] text-ink-500">Aucun historique.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-ink-200 pl-4">
                {detail.statusEvents.map((ev) => (
                  <li key={ev.id} className="relative">
                    <span className={cn('absolute top-1 -left-[21px] h-2.5 w-2.5 rounded-full ring-2 ring-white', TIMELINE_DOT[ev.toStatus] ?? 'bg-ink-400')} aria-hidden />
                    <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-bold text-ink-900">
                      {ev.fromStatus ? (
                        <>
                          <span className="font-medium text-ink-500">{RESERVATION_STATUS_LABELS[ev.fromStatus as ReservationStatus] ?? ev.fromStatus}</span>
                          <span className="text-ink-300">→</span>
                        </>
                      ) : null}
                      <span>{RESERVATION_STATUS_LABELS[ev.toStatus as ReservationStatus] ?? ev.toStatus}</span>
                    </div>
                    {ev.reason ? <p className="mt-0.5 text-xs text-ink-600">{ev.reason}</p> : null}
                    <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink-500">
                      <Clock size={11} aria-hidden />
                      {formatDateTime(ev.createdAt, tz)} · {ev.actorName || (ev.actorType === 'guest' ? 'Client' : ev.actorType === 'system' ? 'System' : ev.actorType === 'connector' ? 'Connector' : 'Staff')}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>

          <p className="px-1 text-[13px] text-ink-400">
            Property date today: {formatDate(today, { year: true })} ({tz}). {detail.publicToken ? 'Réservation en ligne : le client a un lien pour la gérer.' : 'Créée par l\'équipe.'}
          </p>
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
          Une facture sera faite pour <strong>{formatMoney(detail.totalMinor, currency, { decimals: 'always' })}</strong> (paid {formatMoney(detail.paidMinor, currency)}), using the property invoice series. Invoice numbers are sequential and cannot be reused.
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
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[15px] font-semibold',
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
      <dt className={cn('text-ink-600', strong && 'font-bold text-ink-900')}>{label}</dt>
      <dd
        className={cn(
          'tabular-nums',
          strong ? 'text-[15px] font-extrabold' : 'font-semibold',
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
          <div className={cn('font-bold tabular-nums', s.label === 'Reste à payer' && folio.balanceMinor > 0 ? 'text-danger-700' : 'text-ink-900')}>{s.value}</div>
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
        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">{error}</div> : null}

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
        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">{error}</div> : null}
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
