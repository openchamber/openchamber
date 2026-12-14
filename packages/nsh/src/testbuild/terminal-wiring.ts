import { focusChatInput } from "@/components/chat/composer/editor/dom";
import { readComposerDraftTarget } from "@/hooks/useComposerAddress";
import { reachesDevServersThroughTunnel } from "@/lib/browser/devTunnel";
import { registerCloseTabTarget } from "@/lib/closeTabTarget";
import { extractProxiedPorts, extractTerminalPreviewUrl, isTerminalPreviewUrlAvailable } from "@/lib/terminalPreview";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";

import type { TerminalScreenWiring } from "../app/terminal/terminal-host";

const NO_DOM_AREA = { current: null };

export const terminalScreenWiring: TerminalScreenWiring = {
  terminalPreview: {
    extractProxiedPorts,
    extractPreviewUrl: (text, proxiedPorts) =>
      extractTerminalPreviewUrl(text, { proxiedPorts, namedAddressesReachable: !reachesDevServersThroughTunnel() }),
    isPreviewUrlAvailable: (url) => isTerminalPreviewUrlAvailable(url),
  },
  registerCloseTabTarget: (close) => registerCloseTabTarget(close, NO_DOM_AREA),
  attachTerminalSelection: (directory, draft) => {
    const target = readComposerDraftTarget(directory);
    if (!target) return true;
    const draftId = useInlineCommentDraftStore.getState().addDraft(target, {
      source: "terminal",
      fileLabel: draft.fileLabel,
      startLine: draft.startLine,
      endLine: draft.endLine,
      code: draft.code,
      language: "",
      terminalId: draft.terminalId,
      text: "",
    });
    if (!draftId) return false;
    queueMicrotask(focusChatInput);
    return true;
  },
};
