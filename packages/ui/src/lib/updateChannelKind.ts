export type UpdateChannel = 'stable' | 'canary';

export const isUpdateChannel = (value: string | null | undefined): value is UpdateChannel => (
  value === 'stable' || value === 'canary'
);
