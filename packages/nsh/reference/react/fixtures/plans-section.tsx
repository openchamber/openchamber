import { useLayoutEffect, useState } from "react";

import { PlanProgressLabel, PlansSection } from "@/components/session/project-context/PlansSection";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useProjectContextStore } from "@/stores/useProjectContextStore";
import { useUIStore } from "@/stores/useUIStore";

import { fixturePlans, plansSectionStates, progressStates, projectForFrame } from "../../../src/ui/plans-section.states";
import { Tag, Tagger } from "./tag";

function SectionFixture({ state }: { state: (typeof plansSectionStates)[number] }) {
  const [pins, setPins] = useState(new Set(["first"]));
  return (
    <div
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ width: state.width }}
      onClickCapture={(event) => {
        if (!(event.target instanceof HTMLInputElement) || event.target.type !== "file") return;
        event.preventDefault();
        const file = new File([state.id === "plans-empty" ? "" : "# Fixture import\n\n## Steps\n\n- [ ] Verify"], "fixture.md", { type: "text/markdown" });
        if (state.id === "plans-no-results") file.text = async () => { throw new Error("Fixture read error"); };
        if (state.id === "plans-narrow") file.text = () => new Promise(() => undefined);
        const transfer = new DataTransfer();
        transfer.items.add(file);
        event.target.files = transfer.files;
        event.target.dispatchEvent(new Event("change", { bubbles: true }));
      }}
    >
      <Tag id={state.id}>
        <PlansSection
          projectRef={projectForFrame(state.id)}
          plans={state.empty ? [] : fixturePlans}
          query={state.query}
          pinnedPlanIds={pins}
          selectedPlanId={state.selectedPlanId}
          onOpenPlan={() => undefined}
          onTogglePinned={async (id, pinned) => {
            setPins((previous) => {
              const next = new Set(previous);
              if (pinned) next.add(id);
              else next.delete(id);
              return next;
            });
            return true;
          }}
          onPlanMoved={() => undefined}
        />
      </Tag>
    </div>
  );
}

function FixtureContent() {
  const { t, label } = useI18n();
  const mobile = useUIStore((state) => state.isMobile);
  const tag = (root: HTMLElement) => {
    for (const { id } of plansSectionStates) {
      const section = root.querySelector(`[data-testid="${id}"]`);
      if (!section) continue;
      const field = section.querySelector("textarea");
      field?.setAttribute("data-testid", `${id}-composer-input`);
      field?.parentElement?.setAttribute("data-testid", `${id}-composer`);
      [...section.querySelectorAll("button")].find((button) => button.textContent?.trim() === t("rightSidebar.contextNotesTodo.plans.create"))
        ?.setAttribute("data-testid", `${id}-composer-add`);
      [...section.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === t("rightSidebar.contextNotesTodo.plans.importFromFile"))
        ?.setAttribute("data-testid", `${id}-import`);
      section.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-empty`);
      for (const row of section.querySelectorAll("[data-knowledge-entry-id]")) {
        const rowId = `${id}-row-${row.getAttribute("data-knowledge-entry-id")}`;
        row.setAttribute("data-testid", rowId);
        row.querySelector(":scope > button")?.setAttribute("data-testid", `${rowId}-open`);
        row.querySelector("button[aria-pressed]")?.setAttribute("data-testid", `${rowId}-pin`);
        row.querySelector("button[aria-haspopup=menu]")?.setAttribute("data-testid", `${rowId}-more`);
        row.querySelector(":scope > button > span:nth-child(2)[title], :scope > button > span:nth-child(3)[title]")
          ?.setAttribute("data-testid", `${rowId}-progress`);
      }
    }
  };
  return (
    <>
      <Tagger apply={tag} />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <div className="flex gap-2">
          <Button data-testid="plans-set-ar" onClick={() => void useI18nStore.getState().setLocale("ar")}>{label("ar")}</Button>
          <Button data-testid="plans-set-mobile" aria-pressed={mobile} onClick={() => useUIStore.setState({ isMobile: !mobile })}>
            {t("rightSidebar.contextNotesTodo.plans.importFromFile")}
          </Button>
        </div>
        <div className="flex items-center gap-3">
          {progressStates.map(({ id, progress }) => <Tag key={id} id={id}><PlanProgressLabel progress={progress} /></Tag>)}
        </div>
        {plansSectionStates.map((state) => <SectionFixture key={state.id} state={state} />)}
      </div>
      <Toaster />
    </>
  );
}

export function PlanProgressLabelFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const ui = useUIStore.getState();
    const context = useProjectContextStore.getState();
    useUIStore.setState({ isMobile: false });
    useProjectContextStore.setState({
      createPlan: async (_project, { title }) => title === "Refused plan" ? null : { ...fixturePlans[0], id: "created", title },
      load: async () => undefined,
      movePlan: () => new Promise(() => undefined),
      deletePlan: async () => true,
    });
    setReady(true);
    return () => {
      useUIStore.setState(ui);
      useProjectContextStore.setState(context);
    };
  }, []);
  return ready ? <I18nProvider><TooltipProvider><FixtureContent /></TooltipProvider></I18nProvider> : null;
}
