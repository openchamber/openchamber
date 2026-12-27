import { computed, context, untracked } from "nsh";
import type { Modifiers } from "nsh";

import { useComposerTarget } from "@/components/chat/chatColumnSession";
import { isBuiltInLink, runGuestLink } from "@/components/chat/markdown/guestLinkClick";
import { classifyMarkdownHref } from "@/components/chat/markdown/markdownLinkActions";
import { resolveMarkdownFile, useRevealMarkdownPath } from "@/components/chat/markdown/markdownFileReferences";
import { parseFileDownloadLink } from "@/components/chat/markdown/fileDownloadLink";
import { useOpenChatLink } from "@/components/chat/useOpenChatLink";
import { isDesktopLocalOriginActive, isDesktopShell, openDesktopPath } from "@/lib/desktop";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useChatGuestScopeColumn } from "@/hooks/useChatGuestScopeColumn";
import { useGuestScopeOf } from "@/hooks/useGuestScopeSync";
import { ChatGuestScopeContext, GuestMachineContext, useGuestsHere } from "@/lib/guests/machine-scope-context";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { claimGuestUrl, useGuestLinkRules } from "@/lib/guests/links";
import { rulesForCatalog, type GuestToolRule } from "@/lib/guests/tool-presentation";
import { startFileDownload } from "@/lib/fileDownloadManager";
import { useI18n } from "@/lib/i18n";
import { I18nContext } from "@/lib/i18n/react-context";
import { traitsOf } from "@/lib/locations/traits";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { openMailtoUrl } from "@/lib/url";

import { openExternal } from "../host/open";
import React from "../state/hooks/react";
import { provide, useHook } from "../state/hooks/use-hook";
import { i18nContextValue } from "../state/i18n-bridge";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { useAppLinkConfirm } from "../ui/app-link-confirm-dialog";
import { opensExternally } from "../ui/markdown-file-references";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { confirmedReplyFile, transcriptFileReaders } from "./file-readers";

export type ReplyLinkText = "user" | "assistant" | "reasoning";
export type PressReplyLink = (event: { url: string; modifiers: Modifiers }, text: ReplyLinkText) => void;

export type ReplyLinkActions = {
  press: PressReplyLink;
  directory: () => string;
  namesItself: (url: string) => boolean;
  guestToolRules?: () => readonly GuestToolRule[];
};

export const ReplyLinks = context<ReplyLinkActions | null>(null);

const held = ({ control, alt, shift, platform }: Modifiers) => control || alt || shift || platform;

export function createReplyLinks(directory: () => string, sessionId: () => string | null) {
  const mobileActions = useMobileAppActions();
  const appLink = useAppLinkConfirm("reply-app-link");
  const chatScope = useHook(() => {
    const place = directory() || null;
    const session = sessionId();
    const paths = useGuestScopeOf(place, session);
    const nodeId = nodeIdOfLocation(place);
    const fields = React.useMemo(() => ({ nodeId, sessionId: session, directory: place, paths }), [nodeId, session, place, paths]);
    return useChatGuestScopeColumn(fields);
  });
  const react = useHook(() => ({
    openChatLink: useOpenChatLink(directory()),
    revealPath: useRevealMarkdownPath(),
    guestLinks: useGuestLinkRules(),
    guestToolRules: rulesForCatalog(useGuestsHere()),
    guestAttachTarget: useComposerTarget(),
    t: useI18n().t,
  }), [
    provide(I18nContext, i18nContextValue),
    provide(GuestMachineContext, () => chatScope().nodeId),
    provide(ChatGuestScopeContext, chatScope),
  ]);

  const guestToolRules = computed(() => react().guestToolRules);

  const openFile = async (url: string, folder: string, external: boolean) => {
    const file = resolveMarkdownFile(url, folder, "click", "href");
    if (!file) return;
    const sameRuntime = captureRuntimeInstance();
    const path = await confirmedReplyFile(file, folder);
    if (untracked(directory) !== folder || !sameRuntime()) return;
    if (external && !traitsOf(folder).foreignDisk && isDesktopLocalOriginActive() && (await openDesktopPath(path))) return;
    transcriptFileReaders.openFile(folder, { path, line: file.line, column: file.column }, external);
    mobileActions()?.openFiles();
  };

  const press: PressReplyLink = ({ url, modifiers }, text) => untracked(() => {
    const folder = directory();
    const { openChatLink, revealPath, guestLinks, guestAttachTarget, t } = react();
    const kind = classifyMarkdownHref(url, { directory: folder, fileNavigation: text !== "user" }, revealPath);
    const download = isDesktopShell() ? parseFileDownloadLink(url, window.location.href) : null;
    if (download) {
      const { path, ...options } = download;
      void startFileDownload(getRegisteredRuntimeAPIs()?.files.downloadFile, path, { ...options, directory: folder }, t);
    } else if (kind.session && (!kind.external || !held(modifiers))) void openSessionLink(kind.session.sessionId, kind.session.messageId);
    else if (kind.app) appLink.open(url);
    else if (kind.skill || kind.attachment || url.startsWith("#")) return;
    else if (kind.file) void openFile(url, folder, opensExternally(modifiers));
    else if (kind.folder && revealPath) revealPath(kind.folder);
    else if (kind.desktopMailto) void openMailtoUrl(url);
    else if (!kind.external || held(modifiers)) openExternal(url);
    else {
      const claim = text !== "reasoning" && guestLinks.length > 0 ? claimGuestUrl(guestLinks, url) : null;
      if (claim && !isBuiltInLink(url) && runGuestLink(claim, "link", t, guestAttachTarget)) return;
      if (text === "user") openExternal(url);
      else openChatLink(url);
    }
  });

  const open = (url: string) => untracked(() => react().openChatLink(url));

  const namesItself = (url: string) => classifyMarkdownHref(url, { directory: directory(), fileNavigation: true }, react().revealPath).probeHref;

  return { press, open, directory, namesItself, guestToolRules, dialog: appLink.dialog };
}
