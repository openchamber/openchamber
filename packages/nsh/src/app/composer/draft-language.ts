import { untracked } from "nsh";
import { useCallback } from "react";

import { isLikelyAbsolutePath } from "@/components/chat/composer/attachments/filePaths";
import { isFileMentionCandidate, isMentionDismissed } from "@/components/chat/composer/language/mentions";
import { loadSessionLinkReference } from "@/components/chat/composer/sessionReferences";
import { createComposerText } from "@/components/chat/composer/state/composerText";
import { useFileMentionCheck } from "@/components/chat/composer/state/useFileMentionCheck";
import { useReceivedPageBases } from "@/components/chat/sharePages/received/useReceivedPage";
import { sessionMentionChip } from "@/lib/messages/sessionMentionChip";
import { opencodeClient } from "@/lib/opencode/client";
import { findShareLink } from "@/lib/received-pages/link";
import { appOwnOrigins } from "@/lib/router/appOrigins";
import { buildSessionLink, findSessionLinks, sessionLinkKey } from "@/lib/sessionLinks";

import { useHook } from "../../state/hooks/use-hook";
import type { ComposerApi } from "../../ui/composer/Composer";

export function createDraftLanguage(options: {
  directory: () => string;
  agentNames: () => readonly string[];
  mentionsEnabled: () => boolean;
  api: () => ComposerApi | null;
}) {
  const text = createComposerText("");
  const confirmed = { current: new Set<string>() };
  const attempted = new Set<string>();

  useHook(() => {
    const directory = options.directory();
    const agents = options.agentNames().join("\n").toLowerCase();
    const resolvePath = useCallback((name: string) => {
      const knownAgentNames = new Set(agents.split("\n"));
      if (!isFileMentionCandidate(name, { confirmedMentions: confirmed.current, knownAgentNames })) return null;
      const path = name.replace(/\\/g, "/").replace(/^\.\//, "");
      if (isLikelyAbsolutePath(name)) return path.replace(/\/+/g, "/");
      return directory ? `${directory.replace(/\\/g, "/")}/${path}`.replace(/\/+/g, "/") : null;
    }, [directory, agents]);
    const onConfirmed = useCallback(() => {
      const names = [...confirmed.current].filter((name) => !name.startsWith("\0") && !isMentionDismissed(name, confirmed.current));
      untracked(options.api)?.confirmMentions(names);
    }, []);
    useFileMentionCheck({ text, enabled: options.mentionsEnabled(), confirmedMentionsRef: confirmed, resolvePath, lister: opencodeClient, onConfirmed });
  });

  const pageBases = useHook(() => useReceivedPageBases());

  const readSessionLinks = (value: string) => {
    for (const { link, target } of findSessionLinks(value, appOwnOrigins())) {
      const key = `${sessionLinkKey(target)} ${link}`;
      if (attempted.has(key)) continue;
      attempted.add(key);
      void loadSessionLinkReference(target).then((reference) => {
        if (reference) untracked(options.api)?.showSessionLink({ link, title: sessionMentionChip(reference).label });
      }).catch(() => undefined);
    }
  };

  return {
    onText(value: string, entries: readonly string[]) {
      confirmed.current = new Set(entries);
      text.set(value);
      readSessionLinks(value);
    },
    isReferenceLink: (url: string) =>
      findSessionLinks(url, appOwnOrigins()).length > 0 || findShareLink(url, untracked(pageBases)) !== null,
    async sessionLinkFor(sessionId: string) {
      const reference = await loadSessionLinkReference({ sessionId, messageId: null }).catch(() => null);
      return reference ? { link: buildSessionLink(sessionId), title: sessionMentionChip(reference).label } : null;
    },
  };
}
