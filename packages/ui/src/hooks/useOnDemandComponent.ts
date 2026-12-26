import React from 'react';
import { importComponentWithChunkRecovery, importWithChunkRecovery } from '@/lib/chunkLoadRecovery';

export function useOnDemandValue<T extends NonNullable<unknown>>(
  needed: boolean,
  load: () => Promise<T>,
  onFailure: () => void,
): T | null {
  const [value, setValue] = React.useState<T | null>(null);
  const onFailureRef = React.useRef(onFailure);
  onFailureRef.current = onFailure;

  React.useEffect(() => {
    if (!needed || value) {
      return;
    }
    let cancelled = false;
    importWithChunkRecovery(load).then(
      (loaded) => {
        if (!cancelled) setValue(() => loaded);
      },
      (error) => {
        console.error('[on-demand] failed to load component', error);
        if (!cancelled) onFailureRef.current();
      },
    );
    return () => {
      cancelled = true;
    };
  }, [value, load, needed]);

  return value;
}

export function useOnDemandComponent<Props extends object>(
  needed: boolean,
  load: () => Promise<React.ComponentType<Props>>,
  onFailure: () => void,
): React.ComponentType<Props> | null {
  return useOnDemandValue(needed, load, onFailure);
}

type PreloadSource<Props extends object> = {
  loaded: React.ComponentType<Props> | null;
  load: () => Promise<{ default: React.ComponentType<Props> }>;
};

function usePreloadedComponent<Props extends object>(source: PreloadSource<Props>): React.ComponentType<Props> | null {
  const [View, setView] = React.useState(() => source.loaded);
  const [failure, setFailure] = React.useState<{ error: unknown } | null>(null);
  React.useLayoutEffect(() => {
    if (View) return;
    let cancelled = false;
    importComponentWithChunkRecovery(source.load).then(
      (module) => { if (!cancelled) setView(() => module.default); },
      (error) => { if (!cancelled) setFailure({ error }); },
    );
    return () => { cancelled = true; };
  }, [View, source]);
  if (failure) throw failure.error;
  return View;
}

export function preloadableComponent<Module, Props extends object>(
  importModule: () => Promise<Module>,
  pick: (module: Module) => React.ComponentType<Props>,
): React.NamedExoticComponent<Props> & { preload: () => void } {
  const source: PreloadSource<Props> = {
    loaded: null,
    load: async () => {
      source.loaded = pick(await importModule());
      return { default: source.loaded };
    },
  };
  const Preloadable: React.FC<Props> = (props) => {
    const View = usePreloadedComponent(source);
    return View ? React.createElement(View, props) : null;
  };
  return Object.assign(React.memo(Preloadable), {
    preload: () => { if (!source.loaded) void source.load().catch(() => undefined); },
  });
}
