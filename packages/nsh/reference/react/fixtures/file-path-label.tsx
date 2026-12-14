import { Icon } from "@/components/icon/Icon";
import { FilePathLabel } from "@/components/views/files/FilePathLabel";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { filePathLabelStates } from "../../../src/ui/file-path-label.states";
import { Tag } from "./tag";

function FilePathLabelStates() {
  const { t } = useI18n();
  return (
    <div className="flex w-[352px] max-w-[100vw] flex-col items-start gap-3 p-4 text-[16px] leading-6 antialiased">
      {filePathLabelStates.map(({ id, width, direction, props, trailing, localizedTitle }) => (
        <div key={id} dir={direction ?? "ltr"} data-testid={`${id}-frame`} className="flex max-w-full" style={{ width }}>
          <Tag id={id}>
            <FilePathLabel
              {...props}
              title={localizedTitle ? t("filesView.editor.copyFilePathTitle", { path: props.path }) : props.title}
              trailing={trailing ? <Icon data-testid={`${id}-trailing`} name="file-copy" className="size-3 shrink-0" /> : undefined}
            />
          </Tag>
        </div>
      ))}
    </div>
  );
}

export function FilePathLabelFixture() {
  return <I18nProvider><FilePathLabelStates /></I18nProvider>;
}
