import { renderDraftTitle } from "@/components/chat/composer/input/ComposerDraftTitle";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { composerDraftTitleKeys, composerDraftTitleStates } from "../../../src/ui/composer-draft-title.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of composerDraftTitleStates) {
    const heading = root.querySelector(`[data-testid="${id}"]`);
    const project = heading?.querySelector(":scope > button, :scope > span.font-medium");
    if (!project) continue;

    project.setAttribute("data-testid", `${id}-project`);
    for (const [name, node] of [["prefix", project.previousSibling], ["suffix", project.nextSibling]] as const) {
      if (node?.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
      const span = document.createElement("span");
      span.dataset.testid = `${id}-${name}`;
      node.parentNode?.insertBefore(span, node);
      span.append(node);
    }
  }
}

function Fixture() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {composerDraftTitleStates.map((state) => {
        const { id, width, direction, projectLabel } = state;
        const heading = "key" in state.template ? t(composerDraftTitleKeys[state.template.key]) : state.template.text;
        return (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
            <h1 data-testid={id} className="text-center text-balance text-2xl font-normal tracking-tight text-foreground md:text-3xl">
              {renderDraftTitle(heading, projectLabel)}
            </h1>
          </div>
        );
      })}
      <Tagger apply={tag} />
    </div>
  );
}

export function ComposerDraftTitleFixture() {
  return <I18nProvider><Fixture /></I18nProvider>;
}
