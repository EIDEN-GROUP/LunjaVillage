import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ConciergeBell, Download, Eye, FileSpreadsheet, LogIn, LogOut, Wallet } from '../components/icons';
import type { FrontDeskLists, GuestDeclarationRow, ReservationDetail, ReservationSummary } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, errorMessage } from '../lib/api';
import { cn } from '../lib/cn';
import { displayContact, formatDate, formatMoney, localized, todayInTz } from '../lib/format';
import { saveExport } from '../lib/files';
import { useAsync, useTabParam } from '../lib/hooks';
import { useToast } from '../components/overlays';
import { CheckInDialog, CheckOutDialog, PaymentDialog } from '../components/reservation-dialogs';
import {
  Badge,
  Button,
  DeclarationStatusBadge,
  EmptyState,
  ErrorState,
  PageHeader,
  PaymentStatusBadge,
  ReservationStatusBadge,
  SectionCard,
  SummaryTile,
  TableSkeleton,
  Tabs,
} from '../components/ui';

type TabId = 'arrivals' | 'in-house' | 'departures' | 'declarations';
const TABS: TabId[] = ['arrivals', 'in-house', 'departures', 'declarations'];

export default function FrontDeskPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [date, setDate] = useState(today);
  const [tab, setTab] = useTabParam<TabId>(TABS, 'arrivals');

  const [checkInTarget, setCheckInTarget] = useState<ReservationDetail | null>(null);
  const [checkOutTarget, setCheckOutTarget] = useState<ReservationSummary | null>(null);
  const [payTarget, setPayTarget] = useState<ReservationSummary | null>(null);
  const [busyCheckInId, setBusyCheckInId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const lists = useAsync(() => api<FrontDeskLists>('/frontdesk/lists', { query: { date } }), [date]);
  const declarations = useAsync(
    () => api<GuestDeclarationRow[]>('/frontdesk/declarations', { query: { date } }),
    [date, tab],
    { enabled: tab === 'declarations' },
  );

  const arrivals = lists.data?.arrivals ?? [];
  const inHouse = lists.data?.inHouse ?? [];
  const departures = lists.data?.departures ?? [];

  const balanceDue = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of [...arrivals, ...inHouse, ...departures]) {
      if (r.status === 'checked_out' || r.status === 'cancelled' || r.status === 'no_show') continue;
      if (r.balanceMinor > 0) map.set(r.id, r.balanceMinor);
    }
    let sum = 0;
    for (const v of map.values()) sum += v;
    return sum;
  }, [arrivals, inHouse, departures]);

  const shiftDate = (days: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    setDate(d.toISOString().slice(0, 10));
  };

  const openCheckIn = async (r: ReservationSummary) => {
    setBusyCheckInId(r.id);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${r.id}`);
      setCheckInTarget(detail);
    } catch (err) {
      toast.error('Impossible d\'enregistrer l\'arrivée', errorMessage(err));
    } finally {
      setBusyCheckInId(null);
    }
  };

  const exportDeclarations = async () => {
    setExporting(true);
    try {
      const filename = await saveExport('/frontdesk/declarations/export', { date }, `guest-declarations-${date}.csv`);
      toast.success('Fiches exportées', `${filename} · fiches marquées comme exportées.`);
      declarations.reload();
    } catch (err) {
      toast.error('L\'export a échoué', errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const loading = lists.initialLoading;

  return (
    <div>
      <PageHeader
        title="Arrivées et départs"
        subtitle="Arrivées, clients sur place, départs et fiches de police du jour choisi."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon={ChevronLeft} onClick={() => shiftDate(-1)} aria-label="Jour précédent"><span className="max-sm:sr-only">Précédent</span></Button>
            <input type="date" className="input h-11 w-[156px] text-[15px]" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
            <Button size="sm" onClick={() => shiftDate(1)} aria-label="Jour suivant"><span className="max-sm:sr-only">Suivant</span> <ChevronRight size={14} aria-hidden /></Button>
            <Button size="sm" variant={date === today ? 'primary' : 'secondary'} onClick={() => setDate(today)}>Aujourd'hui</Button>
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 2xl:grid-cols-4">
        <SummaryTile label={`Arrivées · ${formatDate(date)}`} value={loading ? '—' : arrivals.length} icon={LogIn} tone="primary" />
        <SummaryTile label="Clients sur place" value={loading ? '—' : inHouse.length} icon={ConciergeBell} tone="success" />
        <SummaryTile label="Départs" value={loading ? '—' : departures.length} icon={LogOut} />
        <SummaryTile label="Reste à payer (séjours en cours)" value={loading ? '—' : formatMoney(balanceDue, user.property.currency)} icon={Wallet} tone={balanceDue > 0 ? 'danger' : 'default'} />
      </div>

      <Tabs<TabId>
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'arrivals', label: 'Arrivées', count: lists.data ? arrivals.length : undefined, icon: LogIn },
          { id: 'in-house', label: 'Sur place', count: lists.data ? inHouse.length : undefined, icon: ConciergeBell },
          { id: 'departures', label: 'Départs', count: lists.data ? departures.length : undefined, icon: LogOut },
          { id: 'declarations', label: 'Fiches de police', count: declarations.data ? declarations.data.length : undefined, icon: FileSpreadsheet },
        ]}
      />

      {tab !== 'declarations' ? (
        <SectionCard
          noPadding
          title={tab === 'arrivals' ? 'Arrivées' : tab === 'in-house' ? 'Clients sur place' : 'Départs'}
          subtitle={
            tab === 'arrivals'
              ? `Arrivées du ${formatDate(date, { year: true })} : en attente, confirmées ou déjà arrivées`
              : tab === 'in-house'
                ? `Sur place le ${formatDate(date, { year: true })}`
                : `Départs du ${formatDate(date, { year: true })}`
          }
        >
          {loading ? (
            <TableSkeleton rows={6} cols={7} />
          ) : lists.error && !lists.data ? (
            <ErrorState error={lists.error} onRetry={lists.reload} />
          ) : tab === 'arrivals' ? (
            <ArrivalsTable rows={arrivals} canWrite={can('frontdesk:write')} busyId={busyCheckInId} onCheckIn={(r) => void openCheckIn(r)} />
          ) : tab === 'in-house' ? (
            <InHouseTable rows={inHouse} canFrontdesk={can('frontdesk:write')} canFinance={can('finance:write')} onCheckOut={setCheckOutTarget} onPayment={setPayTarget} />
          ) : (
            <DeparturesTable rows={departures} canFrontdesk={can('frontdesk:write')} canFinance={can('finance:write')} onCheckOut={setCheckOutTarget} onPayment={setPayTarget} />
          )}
        </SectionCard>
      ) : (
        <SectionCard
          noPadding
          title="Fiches de police"
          subtitle={`Clients présents le ${formatDate(date, { year: true })}, à exporter pour la police`}
          action={
            <Button size="sm" variant="primary" icon={Download} loading={exporting} onClick={() => void exportDeclarations()} disabled={!declarations.data || declarations.data.length === 0}>
              Exporter (CSV)
            </Button>
          }
        >
          {declarations.initialLoading ? (
            <TableSkeleton rows={6} cols={7} />
          ) : declarations.error && !declarations.data ? (
            <ErrorState error={declarations.error} onRetry={declarations.reload} />
          ) : (declarations.data ?? []).length === 0 ? (
            <EmptyState icon={FileSpreadsheet} title="Aucune fiche pour cette date" description="Les clients présents à cette date apparaissent ici." />
          ) : (
            <>
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[880px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Référence</th>
                      <th className="th">Client</th>
                      <th className="th">Nationalité</th>
                      <th className="th">Pièce d'identité</th>
                      <th className="th">Séjour</th>
                      <th className="th">Clients</th>
                      <th className="th">Type de logement</th>
                      <th className="th">Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(declarations.data ?? []).map((d) => (
                      <tr key={d.reservationId} className="hover:bg-primary-50/30">
                        <td className="td"><Link to={`/reservations/${d.reservationId}`} className="font-mono text-xs font-medium text-primary-700 hover:underline">{d.reference}</Link></td>
                        <td className="td font-medium text-ink-900">{d.guestName}</td>
                        <td className="td">{d.nationality ?? <span className="text-ink-400">—</span>}</td>
                        <td className="td">
                          <div className="text-ink-800">{d.documentType ?? <span className="text-ink-400">Non renseigné</span>}</div>
                          <div className="font-mono text-[13px] text-ink-500">{d.documentNumberMasked ?? '—'}</div>
                        </td>
                        <td className="td whitespace-nowrap tabular-nums">{formatDate(d.checkIn)} → {formatDate(d.checkOut)}</td>
                        <td className="td tabular-nums">{d.adults}A {d.children}C</td>
                        <td className="td">{d.unitTypeCode}</td>
                        <td className="td"><DeclarationStatusBadge status={d.declarationStatus} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-ink-200/60 px-4 py-2.5 text-[13px] text-ink-500">
                L'export crée un fichier CSV pour cette date et marque les fiches comme exportées. Les numéros de pièce restent masqués.
              </p>
            </>
          )}
        </SectionCard>
      )}

      <CheckInDialog
        reservation={checkInTarget}
        open={!!checkInTarget}
        onClose={() => setCheckInTarget(null)}
        onDone={() => {
          lists.reload();
          declarations.reload();
        }}
      />
      <CheckOutDialog
        reservation={checkOutTarget}
        open={!!checkOutTarget}
        onClose={() => setCheckOutTarget(null)}
        onDone={() => {
          lists.reload();
          declarations.reload();
        }}
      />
      <PaymentDialog reservation={payTarget} open={!!payTarget} onClose={() => setPayTarget(null)} onDone={() => lists.reload()} />
    </div>
  );
}

function GuestCell({ r }: { r: ReservationSummary }) {
  return (
    <td className="td">
      <Link to={`/reservations/${r.id}`} className="font-medium text-ink-900 hover:text-primary-700 hover:underline">
        {r.guest.firstName} {r.guest.lastName}
      </Link>
      <div className="font-mono text-[13px] text-ink-500">{r.reference}</div>
      <div className="text-[13px] text-ink-500">{displayContact(r.guest.email, r.guest.emailMasked)}</div>
    </td>
  );
}

function StayCell({ r }: { r: ReservationSummary }) {
  return (
    <td className="td whitespace-nowrap">
      <div className="font-medium text-ink-800 tabular-nums">{formatDate(r.checkIn)} → {formatDate(r.checkOut)}</div>
      <div className="text-[13px] text-ink-500">{r.nights} {r.nights === 1 ? 'nuit' : 'nuits'} · {r.adults} adulte{r.adults > 1 ? 's' : ''}{r.children ? ` · ${r.children} enfant${r.children > 1 ? 's' : ''}` : ''}{r.rooms > 1 ? ` · ${r.rooms} logements` : ''}</div>
    </td>
  );
}

function BalanceCell({ r }: { r: ReservationSummary }) {
  return (
    <td className="td text-right">
      <div className={cn('font-medium tabular-nums', r.balanceMinor > 0 ? 'text-danger-700' : 'text-ink-500')}>{formatMoney(r.balanceMinor, r.currency)}</div>
      <div className="text-[13px] text-ink-500 tabular-nums">sur {formatMoney(r.totalMinor, r.currency)}</div>
    </td>
  );
}

function ViewButton({ id }: { id: string }) {
  return (
    <Link to={`/reservations/${id}`} className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ink-200 bg-white text-ink-600 hover:bg-ink-100 hover:text-ink-900" aria-label="Voir la réservation" title="Voir la réservation">
      <Eye size={14} aria-hidden />
    </Link>
  );
}

function ArrivalsTable({ rows, canWrite, busyId, onCheckIn }: { rows: ReservationSummary[]; canWrite: boolean; busyId: string | null; onCheckIn: (r: ReservationSummary) => void }) {
  if (rows.length === 0) return <EmptyState icon={LogIn} title="Aucune arrivée à cette date" description="Les arrivées du jour apparaîtront ici." />;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[940px] border-collapse">
        <thead>
          <tr>
            <th className="th">Client</th>
            <th className="th">Logement</th>
            <th className="th">Séjour</th>
            <th className="th">Reste à payer</th>
            <th className="th">Statut</th>
            <th className="th">Paiement</th>
            <th className="th text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-primary-50/30">
              <GuestCell r={r} />
              <td className="td">
                <div className="text-ink-800">{localized(r.unitType.name)}</div>
                <div className="mt-0.5 text-[13px] text-ink-500">{r.unit ? <Badge tone="primary">Unit {r.unit.code}</Badge> : 'Non attribué'}</div>
              </td>
              <StayCell r={r} />
              <BalanceCell r={r} />
              <td className="td"><ReservationStatusBadge status={r.status} /></td>
              <td className="td"><PaymentStatusBadge status={r.paymentStatus} /></td>
              <td className="td text-right">
                <div className="inline-flex items-center gap-1.5">
                  {canWrite && r.status === 'confirmed' ? (
                    <Button size="xs" variant="primary" icon={LogIn} loading={busyId === r.id} onClick={() => onCheckIn(r)}>Enregistrer l'arrivée</Button>
                  ) : r.status === 'pending' ? (
                    <span className="text-[13px] font-medium text-warn-700" title="Confirmez la réservation avant l'arrivée">À confirmer</span>
                  ) : r.status === 'checked_in' ? (
                    <Badge tone="success">Arrivé</Badge>
                  ) : null}
                  <ViewButton id={r.id} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InHouseTable({
  rows,
  canFrontdesk,
  canFinance,
  onCheckOut,
  onPayment,
}: {
  rows: ReservationSummary[];
  canFrontdesk: boolean;
  canFinance: boolean;
  onCheckOut: (r: ReservationSummary) => void;
  onPayment: (r: ReservationSummary) => void;
}) {
  if (rows.length === 0) return <EmptyState icon={ConciergeBell} title="Aucun client sur place à cette date" description="Les séjours en cours apparaîtront ici." />;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse">
        <thead>
          <tr>
            <th className="th">Client</th>
            <th className="th">Logement</th>
            <th className="th">Départ</th>
            <th className="th">Reste à payer</th>
            <th className="th">Paiement</th>
            <th className="th text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-primary-50/30">
              <GuestCell r={r} />
              <td className="td">
                <div className="text-ink-800">{localized(r.unitType.name)}</div>
                <div className="mt-0.5 text-[13px] text-ink-500">{r.unit ? <Badge tone="primary">Unit {r.unit.code}</Badge> : 'Non attribué'}</div>
              </td>
              <td className="td whitespace-nowrap">
                <div className="font-medium text-ink-800 tabular-nums">{formatDate(r.checkOut)}</div>
                <div className="text-[13px] text-ink-500">arrivé le {formatDate(r.checkIn)} · {r.nights} {r.nights === 1 ? 'nuit' : 'nuits'}</div>
              </td>
              <BalanceCell r={r} />
              <td className="td"><PaymentStatusBadge status={r.paymentStatus} /></td>
              <td className="td text-right">
                <div className="inline-flex items-center justify-end gap-1.5">
                  {canFinance ? <Button size="xs" icon={Wallet} onClick={() => onPayment(r)}>Paiement</Button> : null}
                  {canFrontdesk ? <Button size="xs" variant="primary" icon={LogOut} onClick={() => onCheckOut(r)}>Enregistrer le départ</Button> : null}
                  <ViewButton id={r.id} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeparturesTable({
  rows,
  canFrontdesk,
  canFinance,
  onCheckOut,
  onPayment,
}: {
  rows: ReservationSummary[];
  canFrontdesk: boolean;
  canFinance: boolean;
  onCheckOut: (r: ReservationSummary) => void;
  onPayment: (r: ReservationSummary) => void;
}) {
  if (rows.length === 0) return <EmptyState icon={LogOut} title="Aucun départ à cette date" description="Les départs du jour apparaîtront ici." />;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse">
        <thead>
          <tr>
            <th className="th">Client</th>
            <th className="th">Logement</th>
            <th className="th">Séjour</th>
            <th className="th">Reste à payer</th>
            <th className="th">Statut</th>
            <th className="th text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-primary-50/30">
              <GuestCell r={r} />
              <td className="td">
                <div className="text-ink-800">{localized(r.unitType.name)}</div>
                <div className="mt-0.5 text-[13px] text-ink-500">{r.unit ? <Badge tone="primary">Unit {r.unit.code}</Badge> : 'Non attribué'}</div>
              </td>
              <StayCell r={r} />
              <BalanceCell r={r} />
              <td className="td"><ReservationStatusBadge status={r.status} /></td>
              <td className="td text-right">
                <div className="inline-flex items-center justify-end gap-1.5">
                  {canFinance && r.status !== 'checked_out' ? <Button size="xs" icon={Wallet} onClick={() => onPayment(r)}>Paiement</Button> : null}
                  {canFrontdesk && r.status === 'checked_in' ? (
                    <Button size="xs" variant="primary" icon={LogOut} onClick={() => onCheckOut(r)}>Enregistrer le départ</Button>
                  ) : r.status === 'confirmed' ? (
                    <span className="text-[13px] font-medium text-warn-700" title="Le client n'est pas encore arrivé">Pas encore arrivé</span>
                  ) : null}
                  <ViewButton id={r.id} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
