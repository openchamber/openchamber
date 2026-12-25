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
}): Accessor<Input> {
  let shown: { input: Input } | null = null;
  return memo(() => {
    const input = chat.input();
    if (chat.outdated(input)) return shown ? shown.input : input;
    if (chat.needed(input)) shown = chat.covered() ? null : { input };
    else if (!chat.findingPlace() || !chat.hasRows()) shown = null;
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
