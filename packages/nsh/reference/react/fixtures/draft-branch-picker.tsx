import * as React from "react";

import { DraftBranchPicker } from "@/components/chat/composer/ui/DraftBranchPicker";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  DRAFT_BRANCH_SHORTCUT,
  draftBranchPickerStates,
  draftBranchRoot,
  draftBranchSpaces,
  draftBranchWorktrees,
  longDraftBranchWorktrees,
} from "../../../src/ui/draft-branch-picker.states";
import type { DraftBranchPickerState } from "../../../src/ui/draft-branch-picker.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

function tagParts(root: HTMLElement, labels: { quick: string; custom: string; space: string }) {
  for (const state of draftBranchPickerStates) {
    root.querySelector(`[data-testid="${state.id}-frame"] button`)?.setAttribute("data-testid", state.id);
  }
  const dialog = document.querySelector('[role="dialog"][data-slot], [role="dialog"]');
  const panel = dialog?.querySelector('[data-slot="command"]');
  const owner = draftBranchPickerStates.find((state) => root.querySelector(`[data-testid="${state.id}-frame"] button[aria-expanded="true"]`));
  if (!panel || !owner) return;
  panel.setAttribute("data-testid", `${owner.id}-panel`);
  panel.querySelector("input")?.setAttribute("data-testid", `${owner.id}-panel-search`);
  panel.querySelector('[role="listbox"]')?.setAttribute("data-testid", `${owner.id}-panel-list`);
  panel.querySelector('[role="status"]')?.setAttribute("data-testid", `${owner.id}-panel-empty`);
  for (const button of panel.querySelectorAll("button")) {
    const role = Object.entries(labels).find(([, label]) => button.textContent?.trim() === label)?.[0];
    if (role) button.setAttribute("data-testid", `${owner.id}-panel-new-${role}`);
  }
  const rows = Array.from(panel.querySelectorAll('[role="listbox"] [data-index]'));
  rows.forEach((row) => {
    const index = row.getAttribute("data-index");
    const item = row.firstElementChild;
    if (!item) return;
    item.setAttribute("data-testid", `${owner.id}-panel-${item.getAttribute("role") === "option" ? "row" : "heading"}-${index}`);
  });
}

function Case({ state: s, owner, setOwner, composer }: {
  state: DraftBranchPickerState;
  owner: string | null;
  setOwner: React.Dispatch<React.SetStateAction<string | null>>;
  composer: React.RefObject<HTMLInputElement | null>;
}) {
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  return (
    <DraftBranchPicker
      open={owner === s.id}
      onOpenChange={(open) => setOwner((before) => open ? s.id : before === s.id ? null : before)}
      triggerRef={triggerRef}
      getComposerInput={() => composer.current}
      selectedValue={s.selectedValue}
      selectedDirectory={s.selectedDirectory}
      selectedBranchLabel={s.selectedBranchLabel}
      selectedBranchIsKnown={s.selectedBranchIsKnown}
      selectedIsSpace={s.selectedIsSpace}
      selectedIsWorktree={s.selectedIsWorktree}
      hasUncommittedChanges={s.hasUncommittedChanges}
      labelFolded={s.labelFolded}
      labelClassName=""
      shortcut={DRAFT_BRANCH_SHORTCUT}
      projectRootBranchOption={draftBranchRoot}
      worktreeBranchOptions={s.longList ? longDraftBranchWorktrees : draftBranchWorktrees}
      spaceBranchOptions={s.spaces ? draftBranchSpaces : []}
      remote={s.remote ? { ...s.remote, onCreateWorktree: noop } : null}
      onSelect={noop}
      onRefresh={noop}
      onCreateQuickWorktree={noop}
      onCreateCustomWorktree={noop}
      onCreateSpace={noop}
    />
  );
}

export function DraftBranchPickerFixture() {
  return (
    <I18nProvider><FixtureContent /></I18nProvider>
  );
}

function FixtureContent() {
  const [owner, setOwner] = React.useState<string | null>("branch-picker-open");
  const composer = React.useRef<HTMLInputElement>(null);
  const { t } = useI18n();
  React.useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "b" || (!event.metaKey && !event.ctrlKey)) return;
      event.preventDefault();
      setOwner("branch-picker-deep");
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  return (
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={(root) => tagParts(root, { quick: t("chat.chatInput.worktreeQuick"), custom: t("chat.chatInput.worktreeCustom"), space: t("spaces.picker.new") })} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {draftBranchPickerStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex", alignItems: "center" }}>
              <Case state={state} owner={owner} setOwner={setOwner} composer={composer} />
            </div>
          ))}
          <input ref={composer} data-testid="branch-picker-composer" style={{ height: 32, width: 200 }} />
        </div>
      </TooltipProvider>
  );
}
