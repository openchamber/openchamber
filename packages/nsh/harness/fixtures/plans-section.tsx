import { signal, Text, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { label, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PlanProgressLabel, PlansSection } from "../../src/ui/plans-section";
import { fixturePlans, plansSectionStates, progressStates, projectForFrame } from "../../src/ui/plans-section.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function SectionFixture(props: { state: (typeof plansSectionStates)[number] }) {
  const state = props.state;
  const pins = signal(new Set(["first"]));
  const pending = signal(new Set<string>());
  const moving = signal<string | null>(null);
  const actions = () => new Map(fixturePlans.map((plan) => [
    plan.id,
    [
      {
        id: "move",
        label: t(plan.source === "shared" ? "rightSidebar.contextNotesTodo.plans.menu.makePersonal" : "rightSidebar.contextNotesTodo.plans.menu.share"),
        disabled: moving() === plan.id,
        onSelect: () => { moving.set(plan.id); probe(`move:${plan.id}`)(); },
      },
      {
        id: "delete",
        label: t("rightSidebar.contextNotesTodo.plans.deletePlan"),
        destructive: true,
        onSelect: () => { pending.set(new Set([...pending(), plan.id])); probe(`delete:${plan.id}`)(); },
      },
    ],
  ]));
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <PlansSection
        testID={state.id}
        projectRef={projectForFrame(state.id)}
        plans={state.empty ? [] : fixturePlans}
        query={state.query}
        selectedPlanId={state.selectedPlanId}
        pinnedPlanIds={pins()}
        pendingPlanIds={pending()}
        movingPlanId={moving()}
        planActions={actions()}
        onOpenPlan={({ id, title, projectRef }) => probe(`open:${projectRef.path}:${id}:${title}`)()}
        onTogglePinned={async (id, value) => {
          probe(`pin:${id}:${value}`)();
          const next = new Set(pins());
          if (value) next.add(id);
          else next.delete(id);
          pins.set(next);
          return true;
        }}
        onPlanMoved={() => undefined}
        createPlan={async (project, draft) => {
          probe(`create:${project.path}:${draft.title}:${JSON.stringify(draft.body)}`)();
          if (draft.title === "Refused plan") return { ok: false };
          return { ok: true, plan: { ...fixturePlans[0], id: "created", title: draft.title } };
        }}
        refreshPlans={(project, { force }) => probe(`refresh:${project.path}:${force}`)()}
        readPlanImport={async ({ defaultPath }) => {
          probe(`pick:${defaultPath}`)();
          if (state.id === "plans-empty") return { kind: "empty" };
          if (state.id === "plans-no-results") return { kind: "failed", description: "Fixture read error" };
          if (state.id === "plans-narrow") return new Promise(() => undefined);
          return { kind: "plan", title: "Fixture import", body: "## Steps\n\n- [ ] Verify" };
        }}
      />
    </View>
  );
}

export function PlanProgressLabelFixture() {
  const mobile = signal(false);
  useUIStore.setState({ isMobile: false });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row gap-2">
        <Button testID="plans-set-ar" label={label("ar")} onPress={() => void showLocale("ar")} />
        <Button testID="plans-set-mobile" pressed={mobile()} onPress={() => {
          mobile.set(!mobile());
          useUIStore.setState({ isMobile: mobile() });
        }}><Text>{t("rightSidebar.contextNotesTodo.plans.importFromFile")}</Text></Button>
      </View>
      <View class="flex-row items-center gap-3">
        {progressStates.map(({ id, progress }) => <PlanProgressLabel testID={id} progress={progress} />)}
      </View>
      {plansSectionStates.map((state) => <SectionFixture state={state} />)}
      <Toaster />
    </View>
  );
}
