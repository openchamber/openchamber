import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { serverCapabilities, type ServerCapability } from './server-capabilities';

const subscribeRuntime = (notify: () => void) => subscribeRuntimeEndpointChanged(() => notify());

export interface ServerCapabilitySource {
  subscribe: (notify: () => void, directory?: string | null, runtimeKey?: string) => () => void;
  revision: (directory?: string | null) => number;
  read: (capability: ServerCapability, directory?: string | null) => boolean | undefined;
  learn: (directory?: string | null, capability?: ServerCapability) => void;
}

export function useServerCapabilityFrom(source: ServerCapabilitySource, capability: ServerCapability, directory?: string | null): boolean | undefined {
  const runtimeKey = useSyncExternalStore(subscribeRuntime, getRuntimeKey, getRuntimeKey);
  const subscribe = useCallback(
    (notify: () => void) => source.subscribe(notify, directory, runtimeKey),
    [directory, runtimeKey, source],
  );
  const revision = useSyncExternalStore(
    subscribe,
    () => source.revision(directory),
    () => source.revision(directory),
  );
  const support = useSyncExternalStore(
    subscribe,
    () => source.read(capability, directory),
    () => source.read(capability, directory),
  );

  useEffect(() => {
    if (support !== undefined) return;
    source.learn(directory, capability);
    if (!globalThis.window || !globalThis.document) return;
    const retry = () => {
      if (document.visibilityState === 'visible') source.learn(directory, capability);
    };
    window.addEventListener('focus', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      window.removeEventListener('focus', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [capability, directory, revision, runtimeKey, source, support]);

  return support;
}

export function useServerCapability(capability: ServerCapability, directory?: string | null): boolean | undefined {
  return useServerCapabilityFrom(serverCapabilities, capability, directory);
}
