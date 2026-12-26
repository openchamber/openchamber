import { View } from "nsh";
import type { Accessor, JSX } from "nsh";

import { memo } from "../../state/bind";
import { needsSessionPlaceholder, resolveSessionPlaceholder, type SessionPlaceholderInput } from "../../ui/session-placeholder";

export function placeholderUntilPlaced<Input>(chat: {
  input: Accessor<Input>;
  needed: (input: Input) => boolean;
  outdated: (input: Input) => boolean;
  covered: () => boolean;
  hasRows: () => boolean;
  findingPlace: () => boolean;
  isLoading: (input: Input) => boolean;
  loading: (input: Input) => Input;
}): Accessor<Input> {
  let shown: { input: Input } | null = null;
  let began = false;
  return memo(() => {
    const input = chat.input();
    const looks = chat.findingPlace();
    if (chat.outdated(input)) return shown ? shown.input : input;
    if (chat.needed(input)) {
      shown = chat.covered() ? null : { input };
      began = shown !== null && looks && (began || chat.isLoading(input));
    }
    else if (!looks || !chat.hasRows()) shown = null;
    else if (shown && began && !chat.isLoading(shown.input)) shown = { input: chat.loading(input) };
    return shown ? shown.input : input;
  });
}

export function chatPlaceholder(chat: {
  input: () => SessionPlaceholderInput;
  holdsSkeleton: () => boolean;
  transcriptOpen: () => boolean;
  hasRows: () => boolean;
  findingPlace: () => boolean;
}) {
  const input = memo(chat.input);
  const drawn = placeholderUntilPlaced({
    input,
    needed: needsSessionPlaceholder,
    outdated: ({ isSessionHydrating }) => !isSessionHydrating && !chat.transcriptOpen(),
    covered: chat.holdsSkeleton,
    hasRows: chat.hasRows,
    findingPlace: chat.findingPlace,
    isLoading: ({ isSessionHydrating }) => Boolean(isSessionHydrating),
    loading: (current) => ({ ...current, isSessionHydrating: true, messageCount: 0, loadStatus: "loading", spaceStopped: false }),
  });
  const placeholder = memo(() => resolveSessionPlaceholder(drawn()));
  const draws = memo(() => !chat.holdsSkeleton() && needsSessionPlaceholder(drawn()));
  return {
    shows: memo(() => !chat.holdsSkeleton() && needsSessionPlaceholder(input())),
    Stage: (props: { hidden: boolean; children: JSX.Element }) => (
      <View class={props.hidden ? "hidden" : "relative min-h-0 flex-1 flex-col"}>
        {props.children}
        {draws() ? <View class="absolute inset-0 flex-col">{placeholder()}</View> : null}
      </View>
    ),
  };
}
