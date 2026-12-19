import { lazy } from 'react';

import { importWithChunkRecovery, lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';

const loadPluginPane = () => import('./PluginPane').then((module) => ({ default: module.PluginPane }));

export const LazyPluginPane = lazyWithChunkRecovery(loadPluginPane);

export const LazyPluginPaneWithOwnFallback = lazy(() => importWithChunkRecovery(loadPluginPane));

export const LazyMachinePluginPaneWithOwnFallback = lazy(() => importWithChunkRecovery(
  () => import('./MachinePluginPane').then((module) => ({ default: module.MachinePluginPane })),
));
