import { useState } from "react";

import { SidebarGroup } from "@/components/sections/shared/SidebarGroup";

import { sidebarGroupStates } from "../../../src/ui/sidebar-group.states";

function tagGroup(frame: HTMLDivElement, id: string) {
  const group = frame.firstElementChild;
  const trigger = group?.querySelector("button[aria-controls]");
  const content = trigger?.nextElementSibling;
  if (!group || !trigger || !content) return;
  group.setAttribute("data-testid", id);
  trigger.setAttribute("data-testid", `${id}-trigger`);
  ["chevron", "label", "count"].forEach((part, index) => {
    trigger.children[index]?.setAttribute("data-testid", `${id}-${part}`);
  });

  const tagRows = () => {
    for (const row of content.querySelectorAll("[data-row]")) {
      if (content.hasAttribute("hidden")) row.removeAttribute("data-testid");
      else row.setAttribute("data-testid", `${id}-row-${row.getAttribute("data-row")}`);
    }
  };
  const observer = new MutationObserver(tagRows);
  observer.observe(content, { attributes: true, attributeFilter: ["hidden"] });
  tagRows();
  return () => observer.disconnect();
}

function SidebarGroupRow({ index, label, pressedLabel, disabled }: {
  index: number;
  label: string;
  pressedLabel?: string;
  disabled?: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <button
      type="button"
      data-row={index}
      disabled={disabled}
      className="block w-full text-start text-[13px] leading-[20px]"
      onClick={() => setPressed(true)}
    >
      {pressed ? (pressedLabel ?? label) : label}
    </button>
  );
}

export function SidebarGroupFixture() {
  useState(() => {
    for (const { id, label } of sidebarGroupStates) {
      localStorage.removeItem(`opencode:sidebar-group:${id}:${label}`);
    }
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {sidebarGroupStates.map(({ id, width, direction, label, defaultExpanded, rows }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }} ref={(frame) => {
          if (frame) return tagGroup(frame, id);
        }}>
          <SidebarGroup storageKey={id} label={label} count={rows.length} defaultExpanded={defaultExpanded}>
            {rows.map((row, index) => <SidebarGroupRow key={row.label} index={index} {...row} />)}
          </SidebarGroup>
        </div>
      ))}
    </div>
  );
}
