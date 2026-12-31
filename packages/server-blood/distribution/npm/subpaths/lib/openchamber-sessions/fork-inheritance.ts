import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { isClientError } from '../../client-error.js';
import { binding } from '../../native.js';
import { REPORT_TOOL } from '../../operator-child.js';
import { OPERATOR_CHILD_KIND } from '../session-lineage.js';
import { withoutOperatorChildRules } from './create-session.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/fork-inheritance.js';
import type { MetadataDecider } from './session-metadata-store.js';

type Message = Awaited<ReturnType<typeof API.listForkMessages>>[number];
type Links = typeof API.sourceOwnedLinksPatch;
type Options = Parameters<typeof API.applyForkInheritance>[0];
type Permissions = NonNullable<Options['fork']['permissions']>;
type Mapping = Map<string, string | null>;
const pin = z.looseObject({
  id: z.string(), createdAt: z.number(), sessionID: z.string().optional(), role: z.enum(['user', 'assistant']),
});
const namespace = z.object({ openchamber: z.looseObject({}) });
const pinList = z.array(z.unknown());
const goal = z.object({ objectiveFile: z.literal(true), id: z.string().min(1) });
const getPins = (value: Parameters<Links>[0] | Parameters<MetadataDecider>[0]) =>
  pinList.safeParse(namespace.safeParse(value).data?.openchamber.context_obligatory_messages).data ?? [];
const parsePins = z.array(z.unknown().transform(value => pin.safeParse(value).data));
type Pins = z.output<typeof parsePins>;
const links = binding<(metadata: Parameters<Links>[0], kind: string, inline: string | null) => ReturnType<Links>>('core.forkLinks');
const parentPatch = binding<(parent: Parameters<typeof API.inheritedFromParentPatch>[0], current: Parameters<MetadataDecider>[0],
  equal: typeof isDeepStrictEqual) => ReturnType<MetadataDecider>>('core.forkParent');
const mapping = binding<(pins: Pins, sourceID: string, original: readonly Message[], copies: readonly Message[]) => Mapping>('core.forkMapping');
const repair = binding<(raw: unknown[], parsed: Pins, ids: Mapping, forkID: string) => ReturnType<MetadataDecider>>('core.forkPins');
const rules = binding<(permissions: Permissions, tool: string) => Permissions>('core.forkRules');
export const sourceOwnedLinksPatch: Links = metadata => links(metadata, OPERATOR_CHILD_KIND, null);
export const inheritedFromParentPatch: typeof API.inheritedFromParentPatch = parent => current =>
  parentPatch(parent, current, isDeepStrictEqual);

export const listForkMessages: typeof API.listForkMessages = async (client, sessionID) => {
  const rows: Message[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const query = cursor ? { sessionID, limit: 100, cursor } : { sessionID, limit: 100, order: 'asc' as const };
    const page = await client.message.list(query).catch(async error => {
      if (!(isClientError(error) && error.reason === 'UnexpectedStatus' && /^UnexpectedStatus: 50[234]$/.test(error.message))) throw error;
      await pause(500);
      return client.message.list(query);
    });
    for (const { id, type, time } of page.data) rows.push({ id, role: type, createdAt: time.created });
    cursor = page.cursor?.next ?? undefined;
    if (page.data.length < 100 || !cursor) return rows;
    if (seen.has(cursor)) throw new Error('repeated message cursor');
    seen.add(cursor);
  }
};

export const dropInheritedReportRule: typeof API.dropInheritedReportRule = async ({ session }, sessionID) => {
  const before = (await session.get({ sessionID })).permissions ?? [];
  const permissions = rules(before, REPORT_TOOL);
  if (permissions.length === before.length) return false;
  await session.update({ sessionID, permissions });
  return true;
};

const warn = (message: string, cause: unknown) => console.warn(`[fork] ${message}`, cause instanceof Error ? cause.message : cause);
async function copyObjective({ sourceSessionID, fork, readObjective, writeObjective }: Options) {
  try {
    const content = await readObjective(sourceSessionID);
    if (content === null) console.warn('[fork] source goal objective unavailable; fork keeps the inline fallback');
    else {
      try { await writeObjective(fork.id, content); }
      catch (error) {
        warn('failed to copy the goal objective file; inlining it', error);
        return content;
      }
    }
  } catch (error) { warn('failed to read the source goal objective', error); }
  return null;
}
export const applyForkInheritance: typeof API.applyForkInheritance = async options => {
  const { fork, sourceSessionID, readMessages, updatePins, writePermissions, writeMetadata } = options;
  const metadata = fork?.metadata;
  const pins = parsePins.parse(getPins(metadata));
  if (pins.some(item => item && (!item.sessionID || item.sessionID === sourceSessionID))) {
    try {
      const [source, copies] = await Promise.all([readMessages(sourceSessionID), readMessages(fork.id)]);
      const ids = mapping(pins, sourceSessionID, source, copies);
      if (ids.size) await updatePins(fork.id, current => {
        const raw = getPins(current);
        return repair(raw, parsePins.parse(raw), ids, fork.id);
      });
    } catch (error) { warn('failed to repair inherited pins', error); }
  }
  const ns = namespace.safeParse(metadata).data?.openchamber;
  const inline = goal.safeParse(ns?.goal).success ? await copyObjective(options) : null;
  if (ns?.kind === OPERATOR_CHILD_KIND && writePermissions) {
    await writePermissions(fork.id, withoutOperatorChildRules(fork.permissions))
      .catch(error => warn("failed to give the fork an ordinary session's tools back", error));
  }
  const openchamber = links(metadata, OPERATOR_CHILD_KIND, inline);
  if (openchamber) {
    try { await writeMetadata(fork.id, { openchamber }); }
    catch (error) { warn('failed to update the fork metadata', error); }
  }
};
