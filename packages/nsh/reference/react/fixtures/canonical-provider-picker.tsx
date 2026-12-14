import * as React from "react";

import { CanonicalProviderPicker } from "@/components/sections/providers/CanonicalProviderPicker";
import { I18nProvider } from "@/lib/i18n";

import { canonicalProviderPickerStates } from "../../../src/ui/canonical-provider-picker.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = () => {
  for (const { id } of canonicalProviderPickerStates) {
    const trigger = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!trigger) continue;
    tag(trigger.querySelector("span.truncate"), `${id}-label`);
    if (trigger.getAttribute("aria-expanded") !== "true") continue;
    const content = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]');
    if (!content) continue;
    tag(content, `${id}-content`);
    const command = `${id}-command`;
    tag(content.querySelector('[data-slot="command"]'), `${command}-root`);
    tag(content.querySelector('[data-slot="command-empty"]'), `${command}-empty`);
    content.querySelectorAll<HTMLElement>("[cmdk-item]").forEach((row) => {
      const value = row.getAttribute("data-value");
      if (!value) return;
      tag(row, `${command}-${value}`);
      tag(row.querySelector("span.truncate"), `${command}-${value}-label`);
    });
  }
};

function TagOpenMenus() {
  React.useLayoutEffect(() => {
    tagAll();
    const observer = new MutationObserver(tagAll);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

export function CanonicalProviderPickerFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {canonicalProviderPickerStates.map(({ id, width, direction, value, providers, loading, disabled }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <CanonicalProviderPicker
                value={value}
                providers={providers}
                loading={loading}
                disabled={disabled}
                onSelect={() => undefined}
              />
            </Tag>
          </div>
        ))}
        <TagOpenMenus />
        <PortalsInFixture />
      </div>
    </I18nProvider>
  );
}
