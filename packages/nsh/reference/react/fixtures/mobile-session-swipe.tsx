import { useLayoutEffect, useRef, useState } from "react";
import { useSonner } from "sonner";

import { MobileSessionRowActions, MobileSwipeActionsRow, ROW_ACTION_SLOT_WIDTH } from "@/apps/MobileSessionSwipe";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";

import { mobileSessionSwipeStates, mobileSwipeClipboardId, mobileSwipeRejectedClipboardId, swipeActionNames } from "../../../src/ui/mobile-session-swipe.states";
import type { MobileSessionSwipeState } from "../../../src/ui/mobile-session-swipe.states";

function SwipeRow({ state, translated }: { state: MobileSessionSwipeState; translated: boolean }) {
  const i18n = useI18n();
  const frame = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(state.revealed ?? false);
  const [confirming, setConfirming] = useState(state.confirmingDelete ?? false);
  const [pinned, setPinned] = useState(state.pinned);
  const [inWork, setInWork] = useState(state.inWork);
  const { id, width, row, direction = i18n.direction, title, noActions, copyFails } = state;
  const onRevealedChange = (next: boolean) => {
    setRevealed(next);
    if (!next) setConfirming(false);
  };
  const close = () => onRevealedChange(false);

  useLayoutEffect(() => {
    const root = frame.current;
    root?.firstElementChild?.setAttribute("data-testid", id);
    const names = swipeActionNames(state, confirming);
    root?.querySelectorAll("button").forEach((button, index) => {
      if (revealed) button.setAttribute("data-testid", `${id}-${names[index]}`);
      else button.removeAttribute("data-testid");
    });
  }, [id, state, revealed, confirming]);

  const localize: typeof i18n.t = translated ? (key, params) => formatMessage(arabic, key, params) : i18n.t;
  return (
    <I18nContext.Provider value={{ ...i18n, direction, locale: translated ? "ar" : i18n.locale, t: localize }}>
      <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
        <MobileSwipeActionsRow
          {...row}
          sessionId={id}
          actionsWidth={noActions ? 0 : swipeActionNames(state, false).length * ROW_ACTION_SLOT_WIDTH}
          revealed={revealed}
          onRevealedChange={onRevealedChange}
          actions={noActions ? null : (
            <MobileSessionRowActions
              sessionId={copyFails ? mobileSwipeRejectedClipboardId : mobileSwipeClipboardId}
              title={title ?? localize("layout.mainTab.chat")}
              revealed={revealed}
              confirmingDelete={confirming}
              onRevealedChange={onRevealedChange}
              onArchive={close}
              onRequestRename={close}
              onRequestDelete={() => setConfirming(true)}
              onConfirmDelete={close}
              pin={pinned === undefined ? undefined : { pinned, onToggle: () => setPinned(!pinned) }}
              work={inWork === undefined ? undefined : { inWork, onToggle: () => setInWork(!inWork) }}
            />
          )}
        >
          <div className="flex h-11 min-w-0 flex-col justify-center px-2">
            <span data-testid={`${id}-title`} className="truncate text-[14px] leading-5">{title ?? localize("layout.mainTab.chat")}</span>
          </div>
        </MobileSwipeActionsRow>
      </div>
    </I18nContext.Provider>
  );
}

function SwipeRows({ states }: { states: readonly MobileSessionSwipeState[] }) {
  const { t } = useI18n();
  const { toasts } = useSonner();
  const latest = toasts.at(-1)?.title;
  const feedback = [t("sessions.sidebar.session.copyId.success"), t("sessions.sidebar.session.copyId.error")]
    .find((message) => message === latest);

  useLayoutEffect(() => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const execCommand = Object.getOwnPropertyDescriptor(document, "execCommand");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if (text !== mobileSwipeClipboardId) throw new Error("clipboard denied");
        },
      },
    });
    Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
    return () => {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      if (execCommand) Object.defineProperty(document, "execCommand", execCommand);
      else Reflect.deleteProperty(document, "execCommand");
    };
  }, []);

  return (
    <div className="flex flex-col items-start gap-3 p-4">
      {states.map((state) => <SwipeRow key={state.id} state={state} translated={states.every(({ direction }) => direction === "rtl")} />)}
      {feedback ? <span data-testid="mobile-session-swipe-copy-feedback" className="text-[14px] leading-5">{feedback}</span> : null}
    </div>
  );
}

export function MobileSwipeActionsRowFixture() {
  return <I18nProvider><SwipeRows states={mobileSessionSwipeStates} /></I18nProvider>;
}

export const mobileSessionSwipeFixtures = mobileSessionSwipeStates.map((state) => [
  state.id, () => <I18nProvider><SwipeRows states={[state]} /></I18nProvider>,
] as const);
