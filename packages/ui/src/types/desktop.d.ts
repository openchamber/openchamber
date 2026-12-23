import type { DesktopBootOutcome } from '@/lib/desktopBoot';

declare global {
  interface Window {
    __OPENCHAMBER_HOME__?: string;
    __OPENCHAMBER_MACOS_MAJOR__?: number;
    __OPENCHAMBER_LOCAL_ORIGIN__?: string;
    __OPENCHAMBER_SSH_FORWARD_API_URL__?: string;
    __OPENCHAMBER_ELECTRON__?: {
      runtime?: string;
      arch?: string;
      trayEnabled?: boolean;
      nativeFrame?: boolean;
      transparentWindow?: boolean;
      acrylic?: boolean;
      windowTransparency?: () => boolean;
      windowTransparencyAfterRestart?: () => boolean;
      setWindowTransparency?: (enabled: boolean) => Promise<boolean | 'after-restart'>;
      takeWindowTransparencyFailure?: () => Promise<boolean>;
    };
    __OPENCHAMBER_PLATFORM__?: string;
    __OPENCHAMBER_DESKTOP_BOOT_OUTCOME__?: DesktopBootOutcome;
    __OPENCHAMBER_STARTUP_CONTENT_READY__?: () => void;
    __OPENCHAMBER_LOCAL_SERVER_STARTED__?: boolean;
    __OPENCHAMBER_TAKE_BOOT_SESSION_STATUS__?: () => object | null;
    __OPENCHAMBER_SERVER_SERVICE__?: boolean;
  }

  interface WebviewElement extends HTMLElement {
    loadURL(url: string, options?: { httpReferrer?: { url: string; policy: string } }): Promise<void>;
    clearHistory(): void;
    goBack(): void;
    goForward(): void;
    canGoBack(): boolean;
    canGoForward(): boolean;
    reload(): void;
    reloadIgnoringCache(): void;
    getZoomLevel(): number;
    setZoomLevel(level: number): void;
    stop(): void;
    getURL(): string;
    getTitle(): string;
    isLoading(): boolean;
    isCrashed(): boolean;
    getWebContentsId(): number;
    openDevTools(): void;
    closeDevTools(): void;
    isDevToolsOpened(): boolean;
    executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
    capturePage(): Promise<{ toDataURL(): string }>;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<WebviewElement> & {
          src?: string;
          partition?: string;
          preload?: string;
          nodeintegration?: string;
          allowpopups?: string;
          webpreferences?: string;
          ref?: React.Ref<WebviewElement>;
        },
        WebviewElement
      >;
    }
  }
}

export {};
