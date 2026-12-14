import { useState } from "react";

import { CustomProviderModelRow } from "@/components/sections/providers/CustomProviderModelRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { customProviderModelRowStates } from "../../../src/ui/custom-provider-model-row.states";
import type { CustomProviderModelRowState } from "../../../src/ui/custom-provider-model-row.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const FIELDS = ["id", "name", "contextWindow", "maxOutputTokens", "inputPrice", "outputPrice", "cacheReadPrice", "cacheWritePrice", "variants"] as const;

function Row({ state }: { state: CustomProviderModelRowState }) {
  const [model, setModel] = useState(state.model);
  const [expanded, setExpanded] = useState(state.expanded);
  return (
    <CustomProviderModelRow
      model={model}
      errors={state.errors}
      expanded={expanded}
      onToggle={() => setExpanded((open) => !open)}
      onChange={(key, value) => setModel((current) => ({ ...current, [key]: value }))}
      onToggleCapability={(target, capability) => setModel((current) => ({
        ...current,
        [target]: current[target].includes(capability) ? current[target].filter((entry) => entry !== capability) : [...current[target], capability],
      }))}
      onToolsChange={(tools) => setModel((current) => ({ ...current, tools }))}
      onImageGenerationChange={(image) => setModel((current) => ({ ...current, type: image ? "image" : undefined }))}
      onRemove={state.removable ? () => undefined : undefined}
    />
  );
}

function tag(root: HTMLElement) {
  for (const { id, model } of customProviderModelRowStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const row = frame?.firstElementChild;
    if (!row) continue;
    const mark = (element: Element | null | undefined, name: string) => element?.setAttribute("data-testid", `${id}-${name}`);
    row.setAttribute("data-testid", id);
    const header = row.firstElementChild;
    const toggle = header?.querySelector("button[aria-expanded]");
    mark(toggle, "toggle");
    const labels = toggle?.querySelectorAll(":scope > span > span:first-child > span");
    mark(labels?.[0], "title");
    mark(labels?.[1], "id");
    mark(toggle?.querySelector(":scope > span > span:nth-child(2)"), "summary");
    mark(header?.querySelector(":scope > button:not([aria-expanded])"), "remove");
    const editor = row.children[1];
    if (!editor) continue;
    mark(editor, "editor");
    const inputs = [...editor.querySelectorAll("input[data-slot='input']")];
    FIELDS.forEach((key, index) => {
      const input = inputs[index];
      mark(input, `input-${key}`);
      mark(key === "variants" ? input?.parentElement : input?.parentElement, `field-${key}`);
      const error = input?.nextElementSibling;
      if (error?.tagName === "P") mark(error, `error-${key}`);
    });
    const blocks = [...editor.children];
    const capabilityBlocks = blocks.filter((block) => block.classList.contains("space-y-1") && block.querySelector("[aria-pressed]") && !block.querySelector("input"));
    (["inputCapabilities", "outputCapabilities"] as const).forEach((target, index) => {
      const block = capabilityBlocks[index];
      mark(block, target);
      block?.querySelectorAll("[aria-pressed]").forEach((check) => mark(check, `${target}-${check.textContent?.trim() ?? ""}`));
    });
    const checks = blocks.filter((block) => block.getAttribute("role") === "button");
    mark(checks[0], "image-generation");
    mark(checks[1], "tools");
    if (model.metadataSource === "models.dev" || model.metadataSource === "provider-api") mark(editor.querySelector(":scope > p"), "source");
  }
}

export function CustomProviderModelRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {customProviderModelRowStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="@container" style={{ width: state.width }}>
              <Row state={state} />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
