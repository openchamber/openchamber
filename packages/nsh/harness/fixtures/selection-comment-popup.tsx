import { host, platform, signal, Text, View, windowSize } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { SelectionCommentPopup } from "../../src/ui/selection-comment-popup";
import { mobilePopupState, selectionCommentPopupFixtureStates } from "../../src/ui/selection-comment-popup.states";
import type { SelectionCommentPopupState } from "../../src/ui/selection-comment-popup.states";
import { probe } from "../probe";

function Popup({ state }: { state: SelectionCommentPopupState }) {
  const { id, direction = "ltr", anchor, commentText, highlight, isMobile } = state;
  const commentMode = signal(state.commentMode === true);
  return (
    <View style={{ direction }}>
      <SelectionCommentPopup
        testID={id}
        anchor={anchor}
        commentMode={commentMode()}
        isMobile={isMobile}
        onComment={(...args: unknown[]) => {
          probe(`comment:${id}:${JSON.stringify(args)}`)();
          commentMode.set(true);
        }}
        commentInput={
          <View testID={`${id}-input`} class="rounded-xl border border-border bg-background p-3">
            {commentText ? <Text class="whitespace-pre-wrap text-[14px] leading-[20px] text-foreground">{commentText}</Text> : null}
          </View>
        }
        highlightOverlay={
          highlight ? (
            <View
              testID={`${id}-highlight`}
              class="pointer-events-none absolute bg-primary/20"
              style={highlight}
            />
          ) : undefined
        }
      />
    </View>
  );
}

export function SelectionCommentPopupFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const selected = host.params.state ?? (host.params.surface === "mobile" ? mobilePopupState.id : host.params.unit);
  const states = selectionCommentPopupFixtureStates(String(selected ?? ""));
  if (states.some(({ isMobile }) => isMobile)) void showLocale("ar");
  return (
    <View testID="fixture" class="bg-background text-foreground antialiased" style={{ width: windowSize().width, height: windowSize().height }}>
      {states.map((state) => <Popup state={state} />)}
    </View>
  );
}
