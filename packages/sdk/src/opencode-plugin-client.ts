import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { HostRequestErrorCode, HostResultPayload } from './contract.ts';
import {
  isOpenCodePluginOptionsObject,
  isOpenCodePluginOptionsResult,
  isOpenCodePluginOptionsUpdate,
  isSafePluginOptionKey,
  type GuestOpenCodePluginOptionsClient,
  type GuestOpenCodePluginOptionsMessage,
  type GuestOpenCodePluginOptionsSetOptions,
  type GuestOpenCodePluginOptionsSnapshot,
  type GuestOpenCodePluginOptionsUpdate,
  type HostOpenCodePluginOptionsMessage,
  type OpenCodePluginOptionsResult,
} from './opencode-plugin.ts';

export type { GuestOpenCodePluginOptionsClient } from './opencode-plugin.ts';

type OptionsListener = (snapshot: GuestOpenCodePluginOptionsSnapshot) => void;

type OptionsTransport = {
  send: (message: GuestOpenCodePluginOptionsMessage) => Promise<HostResultPayload | undefined>;
  nextId: () => string;
  refuse: (code: HostRequestErrorCode, message: string) => Promise<never>;
  hostSupportsOptions: () => boolean;
  emit: (listeners: Iterable<OptionsListener>, snapshot: GuestOpenCodePluginOptionsSnapshot) => void;
};

const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;

const toSnapshot = (result: OpenCodePluginOptionsResult): GuestOpenCodePluginOptionsSnapshot => (
  result.applied === undefined
    ? { options: result.options, secretsSet: result.secretsSet }
    : { options: result.options, secretsSet: result.secretsSet, applied: result.applied }
);

const isPlainUpdateRecord = (value: GuestOpenCodePluginOptionsSetOptions): boolean => {
  if (Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
};

const isStringPrimitive = (value: string): boolean => (
  Object(value) !== value && String(value) === value
);

export const guestOpenCodePluginOptionsCalls = ({
  send,
  nextId,
  refuse,
  hostSupportsOptions,
  emit,
}: OptionsTransport) => {
  const listeners = new Set<OptionsListener>();
  let lastSnapshot: GuestOpenCodePluginOptionsSnapshot | null = null;

  const calls: GuestOpenCodePluginOptionsClient = {
    getOpenCodePluginOptions: async () => {
      if (!hostSupportsOptions()) {
        return refuse('UNSUPPORTED', 'This OpenChamber does not support OpenCode plugin options.');
      }
      const result = await send({
        ...envelope,
        type: 'opencode-plugin-options-get',
        id: nextId(),
      });
      if (!isOpenCodePluginOptionsResult(result)) {
        return refuse('HOST_REJECTED', 'Host did not return OpenCode plugin options.');
      }
      return toSnapshot(result);
    },
    setOpenCodePluginOptions: async (options, update) => {
      if (!hostSupportsOptions()) {
        return refuse('UNSUPPORTED', 'This OpenChamber does not support OpenCode plugin options.');
      }
      if (!isOpenCodePluginOptionsObject(options)) {
        return refuse('HOST_REJECTED', 'Plugin options must be a bounded JSON object with safe keys.');
      }
      const payload: GuestOpenCodePluginOptionsUpdate = { options };
      if (update !== undefined) {
        if (update === null || Object(update) !== update || !isPlainUpdateRecord(update)) {
          return refuse('HOST_REJECTED', 'Plugin options update settings must be a plain object.');
        }
        const updateEntries = Object.entries(Object.getOwnPropertyDescriptors(update))
          .filter(([, descriptor]) => descriptor.enumerable);
        for (const [key, descriptor] of updateEntries) {
          if (!('value' in descriptor) || (key !== 'unset' && key !== 'replace')) {
            return refuse('HOST_REJECTED', 'Plugin options update only supports unset and replace.');
          }
        }
        if (update.unset !== undefined) payload.unset = update.unset;
        if (update.replace !== undefined) payload.replace = update.replace;
      }
      if (!isOpenCodePluginOptionsUpdate(payload)) {
        return refuse('HOST_REJECTED', 'Plugin options update is invalid.');
      }
      const result = await send({
        ...envelope,
        type: 'opencode-plugin-options-set',
        id: nextId(),
        payload,
      });
      if (!isOpenCodePluginOptionsResult(result)) {
        return refuse('HOST_REJECTED', 'Host did not return updated OpenCode plugin options.');
      }
      return toSnapshot(result);
    },
    onOpenCodePluginOptions: (listener) => {
      listeners.add(listener);
      if (lastSnapshot) listener(lastSnapshot);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    calls,
    push: ({ payload }: HostOpenCodePluginOptionsMessage) => {
      if (
        !isOpenCodePluginOptionsObject(payload.options)
        || !Array.isArray(payload.secretsSet)
        || !payload.secretsSet.every((entry) => isStringPrimitive(entry) && isSafePluginOptionKey(entry))
      ) {
        return;
      }
      const snapshot: GuestOpenCodePluginOptionsSnapshot = payload.applied === undefined
        ? { options: payload.options, secretsSet: payload.secretsSet }
        : { options: payload.options, secretsSet: payload.secretsSet, applied: payload.applied };
      lastSnapshot = snapshot;
      emit(listeners, snapshot);
    },
    dispose: () => {
      listeners.clear();
      lastSnapshot = null;
    },
  };
};
