import { ApplyPatchFileButtons } from "@/components/chat/message/parts/ApplyPatchFileButtons";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { APPLY_PATCH_DIRECTORY, APPLY_PATCH_OPEN_DIFF_LABEL_KEY, applyPatchFileButtonsStates } from "../../../src/ui/apply-patch-file-buttons.states";
import type { ApplyPatchFileButtonsState } from "../../../src/ui/apply-patch-file-buttons.states";
import { Tagger } from "./tag";

const noop = () => undefined;

function tagFiles(root: HTMLElement) {
  for (const state of applyPatchFileButtonsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    Array.from(frame?.children ?? []).forEach((child, index) => child.setAttribute("data-testid", `${state.id}-file-${index}`));
  }
}

function Case({ state }: { state: ApplyPatchFileButtonsState }) {
  const { t } = useI18n();
  return (
    <ApplyPatchFileButtons
      animate={state.animate}
      currentDirectory={APPLY_PATCH_DIRECTORY}
      metadata={{ files: state.files }}
      openDiffLabel={t(APPLY_PATCH_OPEN_DIFF_LABEL_KEY)}
      showFileIcons={state.showFileIcons}
      textClassName={state.textClassName}
      onFileClick={state.openable ? noop : undefined}
    />
  );
}

export function ApplyPatchFileButtonsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagFiles} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {applyPatchFileButtonsStates.map((state) => (
            <div
              key={state.id}
              dir={state.direction}
              data-testid={`${state.id}-frame`}
              className="typography-ui-label"
              style={{ width: state.width, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}
            >
              <Case state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
