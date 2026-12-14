import { SessionLeadSlot, SessionLeadToggle, SessionTreeChevron } from "@/components/session/sidebar/sessions/SessionRowChevrons";
import { I18nProvider } from "@/lib/i18n";

import { sessionRowChevronsStates } from "../../../src/ui/session-row-chevrons.states";
import type { SessionRowChevronsState } from "../../../src/ui/session-row-chevrons.states";
import { Tag } from "./tag";

const noop = () => undefined;

function Part({ state }: { state: SessionRowChevronsState }) {
  const { id, kind, expanded, avatar, withChevron, alwaysShowActions } = state;
  if (kind === "tree") return <Tag id={`${id}-control`}><SessionTreeChevron expanded={expanded} onToggle={noop} /></Tag>;
  if (kind === "toggle") {
    return (
      <span className="relative inline-flex h-3.5 w-3.5 shrink-0">
        <Tag id={`${id}-control`}><SessionLeadToggle expanded={expanded} onToggle={noop} /></Tag>
      </span>
    );
  }
  return (
    <Tag id={`${id}-control`}>
      <SessionLeadSlot
        sessionId={`${id}-session`}
        avatar={avatar}
        alwaysShowActions={alwaysShowActions}
        chevron={withChevron ? <Tag id={`${id}-toggle`}><SessionLeadToggle expanded={expanded} onToggle={noop} /></Tag> : null}
      />
    </Tag>
  );
}

export function SessionRowChevronsFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionRowChevronsStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <div data-testid={state.id} className="group flex h-7 items-center gap-1.5 px-2 typography-ui-label">
              <Part state={state} />
              <span className="min-w-0 flex-1 truncate">{state.label}</span>
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
