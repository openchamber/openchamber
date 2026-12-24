import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Popover } from "@base-ui/react/popover";
import { useLayoutEffect, useState } from "react";

import { DraftMachinePicker, MobileDraftMachineSheet, MobileDraftRemoteBranchSections } from "@/components/chat/composer/ui/DraftMachinePicker";
import { Button } from "@/components/ui/button";
import { MobileSheetRow } from "@/components/ui/MobileSheetList";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  draftMachinePickerStates, draftMachinePickerMobileDraftMachineSheetStates, draftMachinePickerMobileDraftRemoteBranchSectionsStates,
  machinePickerLabelClass,
} from "../../../src/ui/draft-machine-picker.states";
import type { BranchState } from "../../../src/ui/draft-machine-picker.states";
import { Tag } from "./tag";

type DesktopState = typeof draftMachinePickerStates[number];
const rowStyle = { display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 16 } as const;
const columnStyle = { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 } as const;

function tag(element: Element | null | undefined, id: string) {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
}

function FixtureTags({ desktop, sheet }: { desktop: string | null; sheet: string | null }) {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const apply = () => {
      for (const { id, props } of draftMachinePickerStates) {
        const trigger = root.querySelector(`[data-testid="${id}"]`);
        const description = trigger?.getAttribute("aria-describedby");
        if (description) tag(document.getElementById(description), `${id}-tooltip`);
        if (desktop !== id) continue;
        const controls = trigger?.getAttribute("aria-controls");
        const popup = controls ? document.getElementById(controls)?.closest('[data-slot="select-content"]') : null;
        if (!popup) continue;
        tag(popup, `${id}-popup`);
        tag(popup.querySelector('[data-slot="select-group"] > button'), `${id}-auto`);
        const rows = popup.querySelectorAll('[role="option"]');
        props.options.forEach((option, index) => tag(rows[index], `${id}-item-${option.id}`));
      }

      const state = draftMachinePickerMobileDraftMachineSheetStates.find(({ id }) => id === sheet);
      const overlay = root.querySelector("#mobile-overlay-root > [role=dialog]");
      if (state && overlay) {
        const panel = overlay.firstElementChild;
        tag(overlay, state.id);
        tag(panel, "panel-sheet");
        tag(panel?.firstElementChild, "panel-header");
        tag(panel?.querySelector("h2"), "panel-title");
        const [close, ...rows] = Array.from(panel?.querySelectorAll("button") ?? []);
        tag(close, "panel-close");
        const hasAuto = state.auto && state.props.options.some((option) => !option.isLocal && !option.unavailable);
        const rowNames = state.props.options.map((option) => `item-${option.id}`);
        if (hasAuto) rowNames.unshift("auto");
        rowNames.forEach((name, index) => {
          tag(rows[index], `${state.id}-${name}`);
          tag(rows[index]?.parentElement, `${state.id}-${name}-row`);
        });
      }

    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls", "aria-describedby"] });
    return () => observer.disconnect();
  }, [desktop, sheet]);
  return null;
}

