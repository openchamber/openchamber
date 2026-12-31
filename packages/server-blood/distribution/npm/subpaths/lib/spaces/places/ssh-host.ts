import { z } from 'zod';

const destination = /^(?:[a-z0-9][a-z0-9._-]{0,63}@)?[a-z0-9][a-z0-9._-]{0,252}(?::[1-9]\d{0,4})?$/i;
export const sshHostSchema = z.string().trim().max(320).refine(
  host => !host || destination.test(host), 'an SSH destination, [user@]host[:port]',
);
export function dockerHostOf(setting?: string | null) {
  const host = sshHostSchema.safeParse(setting ?? '').data;
  return host ? `ssh://${host}` : null;
}
