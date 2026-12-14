import { useEffect, useLayoutEffect, useRef } from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { BulkActionBar } from "@/components/session/sidebar/folders/BulkActionBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { bulkActionBarPreviews, bulkActionBarStates } from "../../../src/ui/bulk-action-bar.states";

type Preview = keyof typeof bulkActionBarPreviews;
type State = (typeof bulkActionBarStates)[number];

const ignore = () => undefined;

function tagFrame(frame: HTMLDivElement, { id, props, unavailableKey }: State) {
  const bar = frame.firstElementChild;
  if (!bar) return;
  bar.setAttribute("data-testid", id);
  const parts: string[] = [];
  if (props.selectedCount > 0 && !unavailableKey && props.scopeKey && !props.archivedBucket && props.canFileSelection) parts.push("move");
  if (props.archivedBucket) parts.push("restore");
  if (props.showMarkDone) parts.push("mark");
  if (!props.archivedBucket) parts.push("archive");
  parts.push("delete", "done");
  const buttons = bar.querySelectorAll("button");
  for (const [index, button] of buttons.entries()) {
    const buttonId = `${id}-${parts[index]}`;
    button.dataset.testid = buttonId;
    if (!button.hasAttribute("data-popup-open")) continue;
    const label = button.getAttribute("aria-label");
    for (const tooltip of document.querySelectorAll('[data-slot="tooltip-content"][data-open]')) {
      if (tooltip.textContent === label) tooltip.setAttribute("data-testid", `${buttonId}-tooltip`);
    }
  }

  const menu = frame.querySelector('[data-slot="dropdown-menu-content"]');
  if (!menu) return;
  const items = [
    ...(props.scopeFolders.length ? props.scopeFolders.map((folder) => `folder-${folder.id}`) : ["no-folders"]),
    "create",
    ...(props.canRemoveFromFolder ? ["remove"] : []),
  ];
  for (const [index, item] of menu.querySelectorAll('[data-slot="dropdown-menu-item"]').entries()) {
    item.setAttribute("data-testid", `${id}-${items[index]}`);
  }
  menu.querySelector('[role="separator"]')?.setAttribute("data-testid", `${id}-separator`);
}

function Frame({ state, open }: { state: State; open: boolean }) {
  const { t } = useI18n();
  const frameRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const update = () => tagFrame(frame, state);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    update();

    if (open) {
      const trigger = frame.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
      if (trigger) {
        const box = trigger.getBoundingClientRect();
        const at = { bubbles: true, cancelable: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
        trigger.dispatchEvent(new PointerEvent("pointerdown", { ...at, pointerType: "mouse", buttons: 1 }));
        trigger.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1 }));
        trigger.dispatchEvent(new MouseEvent("mouseup", at));
      }
    }
    return () => observer.disconnect();
  }, [open, state]);

  return (
    <DirectionProvider direction={state.direction}>
      <div ref={frameRef} dir={state.direction} data-slot="dialog-content" data-testid={`${state.id}-frame`} style={{ width: state.width }}>
        <BulkActionBar
          {...state.props}
          unavailable={state.unavailableKey ? t(state.unavailableKey) : null}
          onMoveToFolder={ignore}
          onCreateFolderAndMove={ignore}
          onRemoveFromFolder={ignore}
          onRestore={ignore}
          onMarkDone={ignore}
          onArchive={ignore}
          onDelete={ignore}
          onDone={ignore}
        />
      </div>
    </DirectionProvider>
  );
}

function BulkFixture({ preview }: { preview?: Preview }) {
  const locale = useI18nStore((state) => state.locale);
  useEffect(() => {
    if (preview === "rtl") void useI18nStore.getState().setLocale("ar");
  }, [preview]);
  if (preview === "rtl" && locale !== "ar") return null;
  const states = preview ? [bulkActionBarPreviews[preview]] : bulkActionBarStates;
  return (
    <I18nProvider>
      <TooltipProvider delay={400} closeDelay={0} timeout={300}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, paddingBottom: preview ? 160 : 16 }}>
          {states.map((state) => <Frame key={state.id} state={state} open={preview !== undefined} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

export const BulkActionBarFixture = () => <BulkFixture />;
export const BulkActionBarOpenFixture = () => <BulkFixture preview="filled" />;
export const BulkActionBarEmptyMenuFixture = () => <BulkFixture preview="empty" />;
export const BulkActionBarRtlMenuFixture = () => <BulkFixture preview="rtl" />;
