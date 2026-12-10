import { StatusBadge } from "@/components/sections/mcp/McpRuntimeStatusBadge";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { mcpRuntimeStatusBadgeStates } from "../../../src/ui/mcp-runtime-status-badge.states";
import { Tagger } from "./tag";

const tag = (root: HTMLElement) => {
  for (const { id } of mcpRuntimeStatusBadgeStates) {
    root.querySelector(`[data-testid="${id}-row"]`)?.firstElementChild?.setAttribute("data-testid", id);
  }
};

function Badges() {
  const { t } = useI18n();
  const getStatusLabel = (status: string) => {
    switch (status) {
      case "connected":
        return t("settings.mcp.page.status.label.connected");
      case "failed":
        return t("settings.mcp.page.status.label.failed");
      case "needs_auth":
        return t("settings.mcp.page.status.label.needsAuth");
      case "blocked":
        return t("settings.mcp.grid.status.blockedByPolicy");
      default:
        return status;
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={tag} />
      {mcpRuntimeStatusBadgeStates.map(({ id, ...props }) => (
        <div key={id} data-testid={`${id}-row`}>
          <StatusBadge {...props} getStatusLabel={getStatusLabel} />
        </div>
      ))}
    </div>
  );
}

export function McpRuntimeStatusBadgeFixture() {
  return <I18nProvider><Badges /></I18nProvider>;
}
