import { useMemo, useState } from 'react';
import { ChevronDown, MousePointerClick, Search, X } from '../components/icons';
import { useAuth } from '../auth/AuthContext';
import type { Permission } from '@lunja/contracts';
import { useGuide } from './GuideContext';
import type { KbEntry } from './knowledge';

interface HelpItem {
  id: string;
  q: string;
  steps: string[];
  route: string;
  target: string;
  permission?: Permission;
}

/** Plain-French help: the common questions, each with short steps and a "Montrez-moi" that lights up the exact place. */
const HELP: HelpItem[] = [
  { id: 'new', q: 'Créer une réservation', route: '/reservations', target: 'new-booking', permission: 'reservations:write',
    steps: ['Cliquez sur le bouton noir « Nouvelle réservation », en haut à droite.', 'Choisissez les dates, le logement et le nombre de personnes.', 'Entrez le nom et le téléphone du client, puis confirmez.'] },
  { id: 'find', q: 'Retrouver un client ou une réservation', route: '/reservations', target: 'global-search', permission: 'search:use',
    steps: ['Cliquez sur la barre de recherche, en haut.', 'Tapez le nom, le téléphone ou le numéro de réservation.', 'Cliquez sur le résultat.'] },
  { id: 'arrive', q: 'Enregistrer l’arrivée d’un client', route: '/frontdesk', target: 'nav-frontdesk', permission: 'frontdesk:read',
    steps: ['Ouvrez « Arrivées et départs » dans le menu.', 'Trouvez le client dans la liste du jour.', 'Cliquez sur « Enregistrer l’arrivée ».'] },
  { id: 'pay', q: 'Encaisser un paiement', route: '/reservations', target: 'nav-reservations', permission: 'reservations:read',
    steps: ['Ouvrez « Réservations », puis la réservation du client.', 'Dans la carte violette à droite, cliquez sur « Encaisser ».', 'Choisissez espèces, carte ou virement, puis validez.'] },
  { id: 'cancel', q: 'Annuler une réservation', route: '/reservations', target: 'nav-reservations', permission: 'reservations:read',
    steps: ['Ouvrez « Réservations », puis la réservation.', 'Dans « Contact et actions », cliquez sur « Annuler la réservation ».', 'Confirmez : le logement est libéré tout de suite.'] },
  { id: 'booking', q: 'Voir les réservations Booking.com ou Expedia', route: '/canaux/booking', target: 'nav-canaux-booking', permission: 'reservations:read',
    steps: ['Dans le menu, partie « Canaux », cliquez sur Booking.com ou Expedia.', 'Elles arrivent toutes seules, par e-mail, grâce à n8n.'] },
  { id: 'cal', q: 'Voir le calendrier d’un canal', route: '/reservations/calendar', target: 'nav-reservations-calendar', permission: 'reservations:read',
    steps: ['Ouvrez « Calendrier » dans le menu.', 'En haut, choisissez l’onglet : Site web, Booking.com ou Expedia.'] },
  { id: 'free', q: 'Savoir combien de logements sont libres', route: '/allocation', target: 'nav-allocation', permission: 'allocations:read',
    steps: ['Ouvrez « Disponibilités » dans le menu.', 'Le grand chiffre violet indique les logements libres ce soir.', 'Les flèches en haut changent la nuit.'] },
  { id: 'team', q: 'Ajouter une personne de l’équipe', route: '/settings?tab=users', target: 'nav-settings', permission: 'users:manage',
    steps: ['Ouvrez « Réglages », onglet « Équipe ».', 'Cliquez sur « Nouvel utilisateur ».', 'Entrez son nom, son e-mail et son rôle.'] },
  { id: 'n8n', q: 'Connecter n8n', route: '/settings?tab=automation', target: 'nav-settings', permission: 'channels:read',
    steps: ['Ouvrez « Réglages », onglet « n8n ».', 'Collez l’adresse de votre n8n et cliquez sur « Connecter ».', 'Copiez la clé affichée dans n8n.'] },
  { id: 'pwd', q: 'Changer mon mot de passe', route: '/settings?tab=security', target: 'nav-settings',
    steps: ['Ouvrez « Réglages », onglet « Mon compte ».', 'Entrez l’ancien puis le nouveau mot de passe.'] },
];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function AssistantChat() {
  const g = useGuide();
  const { can } = useAuth();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const items = useMemo(() => {
    const q = norm(query.trim());
    return HELP.filter((h) => (!h.permission || can(h.permission)) && (!q || norm(h.q + ' ' + h.steps.join(' ')).includes(q)));
  }, [query, can]);

  const show = (h: HelpItem) => {
    const text = h.steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
    const all = { en: '', fr: '', ar: '', es: '' };
    const entry: KbEntry = {
      id: h.id, route: h.route, target: h.target, keywords: [],
      title: { ...all, en: h.q, fr: h.q, ar: h.q, es: h.q },
      answer: { ...all, en: text, fr: text, ar: text, es: text },
    };
    g.showMe(entry);
  };

  return (
    <div
      data-guide="chat"
      role="dialog"
      aria-modal="false"
      aria-label="Aide"
      className="fixed top-24 right-4 z-[85] flex max-h-[calc(100vh-7rem)] w-[min(440px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[28px] bg-white shadow-2xl sm:right-8"
    >
      <header className="flex items-start justify-between gap-3 bg-[#E2F0CC] px-6 pt-6 pb-5">
        <div>
          <h2 className="font-display text-[40px] leading-none text-ink-900 uppercase">Aide</h2>
          <p className="mt-1.5 text-[16px] text-ink-700">Choisissez ce que vous voulez faire.</p>
        </div>
        <button type="button" onClick={() => g.setChatOpen(false)} aria-label="Fermer l’aide" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-ink-900 hover:bg-ink-100">
          <X size={20} aria-hidden />
        </button>
      </header>

      <div className="px-5 pt-4">
        <label className="relative block">
          <Search size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Par exemple : annuler, paiement…"
            aria-label="Chercher dans l’aide"
            className="h-12 w-full rounded-full bg-canvas pr-4 pl-11 text-[16px] text-ink-900 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-[#C9BBF7]"
          />
        </label>
      </div>

      <ul className="scroll-thin flex-1 space-y-2 overflow-y-auto px-5 pt-3 pb-5">
        {items.map((h) => {
          const isOpen = open === h.id;
          return (
            <li key={h.id} className={isOpen ? 'rounded-[20px] bg-[#F3EFFE]' : 'rounded-[20px] bg-canvas'}>
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : h.id)}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
              >
                <span className="flex-1 text-[16px] text-ink-900">{h.q}</span>
                <ChevronDown size={18} className={isOpen ? 'rotate-180 text-ink-700 transition-transform' : 'text-ink-500 transition-transform'} aria-hidden />
              </button>
              {isOpen ? (
                <div className="px-4 pb-4">
                  <ol className="space-y-2">
                    {h.steps.map((s, i) => (
                      <li key={i} className="flex gap-3 text-[15px] leading-relaxed text-ink-800">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white text-[14px] text-ink-900">{i + 1}</span>
                        <span className="pt-0.5">{s}</span>
                      </li>
                    ))}
                  </ol>
                  <button
                    type="button"
                    onClick={() => show(h)}
                    className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-ink-900 text-[15px] font-medium text-white hover:bg-ink-800"
                  >
                    <MousePointerClick size={18} aria-hidden /> Montrez-moi où
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
        {items.length === 0 ? (
          <li className="rounded-[20px] bg-canvas px-4 py-5 text-[16px] text-ink-600">
            Rien trouvé. Essayez un autre mot, ou lancez la « Visite » en haut.
          </li>
        ) : null}
      </ul>
    </div>
  );
}
