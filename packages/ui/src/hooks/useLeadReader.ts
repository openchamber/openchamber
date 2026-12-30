import React from 'react';
import { create } from 'zustand';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useLeadVisible } from './useLeadOverview';

type Readers<T> = {
  views: Map<symbol, boolean>;
  value?: T;
};

export function usePublishLeadRead<T>(reading: boolean, publish: (value: T) => void, value: T) {
  React.useLayoutEffect(() => { if (reading) publish(value); }, [reading, publish, value]);
}

export function createLeadReader<T>() {
  const useReaders = create<ReadonlyMap<string, Readers<T>>>(() => new Map());
  const update = (key: string, change: (readers: Readers<T>) => void) => {
    const next = new Map(useReaders.getState());
    const current = next.get(key);
    const readers = { ...current, views: new Map(current?.views) };
    change(readers);
    if (readers.views.size) next.set(key, readers);
    else next.delete(key);
    useReaders.setState(next, true);
  };

  return function useLeadReader(sessionId: string, directory: string, enabled: boolean, summary = false) {
    const key = JSON.stringify([getRuntimeKey(), directory, sessionId]);
    const [view] = React.useState(() => Symbol());
    const active = useLeadVisible() && enabled;
    const first = useReaders(state => state.get(key)?.views.keys().next().value);
    const showingSummary = useReaders(state => [...state.get(key)?.views.values() ?? []].includes(true));
    const shared = useReaders(state => first === view ? undefined : state.get(key)?.value);
    React.useLayoutEffect(() => {
      if (!active) return;
      update(key, ({ views }) => views.set(view, false));
      return () => update(key, ({ views }) => views.delete(view));
    }, [active, key, view]);
    React.useLayoutEffect(() => {
      if (active && summary) {
        update(key, ({ views }) => views.set(view, true));
        return () => update(key, ({ views }) => { if (views.has(view)) views.set(view, false); });
      }
    }, [active, key, summary, view]);
    const publish = React.useCallback((value: T) => {
      if (useReaders.getState().get(key)?.views.keys().next().value === view) update(key, readers => { readers.value = value; });
    }, [key, view]);
    return { reading: active && first === view, showingSummary, shared, publish };
  };
}
