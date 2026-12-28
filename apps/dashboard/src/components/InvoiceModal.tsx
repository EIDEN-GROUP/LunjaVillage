import { useEffect } from 'react';
import { Ban, CircleCheck, Printer } from './icons';
import type { InvoiceSummary } from '@lunja/contracts';
import { formatMoney } from '../lib/format';
import { Modal } from './overlays';
import { Badge, Button, InfoNote } from './ui';
import logoNavy from '../assets/wordmark-navy.svg';

export function InvoiceStatusBadge({ status }: { status: InvoiceSummary['status'] }) {
  return status === 'issued' ? (
    <Badge tone="success" icon={CircleCheck}>Émise</Badge>
  ) : (
    <Badge tone="danger" icon={Ban}>Annulée</Badge>
  );
}

const day = (iso: string, year = false) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });

/* Read the invoice lines the way a guest thinks: one stay, then the extras. Night lines
   ("Night of 2027-01-14 — …") become a single "Hébergement" row; VAT, tourist tax and discounts
   go in the totals, where the invoice already carries them. */
function readLines(inv: InvoiceSummary) {
  const nights: string[] = [];
  const extras: { label: string; amountMinor: number }[] = [];
  for (const l of inv.lines) {
    const night = /^Night of (\d{4}-\d{2}-\d{2})/.exec(l.description);
    if (night) { nights.push(night[1]!); continue; }
    if (/^(VAT|TVA|Tourist tax|Taxe de séjour|Discount|Promotion|Remise)/i.test(l.description)) continue;
    extras.push({ label: l.description, amountMinor: l.amountMinor });
  }
  nights.sort();
  let stay: string | null = null;
  if (nights.length) {
    const last = new Date(`${nights[nights.length - 1]!}T12:00:00`);
    last.setDate(last.getDate() + 1);
    stay = `Du ${day(nights[0]!)} au ${day(last.toISOString().slice(0, 10), true)}`;
  }
  return { nights: nights.length, stay, extras };
}

export function InvoiceModal({
  invoice,
  open,
  onClose,
  onCancel,
}: {
  invoice: InvoiceSummary | null;
  open: boolean;
  onClose: () => void;
  propertyName?: string;
  timezone?: string;
  onCancel?: (invoice: InvoiceSummary) => void;
}) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('printing-invoice');
    return () => document.body.classList.remove('printing-invoice');
  }, [open]);

  if (!invoice) return null;
  const cur = invoice.currency;
  const m = (v: number) => formatMoney(v, cur, { decimals: 'auto' });
  const { nights, stay, extras } = readLines(invoice);
  const extrasTotal = extras.reduce((a, x) => a + x.amountMinor, 0);
  const left = Math.max(0, invoice.totalMinor - invoice.paidMinor);
  const issued = new Date(invoice.issuedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const nightsText = nights ? `${nights} nuit${nights > 1 ? 's' : ''}` : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Facture ${invoice.invoiceNumber}`}
      description={invoice.status === 'cancelled' ? 'Cette facture est annulée et conservée.' : 'Imprimez-la ou enregistrez-la en PDF pour le client.'}
      footer={
        <>
          {onCancel && invoice.status === 'issued' ? (
            <Button variant="dangerSoft" icon={Ban} onClick={() => onCancel(invoice)} className="mr-auto">Annuler la facture</Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>Fermer</Button>
          <Button variant="primary" icon={Printer} onClick={() => window.print()}>Imprimer ou PDF</Button>
        </>
      }
    >
      <article className="print-area border border-ink-200 bg-white px-7 py-8 text-[#173D68] sm:px-10">
        {/* Letterhead */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b-[3px] border-double border-[#173D68] pb-4">
          <img src={logoNavy} alt="Lunja Village" className="h-11 w-auto" />
          <p className="text-[14px] leading-snug sm:text-right">Imi Ouaddar, Agadir, Maroc<br />+212 644 96 78 58</p>
        </header>

        {/* Title and number, set like a ledger */}
        <div className="mt-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h3 className="font-display text-[4.2rem] leading-[0.8] uppercase">Facture</h3>
          <dl className="grid grid-cols-[auto_auto] gap-x-4 text-[14px] sm:text-right">
            <dt className="opacity-70">Numéro</dt><dd className="font-semibold tabular-nums">{invoice.invoiceNumber}</dd>
            <dt className="opacity-70">Date</dt><dd className="tabular-nums">{issued}</dd>
            <dt className="opacity-70">Réservation</dt><dd className="tabular-nums">{invoice.reservationReference ?? '—'}</dd>
          </dl>
        </div>

        {/* Who and when, in one sentence each */}
        <div className="mt-7 space-y-1 text-[17px] leading-relaxed">
          <p>Pour <strong className="font-semibold">{invoice.customerName || invoice.guestName || '—'}</strong>{invoice.customerEmail ? <span className="opacity-70"> · {invoice.customerEmail}</span> : null}</p>
          <p>{stay ? <>Séjour {stay.charAt(0).toLowerCase() + stay.slice(1)}{nightsText ? `, ${nightsText}` : ''}.</> : 'Séjour à Lunja Village.'}</p>
        </div>

        {/* The bill: label, dotted leader, amount */}
        <dl className="mt-7 border-t border-[#173D68]/25 pt-2 text-[16px]">
          <Row label={`Hébergement${nightsText ? `, ${nightsText}` : ''}`} value={m(invoice.subtotalMinor - extrasTotal)} />
          {extras.map((x, i) => <Row key={i} label={x.label} value={m(x.amountMinor)} />)}
          {invoice.discountMinor > 0 ? <Row label="Remise" value={`− ${m(invoice.discountMinor)}`} /> : null}
          {invoice.vatMinor > 0 ? <Row label="TVA" value={m(invoice.vatMinor)} /> : null}
          {invoice.touristTaxMinor > 0 ? <Row label="Taxe de séjour" value={m(invoice.touristTaxMinor)} /> : null}
        </dl>

        <div className="mt-3 flex items-end justify-between gap-6 border-t-2 border-[#173D68] pt-3">
          <span className="font-display text-[2rem] leading-none uppercase">Total</span>
          <span className="font-display text-[2.6rem] leading-none tabular-nums">{m(invoice.totalMinor)}</span>
        </div>

        <p className="mt-4 text-[16px]">
          {left === 0
            ? 'Réglé en totalité. Merci.'
            : invoice.paidMinor > 0
              ? <>Vous avez déjà réglé {m(invoice.paidMinor)}. Il reste <strong className="font-semibold">{m(left)}</strong> à régler.</>
              : <>Montant à régler : <strong className="font-semibold">{m(left)}</strong>, sur place à la réception.</>}
        </p>

        <footer className="mt-10 text-[14px] leading-relaxed">
          <p className="font-display text-[1.5rem] leading-none uppercase">Merci, et à bientôt à Lunja</p>
          {invoice.legalFooter ? <p className="mt-3 whitespace-pre-line opacity-70">{invoice.legalFooter}</p> : null}
          {invoice.status === 'cancelled' ? <p className="mt-2 font-semibold text-danger-700">Facture annulée</p> : null}
        </footer>
      </article>
      {invoice.status === 'cancelled' ? (
        <InfoNote tone="danger" className="no-print mt-3">Les factures annulées sont conservées et ne doivent pas être remises au client.</InfoNote>
      ) : null}
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2 py-2">
      <dt className="shrink-0">{label}</dt>
      <span aria-hidden className="min-w-4 flex-1 translate-y-[-3px] border-b border-dotted border-[#173D68]/45" />
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}
