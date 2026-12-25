import { useEffect } from 'react';
import { Ban, CircleCheck, Printer } from 'lucide-react';
import type { InvoiceSummary } from '@lunja/contracts';
import { formatDate, formatDateTime, formatMoney } from '../lib/format';
import { Modal } from './overlays';
import { Badge, Button, InfoNote } from './ui';

export function InvoiceStatusBadge({ status }: { status: InvoiceSummary['status'] }) {
  return status === 'issued' ? (
    <Badge tone="success" icon={CircleCheck}>Émise</Badge>
  ) : (
    <Badge tone="danger" icon={Ban}>Annulée</Badge>
  );
}


export function InvoiceModal({
  invoice,
  open,
  onClose,
  propertyName,
  timezone,
  onCancel,
}: {
  invoice: InvoiceSummary | null;
  open: boolean;
  onClose: () => void;
  propertyName: string;
  timezone: string;
  onCancel?: (invoice: InvoiceSummary) => void;
}) {
  useEffect(() => {
    if (!open) return;
    document.body.classList.add('printing-invoice');
    return () => document.body.classList.remove('printing-invoice');
  }, [open]);

  if (!invoice) return null;
  const cur = invoice.currency;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Invoice ${invoice.invoiceNumber}`}
      description={invoice.status === 'cancelled' ? 'Cette facture est annulée et conservée.' : undefined}
      footer={
        <>
          {onCancel && invoice.status === 'issued' ? (
            <Button variant="dangerSoft" icon={Ban} onClick={() => onCancel(invoice)} className="mr-auto">Annuler la facture</Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button variant="primary" icon={Printer} onClick={() => window.print()}>Imprimer</Button>
        </>
      }
    >
      <div className="print-area rounded-xl border border-ink-200 bg-white p-6 text-ink-900">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink-200 pb-4">
          <div>
            <div className="text-[13px] font-bold tracking-[0.16em] text-primary-700 uppercase">Facture</div>
            <h3 className="mt-1 text-xl font-extrabold tracking-tight">{propertyName}</h3>
            <p className="mt-1 text-xs text-ink-500">Lunja Village · Imi Ouaddar, Maroc</p>
          </div>
          <div className="text-right text-xs">
            <div className="font-mono text-sm font-extrabold text-ink-900">{invoice.invoiceNumber}</div>
            <div className="mt-1 text-ink-500">Issued {formatDate(invoice.issuedAt.slice(0, 10), { year: true })}</div>
            <div className="text-ink-500">{formatDateTime(invoice.issuedAt, timezone)}</div>
            <div className="mt-1.5"><InvoiceStatusBadge status={invoice.status} /></div>
          </div>
        </div>

        <div className="grid gap-4 py-4 sm:grid-cols-2">
          <div>
            <div className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Facturé à</div>
            <div className="mt-1 text-sm font-bold">{invoice.customerName || invoice.guestName || '—'}</div>
            {invoice.customerAddress ? <div className="text-xs whitespace-pre-line text-ink-600">{invoice.customerAddress}</div> : null}
            {invoice.customerEmail ? <div className="text-xs text-ink-600">{invoice.customerEmail}</div> : null}
            {invoice.customerCountry ? <div className="text-xs text-ink-600">{invoice.customerCountry}</div> : null}
          </div>
          <div className="sm:text-right">
            <div className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Réservation</div>
            <div className="mt-1 font-mono text-sm font-bold">{invoice.reservationReference ?? '—'}</div>
            {invoice.issuedByName ? <div className="text-xs text-ink-500">Issued by {invoice.issuedByName}</div> : null}
          </div>
        </div>

        <table className="w-full border-collapse text-[15px]">
          <thead>
            <tr className="border-y border-ink-200 bg-canvas/60">
              <th className="px-2 py-2 text-left text-[13px] font-bold tracking-wide text-ink-500 uppercase">Désignation</th>
              <th className="px-2 py-2 text-right text-[13px] font-bold tracking-wide text-ink-500 uppercase">Qté</th>
              <th className="px-2 py-2 text-right text-[13px] font-bold tracking-wide text-ink-500 uppercase">Prix unitaire</th>
              <th className="px-2 py-2 text-right text-[13px] font-bold tracking-wide text-ink-500 uppercase">Montant</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((l, i) => (
              <tr key={i} className="border-b border-ink-100">
                <td className="px-2 py-2">{l.description}</td>
                <td className="px-2 py-2 text-right tabular-nums">{l.quantity}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatMoney(l.unitPriceMinor, cur, { decimals: 'always' })}</td>
                <td className="px-2 py-2 text-right font-semibold tabular-nums">{formatMoney(l.amountMinor, cur, { decimals: 'always' })}</td>
              </tr>
            ))}
            {invoice.lines.length === 0 ? (
              <tr><td colSpan={4} className="px-2 py-4 text-center text-xs text-ink-500">Aucune ligne sur cette facture.</td></tr>
            ) : null}
          </tbody>
        </table>

        <div className="mt-4 flex justify-end">
          <dl className="w-full max-w-xs space-y-1.5 text-[15px]">
            <div className="flex justify-between gap-6"><dt className="text-ink-500">Sous-total</dt><dd className="tabular-nums">{formatMoney(invoice.subtotalMinor, cur, { decimals: 'always' })}</dd></div>
            {invoice.discountMinor > 0 ? <div className="flex justify-between gap-6"><dt className="text-ink-500">Remise</dt><dd className="tabular-nums">− {formatMoney(invoice.discountMinor, cur, { decimals: 'always' })}</dd></div> : null}
            <div className="flex justify-between gap-6"><dt className="text-ink-500">VAT</dt><dd className="tabular-nums">{formatMoney(invoice.vatMinor, cur, { decimals: 'always' })}</dd></div>
            <div className="flex justify-between gap-6"><dt className="text-ink-500">Taxe de séjour</dt><dd className="tabular-nums">{formatMoney(invoice.touristTaxMinor, cur, { decimals: 'always' })}</dd></div>
            <div className="flex justify-between gap-6 border-t border-ink-200 pt-1.5 text-[15px] font-extrabold"><dt>Total</dt><dd className="tabular-nums">{formatMoney(invoice.totalMinor, cur, { decimals: 'always' })}</dd></div>
            <div className="flex justify-between gap-6"><dt className="text-ink-500">Payé</dt><dd className="tabular-nums">{formatMoney(invoice.paidMinor, cur, { decimals: 'always' })}</dd></div>
            <div className="flex justify-between gap-6 font-bold"><dt>Reste à payer</dt><dd className="tabular-nums">{formatMoney(Math.max(0, invoice.totalMinor - invoice.paidMinor), cur, { decimals: 'always' })}</dd></div>
          </dl>
        </div>

        {invoice.legalFooter ? <p className="mt-6 border-t border-ink-200 pt-3 text-[13px] leading-relaxed whitespace-pre-line text-ink-500">{invoice.legalFooter}</p> : null}
      </div>
      {invoice.status === 'cancelled' ? (
        <InfoNote tone="danger" className="no-print mt-3">Les factures annulées sont conservées et ne doivent pas être remises au client.</InfoNote>
      ) : null}
    </Modal>
  );
}
