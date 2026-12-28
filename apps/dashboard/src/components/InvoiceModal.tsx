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
  new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });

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
      <article className="print-area rounded-2xl border border-ink-200 bg-white px-6 py-7 text-[#173D68] sm:px-9">
        <header className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <img src={logoNavy} alt="Lunja Village" className="h-10 w-auto" />
            <p className="mt-3 text-[14px] leading-snug opacity-80">Imi Ouaddar, Agadir, Maroc<br />+212 644 96 78 58</p>
          </div>
          <div className="sm:text-right">
            <h3 className="font-display text-[2.4rem] leading-none uppercase">Facture</h3>
            <p className="mt-2 text-[15px] font-medium">N° {invoice.invoiceNumber}</p>
            <p className="text-[14px] opacity-80">le {issued}</p>
          </div>
        </header>

        <section className="mt-7 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-[#E2EBF1] px-4 py-3.5">
            <p className="text-[14px] opacity-80">Pour</p>
            <p className="mt-0.5 text-[17px] font-semibold">{invoice.customerName || invoice.guestName || '—'}</p>
            {invoice.customerEmail ? <p className="text-[14px] break-all">{invoice.customerEmail}</p> : null}
          </div>
          <div className="rounded-xl bg-[#E2EBF1] px-4 py-3.5">
            <p className="text-[14px] opacity-80">Votre séjour</p>
            <p className="mt-0.5 text-[17px] font-semibold">{stay ?? 'Séjour à Lunja Village'}</p>
            <p className="text-[14px]">{nightsText ? `${nightsText} · ` : ''}<span className="whitespace-nowrap">Réservation {invoice.reservationReference ?? '—'}</span></p>
          </div>
        </section>

        <section className="mt-6">
          <dl className="divide-y divide-[#173D68]/15 text-[16px]">
            <Row label={`Hébergement${nightsText ? `, ${nightsText}` : ''}`} value={m(invoice.subtotalMinor - extrasTotal)} />
            {extras.map((x, i) => <Row key={i} label={x.label} value={m(x.amountMinor)} />)}
            {invoice.discountMinor > 0 ? <Row label="Remise" value={`− ${m(invoice.discountMinor)}`} /> : null}
            {invoice.vatMinor > 0 ? <Row label="TVA" value={m(invoice.vatMinor)} /> : null}
            {invoice.touristTaxMinor > 0 ? <Row label="Taxe de séjour" value={m(invoice.touristTaxMinor)} /> : null}
          </dl>

          <div className="mt-2 flex items-center justify-between gap-6 rounded-xl bg-[#173D68] px-4 py-4 text-white">
            <span className="text-[17px] font-semibold">Total</span>
            <span className="font-display text-[2rem] leading-none tabular-nums">{m(invoice.totalMinor)}</span>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-3 px-1 text-[16px]">
            {left === 0 ? (
              <span className="font-semibold">Payé en totalité. Merci !</span>
            ) : (
              <>
                <span>Déjà payé : <span className="tabular-nums">{m(invoice.paidMinor)}</span></span>
                <span className="font-semibold">Reste à payer : <span className="tabular-nums">{m(left)}</span></span>
              </>
            )}
          </div>
        </section>

        <footer className="mt-8 border-t border-[#173D68]/15 pt-4 text-[14px] leading-relaxed opacity-80">
          <p>Merci d'avoir séjourné à Lunja Village. À bientôt !</p>
          {invoice.legalFooter ? <p className="mt-2 whitespace-pre-line">{invoice.legalFooter}</p> : null}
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
    <div className="flex items-baseline justify-between gap-6 py-3">
      <dt>{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}
