import { formatMoney, relativeTime } from '../lib/format';
import { ROLE_LABELS } from '../lib/labels-fr';
import { CHANNELS, KEY_ACTIONS, deviceName, standalone, verb, weekTitle, type SupEvent, type SupOverview } from '../lib/supervision';
import logoNavy from '../assets/wordmark-navy.svg';

/* The weekly report for Eiden Group: two A4 pages drawn in HTML, then photographed into a PDF.
   Navy ink on white, the system's tile colours for the channels, League Gothic for the big numbers. */

const W = 794; // A4 at 96 dpi
const H = 1123;
const INK = '#173D68';

function Page({ n, of, children }: { n: number; of: number; children: React.ReactNode }) {
  return (
    <div data-report-page style={{ width: W, height: H, background: '#fff', color: INK, fontFamily: 'Inter, system-ui, sans-serif', position: 'relative', overflow: 'hidden' }}>
      <div style={{ padding: '52px 56px 0' }}>{children}</div>
      <div style={{ position: 'absolute', left: 56, right: 56, bottom: 34, display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#5B6B82', borderTop: '1px solid #D9DEE7', paddingTop: 10 }}>
        <span>Lunja Village · rapport préparé pour Eiden Group</span>
        <span>
          Page {n} sur {of}
        </span>
      </div>
    </div>
  );
}

const h2: React.CSSProperties = { fontSize: 20, fontWeight: 700, margin: '0 0 10px' };
const td: React.CSSProperties = { padding: '7px 0', borderBottom: '1px solid #E6E9EF', fontSize: 14, verticalAlign: 'top' };

export function WeeklyReport({ ov, events, from, to, tz, propertyName }: { ov: SupOverview; events: SupEvent[]; from: string; to: string; tz: string; propertyName: string }) {
  const money = (m: number) => formatMoney(m, ov.currency, { decimals: 'auto' });
  const rows = CHANNELS.map((c) => ({ ...c, ...(ov.channels.find((x) => x.code === c.code) ?? { bookings: 0, cancelled: 0, nights: 0, revenueMinor: 0 }) }));
  const total = rows.reduce((a, r) => a + r.bookings, 0);
  const revenue = rows.reduce((a, r) => a + r.revenueMinor, 0);
  const t = ov.totals;
  const key = events.filter((e) => KEY_ACTIONS.has(e.action));
  const shown = key.slice(0, 24);
  const when = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: tz, weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const made = new Intl.DateTimeFormat('fr-FR', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
  const role = (r: string | null) => (r ? (ROLE_LABELS as Record<string, string>)[r] ?? r : '');

  return (
    <div>
      <Page n={1} of={2}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderBottom: `3px double ${INK}`, paddingBottom: 16 }}>
          <img src={logoNavy} alt="" style={{ height: 44 }} />
          <div style={{ textAlign: 'right', fontSize: 14, color: '#5B6B82' }}>
            <div>{propertyName}</div>
            <div>Préparé le {made}</div>
          </div>
        </div>
        <div style={{ fontFamily: "'League Gothic', 'Arial Narrow', sans-serif", fontSize: 64, lineHeight: 1, marginTop: 26, textTransform: 'uppercase' }}>Rapport de la semaine</div>
        <div style={{ fontSize: 18, marginTop: 6 }}>Semaine {weekTitle(from, to)}</div>

        {/* Sales */}
        <div style={{ marginTop: 30, display: 'flex', alignItems: 'baseline', gap: 12 }}>
          <span style={{ fontFamily: "'League Gothic', 'Arial Narrow', sans-serif", fontSize: 72, lineHeight: 0.9 }}>{total}</span>
          <span style={{ fontSize: 17 }}>
            réservation{total > 1 ? 's' : ''} prise{total > 1 ? 's' : ''} cette semaine, pour {money(revenue)}
          </span>
        </div>
        <div style={{ display: 'flex', height: 12, borderRadius: 999, overflow: 'hidden', background: '#EEF0F4', marginTop: 14 }}>
          {total > 0 ? rows.filter((r) => r.bookings).map((r) => <span key={r.code} style={{ width: `${(r.bookings / total) * 100}%`, background: r.bg }} />) : null}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginTop: 16 }}>
          {rows.map((r) => (
            <div key={r.code} style={{ background: r.bg, color: r.ink, borderRadius: 18, padding: '16px 18px', printColorAdjust: 'exact' } as React.CSSProperties}>
              <div style={{ fontSize: 16, fontWeight: 700 }}>{r.label}</div>
              <div style={{ fontFamily: "'League Gothic', 'Arial Narrow', sans-serif", fontSize: 56, lineHeight: 1, marginTop: 6 }}>{r.bookings}</div>
              <div style={{ fontSize: 14, marginTop: 4, lineHeight: 1.5 }}>
                {r.nights} nuits · {money(r.revenueMinor)}
                <br />
                {r.cancelled} annulée{r.cancelled > 1 ? 's' : ''} · {total ? Math.round((r.bookings / total) * 100) : 0} % des réservations
              </div>
            </div>
          ))}
        </div>

        {/* Operations */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', marginTop: 26, borderTop: '1px solid #D9DEE7', borderBottom: '1px solid #D9DEE7' }}>
          {[
            ['Arrivées', t.checkIns],
            ['Départs', t.checkOuts],
            ['Factures', t.invoices],
            ['Paiements', t.payments],
            ['Annulations', t.cancellations],
          ].map(([k, v], i) => (
            <div key={k as string} style={{ padding: '12px 0', borderLeft: i ? '1px solid #D9DEE7' : 'none', textAlign: 'center' }}>
              <div style={{ fontFamily: "'League Gothic', 'Arial Narrow', sans-serif", fontSize: 38, lineHeight: 1 }}>{v}</div>
              <div style={{ fontSize: 14, color: '#5B6B82' }}>{k}</div>
            </div>
          ))}
        </div>

        {/* Origins */}
        <div style={{ marginTop: 28 }}>
          <h2 style={h2}>D’où viennent les clients du site</h2>
          {ov.origins.length === 0 ? (
            <p style={{ fontSize: 15, color: '#5B6B82' }}>Aucune réservation sur le site cette semaine.</p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#5B6B82' }}>
                  <th style={{ ...td, fontWeight: 500 }}>Source</th>
                  <th style={{ ...td, fontWeight: 500 }}>Support</th>
                  <th style={{ ...td, fontWeight: 500 }}>Campagne</th>
                  <th style={{ ...td, fontWeight: 500, textAlign: 'right' }}>Réservations</th>
                  <th style={{ ...td, fontWeight: 500, textAlign: 'right' }}>Montant</th>
                </tr>
              </thead>
              <tbody>
                {ov.origins.slice(0, 8).map((o, i) => (
                  <tr key={i}>
                    <td style={{ ...td, fontWeight: 600 }}>{o.source === 'direct' ? 'Venu directement' : o.source}</td>
                    <td style={td}>{o.medium === 'none' ? '' : o.medium}</td>
                    <td style={td}>{o.campaign ?? ''}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{o.bookings}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{money(o.revenueMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Page>

      <Page n={2} of={2}>
        <h2 style={h2}>L’équipe</h2>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', color: '#5B6B82' }}>
              <th style={{ ...td, fontWeight: 500 }}>Personne</th>
              <th style={{ ...td, fontWeight: 500, textAlign: 'right' }}>Actions</th>
              <th style={{ ...td, fontWeight: 500, textAlign: 'right' }}>Connexions</th>
              <th style={{ ...td, fontWeight: 500, textAlign: 'right' }}>Mots de passe faux</th>
              <th style={{ ...td, fontWeight: 500, textAlign: 'right' }}>Dernière connexion</th>
            </tr>
          </thead>
          <tbody>
            {ov.people.map((p) => (
              <tr key={p.id}>
                <td style={td}>
                  <b>{p.name}</b> <span style={{ color: '#5B6B82' }}>· {role(p.role)}</span>
                </td>
                <td style={{ ...td, textAlign: 'right' }}>{p.actions}</td>
                <td style={{ ...td, textAlign: 'right' }}>{p.logins}</td>
                <td style={{ ...td, textAlign: 'right', color: p.failedLogins >= 3 ? '#B42318' : INK }}>{p.failedLogins}</td>
                <td style={{ ...td, textAlign: 'right' }}>{p.lastLoginAt ? relativeTime(p.lastLoginAt) : 'aucune'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 style={{ ...h2, marginTop: 26 }}>Sécurité</h2>
        {ov.alerts.length === 0 ? (
          <p style={{ fontSize: 15 }}>Rien d’anormal : {t.logins} connexion{t.logins > 1 ? 's' : ''}, {t.failedLogins} mot{t.failedLogins > 1 ? 's' : ''} de passe faux.</p>
        ) : (
          <div>
            <p style={{ fontSize: 15, margin: '0 0 6px' }}>
              {t.logins} connexion{t.logins > 1 ? 's' : ''}, {t.failedLogins} mot{t.failedLogins > 1 ? 's' : ''} de passe faux, {t.locked} compte{t.locked > 1 ? 's' : ''} bloqué{t.locked > 1 ? 's' : ''}.
            </p>
            {ov.alerts.slice(0, 6).map((a, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, fontSize: 14, padding: '6px 0', borderBottom: '1px solid #E6E9EF' }}>
                <span style={{ width: 10, height: 10, borderRadius: 999, marginTop: 5, flexShrink: 0, background: a.level === 'danger' ? '#B42318' : a.level === 'warn' ? '#E8B800' : '#9AA6B8' }} />
                <span style={{ fontWeight: 600 }}>{a.text}</span>
                <span style={{ color: '#5B6B82' }}>{[a.email, a.ip ? `IP ${a.ip}` : null, when(a.at)].filter(Boolean).join(' · ')}</span>
              </div>
            ))}
          </div>
        )}

        <h2 style={{ ...h2, marginTop: 26 }}>Ce qui s’est passé</h2>
        {shown.length === 0 ? (
          <p style={{ fontSize: 15, color: '#5B6B82' }}>Aucun événement important cette semaine.</p>
        ) : (
          <div>
            {shown.map((e) => (
              <div key={e.id} style={{ display: 'flex', gap: 12, fontSize: 14, padding: '5px 0', borderBottom: '1px solid #F0F2F6' }}>
                <span style={{ width: 96, flexShrink: 0, color: '#5B6B82' }}>{when(e.at)}</span>
                <span>
                  {standalone(e) ? null : <b>{e.actorType === 'guest' ? 'Un client' : e.actor?.name ?? 'Système'} </b>}
                  {verb(e)}
                  {e.reservation ? ` ${e.reservation.guestName} (${e.reservation.reference})` : ''}
                  {e.action.startsWith('auth.') && e.userAgent ? ` · ${deviceName(e.userAgent)}` : ''}
                </span>
              </div>
            ))}
            {key.length > shown.length ? (
              <p style={{ fontSize: 14, color: '#5B6B82', marginTop: 8 }}>Et {key.length - shown.length} autres événements, à voir dans le journal.</p>
            ) : null}
          </div>
        )}
      </Page>
    </div>
  );
}

/** Photograph each A4 page of the report and save them as one PDF. */
export async function buildReportPdf(root: HTMLElement, fileName: string): Promise<void> {
  const [{ toPng }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
  await document.fonts.ready;
  const imgs = root.querySelectorAll('img');
  await Promise.all([...imgs].map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = r; i.onerror = r; }))));
  const pages = [...root.querySelectorAll<HTMLElement>('[data-report-page]')];
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  for (let i = 0; i < pages.length; i++) {
    const png = await toPng(pages[i]!, { pixelRatio: 2, backgroundColor: '#ffffff', width: W, height: H, cacheBust: true });
    if (i > 0) pdf.addPage();
    pdf.addImage(png, 'PNG', 0, 0, 210, 297);
  }
  pdf.setProperties({ title: fileName.replace(/\.pdf$/, ''), author: 'Eiden Group' });
  pdf.save(fileName);
}
