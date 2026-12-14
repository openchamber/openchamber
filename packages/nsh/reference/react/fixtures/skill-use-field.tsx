import { DirectionProvider } from "@base-ui/react/direction-provider";
import React from "react";

import { SkillUseField } from "@/components/sections/skills/SkillUseField";
import { Toaster } from "@/components/ui/sonner";
import { formatMessage, I18nProvider, useI18nStore } from "@/lib/i18n";
import type { I18nKey } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { applySkillSwitch } from "@/stores/skillSwitch";
import { useSkillsStore } from "@/stores/useSkillsStore";

import {
  skillUseFieldColumns, skillUseFieldErrorID, skillUseFieldOptions, skillUseFieldStates,
} from "../../../src/ui/skill-use-field.states";
import type { SkillUseFieldState } from "../../../src/ui/skill-use-field.states";

const hintKeys = {
  info: "settings.skills.page.use.info",
  auto: "settings.skills.page.use.autoHint",
  manual: "settings.skills.page.field.disableModelInvocationHint",
  off: "settings.skills.page.switch.offHint",
} satisfies Record<"info" | typeof skillUseFieldOptions[number], I18nKey>;

function installStore() {
  const policiesByDirectory = Object.fromEntries(skillUseFieldStates.flatMap(({ props, switchState }) =>
    switchState ? [[props.directory, switchState.rule ? [switchState.rule] : []] as const] : [],
  ));
  useSkillsStore.setState({
    policiesByDirectory,
    setSkillEnabled: async (skill, enabled, directory) => {
      const state = skillUseFieldStates.find(({ props }) => props.directory === directory);
      if (!state || state.write === "fail") return false;
      if (state.write === "pending") return new Promise<boolean>(() => {});
      const key = state.props.directory;
      useSkillsStore.setState(({ policiesByDirectory: current }) => {
        const policies = current[key] ?? [];
        const rulePath = state.switchState?.rule?.path ?? `${key}/opencode.json`;
        return { policiesByDirectory: { ...current, [key]: applySkillSwitch(policies, skill.id, enabled, [rulePath]) } };
      });
      return true;
    },
  });
}

function tagFixture(root: HTMLElement) {
  const tag = (el: Element | null | undefined, id: string) => {
    if (el && el.getAttribute("data-testid") !== id) el.setAttribute("data-testid", id);
  };
  const { dictionary } = useI18nStore.getState();
  const openHints = [...document.querySelectorAll('[data-slot="tooltip-content"][data-open]')];
  const tagHint = (trigger: Element, id: string, key: I18nKey) => {
    if (!trigger.matches('[data-popup-open], [aria-expanded="true"], :hover, :focus')) return;
    const text = formatMessage(dictionary, key);
    const index = openHints.findIndex((hint) => hint.textContent === text);
    if (index < 0) return;
    const [popup] = openHints.splice(index, 1);
    tag(popup, id);
  };
  for (const { id } of skillUseFieldStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    if (!frame) continue;
    const info = frame.querySelector("button[aria-expanded]");
    if (info) {
      const infoID = `${id}-info`;
      tag(info, infoID);
      tagHint(info, `${infoID}-tooltip`, hintKeys.info);
    }
    const choices = frame.querySelector('[role="group"]');
    tag(choices, `${id}-choices`);
    choices?.querySelectorAll<HTMLButtonElement>("button[aria-pressed]").forEach((chip, index) => {
      const option = skillUseFieldOptions[index];
      const chipID = `${id}-${option}`;
      const trigger = chip.closest('[data-slot="tooltip-trigger"]');
      tag(chip, chipID);
      if (trigger && trigger !== chip) tag(trigger, `${chipID}-hint-trigger`);
      if (trigger) tagHint(trigger, `${chipID}-tooltip`, hintKeys[option]);
    });
  }
  const error = root.querySelector('[data-sonner-toast][data-type="error"]');
  tag(error, skillUseFieldErrorID);
  tag(error?.querySelector("[data-icon]"), `${skillUseFieldErrorID}-icon`);
  tag(error?.querySelector("[data-title]"), `${skillUseFieldErrorID}-title`);
  tag(error?.querySelector("[data-button]"), `${skillUseFieldErrorID}-action`);
  tag(error?.querySelector("[data-close-button]"), `${skillUseFieldErrorID}-close`);
}

function SkillUseFrame({ state }: { state: SkillUseFieldState }) {
  const { id, width, direction, props } = state;
  const [manual, setManual] = React.useState(props.manual);
  return (
    <DirectionProvider direction={direction}>
      <div className="@container" data-testid={id} dir={direction} style={{ width }}>
        <SkillUseField {...props} manual={manual} onManualChange={setManual} />
      </div>
    </DirectionProvider>
  );
}

export function SkillUseFieldFixture() {
  const params = new URLSearchParams(location.search);
  const columns = skillUseFieldColumns(params.get("state") ?? location.hash.slice(1));
  React.useState(() => {
    if (params.get("locale") !== "en") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    installStore();
  });
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tag = () => tagFixture(root);
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["data-open", "data-popup-open", "aria-expanded"],
    });
    return () => observer.disconnect();
  }, []);
  return (
    <I18nProvider>
      <div dir="ltr" className="flex items-start gap-4 bg-background p-4 text-foreground" style={{ paddingTop: columns.length === 1 ? 88 : 16 }}>
        {columns.map((column) => (
          <div key={column[0].id} className="flex flex-col items-start gap-3">
            {column.map((state) => <SkillUseFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      <Toaster />
    </I18nProvider>
  );
}
