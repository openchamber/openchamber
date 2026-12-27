import { computed, effect, signal, Text, untracked, View } from "nsh";

import { areAllWorkStatusSectionsHidden, isWorkStatusSectionVisible, resolveWorkStatusSectionOrder } from "@/components/chat/work-status/sections";
import type { WorkStatusSectionId } from "@/components/chat/work-status/sections";
import type { WorkStatusSectionLayout } from "@/components/chat/work-status/useWorkStatusSectionLayout";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { ScrollableOverlay } from "./scrollable-overlay";
import { countPresentSections, WorkStatusPresence } from "./work-status-presence";
import { WorkStatusSectionList } from "./work-status-section-list";
import { WorkStatusSectionsDialog } from "./work-status-sections-dialog";
import { WorkStatusTouch } from "./work-status-touch";

type ListProps = Parameters<typeof WorkStatusSectionList>[0];
const NO_EXTENSIONS: WorkStatusSectionLayout["extensionSections"] = { ids: [], byId: new Map() };
const UNAVAILABLE_ON_MOBILE: readonly WorkStatusSectionId[] = ["usage"];

export type MobileStatusPaneProps = {
  visible: boolean;
  onLeave: () => void;
  sectionsDialogOpen: boolean;
  onSectionsDialogOpenChange: (open: boolean) => void;
  sessionId?: string | null;
  directory?: string | null;
  repositoryEnabled?: boolean;
  layout?: WorkStatusSectionLayout;
  unavailableSections?: readonly WorkStatusSectionId[];
  workStatusBackground?: string;
  onTodoDemand?: (sessionId: string, directory: string) => void | (() => void);
  sections?: ListProps["sections"];
  observeSessionRecord?: ListProps["observeSessionRecord"];
  testID?: string;
};

export function MobileStatusPane(props: MobileStatusPaneProps) {
  const hidden = select(useUIStore, (state) => state.mobileWorkStatusHiddenSections);
  const order = select(useUIStore, (state) => state.workStatusSectionOrder);
  const unavailable = () => props.unavailableSections ?? UNAVAILABLE_ON_MOBILE;
  const layout = computed((): WorkStatusSectionLayout => props.layout ?? {
    extensionSections: NO_EXTENSIONS,
    sectionOrder: resolveWorkStatusSectionOrder(order(), NO_EXTENSIONS.ids, unavailable()),
    hiddenSections: hidden(),
    allSectionsHidden: areAllWorkStatusSectionsHidden(hidden(), NO_EXTENSIONS.ids, unavailable()),
  });
  const renderedSections = signal(1);
  const reportPresence = countPresentSections(renderedSections.set);
  effect(() => {
    if (props.visible) renderedSections.update((count) => Math.max(count, 1));
  });
  const showSections = () => props.visible && !layout().allSectionsHidden;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const todosShown = computed(() => props.sectionsDialogOpen || (props.visible && isWorkStatusSectionVisible(layout().hiddenSections, "tasks")));
  effect(() => {
    const { sessionId, directory, onTodoDemand } = props;
    if (todosShown() && sessionId && directory) return untracked(() => onTodoDemand?.(sessionId, directory));
  });

  const leave = () => props.onLeave();
  const sections: NonNullable<ListProps["sections"]> = {
    get primary() { return { ...props.sections?.primary, leaveWorkStatus: leave }; },
    get goal() { return props.sections?.goal; },
    get usage() { return props.sections?.usage; },
    get telemetry() { return props.sections?.telemetry; },
    get subagents() {
      const subagents = props.sections?.subagents;
      const open = subagents?.openChildSession;
      return { ...subagents, openChildSession: open && ((...child: Parameters<typeof open>) => { open(...child); leave(); }) };
    },
    get tasks() { return props.sections?.tasks; },
    get workflows() {
      const workflows = props.sections?.workflows;
      const open = workflows?.openChildSession;
      return { ...workflows, openChildSession: open && ((...child: Parameters<typeof open>) => { open(...child); leave(); }) };
    },
    get mcp() { return props.sections?.mcp; },
    get pinned() { return { ...props.sections?.pinned, leaveWorkStatus: leave }; },
    get context() {
      const context = props.sections?.context;
      const open = context?.onOpenLinked;
      const openPlan = context?.onOpenPlan;
      const openSkill = context?.onOpenSkill;
      const images = context?.images;
      return { ...context, images: images && { ...images, onReveal: (messageId: string) => {
        images.onReveal(messageId);
        leave();
      } }, onOpenLinked: open && ((...link: Parameters<typeof open>) => {
        const shown = open(...link);
        if (shown !== "guest-panel") leave();
        return shown;
      }), onOpenPlan: openPlan && ((...plan: Parameters<typeof openPlan>) => {
        openPlan(...plan);
        leave();
      }), onOpenSkill: openSkill && ((...skill: Parameters<typeof openSkill>) => {
        const shown = openSkill(...skill);
        if (shown === "settings") leave();
        return shown;
      }) };
    },
    get extension() { return props.sections?.extension; },
  };

  return (
    <View testID={props.testID} class="relative h-full min-h-0 flex-col" style={{ backgroundColor: props.workStatusBackground }}>
      {showSections() ? (
        <ScrollableOverlay useScrollShadow scrollShadowSize={24} outerClass="min-h-0 flex-1" contentClass="px-3 pb-4 pt-2" disableHorizontal testID={part("scroll")}>
          <WorkStatusPresence.Provider value={reportPresence}><WorkStatusTouch.Provider value><WorkStatusSectionList
            sessionId={props.sessionId ?? null}
            directory={props.directory ?? null}
            repositoryEnabled={props.repositoryEnabled !== false}
            layout={layout()}
            sections={sections}
            observeSessionRecord={props.observeSessionRecord}
            testID={part("sections")}
          /></WorkStatusTouch.Provider></WorkStatusPresence.Provider>
        </ScrollableOverlay>
      ) : null}
      {layout().allSectionsHidden || renderedSections() === 0 ? (
        <View testID={part("empty")} class="absolute inset-x-0 top-16 items-center px-6">
          <Text class="text-center text-[13.5px] leading-5 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t(layout().allSectionsHidden ? "chat.workStatus.sections.allHidden" : "chat.workStatus.mobileEmpty")}
          </Text>
          {layout().allSectionsHidden ? (
            <Button
              variant="link" size="sm" testID={part("choose")} class="mt-2 normal-case text-muted-foreground hover:text-foreground"
              label={t("chat.workStatus.sections.open")} onPress={() => props.onSectionsDialogOpenChange(true)}
            />
          ) : null}
        </View>
      ) : null}
      <WorkStatusSectionsDialog
        open={props.sectionsDialogOpen} onOpenChange={props.onSectionsDialogOpenChange}
        extensionSections={layout().extensionSections} unavailableSections={unavailable()} testID={part("dialog")}
      />
    </View>
  );
}
