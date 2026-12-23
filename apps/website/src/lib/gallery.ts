import type { Dictionary } from '../i18n';

export type GalleryId = keyof Dictionary['gallery']['captions'];

export interface GalleryItem {
  id: GalleryId;
  src: string;
}

/** Every illustration shipped with the site, in editorial order. */
export const GALLERY: GalleryItem[] = [
  { id: 'hero', src: '/images/hero.svg' },
  { id: 'bungalow-garden', src: '/images/bungalow-garden.svg' },
  { id: 'resort-pool', src: '/images/resort-pool.svg' },
  { id: 'surf', src: '/images/surf.svg' },
  { id: 'dining', src: '/images/dining.svg' },
  { id: 'yoga', src: '/images/yoga.svg' },
  { id: 'apartment-sea', src: '/images/apartment-sea.svg' },
  { id: 'aquapark', src: '/images/aquapark.svg' },
  { id: 'bungalow-interior', src: '/images/bungalow-interior.svg' },
  { id: 'wedding', src: '/images/wedding.svg' },
  { id: 'bungalow-sea', src: '/images/bungalow-sea.svg' },
  { id: 'apartment-garden', src: '/images/apartment-garden.svg' },
  { id: 'nomad', src: '/images/nomad.svg' },
  { id: 'events', src: '/images/events.svg' },
  { id: 'bungalow-pool', src: '/images/bungalow-pool.svg' },
  { id: 'apartment-interior', src: '/images/apartment-interior.svg' },
];

/** A curated strip of ten images for the home page. */
export const HOME_GALLERY: GalleryItem[] = [
  'bungalow-garden',
  'resort-pool',
  'surf',
  'dining',
  'yoga',
  'apartment-sea',
  'aquapark',
  'bungalow-interior',
  'wedding',
  'bungalow-sea',
]
  .map((id) => GALLERY.find((item) => item.id === id))
  .filter((item): item is GalleryItem => Boolean(item));
