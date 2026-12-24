import { host, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ToolbarTooltipButton } from "../../src/ui/action-toolbar/action-toolbar";
import { useWholeFileComment } from "../../src/ui/use-whole-file-comment";
import type { WholeFileCommentOptions } from "../../src/ui/use-whole-file-comment";
import { wholeFileCases, wholeFileCasesFor, wholeFileColumns, wholeFileDraft, wholeFileReview } from "../../src/ui/use-whole-file-comment.states";
import type { WholeFileCase } from "../../src/ui/use-whole-file-comment.states";
import { probe } from "../probe";

type ControllerFactory = NonNullable<WholeFileCommentOptions["createController"]>;

function FixturePanel({ state }: { state: WholeFileCase }) {
  const { id } = state;
  const fileLabel = signal(state.fileLabel);
  const drafts = signal(state.drafts);
  const createController: ControllerFactory = (options) => {
    const initial = state.editing ? state.drafts[0] : undefined;
    const selection = signal<{ start: number; end: number } | null>(state.open ? { start: 0, end: 0 } : null);
    const text = signal(initial?.text ?? "");
    const editing = signal(initial?.id ?? null);
    const cancel = () => {
      selection.set(null);
      text.set("");
      editing.set(null);
    };
    return {
      get drafts() { return drafts().filter((draft) => draft.fileLabel === options.fileLabel && draft.source === options.source && draft.origin === options.origin); },
      get selection() { return selection(); },
      setSelection: (value) => selection.set(value),
      get commentText() { return text(); },
      setCommentText: (value) => text.set(value),
      get editingDraftId() { return editing(); },
      cancel,
      startEdit: (draft) => {
        selection.set(options.fromDraftRange(draft));
        text.set(draft.text);
        editing.set(draft.id);
      },
      deleteDraft: (draft) => {
        drafts.set(drafts().filter((candidate) => candidate.id !== draft.id));
        probe(`${id}-delete:${draft.id}`)();
      },
      saveComment: (body, range) => {
        if (!range || !body.trim() || !options.fileLabel || state.attachRefused) return false;
        const storeRange = options.toStoreRange(range);
        const draft = wholeFileDraft(state, editing() ?? `${id}-new`, {
          ...storeRange, fileLabel: options.fileLabel, source: options.source, code: options.getCodeForRange(range), text: body.trim(),
        });
        drafts.set([...drafts().filter((candidate) => candidate.id !== draft.id), draft]);
        probe(`${id}-save:${range.start}:${range.end}:${draft.source}:${draft.fileLabel}:${draft.text}`)();
        cancel();
        return true;
      },
    };
  };
  const whole = useWholeFileComment({
    get fileLabel() { return fileLabel(); },
    origin: state.origin,
    source: state.source,
    createController,
    review: wholeFileReview(state, async (position, body) => {
      probe(`${id}-review:${JSON.stringify(position)}:${body}`)();
      return state.review?.accept !== false;
    }),
    testID: id,
  });
  return (
    <View testID={id} class="w-full">
      <View class="flex-row items-center gap-2 px-3 py-2">
        <ToolbarTooltipButton id={`${id}-toggle`} label={t("inlineComment.actions.commentOnFile")} icon="chat-1" pressed={whole.isOpen} onSelect={whole.toggle} />
        <Button testID={`${id}-switch`} label="Switch file" variant="ghost" size="xs" onPress={() => fileLabel.set("src/next.ts")} />
      </View>
      {whole.editor}
      {whole.cards}
    </View>
  );
}

export function UseWholeFileCommentFixture() {
  const selected = wholeFileCases.find(({ id }) => id === host.params.case);
  return (
    <View testID="fixture" class="self-start flex-row items-start bg-background text-foreground">
      {wholeFileColumns(wholeFileCasesFor(selected?.id)).map((column) => (
        <View class="items-start">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: Number(host.params[`${state.id}-width`]) || state.width, direction: state.direction }}>
              <FixturePanel state={state} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
