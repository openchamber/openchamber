import { signal, Text, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { MobileSessionRenameForm } from "../../src/ui/mobile-session-rename-form";
import { mobileSessionRenameFormStates, translatedMobileRename } from "../../src/ui/mobile-session-rename-form.states";
import type { MobileSessionRenameFormState } from "../../src/ui/mobile-session-rename-form.states";
import { probe } from "../probe";

function RenameRow({ state }: { state: MobileSessionRenameFormState }) {
  const { id, width, height = 36, direction, props, ai } = state;
  const result = signal<string | null>(null);
  const submitted = probe(`${id}:onSubmit`);
  const cancelled = probe(`${id}:onCancel`);
  const run = probe(`${id}:aiRename`);
  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }}>
      {result() === null ? (
        <MobileSessionRenameForm
          {...props}
          testID={id}
          aiRename={ai ? { disabled: ai.disabled, pending: ai.pending ?? false, hint: t(ai.hintKey), run } : undefined}
          onSubmit={(title) => {
            submitted();
            probe(`${id}:submitted:${title}`)();
            result.set(title);
          }}
          onCancel={() => {
            cancelled();
            result.set(props.initialTitle);
          }}
        />
      ) : (
        <View testID={`${id}-result`} class="h-full min-w-0 justify-center pe-2" style={{ paddingStart: props.indent }}>
          <Text class="truncate text-[16px] leading-[23px] text-foreground">{result()}</Text>
        </View>
      )}
    </View>
  );
}

export function MobileSessionRenameTranslatedFixture() {
  const ready = signal(false);
  void showLocale("ar").then((loaded) => ready.set(loaded));
  return <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
    {ready() ? <RenameRow state={translatedMobileRename} /> : null}
  </View>;
}

export function MobileSessionRenameFormFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileSessionRenameFormStates.map((state) => <RenameRow state={state} />)}
    </View>
  );
}
