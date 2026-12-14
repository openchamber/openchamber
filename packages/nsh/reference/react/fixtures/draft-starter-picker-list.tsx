import { useLayoutEffect, useRef, useState } from "react";

import { StarterPickerList } from "@/components/chat/DraftStarterPickerList";
import type { ResolvedStarter } from "@/components/chat/useDraftStarters";
import { useI18n } from "@/lib/i18n";

import { draftStarterPickerListStates, fixtureMoveTarget } from "../../../src/ui/draft-starter-picker-list.states";

const noop = () => undefined;

export function StarterPickerListFixture() {
  const { t } = useI18n();
  const matrix = useRef<HTMLDivElement>(null);
  const [updates, setUpdates] = useState<Record<string, ResolvedStarter[]>>({});

  useLayoutEffect(() => {
    const root = matrix.current;
    if (!root) return;

    const tag = () => {
      for (const { id, overflow, pinnable } of draftStarterPickerListStates) {
        const frame = root.querySelector(`[data-testid="${id}-frame"]`);
        if (!frame) continue;
        const command = frame.querySelector("[cmdk-root]");
        command?.setAttribute("data-testid", `${id}-root`);
        frame.querySelector("[cmdk-empty]")?.setAttribute("data-testid", `${id}-empty`);
        for (const heading of frame.querySelectorAll("[cmdk-group-heading]")) {
          heading.setAttribute("data-testid", `${id}-group-${heading.textContent ?? ""}`);
        }
        const rows = new Map(Array.from(frame.querySelectorAll("[cmdk-item]"), row => [row.getAttribute("data-value"), row]));
        for (const starter of overflow) {
          const row = rows.get(`pinned ${starter.label} ${starter.id}`.trim());
          if (!row) continue;
          const rowID = `${id}-pinned-${starter.id}`;
          row.setAttribute("data-testid", rowID);
          const actions = [
            ["front", [t("chat.draftStarters.moveToFront")]],
            ["share", [t("chat.draftStarters.makePersonal"), t("chat.draftStarters.share")]],
            ["remove", [t("chat.draftStarters.remove")]],
          ] as const;
          for (const [action, labels] of actions) {
            const button = Array.from(row.querySelectorAll("button")).find(el => labels.some(label => el.getAttribute("aria-label") === label));
            const buttonID = `${rowID}-${action}`;
            button?.setAttribute("data-testid", buttonID);
            const tooltip = document.getElementById(button?.getAttribute("aria-describedby") ?? "");
            if (!tooltip) continue;
            tooltip.setAttribute("data-testid", `${buttonID}-tooltip`);
            const portal = tooltip.closest("body > :not(#fixture)");
            const fixture = root.closest("#fixture");
            if (portal && fixture && !portal.contains(root)) fixture.append(portal);
          }
        }
        for (const item of pinnable) {
          rows.get(`${item.section} ${item.label} ${item.name}`.trim())
            ?.setAttribute("data-testid", `${id}-pick-${item.type}:${item.name}`);
        }
      }
    };

    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    tag();
    return () => observer.disconnect();
  }, [t]);

  return (
    <div
      ref={matrix}
      style={{ display: "flex", flexFlow: "row wrap", alignItems: "flex-start", gap: 12, padding: 16, width: 540 }}
    >
      {draftStarterPickerListStates.map(({ id, width, height, direction, pinnable, overflow }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
          <StarterPickerList
            pinnable={pinnable}
            overflow={updates[id] ?? overflow}
            onPick={noop}
            actions={{
              onRun: noop,
              onRemove: noop,
              onToggleShared: starter => setUpdates(current => ({
                ...current,
                [id]: (current[id] ?? overflow).map(row => row.id === starter.id ? { ...row, shared: !row.shared } : row),
              })),
              moveToFrontTarget: fixtureMoveTarget,
              onMoveToFront: noop,
            }}
          />
        </div>
      ))}
    </div>
  );
}
