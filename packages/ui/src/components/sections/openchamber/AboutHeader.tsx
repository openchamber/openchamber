import React from 'react';
import { useMobileAppActions } from '@/apps/mobileAppContext';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isContextWindow } from '@/lib/contextWindow/role';
import { Icon } from '@/components/icon/Icon';
import { canReplayTour, REPLAY_TOUR } from '@/components/onboarding/tour';
import { SETTINGS_BRAND_TITLE_CLASS } from '@/components/sections/shared/SettingsSection';
import { AboutLogo } from '@/components/ui/AboutLogo';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useUIStore } from '@/stores/useUIStore';

export const GITHUB_URL = 'https://github.com/openchamber/openchamber';
export const DISCORD_URL = 'https://discord.gg/ZYRSdnwwKA';
export const X_URL = 'https://x.com/openchamber_dev';

const links = [
  { href: GITHUB_URL, icon: 'github-fill', label: 'GitHub' },
  { href: DISCORD_URL, icon: 'discord-fill', label: 'Discord' },
  { href: X_URL, icon: 'twitter-xfill', label: '@openchamber_dev' },
] as const;

export function AboutHeader({ native }: { native: boolean }) {
  const { t } = useI18n();
  const known = useEnterprisePolicyStore((s) => s.status === 'known');
  const mobile = useMobileAppActions();
  const tourAvailable = canReplayTour({
    known, native, hostedMobile: Boolean(mobile), vscode: isVSCodeRuntime(), detached: isContextWindow(),
  });
  return (
    <div className="flex items-center gap-4">
      <AboutLogo size={48} />
      <div className="min-w-0 space-y-1">
        <h2 className={SETTINGS_BRAND_TITLE_CLASS}>OpenChamber</h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {links.map((link) => (
            <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-1.5 typography-meta text-muted-foreground transition-colors hover:text-foreground">
              <Icon name={link.icon} className="size-4" />
              <span>{link.label}</span>
            </a>
          ))}
          {tourAvailable && (
            <Button variant="link" size="sm" data-settings-item="about.tour" onClick={() => {
              useUIStore.getState().setSettingsDialogOpen(false);
              window.dispatchEvent(new Event(REPLAY_TOUR));
            }}>
              {t('tour.replay')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
