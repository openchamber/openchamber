import * as React from "react";

import { ReferenceMarkdownEditor } from "@/components/references/ReferenceMarkdownEditor";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { referenceMarkdownEditorStates } from "../../../src/ui/reference-markdown-editor.states";
import type { ReferenceMarkdownEditorState } from "../../../src/ui/reference-markdown-editor.states";
import { Tag } from "./tag";

function EditorFrame({ state }: { state: ReferenceMarkdownEditorState }) {
  const { t } = useI18n();
  const [value, setValue] = React.useState(state.props.value);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <Tag id={state.id}>
        <ReferenceMarkdownEditor
          {...state.props}
          value={value}
          placeholder={t(state.placeholderKey)}
          aria-label={state.labelKey ? t(state.labelKey) : undefined}
          onChange={setValue}
          onSubmit={() => undefined}
          onCancel={() => undefined}
        />
      </Tag>
    </div>
  );
}

export function ReferenceMarkdownEditorFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {referenceMarkdownEditorStates.map((state) => (
          <EditorFrame key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
