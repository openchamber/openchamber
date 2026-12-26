import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/katex-css';
import '@/index.css';
import '@/lib/debug';
import { SessionAuthGate } from '@/components/auth/SessionAuthGate';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { preloadMarkdownRenderer } from '@/components/chat/markdownRendererLoader';
import { OpenCodeCompatibilityGate } from '@/components/update/OpenCodeCompatibilityGate';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { VSCodeApp } from './VSCodeApp';
import { ServerUnavailableScreen } from '@/components/connection/ServerUnavailableScreen';
import { startConnectionRecoveryWatch } from '@/components/connection/watchConnectionRecovery';
import { initializeSharedPreferences } from './initializeSharedPreferences';
import { installPenDragRelay } from '@/lib/penDragRelay';
import { installPointerFocus } from '@/lib/pointerFocus';

const recheckOnVSCodeConnectionChange = (recheck: () => void): (() => void) => {
  window.addEventListener('openchamber:connection-status', recheck);
  return () => window.removeEventListener('openchamber:connection-status', recheck);
};

export function renderVSCodeApp(apis: RuntimeAPIs) {
  installPenDragRelay();
  installPointerFocus();
  initializeSharedPreferences({ logLabel: '[vscode-main]' });

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root element not found');
  }

  void preloadMarkdownRenderer();
  startConnectionRecoveryWatch();

  createRoot(rootElement).render(
    <StrictMode>
      <I18nProvider>
        <ThemeSystemProvider>
          <ThemeProvider>
            <SessionAuthGate>
              <OpenCodeCompatibilityGate subscribeForRecheck={recheckOnVSCodeConnectionChange}>
                <VSCodeApp apis={apis} />
              </OpenCodeCompatibilityGate>
            </SessionAuthGate>
            <ServerUnavailableScreen apis={apis} />
          </ThemeProvider>
        </ThemeSystemProvider>
      </I18nProvider>
    </StrictMode>,
  );
}
