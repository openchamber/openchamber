import { NotificationChannelCard } from "@/components/sections/integrations/NotificationChannelCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { notificationChannelCardStates } from "../../../src/ui/notification-channel-card.states";
import { Tagger } from "./tag";

const tagParts = (root: HTMLElement) => {
  for (const { id, channel } of notificationChannelCardStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"] button[aria-expanded]`)?.parentElement;
    if (!unit) continue;
    if (unit.getAttribute("data-testid") !== id) unit.setAttribute("data-testid", id);
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    tag(unit.querySelector("button[aria-expanded]"), "trigger");
    const content = unit.querySelector(".space-y-3");
    if (!content) continue;
    const meta = [...content.querySelectorAll(":scope > p")];
    for (const paragraph of meta) tag(paragraph, paragraph.className.includes("status-warning") ? "attention" : "account");
    const inputs = [...content.querySelectorAll('[data-slot="input"]')];
    const keys = [
      ...(channel.channel.instances.kind === "user" ? ["instance"] : []),
      ...(channel.channel.token.username ? ["username"] : []),
      "token",
    ];
    inputs.forEach((input, index) => {
      tag(input, keys[index]);
      tag(input.closest(".space-y-2"), `${keys[index]}-field`);
    });
    for (const button of content.querySelectorAll("button")) {
      const text = button.textContent?.trim() ?? "";
      if (text === "Create token") tag(button, "create-token");
      if (text === "Disconnect") tag(button, "disconnect");
      if (text === "Connect" || text === "Connect again") tag(button, "connect");
    }
    tag([...content.querySelectorAll("span")].find((span) => span.querySelector(".font-mono")), "scopes");
  }
};

export function NotificationChannelCardFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {notificationChannelCardStates.map(({ id, width, direction, channel }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} className="@container" style={{ width }}>
              <NotificationChannelCard channel={channel} guest={null} onChanged={async () => {}} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
