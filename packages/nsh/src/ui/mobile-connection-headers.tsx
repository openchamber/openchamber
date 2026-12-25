import { Text, View } from "nsh";
import { Input } from "nsh/base";

import type { MobileHeaderDraft } from "@/apps/mobileRequestHeaders";
import { mobileInputKeyboardProps } from "@/apps/mobileConnectionUi";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { FieldEdges } from "./input/input";

export type MobileConnectionHeadersProps = {
  value: MobileHeaderDraft[];
  onChange: (value: MobileHeaderDraft[]) => void;
  disabled?: boolean;
  testID?: string;
};

const FIELD_INPUT =
  "h-full w-full rounded-lg bg-field-bg px-3 text-[16px] text-foreground placeholder:text-muted-foreground shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

function HeaderField(props: {
  testID?: string;
  value: string;
  label: string;
  masked?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <View class="group relative h-10 w-full rounded-lg" style={{ direction: "ltr" }}>
      <Input
        testID={props.testID}
        value={props.value}
        placeholder={props.label}
        accessibilityLabel={props.label}
        accessibilityState={{ disabled: props.disabled === true }}
        masked={props.masked}
        readonly={props.disabled}
        disabled={props.disabled}
        autoCapitalize="none"
        autoCorrect={mobileInputKeyboardProps.autoCorrect !== "off"}
        autoComplete={mobileInputKeyboardProps.autoComplete}
        onChange={({ value }) => props.onChange(value)}
        submitBehavior="submit"
        class={FIELD_INPUT}
      />
      <FieldEdges radius={9} />
    </View>
  );
}

export function MobileConnectionHeaders(props: MobileConnectionHeadersProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const update = (headerId: string, patch: Partial<Pick<MobileHeaderDraft, "name" | "value">>) =>
    props.onChange(props.value.map((item) => (item.id === headerId ? { ...item, ...patch } : item)));
  return (
    <View
      testID={props.testID}
      role="group"
      accessibilityLabel={t("settings.remoteInstances.direct.headers.title")}
      accessibilityState={{ disabled: props.disabled === true }}
      class="min-w-0 gap-2"
    >
      <Text testID={id("title")} class="px-1 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
        {t("settings.remoteInstances.direct.headers.title")}
      </Text>
      <Text testID={id("hint")} class="px-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
        {t("mobile.connect.headers.hint")}
      </Text>
      <Each of={props.value} key={(header) => header.id}>
        {(header, index) => (
          <View testID={id(`header-${index()}`)} class="flex-row items-start gap-2">
            <View class="min-w-0 flex-1 gap-2">
              <HeaderField
                testID={id(`name-${index()}`)}
                value={header().name}
                label={t("settings.remoteInstances.direct.headers.field.namePlaceholder")}
                disabled={props.disabled}
                onChange={(name) => update(header().id, { name })}
              />
              <HeaderField
                testID={id(`value-${index()}`)}
                value={header().value}
                label={t("settings.remoteInstances.direct.headers.field.valuePlaceholder")}
                masked
                disabled={props.disabled}
                onChange={(value) => update(header().id, { value })}
              />
            </View>
            <Button
              testID={id(`remove-${index()}`)}
              variant="ghost"
              size="icon"
              class="size-10"
              disabled={props.disabled}
              accessibilityLabel={t("settings.remoteInstances.direct.headers.removeAria")}
              onPress={() => props.onChange(props.value.filter((item) => item.id !== header().id))}
            >
              <Icon name="close" class="size-4" />
            </Button>
          </View>
        )}
      </Each>
      <Button
        testID={id("add")}
        variant="outline"
        class="self-start"
        disabled={props.disabled}
        onPress={() => props.onChange([...props.value, { id: crypto.randomUUID(), name: "", value: "" }])}
      >
        <Icon name="add" class="size-4" />
        <Text>{t("settings.remoteInstances.direct.headers.actions.add")}</Text>
      </Button>
    </View>
  );
}
