import { batch, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { InputRef, ViewRef } from "nsh";
import { Checkbox, Input } from "nsh/base";
import type { InputProps } from "nsh/base";

import type { Fields } from "@/components/sections/providers/machine-model-fields";
import { MODEL_CAPABILITIES } from "@/components/sections/providers/model-capabilities";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { SettingsCheckboxRow, SettingsStackedField } from "./settings-section";

export type MachineModelFieldsProps = {
  value: Fields;
  onChange: (value: Fields) => void;
  testID?: string;
};

const CAPABILITY_FIELDS = [
  ["input", "settings.providers.page.custom.models.inputCapabilities"],
  ["output", "settings.providers.page.custom.models.outputCapabilities"],
] as const;
const DEFAULT_CAPABILITIES = ["text"];
const PRICE_FIELDS = [
  ["inputPrice", "inputPrice"],
  ["outputPrice", "outputPrice"],
  ["cacheRead", "cacheReadPrice"],
  ["cacheWrite", "cacheWritePrice"],
] as const;

function Capability(props: {
  kind: (typeof MODEL_CAPABILITIES)[number];
  checked: boolean;
  onChange: (checked: boolean) => void;
  testID?: string;
}) {
  let box: ViewRef | undefined;
  const focused = signal(false);
  effect(() => {
    if (focused()) return keymap.bind("enter", () => {}, { forFocus: true, when: "always", overFocused: true });
  });

  return (
    <View
      testID={props.testID}
      class="min-h-6 shrink-0 flex-row items-center"
      role="none"
      focusable={false}
      onPress={() => {
        box?.focus();
        props.onChange(!props.checked);
      }}
    >
      <View class="shrink-0" onFocusIn={() => focused.set(true)} onFocusOut={() => focused.set(false)}>
        <Checkbox
          ref={(view) => { box = view; }}
          testID={props.testID && `${props.testID}-checkbox`}
          class="size-[13px] shrink-0"
          checked={props.checked}
          accessibilityLabel={props.kind}
          onChange={({ checked }) => props.onChange(checked)}
          indicatorClass="size-[13px] items-center justify-center rounded-[2px] border border-machine-capability-border bg-machine-capability-bg hover:border-machine-capability-border-hover checked:border-machine-capability-accent checked:bg-machine-capability-accent"
          indicator={props.checked ? <Icon name="check" class="size-3 text-machine-capability-mark" /> : undefined}
        />
      </View>
      <Text class="whitespace-pre text-[16px] leading-6 text-foreground antialiased">{` ${props.kind}`}</Text>
    </View>
  );
}

type ModelInputProps = Pick<InputProps,
  "testID" | "role" | "value" | "defaultValue" | "keyboardType" | "onChange" | "onFocus" | "onBlur" |
  "accessibilityState" | "accessibilityValue" | "accessibilityActions" | "onAccessibilityAction"
> & {
  onStep?: (amount: number) => void;
};

function ModelInput(props: ModelInputProps) {
  const onStep = props.onStep;
  let input: InputRef | undefined;
  return (
    <View class="group relative w-full min-w-0">
      <Input
        ref={(view) => { input = view; }}
        testID={props.testID}
        role={props.role}
        value={props.value}
        defaultValue={props.defaultValue}
        keyboardType={props.keyboardType}
        accessibilityState={props.accessibilityState}
        accessibilityValue={props.accessibilityValue}
        accessibilityActions={props.accessibilityActions}
        onAccessibilityAction={props.onAccessibilityAction}
        onChange={props.onChange}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
        submitBehavior="submit"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        class={`${FIELD_SURFACE} h-8 w-full min-w-0 ps-2.5 ${onStep ? "pe-[25px]" : "pe-2.5"} py-1 text-[13.5px] leading-[20px] focus:hover:bg-field-bg`}
      />
      <FieldEdges radius={7} />
      {onStep && (
        <View class="absolute inset-y-1 end-2.5 hidden w-[15px] group-hover:flex group-focus-within:flex" accessibilityElementsHidden>
          {([["arrow-up-s", 1], ["arrow-down-s", -1]] as const).map(([icon, amount]) => (
            <View
              class="flex-1 items-center justify-center bg-muted text-muted-foreground hover:bg-interactive-hover active:bg-interactive-active"
              focusable={false}
              onPress={() => {
                input?.focus();
                onStep(amount);
              }}
            >
              <Icon name={icon} class="size-3" />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const NUMBER_DRAFT = /^-?(?:(?:\d+(?:[.,]\d*)?|[.,]\d*)(?:[eE][+-]?\d*)?)?$/;
const NUMBER_VALUE = /^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/;

function readPrice(text: string): number | null {
  const number = Number(text.replace(",", "."));
  return NUMBER_VALUE.test(text) && Number.isFinite(number) ? number : null;
}

function PriceInput(props: { value?: number | null; onChange: (value: number | null) => void; testID?: string }) {
  const draft = signal("");
  const focused = signal(false);
  const value = () => props.value ?? null;
  const text = () => {
    const current = value();
    return focused() && readPrice(draft()) === current ? draft() : current === null ? "" : String(current);
  };
  const change = (next: string) => {
    const parsed = readPrice(next);
    batch(() => {
      draft.set(next);
      if (parsed !== value()) props.onChange(parsed);
    });
  };
  const step = (amount: number) => {
    const current = value();
    if (current !== null && current <= 0 && amount < 0) return;
    if (current === null || current < 0) {
      change(current === null ? String(Math.max(0, amount)) : "0");
      return;
    }
    const [digits, exponent = "0"] = String(current).split("e");
    const places = Math.min(100, Math.max(0, (digits.split(".")[1]?.length ?? 0) - Number(exponent)));
    change(String(Number(Math.max(0, current + amount).toFixed(places))));
  };

  effect(() => {
    if (!focused()) return;
    const options = { forFocus: true, when: "always", overFocused: true } as const;
    const up = keymap.bind("up", () => step(1), options);
    const down = keymap.bind("down", () => step(-1), options);
    return () => { up(); down(); };
  });

  return (
    <ModelInput
      testID={props.testID}
      role="spinbutton"
      keyboardType="decimal-pad"
      value={text()}
      onStep={step}
      accessibilityState={{ invalid: (value() ?? 0) < 0 }}
      accessibilityValue={{ min: 0, now: value() ?? undefined }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ actionName }) => {
        if (actionName === "increment") step(1);
        if (actionName === "decrement") step(-1);
      }}
      onFocus={() => batch(() => {
        draft.set(text());
        focused.set(true);
      })}
      onBlur={() => focused.set(false)}
      onChange={({ value: next }) => {
        if (NUMBER_DRAFT.test(next)) change(next);
      }}
    />
  );
}

export function MachineModelFields(props: MachineModelFieldsProps) {
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const patch = (change: Partial<Fields>) => props.onChange({ ...props.value, ...change });
  const initialVariants = untracked(() => props.value.variants?.join(", "));

  return (
    <View testID={props.testID} class="w-full gap-2">
      <SettingsCheckboxRow
        testID={id("tools")}
        label={t("settings.providers.page.custom.models.tools")}
        checked={props.value.tools ?? true}
        onChange={(tools: boolean) => patch({ tools })}
      />
      <SettingsCheckboxRow
        testID={id("image-generation")}
        label={t("settings.providers.page.custom.models.imageGeneration")}
        checked={props.value.type === "image"}
        onChange={(checked: boolean) => patch({ type: checked ? "image" : "chat" })}
      />
      {CAPABILITY_FIELDS.map(([field, label]) => {
        const picked = () => props.value[field] ?? DEFAULT_CAPABILITIES;
        return (
          <View testID={id(field)}>
            <SettingsStackedField label={t(label)}>
              <View class="min-w-0 w-full flex-row flex-wrap gap-2">
                {MODEL_CAPABILITIES.map((kind) => (
                  <Capability
                    testID={id(`${field}-${kind}`)}
                    kind={kind}
                    checked={picked().includes(kind)}
                    onChange={(checked) => patch({ [field]: checked ? [...picked(), kind] : picked().filter((entry) => entry !== kind) })}
                  />
                ))}
              </View>
            </SettingsStackedField>
          </View>
        );
      })}
      {PRICE_FIELDS.map(([field, key]) => (
        <View testID={id(`${field}-row`)}>
          <SettingsStackedField label={t(`settings.providers.page.custom.models.${key}`)}>
            <PriceInput testID={id(field)} value={props.value[field]} onChange={(price) => patch({ [field]: price })} />
          </SettingsStackedField>
        </View>
      ))}
      <View testID={id("variants-row")}>
        <SettingsStackedField label={t("settings.providers.page.custom.models.variantsLabel")}>
          <ModelInput
            testID={id("variants")}
            role="textbox"
            defaultValue={initialVariants}
            onChange={({ value }) => patch({ variants: value.split(",").map((part) => part.trim()).filter(Boolean) })}
          />
        </SettingsStackedField>
      </View>
    </View>
  );
}
