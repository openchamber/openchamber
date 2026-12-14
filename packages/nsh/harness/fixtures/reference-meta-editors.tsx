import { host, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import es from "../../src/lib/i18n/catalogs/es.json";
import { t } from "../../src/lib/i18n";
import { Checkbox } from "../../src/ui/checkbox";
import { LoadError, MetaRow, ReferenceAssigneesRow } from "../../src/ui/reference-meta-editors";
import { referenceMetaEditorsStates } from "../../src/ui/reference-meta-editors.states";
import type { ReferenceMetaEditorsState } from "../../src/ui/reference-meta-editors.states";
import { probe } from "../probe";

function AssigneeControl({ state }: { state: Extract<ReferenceMetaEditorsState, { kind: "assignees" }> }): JSX.Element {
  const { control, checked, disabled } = state.props;
  switch (control) {
    case "checkbox": {
      const selected = signal(checked === true);
      const id = `${state.id}-checkbox`;
      return (
        <View class="min-h-[18px] flex-row items-center" onFocusIn={probe(`${id}:focus`)}>
          <Checkbox
            testID={id}
            ariaLabel={t("sourceBoard.assignees.edit")}
            disabled={disabled}
            checked={selected()}
            onChange={(value) => {
              selected.set(value);
              probe(`${id}:${value}`)();
            }}
          />
        </View>
      );
    }
    case "loading":
      return <Text>{t("references.picker.loading")}</Text>;
    case "null":
      return null;
    case "false":
      return false;
    default:
      return undefined;
  }
}

function Row({ state }: { state: ReferenceMetaEditorsState }) {
  switch (state.kind) {
    case "meta":
      return <MetaRow testID={state.id} label={t(state.props.label)}>{state.props.children}</MetaRow>;
    case "assignees":
      return (
        <ReferenceAssigneesRow
          testID={state.id}
          assignees={state.props.assignees}
          control={AssigneeControl({ state })}
        />
      );
    case "error":
      return (
        <MetaRow testID={state.id} label={t("references.picker.preview.checks")}>
          <LoadError error={state.props.error} />
        </MetaRow>
      );
  }
}

export function MetaRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({ es });
  setLocale("es");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {referenceMetaEditorsStates.map((state) => (
        <View
          testID={state.id}
          class="grid items-center gap-x-4"
          style={{
            width: state.width,
            direction: state.direction,
            gridTemplateColumns: "max-content minmax(0, 1fr)",
          }}
        >
          <Row state={state} />
        </View>
      ))}
    </View>
  );
}
