import { useEffect, useRef, useState } from "react";

import { WholeFileCommentButton } from "@/components/comments/WholeFileCommentButton";
import { useWholeFileComment } from "@/components/comments/useWholeFileComment";
import { ChangeRequestReviewContext } from "@/components/review/useChangeRequestReview";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getInlineCommentDraftKey, useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { ChildStoreManager } from "@/sync/child-store";
import { useInputStore } from "@/sync/input-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { wholeFileCasesFor, wholeFileColumns, wholeFileDraftText, wholeFileReview, wholeFileSession, wholeFileWorkspace } from "../../../src/ui/use-whole-file-comment.states";
import type { WholeFileCase } from "../../../src/ui/use-whole-file-comment.states";
import { Tag, Tagger } from "./tag";

const cases = () => wholeFileCasesFor(new URLSearchParams(location.search).get("case") ?? undefined);

function FixturePanel({ state }: { state: WholeFileCase }) {
  const { t } = useI18n();
  const { id } = state;
  const [fileLabel, setFileLabel] = useState(state.fileLabel);
  const whole = useWholeFileComment({ fileLabel, source: state.source, origin: state.origin });
  const frame = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current || !state.open) return;
    initialized.current = true;
    if (state.editing) {
      const label = t("inlineComment.actions.editComment");
      const edit = [...(frame.current?.querySelectorAll("button") ?? [])].find((button) => button.getAttribute("aria-label") === label);
      edit?.click();
    } else {
      whole.toggle();
    }
  }, [state, t, whole.toggle]);
  return (
    <div ref={frame} data-testid={id} className="w-full">
      <div className="flex items-center gap-2 px-3 py-2">
        <Tag id={`${id}-toggle`}><WholeFileCommentButton active={whole.isOpen} onClick={whole.toggle} /></Tag>
        <Button data-testid={`${id}-switch`} variant="ghost" size="xs" onClick={() => setFileLabel("src/next.ts")}>Switch file</Button>
      </div>
      <Tag id={`${id}-editor`}>{whole.editor}</Tag>
      <Tag id={`${id}-cards`}>{whole.cards}</Tag>
    </div>
  );
}

function TagControls() {
  const { t } = useI18n();
  return <Tagger apply={(root) => {
    for (const { id, drafts } of cases()) {
      const panel = root.querySelector(`[data-testid="${id}"]`);
      const editor = panel?.querySelector(`[data-testid="${id}-editor"]`);
      const cards = panel?.querySelector(`[data-testid="${id}-cards"]`);
      panel?.querySelector("button")?.setAttribute("data-testid", `${id}-toggle`);
      editor?.querySelector("textarea")?.setAttribute("data-testid", `${id}-input-field`);
      function tagButton(container: Element | null | undefined, label: string, part: string) {
        const button = [...(container?.querySelectorAll("button") ?? [])].find((element) => (
          element.getAttribute("aria-label") === label || element.textContent?.trim() === label
        ));
        button?.setAttribute("data-testid", `${id}-${part}`);
      }
      tagButton(editor, t("review.action.attach"), "input-attach");
      tagButton(editor, t("review.action.addToReview"), "input-review");
      tagButton(editor, t("inlineComment.actions.cancel"), "input-cancel");
      const ownDraft = [...(cards?.children ?? [])].find((card) => card.textContent?.includes(wholeFileDraftText));
      if (ownDraft && drafts[0]) {
        tagButton(ownDraft, t("inlineComment.actions.editComment"), `draft-${drafts[0].id}-edit`);
        tagButton(ownDraft, t("inlineComment.actions.deleteComment"), `draft-${drafts[0].id}-delete`);
      }
    }
  }} />;
}

export function UseWholeFileCommentFixture() {
  const [runtime] = useState(() => {
    const runtimeKey = getRuntimeKey();
    const childStores = new ChildStoreManager();
    const target = { directory: wholeFileWorkspace, sessionKey: wholeFileSession };
    const address = getInlineCommentDraftKey(runtimeKey, target.directory, target.sessionKey);
    const states = cases();
    const { addDraft } = useInlineCommentDraftStore.getState();
    useInlineCommentDraftStore.setState({
      drafts: address ? { [address]: states.flatMap((state) => state.drafts) } : {},
      addDraft: (owner, draft, options) => states.some((state) => state.fileLabel === draft.fileLabel && state.attachRefused)
        ? null : addDraft(owner, draft, options),
    });
    useInputStore.setState({ composerAddress: { inline: target, attachments: null } });
    useSessionUIStore.setState({ currentSessionId: null });
    return {
      childStores,
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      runtimeKey,
      sdk: opencodeClient,
      currentDirectory: { get: () => wholeFileWorkspace, subscribe: () => () => {} },
    };
  });
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <TagControls />
        <div className="flex items-start bg-background text-foreground">
          {wholeFileColumns(cases()).map((column, index) => (
            <div key={index}>
              {column.map((state) => (
                <div key={state.id} data-testid={`${state.id}-frame`} style={{ width: state.width }} dir={state.direction}>
                  <ChangeRequestReviewContext.Provider value={wholeFileReview(state, async () => state.review?.accept !== false)}>
                    <FixturePanel state={state} />
                  </ChangeRequestReviewContext.Provider>
                </div>
              ))}
            </div>
          ))}
        </div>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
