import { cleanup, Picker, View } from "nsh";
import type { JSX, PickFilesOptions } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { toast } from "./toast";

export type ProviderLogoImageControlProps = {
  preview: JSX.Element | null;
  exists?: boolean;
  busy?: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
  pickFiles?: typeof Picker.pickFiles;
  providerLogoFileProblem?: (file: File) => "type" | "size" | null;
  testID?: string;
};

const EXTENSIONS = ["png", "jpg", "jpeg", "webp", "svg"];
const MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
const MAX_BYTES = 1024 * 1024;

export function ProviderLogoImageControl(props: ProviderLogoImageControlProps) {
  let mounted = true;
  cleanup(() => { mounted = false; });
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const pick = async () => {
    const { onPick, providerLogoFileProblem } = props;
    const options: PickFilesOptions = {
      multiple: false,
      filters: [{ name: t("settings.providers.page.logo.title"), extensions: EXTENSIONS }],
      maxSize: MAX_BYTES,
    };
    const [selected] = await (props.pickFiles ? props.pickFiles(options) : Picker.pickFiles(options)).catch(() => []);
    if (!selected || !mounted) return;

    const { file } = selected;
    const supported = MIME_TYPES.includes(selected.type.trim().toLowerCase())
      || EXTENSIONS.includes(selected.name.toLowerCase().split(".").at(-1) ?? "");
    const problem = file && providerLogoFileProblem
      ? providerLogoFileProblem(file)
      : !supported ? "type" : selected.size <= 0 || selected.size > MAX_BYTES ? "size" : null;
    if (problem) {
      toast.error(t(problem === "type" ? "settings.providers.page.logo.error.type" : "settings.providers.page.logo.error.size"));
    } else if (file) {
      onPick(file);
    }
  };

  return (
    <View testID={props.testID} class="flex-row items-center gap-2">
      {props.preview ? (
        <View testID={part("preview")} class="size-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted">
          {props.preview}
        </View>
      ) : null}
      <Button
        testID={part("upload")}
        variant="outline"
        size="sm"
        class={FOCUS_FILL}
        disabled={props.busy}
        onPress={() => void pick()}
        label={t("settings.providers.page.logo.upload")}
      />
      {(props.exists ?? Boolean(props.preview)) ? (
        <Button
          testID={part("remove")}
          variant="ghost"
          size="sm"
          class={FOCUS_FILL}
          disabled={props.busy}
          onPress={props.onRemove}
          label={t("settings.providers.page.logo.remove")}
        />
      ) : null}
    </View>
  );
}
