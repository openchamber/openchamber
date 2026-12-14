import { MobileRowChevron, MobileShowControl, MobileSwipeAction, MobileTwoLineLayout } from "@/apps/mobileSidebar/mobileRowParts";
import { I18nProvider } from "@/lib/i18n";

import { MOBILE_ROW_HEIGHT, mobileRowPartsStates } from "../../../src/ui/mobile-row-parts.states";
import type { MobileRowPartsState } from "../../../src/ui/mobile-row-parts.states";
import { Tag, Tagger } from "./tag";

const ignore = () => undefined;

const tagParts = (fixture: HTMLElement) => {
  for (const state of mobileRowPartsStates) {
    if (state.kind === "swipe") fixture.querySelector(`[data-testid="${state.id}-frame"] button`)?.setAttribute("data-testid", state.id);
    const root = fixture.querySelector(`[data-testid="${state.id}"]`);
    if (state.kind === "two-line" && state.selectable) root?.querySelector("button")?.setAttribute("data-testid", `${state.id}-select`);
    if (state.kind === "show") {
      const buttons = [...(root?.querySelectorAll("button") ?? [])];
      if (state.more) buttons.shift()?.setAttribute("data-testid", `${state.id}-more`);
      if (state.fewer) buttons.shift()?.setAttribute("data-testid", `${state.id}-fewer`);
    }
  }
};

function Part({ state }: { state: MobileRowPartsState }) {
  switch (state.kind) {
    case "chevron":
      return <MobileRowChevron expanded={state.expanded} kind={state.chevronKind} label={state.label} onToggle={ignore} />;
    case "two-line":
      return (
        <MobileTwoLineLayout
          indent={state.indent}
          onSelect={state.selectable ? ignore : undefined}
          ariaLabel={state.title}
          chevron={state.chevron ? <MobileRowChevron expanded={false} kind="session" label={state.title} onToggle={ignore} /> : null}
          firstLine={<span className="min-w-0 flex-1 truncate text-sm leading-5 text-foreground">{state.title}</span>}
          secondLine={state.detail ? <span className="min-w-0 truncate text-xs leading-4">{state.detail}</span> : null}
          secondLineEnd={state.end ? <span className="text-xs leading-4 text-muted-foreground">{state.end}</span> : undefined}
        />
      );
    case "swipe":
      return (
        <div style={{ display: "flex", height: MOBILE_ROW_HEIGHT, width: "100%" }}>
          <MobileSwipeAction icon={state.icon} label={state.label} revealed tone={state.tone} armed={state.armed} disabled={state.disabled} onClick={ignore} />
        </div>
      );
    case "show":
      return <MobileShowControl more={state.more} fewer={state.fewer} hiddenNodes={[]} indent={state.indent} onShow={ignore} />;
  }
}

export function MobileRowChevronFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobileRowPartsStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex" }}>
            {state.kind === "swipe" ? (
              <Part state={state} />
            ) : (
              <Tag id={state.id}>
                <Part state={state} />
              </Tag>
            )}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
