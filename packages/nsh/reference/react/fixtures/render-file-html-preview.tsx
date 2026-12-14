import { useRef } from "react";

import { renderFileHtmlPreview } from "@/components/views/files/view/renderFileHtmlPreview";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { RENDER_FILE_HTML_PREVIEW_PATH, renderFileHtmlPreviewStates } from "../../../src/ui/render-file-html-preview.states";
import type { RenderFileHtmlPreviewState } from "../../../src/ui/render-file-html-preview.states";
import { Tag } from "./tag";

const ignore = () => undefined;

function State({ state }: { state: RenderFileHtmlPreviewState }) {
  const { t } = useI18n();
  const annotateWhenLoadedRef = useRef<string | null>(RENDER_FILE_HTML_PREVIEW_PATH);
  const htmlPreviewFrameRef = useRef<HTMLIFrameElement | null>(null);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
      <Tag id={state.id}>
        {renderFileHtmlPreview({
          fileAssets: {
            annotateWhenLoadedRef,
            htmlPreview: state.preview,
            htmlPreviewAnnotation: { isAnnotating: false, toggle: ignore },
            htmlPreviewFrameRef,
          },
          fileDocument: { fileContent: "" },
          tabs: { selectedFile: { path: RENDER_FILE_HTML_PREVIEW_PATH } },
          runtime: { isVSCode: false },
          t,
        })}
      </Tag>
    </div>
  );
}

export function RenderFileHtmlPreviewFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {renderFileHtmlPreviewStates.map((state) => (
          <State key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
