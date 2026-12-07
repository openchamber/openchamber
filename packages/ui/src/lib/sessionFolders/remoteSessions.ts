import { z } from 'zod';

const machineSessionsSchema = z.object({
  machine: z.object({ name: z.string(), serverId: z.string().nullable() }),
  sessions: z.record(z.string(), z.object({
    title: z.string(),
    pin: z.object({ at: z.number(), list: z.string().nullable() }).nullable(),
  })),
});

export type RemoteSessionRef = {
  id: string;
  title: string;
  machineName: string;
  serverId: string | null;
  pin: { at: number; list: string | null } | null;
};

export type RemoteSessionsByScope = ReadonlyMap<string, ReadonlyMap<string, RemoteSessionRef>>;

export const NO_REMOTE_SESSIONS: RemoteSessionsByScope = new Map();
const NO_REFS: readonly RemoteSessionRef[] = Object.freeze([]);

export const remoteMembersOf = (
  memberIds: readonly string[],
  refs: ReadonlyMap<string, RemoteSessionRef> | undefined,
  local: { has: (id: string) => boolean },
): readonly RemoteSessionRef[] => (refs ? memberIds.flatMap((id) => (local.has(id) ? [] : refs.get(id) ?? [])) : NO_REFS);

export const remotePinnedOf = (byScope: RemoteSessionsByScope | undefined, isKnown: (ref: RemoteSessionRef) => boolean): readonly RemoteSessionRef[] => {
  if (!byScope || byScope.size === 0) return NO_REFS;
  const pinned = new Map<string, RemoteSessionRef>();
  for (const refs of byScope.values()) {
    for (const ref of refs.values()) {
      if (ref.pin && ref.pin.list === null && !pinned.has(ref.id) && !isKnown(ref)) pinned.set(ref.id, ref);
    }
  }
  return [...pinned.values()].sort((left, right) => (right.pin?.at ?? 0) - (left.pin?.at ?? 0));
};

export const remoteSessionsOf = (value: unknown): RemoteSessionsByScope => {
  const scopes = z.record(z.string(), z.unknown()).safeParse(value);
  if (!scopes.success) return NO_REMOTE_SESSIONS;
  const byScope = new Map<string, ReadonlyMap<string, RemoteSessionRef>>();
  for (const [scopeKey, scope] of Object.entries(scopes.data)) {
    const byDevice = z.record(z.string(), z.unknown()).safeParse(scope);
    if (!byDevice.success) continue;
    const refs = new Map<string, RemoteSessionRef>();
    for (const [device, entry] of Object.entries(byDevice.data).sort(([left], [right]) => left.localeCompare(right))) {
      const parsed = machineSessionsSchema.safeParse(entry);
      if (!parsed.success) continue;
      const { machine, sessions } = parsed.data;
      for (const [id, { title, pin }] of Object.entries(sessions)) {
        if (!refs.has(id)) refs.set(id, { id, title, machineName: machine.name || device, serverId: machine.serverId, pin });
      }
    }
    if (refs.size > 0) byScope.set(scopeKey, refs);
  }
  return byScope.size > 0 ? byScope : NO_REMOTE_SESSIONS;
};
