import * as React from "react";

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";

import { selectOptions, selectStates } from "../../../src/ui/select.states";
import { PortalsInFixture } from "./portals";

const groups = [...new Set(selectOptions.map((option) => option.group ?? ""))];

export function SelectFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, width: 320, height: 420 }}>
      <PortalsInFixture />
      {selectStates.map((state) => (
        <Select key={state.id} defaultValue={state.value} disabled={state.disabled} open={state.open ? true : undefined}>
          <SelectTrigger data-testid={state.id} aria-label={state.label} aria-invalid={state.invalid || undefined} className="w-56">
            <SelectValue placeholder={state.placeholder}>
              {(value) => selectOptions.find((option) => option.value === value)?.title ?? state.placeholder}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {groups.map((group, index) => (
              <React.Fragment key={group}>
                {index > 0 ? <SelectSeparator data-testid={`${state.id}-separator-${index}`} /> : null}
                <SelectGroup>
                  <SelectLabel data-testid={`${state.id}-group-${index}`}>{group}</SelectLabel>
                  {selectOptions.filter((option) => (option.group ?? "") === group).map((option) => (
                    <SelectItem key={option.value} value={option.value} disabled={option.disabled} data-testid={`${state.id}-item-${option.value}`}>
                      {option.title}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </React.Fragment>
            ))}
          </SelectContent>
        </Select>
      ))}
    </div>
  );
}
