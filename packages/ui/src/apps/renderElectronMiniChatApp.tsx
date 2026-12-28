import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/katex-css';
import '@/index.css';
import '@/lib/debug';
import { SessionAuthGate } from '@/components/auth/SessionAuthGate';
import { ServerUnavailableScreen } from '@/components/connection/ServerUnavailableScreen';
import { startConnectionRecoveryWatch } from '@/components/connection/watchConnectionRecovery';
import { preloadMarkdownRenderer } from '@/components/chat/markdownRendererLoader';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { markMiniChatWindow } from '@/lib/miniChatWindow';
import { leaveLastActiveSessionToMainWindow } from '@/sync/last-session-cache';
import { prefetchSessionBeforeMount } from '@/sync/sync-context';
import { ElectronMiniChatApp } from './ElectronMiniChatApp';
import { readMiniChatConfig } from './miniChatConfig';
import { initializeSharedPreferences } from './initializeSharedPreferences';
import { installPenDragRelay } from '@/lib/penDragRelay';
import { installPointerFocus } from '@/lib/pointerFocus';
import { desktopSideRelay } from '@/lib/desktopSideRelay';
import { provideSideRelay } from '@/lib/relay/side-relay';
import { setupHarnessIntegration } from '@/lib/harness/opencode-client-hooks';

export function renderElectronMiniChatApp(apis: RuntimeAPIs) {
  setupHarnessIntegration();
  installPenDragRelay();
  installPointerFocus();
  provideSideRelay(desktopSideRelay);
  markMiniChatWindow();
  startConnectionRecoveryWatch();
  initializeSharedPreferences({ logLabel: '[mini-chat-main]' });
  leaveLastActiveSessionToMainWindow();
  void preloadMarkdownRenderer();
  const { mode, sessionId, directory } = readMiniChatConfig();
  if (mode === 'session' && sessionId && directory) {
    prefetchSessionBeforeMount({ sessionID: sessionId, directory });
  }

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Root element not found');
  }

  createRoot(rootElement).render(
    <StrictMode>
      <I18nProvider>
        <ThemeSystemProvider>
          <ThemeProvider>
            <SessionAuthGate>
              <ElectronMiniChatApp apis={apis} />
              <ServerUnavailableScreen apis={apis} warmOnly />
            </SessionAuthGate>
          </ThemeProvider>
        </ThemeSystemProvider>
      </I18nProvider>
    </StrictMode>,
  );
}
