import React from 'react';

import { BusyDots } from '@/components/ui/busy-dots';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { useI18n } from '@/lib/i18n';

import { getAutoConnectTargetLabel } from './mobileConnections';

export function MobileConnectingSplash({ children }: { children?: React.ReactNode }) {
  const { t } = useI18n();
  const [label] = React.useState(getAutoConnectTargetLabel);
  return (
    <main className="relative flex min-h-dvh items-center justify-center bg-[var(--splash-background,var(--surface-background))] text-foreground">
      <OpenChamberLogo width={120} height={120} isAnimated variant="splash" />
      <div className="absolute inset-x-0 top-[calc(50%+84px)] flex flex-col items-center gap-0.5 px-6 text-center">
        {label ? (
          <>
            <p className="typography-small text-muted-foreground">{t('mobile.connect.splash.connectingTo')}</p>
            <p className="typography-small text-foreground">
              {label}
              <BusyDots />
            </p>
          </>
        ) : null}
        {children ? <div className="mt-4">{children}</div> : null}
      </div>
    </main>
  );
}
