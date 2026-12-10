import React from "react";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";

import { commandItems, commandText } from "../../../src/ui/command.states";

const groups = [...new Set(commandItems.map((item) => item.group))];

function Palette({ id, query }: { id: string; query?: string }) {
  const [search, setSearch] = React.useState(query ?? "");
  const box = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const tag = (selector: string, testID: string) => {
      const el = root.querySelector<HTMLElement>(selector);
      if (el) el.dataset.testid = testID;
    };
    tag('[data-slot="command"]', `${id}-root`);
    tag('[data-slot="command-empty"]', `${id}-empty`);
    root.querySelectorAll<HTMLElement>("[cmdk-group-heading]").forEach((heading) => {
      if (!query) heading.dataset.testid = `${id}-group-${heading.textContent ?? ""}`;
    });
    for (const item of commandItems) {
      const row = root.querySelector<HTMLElement>(`[data-slot="command-item"][data-value="${item.label}"]`);
      if (!row) continue;
      row.dataset.testid = `${id}-${item.id}`;
      const shortcut = row.querySelector<HTMLElement>('[data-slot="command-shortcut"]');
      if (shortcut) shortcut.dataset.testid = `${id}-${item.id}-shortcut`;
      const label = row.querySelector<HTMLElement>("span:not([data-slot])");
      if (label) label.dataset.testid = `${id}-${item.id}-label`;
    }
  });
  return (
    <div ref={box} data-testid={id} style={{ width: 360, height: 300, display: "flex" }}>
      <Command>
        <CommandInput placeholder={commandText.placeholder} value={search} onValueChange={setSearch} />
        <CommandList>
          <CommandEmpty>{commandText.empty}</CommandEmpty>
          {groups.map((group, index) => (
            <React.Fragment key={group}>
              {index > 0 ? <CommandSeparator /> : null}
              <CommandGroup heading={group}>
                {commandItems
                  .filter((item) => item.group === group)
                  .map((item) => (
                    <CommandItem key={item.id} value={item.label} keywords={item.keywords} disabled={item.disabled}>
                      <span>{item.label}</span>
                      {item.shortcut ? <CommandShortcut>{item.shortcut}</CommandShortcut> : null}
                    </CommandItem>
                  ))}
              </CommandGroup>
            </React.Fragment>
          ))}
        </CommandList>
      </Command>
    </div>
  );
}

export function CommandFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: 16 }}>
      <Palette id="palette" />
      <Palette id="palette-empty" query={commandText.missing} />
    </div>
  );
}
