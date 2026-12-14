import { cleanup, signal, Text, View } from "nsh";

import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { MobileSessionRowActions, MobileSwipeActionsRow, ROW_ACTION_SLOT_WIDTH } from "../../src/ui/mobile-session-swipe";
import { mobileSessionSwipeStates, mobileSwipeClipboardId, mobileSwipeRejectedClipboardId, swipeActionNames } from "../../src/ui/mobile-session-swipe.states";
import type { MobileSessionSwipeState } from "../../src/ui/mobile-session-swipe.states";
import { toasterOf } from "../../src/ui/toast";
import { probe } from "../probe";

const TITLE_CLASS = "h-11 min-w-0 shrink justify-center px-2";
const TEXT_CLASS = "text-[14px] leading-5";

function SwipeRow(props: { state: MobileSessionSwipeState }) {
  const { id, width, row, direction, title, noActions, copyFails } = props.state;
  const revealed = signal(props.state.revealed ?? false);
  const confirming = signal(props.state.confirmingDelete ?? false);
  const pinned = signal(props.state.pinned);
  const inWork = signal(props.state.inWork);
  const sessionId = copyFails ? mobileSwipeRejectedClipboardId : mobileSwipeClipboardId;
  const onRevealedChange = (next: boolean) => {
    probe(`${id}:reveal:${next}`)();
    revealed.set(next);
    if (!next) confirming.set(false);
  };
  const closeAfter = (action: string) => () => {
    probe(`${id}:${action}`)();
    onRevealedChange(false);
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <MobileSwipeActionsRow
        {...row}
        testID={id}
        direction={direction}
        sessionId={id}
        actionsWidth={noActions ? 0 : swipeActionNames(props.state, false).length * ROW_ACTION_SLOT_WIDTH}
        revealed={revealed()}
        onRevealedChange={onRevealedChange}
        actions={noActions ? null : (
          <MobileSessionRowActions
            testID={id}
            sessionId={sessionId}
            title={title ?? t("layout.mainTab.chat")}
            revealed={revealed()}
            confirmingDelete={confirming()}
            onRevealedChange={onRevealedChange}
            onArchive={closeAfter("archive")}
            onRequestRename={closeAfter("rename")}
            onRequestDelete={() => {
              probe(`${id}:delete`)();
              confirming.set(true);
            }}
            onConfirmDelete={closeAfter("confirm-delete")}
            pin={pinned() === undefined ? undefined : {
              pinned: pinned() === true,
              onToggle: () => { probe(`${id}:pin`)(); pinned.set(!pinned()); },
            }}
            work={inWork() === undefined ? undefined : {
              inWork: inWork() === true,
              onToggle: () => { probe(`${id}:work`)(); inWork.set(!inWork()); },
            }}
            copyTextToClipboard={copyFails ? async (text) => {
              probe(`${id}:copy:${text}`)();
              throw new Error("clipboard denied");
            } : undefined}
          />
        )}
      >
        <View class={TITLE_CLASS}>
          <Text testID={`${id}-title`} class={`${TEXT_CLASS} truncate`}>{title ?? t("layout.mainTab.chat")}</Text>
        </View>
      </MobileSwipeActionsRow>
    </View>
  );
}

function Fixture({ states }: { states: readonly MobileSessionSwipeState[] }) {
  const translated = states.every((state) => state.direction === "rtl");
  const ready = signal(!translated);
  if (translated) {
    const previous = locale();
    let active = true;
    void showLocale("ar").then((loaded) => { if (active) ready.set(loaded); });
    cleanup(() => { active = false; applyLocale(previous); });
  }
  const toaster = toasterOf();
  const latest = () => Object.values(toaster.contents()).at(-1)?.title;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? states.map((state) => <SwipeRow state={state} />) : null}
      {latest() ? <Text testID="mobile-session-swipe-copy-feedback" class={TEXT_CLASS}>{latest()}</Text> : null}
    </View>
  );
}

export function MobileSwipeActionsRowFixture() {
  return <Fixture states={mobileSessionSwipeStates} />;
}

export const mobileSessionSwipeFixtures = mobileSessionSwipeStates.map((state) => [state.id, () => <Fixture states={[state]} />] as const);
