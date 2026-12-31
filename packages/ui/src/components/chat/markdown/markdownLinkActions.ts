import type React from 'react';
import type { ExtraProps } from 'streamdown';
import type { useI18n } from '@/lib/i18n';
import { isAppLinkUrl, isExternalHttpUrl, isMailtoUrl, openMailtoUrl } from '@/lib/url';
import { parseSessionLink } from '@/lib/sessionLinks';
import { parseExtensionInstallLink } from '@/lib/guests/install-link';
import { claimGuestUrl, type GuestLinkClaim } from '@/lib/guests/links';
import { guestPanelOpensHere } from '@/lib/guests/phone';
import type { InstalledGuest } from '@/lib/guests/types';
import { openSessionLink } from '@/lib/router/openSessionFromRoute';
import { appOwnOrigins } from '@/lib/router/appOrigins';
import { isDesktopShell, isVSCodeRuntime } from '@/lib/desktop';
import { parseAgentHref, parseAttachmentHref, parseSkillHref } from '@/lib/messages/inlineMessageLinks';
import { openAppLinkWithConfirmation } from '../appLinkConfirmation';
import type { useOpenChatLink } from '../useOpenChatLink';
import { localPathFromFileUrl } from '../fileReferenceParser';
import { isForeignNetworkPath } from '@/lib/path-utils';
import type { MarkdownPresentation } from './MarkdownPresentationContext';
import { activateMarkdownFile, resolveMarkdownFile, type useRevealMarkdownPath } from './markdownFileReferences';
import { guestPanelHiddenHere, isBuiltInLink, runGuestLink } from './guestLinkClick';
import { parseFileDownloadLink } from './fileDownloadLink';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { useOpenTappedMarkdownFile } from '@/hooks/useMarkdownFileLink';
import { startFileDownload } from '@/lib/fileDownloadManager';
import { traitsOf } from '@/lib/locations/traits';

export const SHORT_INLINE_CODE_CHARS = 32;
export type MarkdownActivationEvent = React.MouseEvent | React.KeyboardEvent | MouseEvent | KeyboardEvent;

export function activateTappedInlineCode(event: React.MouseEvent | MouseEvent, open: () => void): void {
  if (!(event.currentTarget instanceof Element) || event.currentTarget.closest('a, button, [role="button"], summary')) return;
  activateMarkdownFile(event, open);
}

export const markdownLinkText = (node: ExtraProps['node']): string => {
  if (!node) return '';
  let text = '';
  const visit = (child: NonNullable<ExtraProps['node']>['children'][number]) => {
    if (child.type === 'text') text += child.value;
    else if (child.type === 'element') child.children.forEach(visit);
  };
  node.children.forEach(visit);
  return text.trim();
};

const modified = (event: React.MouseEvent | React.KeyboardEvent | MouseEvent): boolean => event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

export function markdownGuestIdentifier(
  claim: GuestLinkClaim | null, guest: InstalledGuest | undefined, scopePaths: readonly string[], t: ReturnType<typeof useI18n>['t'],
) {
  if (!claim || !guest?.name) return null;
  const { identifier } = claim;
  const { name } = guest;
  const pageUrl = claim.action === 'open' && (!guestPanelOpensHere(guest) || guestPanelHiddenHere(guest, scopePaths) !== null)
    ? claim.url
    : undefined;
  const label = pageUrl
    ? pageUrl
    : claim.action === 'open'
      ? t('chat.guestLink.open', { identifier, name })
      : t('chat.guestLink.attach', { identifier, name });
  return { claim, pageUrl, label };
}

