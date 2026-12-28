import type { GuestToolCall, HostReadyContext } from './contract.ts';

export type GuestLocaleClient = {
  onLocale?: (listener: (locale: string) => void) => () => void;
  onTool: (listener: (call: GuestToolCall) => void) => () => void;
};

type ReadyListener = (context: HostReadyContext) => void;

export const guestReadyCalls = (listeners: Set<ReadyListener>, lastReady: () => HostReadyContext | null) => {
  const onReady = (listener: ReadyListener) => {
    listeners.add(listener);
    const ready = lastReady();
    if (ready) listener(ready);
    return () => {
      listeners.delete(listener);
    };
  };
  const onLocale = (listener: (locale: string) => void) => {
    let delivered: string | null = null;
    return onReady((context) => {
      if (context.locale === delivered) return;
      delivered = context.locale;
      listener(context.locale);
    });
  };
  const onTool = (listener: (call: GuestToolCall) => void) => onReady((context) => {
    if (context.tool) listener(context.tool);
  });
  return { onReady, onLocale, onTool };
};
