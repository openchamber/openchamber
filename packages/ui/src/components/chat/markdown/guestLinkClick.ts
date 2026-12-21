import { clampAttachRequest, resolveAttachMode } from '@openchamber/sdk';

import { openGuestFrameSurface } from '@/components/layout/openGuestFrameSurface';
import { toast } from '@/components/ui';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { guestMay } from '@/lib/guests/capabilities';
import { openGuestWithItem } from '@/lib/guests/dialog-store';
import { isGuestInFolders, useGuestScopeStore } from '@/lib/guests/folders';
import type { GuestLinkClaim } from '@/lib/guests/links';
import { guestInWindow, machineOfGuest } from '@/lib/guests/machine-store';
import { guestPanelOpensHere } from '@/lib/guests/phone';
import type { InstalledGuest } from '@/lib/guests/types';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import { isMiniChatWindow } from '@/lib/miniChatWindow';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { commitShaOfUrl } from '@/lib/source-control/repositoryLinks';
import { createRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { pluginModeFromId } from '@/lib/surfaces/modes';
import { createTrackerUrlMatcher } from '@/lib/trackers/matchTrackerUrl';
import { useTrackerRegistry } from '@/lib/trackers/registry';
import { useInputStore } from '@/sync/input-store';

export const isBuiltInLink = (url: string): boolean => {
  const descriptors = useSourceControlProviderRegistry.getState().ordered;
  if (createTrackerUrlMatcher(useTrackerRegistry.getState().ordered)(url)) return true;
  if (createRepositoryUrlMatcher(descriptors, useSourceControlAuthStore.getState().identities).match(url)) return true;
  return commitShaOfUrl(url, descriptors) !== null;
};

export const guestPanelHiddenHere = (
  guest: InstalledGuest,
  scopePaths: readonly string[],
): 'mini-chat' | 'other-project' | null => {
  if (resolveAttachMode(guest.attach) === 'dialog') return null;
  if (isMiniChatWindow()) return 'mini-chat';
  return isGuestInFolders(guest, scopePaths) ? null : 'other-project';
};

export const runGuestLink = (
  claim: GuestLinkClaim,
  clicked: 'identifier' | 'link',
  t: (key: I18nKey, params?: I18nParams) => string,
  attachTarget: string | null = null,
): boolean => {
  const guest = guestInWindow(claim.guestId);
  if (!guest || !guestMay(guest, 'links')) return false;
  if (claim.action === 'attach') {
    if (!claim.url || machineOfGuest(guest.id) !== null) return false;
    useInputStore.getState().setPendingGuestIssue(clampAttachRequest({ providerId: guest.id, id: claim.identifier, title: claim.identifier, url: claim.url }), attachTarget);
    return true;
  }
  if (!guestPanelOpensHere(guest)) {
    if (clicked === 'link') return false;
    toast.info(t('chat.chatInput.toast.guestNotOnPhone', { name: guest.name }));
    return true;
  }
  const hidden = guestPanelHiddenHere(guest, useGuestScopeStore.getState().paths);
  if (hidden) {
    if (clicked === 'link') return false;
    toast.info(t(hidden === 'mini-chat' ? 'chat.guestLink.miniChat' : 'chat.guestLink.otherProject', { name: guest.name }));
    return true;
  }
  const item = claim.url ? { kind: 'link' as const, identifier: claim.identifier, url: claim.url } : { kind: 'link' as const, identifier: claim.identifier };
  const directory = resolveEffectiveDirectory() ?? '';
  if (directory && resolveAttachMode(guest.attach) !== 'dialog' && useContextWindowStore.getState().detached) {
    void Promise.resolve(openGuestFrameSurface(pluginModeFromId(guest.id), directory, guest, { item })).then((result) => {
      if (!result.ok && !result.superseded) toast.error(t('chat.toolPart.cardOpenFailed', { name: guest.name }));
    });
    return true;
  }
  if (openGuestWithItem(guest, item, directory)) return true;
  if (clicked === 'link') return false;
  toast.info(t('chat.guestLink.noProject', { name: guest.name }));
  return true;
};