export function activateMarkdownGuestIdentifier(
  event: MarkdownActivationEvent,
  action: NonNullable<ReturnType<typeof markdownGuestIdentifier>>,
  openChatLink: ReturnType<typeof useOpenChatLink>,
  t: ReturnType<typeof useI18n>['t'],
  attachTarget: string | null = null,
): void {
  if ('key' in event && event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  event.stopPropagation();
  if (action.pageUrl) openChatLink(action.pageUrl);
  else runGuestLink(action.claim, 'identifier', t, attachTarget);
}

export function activateMarkdownHref(
  event: React.MouseEvent<HTMLAnchorElement> | MouseEvent,
  href: string,
  text: string,
  path: string | null,
  presentation: Pick<MarkdownPresentation, 'directory' | 'fileNavigation' | 'disableLinkSafety' | 'guestLinks'>,
  { openTapped, openChatLink, revealPath, t, guestAttachTarget = null }: {
    openTapped: ReturnType<typeof useOpenTappedMarkdownFile>;
    openChatLink: ReturnType<typeof useOpenChatLink>;
    revealPath: ReturnType<typeof useRevealMarkdownPath>;
    t: ReturnType<typeof useI18n>['t'];
    guestAttachTarget?: string | null;
  },
  documentLink = false,
): void {
  const { directory } = presentation;
  const { app, attachment, desktopMailto, extensionInstall, external, file, folder, probeHref, session, skill, agent } =
    classifyMarkdownHref(href, presentation, revealPath);
  const textFile = Boolean(path && !probeHref);
  const link = event.currentTarget;
  const isActive = () => link instanceof Node && link.isConnected;
  if (textFile && path) {
    activateMarkdownFile(event, (openExternally) => { void openTapped(text, isActive, 'path', openExternally, path); });
    return;
  }
  const desktopFileDownload = isDesktopShell() ? parseFileDownloadLink(href, window.location.href) : null;
  if (desktopFileDownload) {
    event.preventDefault();
    event.stopPropagation();
    const { path: filePath, ...options } = desktopFileDownload;
    const download = getRegisteredRuntimeAPIs()?.files.downloadFile;
    void startFileDownload(download, filePath, { ...options, directory }, t);
    return;
  }
  if (session && (!external || !modified(event))) {
    event.preventDefault();
    void openSessionLink(session.sessionId, session.messageId);
    return;
  }
  if (app) {
    event.preventDefault();
    event.stopPropagation();
    void openAppLinkWithConfirmation(href);
    return;
  }
  if (skill) return;
  if (file) {
    activateMarkdownFile(event, (openExternally) => { void openTapped(href, isActive, 'href', openExternally, path); });
    return;
  }
  if (folder && revealPath) {
    activateMarkdownFile(event, () => revealPath(folder));
    return;
  }
  if (href.startsWith('#') && !documentLink) {
    event.preventDefault();
    const fragment = href.slice(1);
    let id: string;
    try {
      id = decodeURIComponent(fragment);
    } catch {
      id = fragment;
    }
    const root = event.currentTarget instanceof Element ? event.currentTarget.closest('[data-markdown-content]') : null;
    const target = root ? Array.from(root.querySelectorAll<HTMLElement>('[id]')).find((element) => element.id === id) : null;
    target?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const guestClaim = presentation.guestLinks && external && !session && !app && !file && !folder && !textFile && !skill && !agent && !attachment && !extensionInstall
    ? claimGuestUrl(presentation.guestLinks, href)
    : null;
  if (guestClaim && !modified(event) && !isBuiltInLink(href) && runGuestLink(guestClaim, 'link', t, guestAttachTarget)) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (desktopMailto) {
    event.preventDefault();
    event.stopPropagation();
    void openMailtoUrl(href);
    return;
  }
  if (external && !presentation.disableLinkSafety && !modified(event)) {
    event.preventDefault();
    event.stopPropagation();
    openChatLink(href);
  }
}

function localFolderFromHref(href: string, directory: string): string | null {
  const path = localPathFromFileUrl(href);
  return path && !isForeignNetworkPath(path, directory) ? path : null;
}

export function classifyMarkdownHref(href: string, presentation: Pick<MarkdownPresentation, 'directory' | 'fileNavigation'>, revealPath: ReturnType<typeof useRevealMarkdownPath>) {
  const skill = parseSkillHref(href);
  const agent = parseAgentHref(href);
  const attachment = parseAttachmentHref(href);
  const session = isVSCodeRuntime() ? null : parseSessionLink(href, appOwnOrigins());
  const extensionInstall = isVSCodeRuntime() ? null : parseExtensionInstallLink(href);
  const app = isAppLinkUrl(href);
  const file = presentation.fileNavigation && resolveMarkdownFile(href, presentation.directory, 'click', 'href');
  const folder = presentation.fileNavigation && !file && revealPath && !traitsOf(presentation.directory).foreignDisk ? localFolderFromHref(href, presentation.directory) : null;
  const probeHref = Boolean(file || folder || app || session || skill || agent || attachment);
  const external = isExternalHttpUrl(href);
  const desktopMailto = isMailtoUrl(href) && isDesktopShell();
  return { skill, agent, attachment, session, extensionInstall, app, file, folder, probeHref, external, desktopMailto };
}

export function activateMarkdownAuxHref(event: React.MouseEvent | MouseEvent, href: string, app: boolean, desktopMailto: boolean): void {
  if (desktopMailto) {
    if (event.button === 1) {
      event.preventDefault();
      void openMailtoUrl(href);
    }
    return;
  }
  if (!app) return;
  event.preventDefault();
  if (event.button === 1) void openAppLinkWithConfirmation(href);
}
