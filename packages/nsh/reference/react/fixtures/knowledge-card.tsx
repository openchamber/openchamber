import { Icon } from "@/components/icon/Icon";
import { KnowledgeCard } from "@/components/session/project-context/KnowledgeCard";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { knowledgeCardStates } from "../../../src/ui/knowledge-card.states";
import type { KnowledgeCardState } from "../../../src/ui/knowledge-card.states";
import { Tag, Tagger } from "./tag";

const tagActions = (root: HTMLElement) => {
  for (const { id } of knowledgeCardStates) {
    const card = root.querySelector(`[data-testid="${id}"]`);
    card?.querySelector("button")?.parentElement?.setAttribute("data-testid", `${id}-actions`);
  }
};

function CardFrame({ state }: { state: KnowledgeCardState }) {
  const { t } = useI18n();
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <ul>
        <Tag id={state.id}>
          <KnowledgeCard
            entryId={state.entryId}
            selected={state.selected}
            label={state.label}
            onOpen={() => undefined}
            header={<span className="min-w-0 flex-1 truncate typography-ui-label font-medium text-foreground">{state.title}</span>}
            actions={state.actions ? (
              <button type="button" aria-label={t("dialog.common.actions.cancel")} className="inline-flex size-6 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-interactive-hover">
                <Icon name="close" className="size-4" />
              </button>
            ) : undefined}
            menuItems={state.menu ? [{ id: "delete", label: t("dialog.common.actions.cancel"), onSelect: () => undefined }] : undefined}
            footer={state.footer ? <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 typography-micro text-muted-foreground">{state.footer}</span> : undefined}
          >
            {state.body ? <p className="typography-meta text-muted-foreground">{state.body}</p> : undefined}
          </KnowledgeCard>
        </Tag>
      </ul>
    </div>
  );
}

export function KnowledgeCardFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagActions} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {knowledgeCardStates.map((state) => (
          <CardFrame key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
