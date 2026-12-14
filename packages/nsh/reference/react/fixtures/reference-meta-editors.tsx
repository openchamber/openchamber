import { useLayoutEffect, useRef, useState } from "react";

import { LoadError, MetaRow, ReferenceAssigneesRow } from "@/components/references/ReferenceMetaEditors";
import { Checkbox } from "@/components/ui/checkbox";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as es } from "@/lib/i18n/messages/es";

import { referenceMetaEditorsStates } from "../../../src/ui/reference-meta-editors.states";
import type { ReferenceMetaEditorsState } from "../../../src/ui/reference-meta-editors.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const state of referenceMetaEditorsStates) {
    const row = root.querySelector(`[data-testid="${state.id}"]`);
    row?.querySelector(":scope > dt")?.setAttribute("data-testid", `${state.id}-label`);
    row?.querySelector(":scope > dd")?.setAttribute("data-testid", `${state.id}-value`);
    if (state.kind !== "assignees" || (state.props.control && state.props.control !== "null")) continue;
    row?.querySelectorAll(":scope > dd > span > span").forEach((person, index) => {
      person.setAttribute("data-testid", `${state.id}-person-${state.props.assignees[index].id}`);
    });
  }
}

function ControlCheckbox({ id, checked, disabled }: { id: string; checked?: boolean; disabled?: boolean }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(checked === true);
  const control = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const checkbox = control.current?.querySelector('[role="checkbox"]');
    checkbox?.setAttribute("data-testid", id);
    const mark = checkbox?.querySelector("svg");
    if (selected) mark?.setAttribute("data-testid", `${id}-mark`);
    else mark?.removeAttribute("data-testid");
  }, [selected, id]);
  return (
    <div ref={control} className="flex min-h-[18px] items-center">
      <Checkbox checked={selected} disabled={disabled} ariaLabel={t("sourceBoard.assignees.edit")} onChange={setSelected} />
    </div>
  );
}

function Row({ state }: { state: ReferenceMetaEditorsState }) {
  const { t } = useI18n();
  switch (state.kind) {
    case "meta":
      return <MetaRow label={t(state.props.label)}>{state.props.children}</MetaRow>;
    case "assignees": {
      const { assignees, control, checked, disabled } = state.props;
      const controls = {
        checkbox: <ControlCheckbox id={`${state.id}-checkbox`} checked={checked} disabled={disabled} />,
        loading: t("references.picker.loading"),
        null: null,
        false: false,
      };
      return <ReferenceAssigneesRow control={control && controls[control]} assignees={assignees} />;
    }
    case "error":
      return (
        <MetaRow label={t("references.picker.preview.checks")}>
          <LoadError error={state.props.error} />
        </MetaRow>
      );
  }
}

export function MetaRowFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    useI18nStore.setState({ locale: "es", dictionary: es });
  }, []);
  if (locale !== "es") return null;
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div className="flex flex-col items-start gap-3 p-4">
        {referenceMetaEditorsStates.map((state) => (
          <dl
            key={state.id}
            dir={state.direction}
            data-testid={state.id}
            className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-4"
            style={{ width: state.width }}
          >
            <Row state={state} />
          </dl>
        ))}
      </div>
    </I18nProvider>
  );
}
