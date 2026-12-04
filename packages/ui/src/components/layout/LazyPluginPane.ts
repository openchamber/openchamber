import { lazy } from 'react';

import { importWithChunkRecovery, lazyWithChunkRecovery } from '@/lib/chunkLoadRecovery';

const loadPluginPane = () => import('./PluginPane').then((module) => ({ default: module.PluginPane }));

export const LazyPluginPane = lazyWithChunkRecovery(loadPluginPane);

export const LazyPluginPaneWithOwnFallback = lazy(() => importWithChunkRecovery(loadPluginPane));
