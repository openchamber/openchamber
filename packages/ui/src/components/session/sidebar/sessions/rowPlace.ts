import type { IconName } from '@/components/icon/icons';
import type { RowPlace } from '../types';

export type RowPlaceMark = { place: RowPlace; label: string };

export const rowPlaceIcon = (place: RowPlace): IconName => (place === 'space' ? 'instance' : 'computer');

export const rowPlaceMark = (place: RowPlace | null | undefined, labels: Record<RowPlace, string>): RowPlaceMark | null => (
  place ? { place, label: labels[place] } : null
);
