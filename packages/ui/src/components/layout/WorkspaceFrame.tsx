import type { ReactNode } from 'react';
import { getElectronRuntime } from '@/lib/desktopRuntime';
import { cn } from '@/lib/utils';

const markGlassWorkspace = (node: HTMLDivElement | null) => {
  document.documentElement.classList.toggle('oc-glass-workspace', node !== null);
};

export function WorkspaceFrame({ children, panelWindow = false }: { children: ReactNode; panelWindow?: boolean }) {
  const shell = getElectronRuntime();
  const glass = shell?.runtime === 'electron' && (window.__OPENCHAMBER_PLATFORM__ === 'darwin' || shell.acrylic);
  return (
    <div
      ref={glass ? markGlassWorkspace : undefined}
      data-page-scroll-lock="true"
      className={cn(
        'main-content-safe-area relative flex h-[100dvh]',
        glass && shell.acrylic && 'oc-acrylic',
        panelWindow && 'flex-col',
        panelWindow && glass && 'oc-workspace',
        !glass && 'bg-background',
      )}
    >
      {glass && (
        <svg aria-hidden="true" width="0" height="0" className="absolute pointer-events-none">
          <defs>
            <filter id="oc-glass-alpha" colorInterpolationFilters="sRGB">
              <feComponentTransfer>
                <feFuncA type="linear" slope="2" />
              </feComponentTransfer>
            </filter>
          </defs>
        </svg>
      )}
      {children}
    </div>
  );
}
