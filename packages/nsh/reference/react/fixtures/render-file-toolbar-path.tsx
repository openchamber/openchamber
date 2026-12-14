import { renderFileToolbarPath } from "@/components/views/files/view/renderFileToolbarPath";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { RENDER_FILE_TOOLBAR_COPY_LABEL, renderFileToolbarPathStates } from "../../../src/ui/render-file-toolbar-path.states";
import { Tag } from "./tag";

export function RenderFileToolbarPathFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {renderFileToolbarPathStates.map(({ id, width, direction, path, copied, pathLabelCopies, showsPathLabel }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex h-8 items-center" style={{ width }}>
              <Tag id={id}>
                {renderFileToolbarPath({
                  clipboard: { copiedPath: copied, copyPath: async () => undefined },
                  fileKinds: { displaySelectedPath: path },
                  copyPathLabel: RENDER_FILE_TOOLBAR_COPY_LABEL,
                  pathLabelCopies,
                  showsPathLabel,
                })}
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
