import type { GuestInlineWidget, JsonValue } from '@openchamber/sdk';
import { guestInlineWidgetSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';
import { create } from 'zustand';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { machinePluginOf, pluginModeFromId } from '@/lib/surfaces/modes';

import { inlineWidgetClaimKey, type GuestInlineWidgetClaim } from './inline-widgets.ts';
import { machineInlineWidgetAction, machineInlineWidgetContent } from './machine-client.ts';

const CONTENT_ENTRIES_MAX = 256;

type ContentEntry = { state: 'loading' | 'ready' | 'failed'; widget: GuestInlineWidget | null };

type InlineWidgetContentState = {
  content: ReadonlyMap<string, ContentEntry>;
  busy: ReadonlySet<string>;
};

export const useInlineWidgetContentStore = create<InlineWidgetContentState>(() => ({ content: new Map(), busy: new Set() }));

subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
  if (runtimeKey !== previousRuntimeKey) useInlineWidgetContentStore.setState({ content: new Map(), busy: new Set() });
});

const isOfThisRuntime = (claim: GuestInlineWidgetClaim): boolean => claim.rule.runtimeKey === getRuntimeKey();

const setEntry = (key: string, entry: ContentEntry) => useInlineWidgetContentStore.setState((state) => {
  const content = new Map(state.content);
  content.delete(key);
  content.set(key, entry);
  while (content.size > CONTENT_ENTRIES_MAX) {
    const oldest = content.keys().next().value;
    if (oldest === undefined) break;
    content.delete(oldest);
  }
  return { content };
});

const setBusy = (key: string, busy: boolean) => useInlineWidgetContentStore.setState((state) => {
  const next = new Set(state.busy);
  if (busy) next.add(key);
  else next.delete(key);
  return { busy: next };
});

const contentAnswerSchema = z.object({ widget: guestInlineWidgetSchema });

const fetchContent = async (claim: GuestInlineWidgetClaim): Promise<GuestInlineWidget | null> => {
  const request = { name: claim.rule.name, args: claim.args, installation: claim.rule.installation };
  const machine = machinePluginOf(pluginModeFromId(claim.rule.guestId));
  if (machine) {
    const answer = await machineInlineWidgetContent(machine.nodeId, machine.guestId, request);
    return answer.ok ? answer.result.widget : null;
  }
  try {
    const response = await runtimeFetch(`/api/guests/${encodeURIComponent(claim.rule.guestId)}/inline-widgets/content`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    if (!response.ok) return null;
    return contentAnswerSchema.safeParse(await response.json().catch(() => null)).data?.widget ?? null;
  } catch {
    return null;
  }
};

export const loadInlineWidgetContent = (claim: GuestInlineWidgetClaim, again = false): void => {
  if (!claim.rule.content || !isOfThisRuntime(claim)) return;
  const key = inlineWidgetClaimKey(claim);
  const current = useInlineWidgetContentStore.getState().content.get(key);
  if (!again && (current?.state === 'loading' || current?.state === 'ready')) return;
  const asked: ContentEntry = { state: 'loading', widget: current?.widget ?? null };
  setEntry(key, asked);
  void fetchContent(claim).then((widget) => {
    if (useInlineWidgetContentStore.getState().content.get(key) !== asked) return;
    setEntry(key, widget ? { state: 'ready', widget } : { state: 'failed', widget: current?.widget ?? null });
  });
};

const postAction = async (claim: GuestInlineWidgetClaim, path: string, body: JsonValue | undefined): Promise<boolean> => {
  const request = { name: claim.rule.name, args: claim.args, installation: claim.rule.installation, path, ...(body !== undefined && { body }) };
  const machine = machinePluginOf(pluginModeFromId(claim.rule.guestId));
  if (machine) return (await machineInlineWidgetAction(machine.nodeId, machine.guestId, request)).ok;
  try {
    const response = await runtimeFetch(`/api/guests/${encodeURIComponent(claim.rule.guestId)}/inline-widgets/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    return response.ok;
  } catch {
    return false;
  }
};

export const runInlineWidgetServiceAction = async (claim: GuestInlineWidgetClaim, path: string, body: JsonValue | undefined): Promise<boolean> => {
  if (!isOfThisRuntime(claim)) return false;
  const key = inlineWidgetClaimKey(claim);
  if (useInlineWidgetContentStore.getState().busy.has(key)) return true;
  const isCurrent = captureRuntimeInstance();
  setBusy(key, true);
  const done = await postAction(claim, path, body);
  if (!isCurrent()) return true;
  setBusy(key, false);
  return done;
};
