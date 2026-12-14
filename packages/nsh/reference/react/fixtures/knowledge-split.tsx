import { KnowledgeSplit } from "@/components/session/project-context/KnowledgeSplit";
import { projectKnowledgeI18n } from "@/lib/i18n/messages/project-knowledge.i18n";

import { knowledgeSplitStates } from "../../../src/ui/knowledge-split.states";
import { Tagger } from "./tag";

function tagPanes(root: HTMLElement) {
  for (const { id, props } of knowledgeSplitStates) {
    const split = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    const list = split?.firstElementChild;
    const detail = split?.lastElementChild;
    split?.setAttribute("data-testid", id);
    list?.setAttribute("data-testid", `${id}-list`);
    list?.firstElementChild?.setAttribute("data-testid", `${id}-scroll`);
    detail?.setAttribute("data-testid", `${id}-detail`);
    if (props.detail === null) detail?.firstElementChild?.setAttribute("data-testid", `${id}-hint`);
  }
}

export function KnowledgeSplitFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={tagPanes} />
      {knowledgeSplitStates.map(({ id, width, height, direction, locale, props }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
          <KnowledgeSplit
            list={props.list.map((title, index) => (
              <div key={title} data-testid={`${id}-row-${index}`} className="flex h-6 items-center typography-ui-label">
                {title}
              </div>
            ))}
            detail={props.detail === null ? null : (
              <div data-testid={`${id}-entry`} className="flex h-6 items-center typography-ui-label">
                {props.detail}
              </div>
            )}
            emptyLabel={projectKnowledgeI18n[locale][props.emptyLabel]}
          />
        </div>
      ))}
    </div>
  );
}
