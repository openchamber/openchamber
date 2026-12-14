import { SelectionCommentInput } from "@/components/chat/message/SelectionCommentInput";
import { useCommentImagePaste } from "@/components/comments/useCommentImagePaste";
import { I18nProvider } from "@/lib/i18n";

import { selectionCommentInputStates } from "../../../src/ui/selection-comment-input.states";
import { Tag, Tagger } from "./tag";

function State({ value, fieldKey, opening }: { value: string; fieldKey: string; opening: boolean }) {
  const imagePaste = useCommentImagePaste();
  return <SelectionCommentInput value={value} fieldKey={fieldKey} opening={opening} imagePaste={imagePaste} onChange={() => undefined} onSubmit={() => undefined} onCancel={() => undefined} />;
}

const tagParts = (root: HTMLElement) => {
  for (const { id } of selectionCommentInputStates) {
    const buttons = root.querySelectorAll(`[data-testid="${id}-frame"] button`);
    buttons[0]?.setAttribute("data-testid", `${id}-cancel`);
    buttons[buttons.length - 1]?.setAttribute("data-testid", `${id}-attach`);
  }
};

export function SelectionCommentInputFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {selectionCommentInputStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <State {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
