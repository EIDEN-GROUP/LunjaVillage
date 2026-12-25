import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';
import { Button, Card } from '../components/ui';

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center px-4 py-20 text-center">
      <Card className="w-full px-8 py-10">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-50 text-primary-700">
          <Compass size={26} aria-hidden />
        </div>
        <p className="mt-5 text-[13px] font-bold tracking-[0.18em] text-ink-400 uppercase">Error 404</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink-900">Cette page n'existe pas</h1>
        <p className="mx-auto mt-2 max-w-sm text-[15px] text-ink-500">
          Le lien est peut-être ancien. Revenez à l'accueil.
        </p>
        <div className="mt-6 flex justify-center">
          <Link to="/">
            <Button variant="primary" icon={Home}>
              Retour à l'accueil
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
