import { useState, type FormEvent } from 'react';
import { Copy, Plug, Send, Trash2 } from 'lucide-react';
import type { WebhookEndpoint, WebhookEndpointCreated } from '@lunja/contracts';
import { api, errorMessage } from '../lib/api';
import { relativeTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../auth/AuthContext';
import { useToast } from './overlays';
import { Badge, Button, ErrorState, Field, Input, SectionCard, Toggle } from './ui';

/**
 * n8n, set up from the screen: paste the address of the n8n workflow once,
 * the system sends every booking event to it. No code change per automation.
 */
export function AutomationTab() {
  const toast = useToast();
  const { can } = useAuth();
  const canWrite = can('channels:write');
  const list = useAsync(() => api<WebhookEndpoint[]>('/webhooks/endpoints'), []);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^https?:\/\/\S+$/.test(url.trim())) return toast.error('Adresse invalide', 'Collez l’adresse complète, qui commence par https://');
    setBusy(true);
    try {
      const created = await api<WebhookEndpointCreated>('/webhooks/endpoints', {
        method: 'POST',
        body: { name: 'n8n', url: url.trim(), events: ['*'], active: true },
      });
      setSecret(created.secret);
      setUrl('');
      toast.success('n8n connecté', 'Les réservations lui seront envoyées.');
      list.reload();
    } catch (err) {
      toast.error('Impossible de connecter', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      list.reload();
    } catch (err) {
      toast.error('Échec', errorMessage(err));
    }
  };

  const inbox = `${window.location.origin.replace(':5174', ':4000')}/api/v1/automation/inbox/ota`;
  const endpoints = list.data ?? [];

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2 [&>*]:min-w-0">
      {/* 1. system → n8n */}
      <SectionCard
        title="Envoyer les réservations à n8n"
        subtitle="Collez l’adresse de votre workflow n8n. Chaque nouvelle réservation, modification ou annulation lui est envoyée."
      >
        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : (
          <div className="space-y-3">
            {endpoints.map((ep) => {
              const state = !ep.active ? 'off' : ep.lastFailureAt && (!ep.lastSuccessAt || ep.lastFailureAt > ep.lastSuccessAt) ? 'error' : 'ok';
              return (
                <div key={ep.id} className="rounded-[20px] bg-canvas p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block text-[17px] text-ink-900">{ep.name}</span>
                      <span className="block truncate text-[15px] text-ink-600">{ep.url}</span>
                    </span>
                    <Badge tone={state === 'ok' ? 'success' : state === 'error' ? 'danger' : 'neutral'}>
                      {state === 'ok' ? 'Connecté' : state === 'error' ? 'Erreur' : 'En pause'}
                    </Badge>
                  </div>
                  <p className="mt-2 text-[15px] text-ink-600">
                    {ep.lastSuccessAt ? `Dernier envoi réussi ${relativeTime(ep.lastSuccessAt)}.` : 'Aucun envoi pour le moment.'}
                    {state === 'error' && ep.lastError ? ` Dernière erreur : ${ep.lastError}` : ''}
                  </p>
                  {canWrite ? (
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <Toggle
                        checked={ep.active}
                        label={ep.active ? 'Mettre en pause' : 'Réactiver'}
                        onChange={(v) => void act(() => api(`/webhooks/endpoints/${ep.id}`, { method: 'PATCH', body: { active: v } }), v ? 'Réactivé' : 'En pause')}
                      />
                      <span className="text-[15px] text-ink-700">{ep.active ? 'Actif' : 'En pause'}</span>
                      <span className="flex-1" />
                      <Button size="sm" icon={Send} onClick={() => void act(() => api(`/webhooks/endpoints/${ep.id}/test`, { method: 'POST' }), 'Test envoyé à n8n')}>
                        Tester
                      </Button>
                      <Button
                        size="sm"
                        icon={Trash2}
                        onClick={() => {
                          if (window.confirm('Déconnecter ce workflow n8n ?')) void act(() => api(`/webhooks/endpoints/${ep.id}`, { method: 'DELETE' }), 'Déconnecté');
                        }}
                      >
                        Retirer
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {secret ? (
              <div className="rounded-[20px] bg-[#FCF1D2] p-5">
                <p className="text-[16px] text-ink-900">Clé secrète, à coller dans n8n. Elle ne s’affichera qu’une fois.</p>
                <div className="mt-3 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-xl bg-white px-4 py-3 text-[15px]">{secret}</code>
                  <Button size="sm" icon={Copy} onClick={() => void navigator.clipboard.writeText(secret).then(() => toast.success('Copiée'))}>
                    Copier
                  </Button>
                </div>
              </div>
            ) : null}

            {canWrite ? (
              <form onSubmit={connect} className="space-y-3 pt-2">
                <Field label={endpoints.length ? 'Ajouter un autre workflow' : 'Adresse du workflow n8n'} htmlFor="n8n-url">
                  <Input id="n8n-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://n8n.votre-serveur.com/webhook/lunja" inputMode="url" />
                </Field>
                <Button type="submit" variant="primary" icon={Plug} loading={busy}>
                  Connecter
                </Button>
              </form>
            ) : null}
          </div>
        )}
      </SectionCard>

      {/* 2. n8n → system */}
      <SectionCard
        title="Réservations Booking.com et Expedia"
        subtitle="Elles arrivent toutes seules dans leur panneau. Rien à faire ici."
      >
        <div className="space-y-5">
          <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              { n: 1, t: 'Un client réserve', d: 'sur Booking.com ou Expedia', bg: '#E2F0CC' },
              { n: 2, t: 'La plateforme envoie un e-mail', d: 'à la boîte de l’hôtel', bg: '#FCF1D2' },
              { n: 3, t: 'La réservation apparaît', d: 'dans le bon panneau, sans doublon', bg: '#C9BBF7' },
            ].map((s) => (
              <li key={s.n} className="rounded-[20px] p-4" style={{ background: s.bg }}>
                <span className="grid h-9 w-9 place-items-center rounded-full bg-white text-[16px] text-ink-900">{s.n}</span>
                <span className="mt-3 block text-[17px] text-ink-900">{s.t}</span>
                <span className="block text-[15px] text-ink-700">{s.d}</span>
              </li>
            ))}
          </ol>
          <details className="rounded-[20px] bg-canvas px-5 py-4">
            <summary className="cursor-pointer text-[15px] text-ink-700">Détails pour la personne qui gère n8n</summary>
            <div className="mt-3 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-white px-4 py-3 text-[14px]">{inbox}</code>
              <Button size="sm" icon={Copy} onClick={() => void navigator.clipboard.writeText(inbox).then(() => toast.success('Adresse copiée'))}>
                Copier
              </Button>
            </div>
            <p className="mt-2 text-[14px] text-ink-600">Adresse de réception des e-mails, avec la clé d’automatisation du serveur.</p>
          </details>
        </div>
      </SectionCard>
    </div>
  );
}