function DesktopFrame({ state, open, onOpenChange }: {
  state: DesktopState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { id, direction, width, props, auto, labelClassName } = state;
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [value, setValue] = useState(props.selectedValue);
  const selected = props.options.find((option) => option.id === value);
  return (
    <div ref={setFrame} data-testid={`${id}-frame`} dir={direction} style={{ display: "flex", alignItems: "center", width }}>
      <DirectionProvider direction={direction}>
        <Popover.Root>
          <Popover.Portal keepMounted container={frame} className="contents">
            <Tag id={id}>
              <DraftMachinePicker
                {...props}
                open={open || (props.open && !props.options.length)}
                selectedValue={value}
                selectedLabel={selected?.label ?? ""}
                selectedUnavailable={selected?.unavailable}
                labelClassName={labelClassName ?? machinePickerLabelClass}
                onOpenChange={onOpenChange}
                onSelect={setValue}
                onAuto={auto ? () => {} : undefined}
                onKeyDown={() => {}}
                finalFocus={() => true}
              />
            </Tag>
          </Popover.Portal>
        </Popover.Root>
      </DirectionProvider>
    </div>
  );
}

function BranchFrame({ state }: { state: BranchState }) {
  const { t } = useI18n();
  const { id, width, direction, props, selectedValue } = state;
  const mark = (element: HTMLDivElement | null) => {
    tag(element?.querySelector('[role=group][aria-label="' + t("chat.chatInput.projectRoot") + '"]'), `${id}-root`);
    const worktrees = element?.querySelector('[role=group][aria-label="' + t("chat.chatInput.worktrees") + '"]');
    tag(worktrees, `${id}-worktrees`);
    if (props.remoteRoot && state.create && !props.unavailable) {
      const buttons = worktrees?.querySelectorAll("button");
      tag(buttons?.[0], `${id}-quick`);
      tag(buttons?.[1], `${id}-custom`);
    }
  };
  return (
    <div ref={mark} data-testid={id} dir={direction} style={{ width }}>
      <MobileDraftRemoteBranchSections
        {...props}
        onClose={() => {}}
        onCreateWorktree={state.create ? () => {} : undefined}
        renderRow={(value, label, key, icon) => {
          const row = value === props.remoteRoot ? `${id}-checkout` : `${id}-branch-${value.slice(value.lastIndexOf("/") + 1)}`;
          return (
            <MobileSheetRow key={key ?? value} data-testid={row} icon={icon} selected={value === selectedValue}>
              {label}
            </MobileSheetRow>
          );
        }}
      />
    </div>
  );
}

function Matrix() {
  const { t } = useI18n();
  const [desktop, setDesktop] = useState<string | null>(draftMachinePickerStates.find((state) => state.props.open && state.props.options.length)?.id ?? null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => setMounted(true), []);
  const frame = (state: DesktopState) => (
    <DesktopFrame key={state.id} state={state} open={desktop === state.id}
      onOpenChange={(open) => setDesktop((current) => open ? state.id : current === state.id ? null : current)} />
  );
  return (
    <div style={{ ...columnStyle, gap: 16, padding: "48px 24px 16px", width: 1280, minHeight: 800 }}>
      <div id="mobile-overlay-root" style={{ display: "contents" }} />
      <FixtureTags desktop={desktop} sheet={sheet} />
      <div style={{ ...rowStyle, gap: 32 }}>
        <div style={columnStyle}>{draftMachinePickerStates.slice(0, 6).map(frame)}</div>
        <div style={columnStyle}>{draftMachinePickerStates.slice(6).map(frame)}</div>
      </div>
      <div style={{ ...rowStyle, gap: 12 }}>
        {draftMachinePickerMobileDraftMachineSheetStates.map(({ id, width, direction, props, auto }) => (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ ...columnStyle, width }}>
            {props.options.length ? (
              <Button data-testid={`${id}-launch`} size="sm" onClick={() => {
                setDesktop(null);
                setSheet(id);
              }}>{t("chat.chatInput.machines.section")}</Button>
            ) : null}
            {mounted ? (
              <MobileDraftMachineSheet
                {...props}
                open={props.open || sheet === id}
                onClose={() => setSheet(null)}
                onSelect={() => {}}
                onAuto={auto ? () => {} : undefined}
              />
            ) : null}
          </div>
        ))}
      </div>
      <div style={rowStyle}>
        {draftMachinePickerMobileDraftRemoteBranchSectionsStates.map((state) => <BranchFrame key={state.id} state={state} />)}
      </div>
    </div>
  );
}

export function DraftMachinePickerFixture() {
  return <I18nProvider><TooltipProvider delayDuration={300} skipDelayDuration={150}><Matrix /></TooltipProvider></I18nProvider>;
}
