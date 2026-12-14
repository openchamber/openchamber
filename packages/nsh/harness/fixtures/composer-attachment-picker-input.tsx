import { host, platform, Text, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { captureRuntimeInstance } from "../../src/state/runtime-switch";
import { AttachmentPickerInput } from "../../src/ui/composer-attachment-picker-input";
import type { AttachmentPickerInputHandle, AttachmentPickerInputObjectRef } from "../../src/ui/composer-attachment-picker-input";
import {
  attachmentPickerFixtureLocale,
  attachmentPickerLabelKey,
  composerAttachmentPickerInputStates,
  type AttachmentPickerInputState,
} from "../../src/ui/composer-attachment-picker-input.states";
import { probe } from "../probe";

function PickerFrame({ state }: { state: AttachmentPickerInputState }) {
  const { id, width, direction, disabled, props } = state;
  const ref: AttachmentPickerInputObjectRef = { current: null };
  const attach = (handle: AttachmentPickerInputHandle | null) => {
    ref.current = handle;
    return () => { if (ref.current === handle) ref.current = null; };
  };
  let draft = 1;
  const label = t(attachmentPickerLabelKey(state));

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <View
        testID={id}
        class="h-8 justify-center px-2 text-[13px] leading-5 focus-visible:bg-muted"
        role="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: disabled === true }}
        disabled={disabled}
        onFocusIn={probe(`${id}:focus`)}
        onPress={() => {
          probe(`${id}:press`)();
          const selection = ref.current?.click();
          if (state.replaceDraftOnFirstPick && draft === 1) draft++;
          void selection?.catch(probe(`${id}:error`));
        }}
      >
        <Text class="truncate text-start">{label}</Text>
      </View>
      <AttachmentPickerInput
        {...props}
        ref={state.callbackRef ? attach : ref}
        captureAttachmentTarget={() => {
          const origin = draft;
          const currentRuntime = captureRuntimeInstance();
          return () => currentRuntime() && draft === origin;
        }}
        onChange={async ({ target, currentTarget, oversizedFiles }) => {
          probe(`${id}:onChange`)();
          if (target !== currentTarget) return;
          const names = target.files.map((file) => file.name).join(",");
          probe(`${id}:files:${names}`)();
          for (const file of oversizedFiles) probe(`${id}:oversized:${file.name}:${file.type}:${file.size}`)();
          for (const file of target.files) {
            const bytes = new Uint8Array(await file.arrayBuffer());
            probe(`${id}:${file.name}:${file.type}:${bytes.join(",")}`)();
          }
        }}
      />
    </View>
  );
}

export function AttachmentPickerInputFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(attachmentPickerFixtureLocale);
  return () => locale() === attachmentPickerFixtureLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {composerAttachmentPickerInputStates.map((state) => <PickerFrame state={state} />)}
    </View>
  ) : null;
}
