import { useLayoutEffect } from "react";

import { EditorTreeColumn } from "@/components/layout/EditorTreeColumn";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { COLUMN_WIDTH, editorTreeColumnStates, FILE_NAME, FRAME_HEIGHT, RTL_FILE_NAME } from "../../../src/ui/editor-tree-column.states";
import { Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id } of editorTreeColumnStates) {
    const column = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    column?.setAttribute("data-testid", id);
    const grip = column?.querySelector(':scope > [role="separator"]');
    grip?.setAttribute("data-testid", `${id}-grip`);
    grip?.previousElementSibling?.setAttribute("data-testid", `${id}-edge`);
  }
}

function States() {
  const { t } = useI18n();
  useLayoutEffect(() => {
    useUIStore.getState().setContextEditorTreeWidth(COLUMN_WIDTH);
  }, []);

  return (
    <div className="flex w-max flex-col items-start gap-3 bg-background px-16 py-4 text-foreground">
      {editorTreeColumnStates.map(({ id, width, direction, props, child }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex bg-muted/30" style={{ width, height: FRAME_HEIGHT }}>
          <EditorTreeColumn {...props}>
            {child === "file" ? (
              <button
                type="button"
                data-testid={`${id}-file`}
                className="flex h-7 w-full items-center px-2 text-[13px] leading-5"
                aria-label={FILE_NAME}
              >
                {FILE_NAME}
              </button>
            ) : child && (
              <div data-testid={`${id}-label`} className="px-2 text-[13px] leading-5">
                {child === "long" ? t("filesView.editor.binaryFileDescription") : child === "loading" ? t("filesView.state.loading") : RTL_FILE_NAME}
              </div>
            )}
          </EditorTreeColumn>
        </div>
      ))}
      <Tagger apply={tagParts} />
    </div>
  );
}

export function EditorTreeColumnFixture() {
  return <I18nProvider><States /></I18nProvider>;
}
