import { createConfiguredWebAPIs } from './runtimeConfig';
import { setupHarnessIntegration } from '@openchamber/ui/lib/harness/opencode-client-hooks';
import type { RuntimeAPIs } from '@openchamber/ui/lib/api/types';
import '@openchamber/ui/index.css';
import '@openchamber/ui/styles/katex-css';
import { importAtStartup, startApp } from '@openchamber/ui/lib/chunkLoadRecovery';

declare global {
  interface Window {
    __OPENCHAMBER_RUNTIME_APIS__?: RuntimeAPIs;
  }
}

window.__OPENCHAMBER_RUNTIME_APIS__ = createConfiguredWebAPIs();
  setupHarnessIntegration();


startApp(() => importAtStartup(() => import('@openchamber/ui/apps/renderElectronMiniChatApp'))
  .then(({ renderElectronMiniChatApp }) => {
    renderElectronMiniChatApp(window.__OPENCHAMBER_RUNTIME_APIS__ ?? createConfiguredWebAPIs());
  }));
