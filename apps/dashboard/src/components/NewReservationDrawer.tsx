import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { LOCALES, PAYMENT_METHODS, type ChannelRow, type PaymentMethod, type RatePlanAdmin, type ReservationDetail, type UnitAdmin, type UnitTypeAdmin } from '@lunja/contracts';
import { PAYMENT_METHOD_LABELS } from '../lib/labels-fr';
import { api, ApiError, errorMessage, validationErrors } from '../lib/api';
import { addDays, formatMoney, localized, minorToMadInput, parseMadToMinor, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { useSessionUser } from '../auth/AuthContext';
import { Drawer, useToast } from './overlays';
import { Button, Checkbox, Field, InfoNote, Input, Select, Textarea } from './ui';

export function NewReservationDrawer({
  open,
  onClose,
  onCreated,
  initialCheckIn,
}: {
  open: boolean;
  onClose: () => void;
  onCreated?: (detail: ReservationDetail) => void;
  initialCheckIn?: string;
}) {
  const user = useSessionUser();
  const tz = user.property.timezone;
  const currency = user.property.currency;
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayInTz(tz);

  const meta = useAsync(
    async () => {
      const [unitTypes, ratePlans, channels] = await Promise.all([
        api<UnitTypeAdmin[]>('/unit-types'),
        api<RatePlanAdmin[]>('/rates/plans'),
        api<ChannelRow[]>('/channels'),
      ]);
      return { unitTypes, ratePlans, channels };
    },
    [],
    { enabled: open },
  );

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('');
  const [language, setLanguage] = useState('fr');
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [guestNotes, setGuestNotes] = useState('');

  const [unitTypeId, setUnitTypeId] = useState('');
  const [ratePlanId, setRatePlanId] = useState('');
  const [checkIn, setCheckIn] = useState(addDays(today, 1));
  const [checkOut, setCheckOut] = useState(addDays(today, 3));
  const [adults, setAdults] = useState('2');
  const [children, setChildren] = useState('0');
  const [rooms, setRooms] = useState('1');
  const [status, setStatus] = useState<'confirmed' | 'pending'>('confirmed');

  const [channelCode, setChannelCode] = useState('front_desk');
  const [promoCode, setPromoCode] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [internalNotes, setInternalNotes] = useState('');

  const [assignNow, setAssignNow] = useState(false);
  const [unitId, setUnitId] = useState('');
  const [recordPayment, setRecordPayment] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payRef, setPayRef] = useState('');

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [overrideTotal, setOverrideTotal] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [externalRef, setExternalRef] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setCountry('');
    setLanguage(user.property.defaultLocale ?? 'fr');
    setMarketingConsent(false);
    setGuestNotes('');
    setUnitTypeId('');
    setRatePlanId('');
    setCheckIn(initialCheckIn && initialCheckIn >= today ? initialCheckIn : addDays(today, 1));
    setCheckOut(addDays(initialCheckIn && initialCheckIn >= today ? initialCheckIn : addDays(today, 1), 2));
    setAdults('2');
    setChildren('0');
    setRooms('1');
    setStatus('confirmed');
    setChannelCode('front_desk');
    setPromoCode('');
    setSpecialRequests('');
    setInternalNotes('');
    setAssignNow(false);
    setUnitId('');
    setRecordPayment(false);
    setPayAmount('');
    setPayMethod('cash');
    setPayRef('');
    setAdvancedOpen(false);
    setOverrideTotal('');
    setOverrideReason('');
    setExternalRef('');
    setError(null);
    setFieldErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const unitTypes = useMemo(() => (meta.data?.unitTypes ?? []).filter((t) => t.active), [meta.data]);
  const ratePlans = useMemo(() => (meta.data?.ratePlans ?? []).filter((p) => p.active), [meta.data]);
  const channels = useMemo(() => (meta.data?.channels ?? []).filter((c) => c.active), [meta.data]);

  useEffect(() => {
    if (!open) return;
    if (!unitTypeId && unitTypes.length > 0) {
      const first = unitTypes[0]!;
      setUnitTypeId(first.id);
      setAdults(String(Math.min(2, first.capacityAdults)));
    }
    if (!ratePlanId && ratePlans.length > 0) setRatePlanId(ratePlans[0]!.id);
    if (channels.length > 0 && !channels.some((c) => c.code === channelCode)) {
      setChannelCode((channels.find((c) => c.code === 'front_desk') ?? channels[0]!).code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, unitTypes, ratePlans, channels]);

  const units = useAsync(
    () => api<UnitAdmin[]>('/units', { query: { unitTypeId, pageSize: 300 } }),
    [unitTypeId],
    { enabled: open && assignNow && !!unitTypeId },
  );
  const activeUnits = useMemo(() => (units.data ?? []).filter((u) => u.status === 'active'), [units.data]);

  const selectedType = unitTypes.find((t) => t.id === unitTypeId);
  const selectedPlan = ratePlans.find((p) => p.id === ratePlanId);
  const nights = Math.max(0, Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000));
  const fe = (key: string) => fieldErrors[key];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (!firstName.trim()) errs['guest.firstName'] = 'Le prénom est obligatoire.';
    if (!lastName.trim()) errs['guest.lastName'] = 'Le nom est obligatoire.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs['guest.email'] = 'Entrez un e-mail valide.';
    if (country.trim() && !/^[A-Za-z]{2}$/.test(country.trim())) errs['guest.country'] = 'Code pays en 2 lettres (ex. MA, FR).';
    if (!unitTypeId) errs.unitTypeId = 'Choisissez un type de logement.';
    if (!ratePlanId) errs.ratePlanId = 'Choisissez un tarif.';
    if (!checkIn) errs.checkIn = 'Choisissez la date d\'arrivée.';
    if (!checkOut || checkOut <= checkIn) errs.checkOut = 'Le départ doit être après l\'arrivée.';
    const a = Number(adults);
    if (!Number.isInteger(a) || a < 1 || a > 12) errs.adults = 'Entre 1 et 12 adultes.';
    const c = Number(children);
    if (!Number.isInteger(c) || c < 0 || c > 8) errs.children = 'Entre 0 et 8 enfants.';
    const r = Number(rooms);
    if (!Number.isInteger(r) || r < 1 || r > 5) errs.rooms = 'Entre 1 et 5 logements.';

    let overrideTotalMinor: number | undefined;
    if (overrideTotal.trim() !== '') {
      const parsed = parseMadToMinor(overrideTotal);
      if (parsed === null || parsed < 0) errs.overrideTotalMinor = 'Entrez un total valide en MAD.';
      else overrideTotalMinor = parsed;
      if (!overrideReason.trim()) errs.overrideReason = 'Indiquez la raison du changement de prix.';
    }
    let amountPaidMinor: number | undefined;
    if (recordPayment && payAmount.trim() !== '') {
      const parsed = parseMadToMinor(payAmount);
      if (parsed === null || parsed <= 0) errs.amountPaidMinor = 'Entrez un montant supérieur à zéro.';
      else amountPaidMinor = parsed;
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      setError('Corrigez les champs en rouge.');
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const detail = await api<ReservationDetail>('/reservations', {
        method: 'POST',
        body: {
          guest: {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            email: email.trim(),
            phone: phone.trim() || null,
            country: country.trim() ? country.trim().toUpperCase() : null,
            preferredLanguage: language,
            marketingConsent,
            notes: guestNotes.trim() || null,
          },
          unitTypeId,
          ratePlanId,
          checkIn,
          checkOut,
          adults: a,
          children: c,
          rooms: r,
          channelCode,
          externalRef: externalRef.trim() || null,
          status,
          unitId: assignNow && unitId ? unitId : null,
          promoCode: promoCode.trim() || null,
          specialRequests: specialRequests.trim() || null,
          internalNotes: internalNotes.trim() || null,
          ...(overrideTotalMinor !== undefined ? { overrideTotalMinor, overrideReason: overrideReason.trim() } : {}),
          ...(recordPayment && amountPaidMinor ? { amountPaidMinor, paymentMethod: payMethod, paymentReference: payRef.trim() || null } : {}),
        },
      });
      toast.success(`Reservation ${detail.reference} created`, `${detail.guest.firstName} ${detail.guest.lastName} · ${formatMoney(detail.totalMinor, detail.currency)}`);
      onClose();
      if (onCreated) onCreated(detail);
      else navigate(`/reservations/${detail.id}`);
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const detail = (err: unknown) => (err instanceof ApiError ? err.message : errorMessage(err));

  return (
    <Drawer
      open={open}
      onClose={onClose}
      busy={saving}
      size="lg"
      title="Nouvelle réservation"
      description="Réservation faite par l'équipe. Le prix et la disponibilité sont calculés automatiquement."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button variant="primary" type="submit" form="new-reservation-form" loading={saving}>Créer la réservation</Button>
        </>
      }
    >
      {meta.error ? (
        <InfoNote tone="danger" className="mb-4">
          Could not load unit types, rate plans or channels: {detail(meta.error)}.{' '}
          <button type="button" className="font-bold underline" onClick={meta.reload}>Réessayer</button>
        </InfoNote>
      ) : null}
      <form id="new-reservation-form" onSubmit={submit} className="space-y-6" noValidate>
        {error ? (
          <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">{error}</div>
        ) : null}

        {/* Guest */}
        <section>
          <h3 className="mb-3 text-[13px] font-bold tracking-[0.12em] text-ink-500 uppercase">Client</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Prénom" error={fe('guest.firstName')} required>
              <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={80} autoComplete="off" invalid={!!fe('guest.firstName')} data-autofocus />
            </Field>
            <Field label="Nom" error={fe('guest.lastName')} required>
              <Input value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={80} autoComplete="off" invalid={!!fe('guest.lastName')} />
            </Field>
            <Field label="E-mail" error={fe('guest.email')} required>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="guest@example.com" invalid={!!fe('guest.email')} />
            </Field>
            <Field label="Téléphone" error={fe('guest.phone')}>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+212 6…" invalid={!!fe('guest.phone')} />
            </Field>
            <Field label="Pays" hint="2-letter code, e.g. MA, FR, DE" error={fe('guest.country')}>
              <Input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} placeholder="MA" invalid={!!fe('guest.country')} />
            </Field>
            <Field label="Langue" error={fe('guest.preferredLanguage')}>
              <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LOCALES.map((l) => (
                  <option key={l} value={l}>{l === 'fr' ? 'French' : l === 'en' ? 'English' : 'Arabic'}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-3 space-y-3">
            <Checkbox label="Le client accepte de recevoir nos nouvelles" checked={marketingConsent} onChange={setMarketingConsent} />
            <Field label="Notes sur le client (facultatif)" hint="Visible sur la fiche client.">
              <Textarea value={guestNotes} onChange={(e) => setGuestNotes(e.target.value)} rows={2} maxLength={1000} placeholder="Préférences, allergies, client fidèle…" />
            </Field>
          </div>
        </section>

        {/* Stay */}
        <section className="border-t border-ink-200/70 pt-5">
          <h3 className="mb-3 text-[13px] font-bold tracking-[0.12em] text-ink-500 uppercase">Séjour</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type de logement" error={fe('unitTypeId')} required>
              <Select
                value={unitTypeId}
                onChange={(e) => {
                  setUnitTypeId(e.target.value);
                  setUnitId('');
                  const t = unitTypes.find((x) => x.id === e.target.value);
                  if (t && Number(adults) > t.capacityAdults) setAdults(String(t.capacityAdults));
                }}
                disabled={meta.loading}
                invalid={!!fe('unitTypeId')}
              >
                <option value="">{meta.loading ? 'Chargement…' : 'Choisir un type de logement…'}</option>
                {unitTypes.map((t) => (
                  <option key={t.id} value={t.id}>{localized(t.name)} · {t.unitsActive} active units · from {formatMoney(t.baseRateMinor, currency)}</option>
                ))}
              </Select>
            </Field>
            <Field label="Tarif" error={fe('ratePlanId')} required>
              <Select value={ratePlanId} onChange={(e) => setRatePlanId(e.target.value)} disabled={meta.loading} invalid={!!fe('ratePlanId')}>
                <option value="">{meta.loading ? 'Chargement…' : 'Choisir un tarif…'}</option>
                {ratePlans.map((p) => (
                  <option key={p.id} value={p.id}>{localized(p.name)} · {p.refundable ? 'Refundable' : 'Non remboursable'}</option>
                ))}
              </Select>
            </Field>
            <Field label="Arrivée" error={fe('checkIn')} required>
              <Input type="date" value={checkIn} onChange={(e) => {
                setCheckIn(e.target.value);
                if (e.target.value && checkOut <= e.target.value) {
                  const d = new Date(`${e.target.value}T00:00:00Z`);
                  d.setUTCDate(d.getUTCDate() + 1);
                  setCheckOut(d.toISOString().slice(0, 10));
                }
              }} invalid={!!fe('checkIn')} />
            </Field>
            <Field label="Départ" error={fe('checkOut')} hint={nights > 0 ? `${nights} ${nights === 1 ? 'night' : 'nights'}` : undefined} required>
              <Input type="date" value={checkOut} min={checkIn} onChange={(e) => setCheckOut(e.target.value)} invalid={!!fe('checkOut')} />
            </Field>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <Field label="Adultes" error={fe('adults')} required>
              <Input type="number" min={1} max={selectedType?.capacityAdults ?? 12} value={adults} onChange={(e) => setAdults(e.target.value)} invalid={!!fe('adults')} />
            </Field>
            <Field label="Enfants" error={fe('children')}>
              <Input type="number" min={0} max={8} value={children} onChange={(e) => setChildren(e.target.value)} invalid={!!fe('children')} />
            </Field>
            <Field label="Logements" error={fe('rooms')}>
              <Input type="number" min={1} max={5} value={rooms} onChange={(e) => setRooms(e.target.value)} invalid={!!fe('rooms')} />
            </Field>
          </div>
          {selectedType ? (
            <p className="mt-2 text-xs text-ink-500">
              {localized(selectedType.name)} sleeps up to {selectedType.maxOccupancy} guests ({selectedType.capacityAdults} adults + {selectedType.capacityChildren} children).
            </p>
          ) : null}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Statut" hint="« En attente » bloque le logement jusqu'à la fin du délai de paiement.">
              <Select value={status} onChange={(e) => setStatus(e.target.value as 'confirmed' | 'pending')}>
                <option value="confirmed">Confirmée</option>
                <option value="pending">En attente</option>
              </Select>
            </Field>
            <Field label="Canal" error={fe('channelCode')}>
              <Select value={channelCode} onChange={(e) => setChannelCode(e.target.value)} disabled={meta.loading}>
                {channels.length === 0 ? <option value="front_desk">Arrivées et départs</option> : null}
                {channels.map((c) => (
                  <option key={c.id} value={c.code}>{c.name}{c.commissionPercent > 0 ? ` · ${c.commissionPercent}% commission` : ''}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Code promo (facultatif)" error={fe('promoCode')}>
              <Input value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} placeholder="e.g. YOGA10" invalid={!!fe('promoCode')} />
            </Field>
            <Field label="Demandes du client (facultatif)" error={fe('specialRequests')}>
              <Input value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} placeholder="Départ tardif, vue mer…" maxLength={1000} invalid={!!fe('specialRequests')} />
            </Field>
          </div>
          <Field label="Notes internes (facultatif)" className="mt-3" hint="Visible seulement par l'équipe." error={fe('internalNotes')}>
            <Textarea value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} rows={2} maxLength={2000} invalid={!!fe('internalNotes')} />
          </Field>
        </section>

        {/* Options */}
        <section className="space-y-3 border-t border-ink-200/70 pt-5">
          <h3 className="text-[13px] font-bold tracking-[0.12em] text-ink-500 uppercase">Options</h3>

          <div className="rounded-lg border border-ink-200/80 p-3">
            <Checkbox label="Attribuer un logement maintenant" hint="Sinon, le logement sera attribué à l'arrivée." checked={assignNow} onChange={(v) => { setAssignNow(v); if (!v) setUnitId(''); }} />
            {assignNow ? (
              <div className="mt-3">
                <Field label="Logement" error={fe('unitId')} hint={units.error ? detail(units.error) : units.loading ? 'Chargement des logements…' : activeUnits.length === 0 ? 'Aucun logement disponible de ce type.' : 'Seuls les logements en service sont listés. La disponibilité est vérifiée à l\'enregistrement.'}>
                  <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={units.loading || activeUnits.length === 0}>
                    <option value="">Choisir un logement…</option>
                    {activeUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        Unit {u.code}{u.zoneName ? ` · ${u.zoneName}` : ''}{u.currentStay ? ` · currently ${u.currentStay.reference}` : ''}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            ) : null}
          </div>

          <div className="rounded-lg border border-ink-200/80 p-3">
            <Checkbox label="Encaisser maintenant" hint="Le paiement est ajouté au compte du client à la création." checked={recordPayment} onChange={(v) => { setRecordPayment(v); if (!v) { setPayAmount(''); setPayRef(''); } }} />
            {recordPayment ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <Field label={`Amount (${currency})`} error={fe('amountPaidMinor')} required>
                  <Input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} inputMode="decimal" placeholder="0.00" invalid={!!fe('amountPaidMinor')} />
                </Field>
                <Field label="Mode" error={fe('paymentMethod')} required>
                  <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Référence (facultatif)" error={fe('paymentReference')}>
                  <Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Reçu / transaction" maxLength={120} />
                </Field>
              </div>
            ) : null}
          </div>

          <div className="rounded-lg border border-ink-200/80">
            <button
              type="button"
              onClick={() => setAdvancedOpen((o) => !o)}
              className="flex w-full items-center justify-between px-3 py-2.5 text-left text-[15px] font-bold text-ink-800"
              aria-expanded={advancedOpen}
            >
              Advanced — rate override & external reference
              {advancedOpen ? <ChevronUp size={15} className="text-ink-400" aria-hidden /> : <ChevronDown size={15} className="text-ink-400" aria-hidden />}
            </button>
            {advancedOpen ? (
              <div className="space-y-3 border-t border-ink-200/70 px-3 py-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={`Rate override — total room amount (${currency})`} error={fe('overrideTotalMinor')} hint="Remplace le prix calculé. La TVA et la taxe de séjour sont recalculées.">
                    <Input value={overrideTotal} onChange={(e) => setOverrideTotal(e.target.value)} inputMode="decimal" placeholder={selectedPlan && selectedType ? `Computed: ${minorToMadInput(Math.round((selectedType.baseRateMinor * (1 + selectedPlan.modifierPercent / 100) + selectedPlan.adjustmentMinor) * nights))}` : 'Laisser vide pour le prix calculé'} invalid={!!fe('overrideTotalMinor')} />
                  </Field>
                  <Field label="Raison du changement de prix" error={fe('overrideReason')} required={overrideTotal.trim() !== ''}>
                    <Input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="e.g. Loyalty rate approved by GM" maxLength={300} invalid={!!fe('overrideReason')} />
                  </Field>
                </div>
                <Field label="Référence externe (facultatif)" error={fe('externalRef')} hint="Référence d'une plateforme ou d'un partenaire.">
                  <Input value={externalRef} onChange={(e) => setExternalRef(e.target.value)} maxLength={120} placeholder="e.g. BK-88213" invalid={!!fe('externalRef')} />
                </Field>
              </div>
            ) : null}
          </div>
        </section>
      </form>
    </Drawer>
  );
}
