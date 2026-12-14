import { cleanup, keymap, signal, Text, View } from "nsh";

import { PROVIDER_FALLBACK_ICON, providerSpriteName } from "@/components/sourceControl/providerIconSprite";
import type { ProviderIconVariant } from "@/components/sourceControl/providerIconSprite";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { ProviderIcon } from "../../src/ui/provider-icon";
import { providerIconStates } from "../../src/ui/provider-icon.states";
import type { ProviderIconState, ProviderIconTint } from "../../src/ui/provider-icon.states";

const TINT_CLASS: Record<ProviderIconTint, string> = {
  foreground: "text-foreground",
  muted: "text-muted-foreground",
};

const descriptorFor = (state: ProviderIconState): SourceControlProviderDescriptor => ({
  ...unknownProviderDescriptor(state.provider),
  icon: state.icon,
});

const markOf = (descriptor: SourceControlProviderDescriptor, variant: ProviderIconVariant): string => {
  const sprite = providerSpriteName(descriptor, variant);
  if (sprite) return `#oc-${sprite}`;
  if (descriptor.icon.path) return `path:${descriptor.icon.path}`;
  return `#oc-${PROVIDER_FALLBACK_ICON}`;
};

function Toggle(props: {
  id: string;
  label: string;
  text: string;
  pressed: () => boolean;
  onPress: () => void;
}) {
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);
  return (
    <View
      testID={props.id}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed() }}
      onPress={props.onPress}
      onFocusIn={() => {
        release();
        unbind = keymap.bind("enter", props.onPress, { forFocus: true, when: "always", overFocused: true });
      }}
      onFocusOut={release}
      class="rounded-[4px] border border-border px-[6px] py-[2px]"
    >
      <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{props.text}</Text>
    </View>
  );
}

function ProviderIconRow(props: { state: ProviderIconState }) {
  const variant = signal<ProviderIconVariant>(props.state.variant);
  const tint = signal<ProviderIconTint>(props.state.tint);
  const descriptor = descriptorFor(props.state);
  const mark = () => markOf(descriptor, variant());
  const toggleVariant = () => variant.set(variant() === "line" ? "fill" : "line");
  const toggleTint = () => tint.set(tint() === "muted" ? "foreground" : "muted");
  return (
    <View testID={`${props.state.id}-row`} class="flex-row items-center gap-2">
      <ProviderIcon
        testID={`${props.state.id}-icon`}
        descriptor={descriptor}
        variant={variant()}
        className={`${props.state.size} ${TINT_CLASS[tint()]}`}
      />
      <Text
        testID={`${props.state.id}-label`}
        class="shrink-0 text-[13.5px] leading-[20px] text-foreground"
        style={{ width: 220 }}
      >
        {props.state.label}
      </Text>
      <Text
        testID={`${props.state.id}-mark`}
        class="shrink-0 text-[12.5px] leading-[18px] text-muted-foreground"
        style={{ width: 260 }}
      >
        {mark()}
      </Text>
      <Toggle
        id={`${props.state.id}-variant-toggle`}
        label={`${props.state.label} fill variant`}
        text="Fill"
        pressed={() => variant() === "fill"}
        onPress={toggleVariant}
      />
      {props.state.tintToggle ? (
        <Toggle
          id={`${props.state.id}-tint-toggle`}
          label={`${props.state.label} tint`}
          text="Muted"
          pressed={() => tint() === "muted"}
          onPress={toggleTint}
        />
      ) : null}
    </View>
  );
}

export function ProviderIconFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-2 p-4 bg-background text-foreground antialiased">
      {providerIconStates.map((state) => (
        <ProviderIconRow state={state} />
      ))}
    </View>
  );
}
