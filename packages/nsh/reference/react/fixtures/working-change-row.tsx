import { useCallback, useRef, useState } from "react";

import { DelegatedTooltip } from "@/components/ui/row-tooltip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkingChangeRow } from "@/components/views/git/WorkingChangeRow";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n, useI18nStore } from "@/lib/i18n";

import { createWebAPIs } from "../../../../web/src/api/index";
import { NEARBY_ROW, rowStates } from "../../../src/ui/working-change-row.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const noop = () => {};
const apis = createWebAPIs();

type Listeners = Map<string, (near: boolean) => void>;

function Row({ state, listeners }: { state: (typeof rowStates)[number]; listeners: Listeners }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(state.expanded ?? false);
  const [reviewed, setReviewed] = useState(false);
  const observeRow = useCallback((_: Element, onNear: (near: boolean) => void) => {
    listeners.set(state.id, onNear);
    onNear(state.initiallyNear);
    return () => {
      if (listeners.get(state.id) === onNear) listeners.delete(state.id);
    };
  }, [state, listeners]);
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
      <Tag id={state.id}>
        <WorkingChangeRow
          groupId={state.staged ? "staged" : "working"} staged={state.staged} file={state.file}
          directory="/workspace" visible layout="inline" wrapLines={false} hideWhitespace={false}
          isExpanded={expanded} awaitsLineCounts isOpeningInEditor={state.busy === true} contentRevision={0}
          isReviewed={reviewed} actionSymbol={state.staged ? "-" : "+"}
          actionLabel={t(state.staged ? "gitView.changes.unstageFileAria" : "gitView.changes.stageFileAria", { path: state.file.path })}
          showRevert={!state.staged} isReverting={state.busy === true} initiallyNear={state.initiallyNear}
          observeRow={observeRow} registerSectionRef={noop}
          actions={{
            setExpanded: (_group, _path, next) => setExpanded(next),
            openInEditor: noop, toggleReviewed: () => setReviewed((previous) => !previous),
            applyFileAction: noop, revertFile: noop, hunkAction: noop,
          }}
          registerViewerRef={noop} onFindWordRequest={noop} onFullContextChange={noop} findReveal={null}
        />
      </Tag>
    </div>
  );
}

function Samples() {
  const { label, t } = useI18n();
  const [near, setNear] = useState(false);
  const [listeners] = useState<Listeners>(() => new Map());
  const rootRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={rootRef} className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Tagger apply={(root) => {
        for (const state of rowStates) {
          const row = root.querySelector(`[data-testid="${state.id}"]`);
          const buttons = [...row?.querySelectorAll("button,[role=button]") ?? []];
          const assign = (suffix: string, name: string) => buttons.find((node) => node.getAttribute("aria-label") === name)
            ?.setAttribute("data-testid", `${state.id}-${suffix}`);
          assign("stage", t(state.staged ? "gitView.changes.unstageFileAria" : "gitView.changes.stageFileAria", { path: state.file.path }));
          assign("revert", t("gitView.changes.revertFileAria", { path: state.file.path }));
        }
      }} />
      <PortalsInFixture />
      <div className="flex gap-2">
        <button type="button" data-testid="working-nearby" onClick={() => {
          setNear(!near);
          listeners.get(NEARBY_ROW)?.(!near);
        }}>Toggle nearby</button>
        <button type="button" data-testid="working-locale" onClick={() => void useI18nStore.getState().setLocale("ar")}>{label("ar")}</button>
      </div>
      {rowStates.map((state) => <Row key={state.id} state={state} listeners={listeners} />)}
      <DelegatedTooltip containerRef={rootRef} />
    </div>
  );
}

export function WorkingChangeRowFixture() {
  return <LogoProviders><RuntimeAPIContext.Provider value={apis}><TooltipProvider><Samples /></TooltipProvider></RuntimeAPIContext.Provider></LogoProviders>;
}
