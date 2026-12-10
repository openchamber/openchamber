import { host, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { McpRuntimeStatusBadge } from "../../src/ui/mcp-runtime-status-badge";
import { mcpRuntimeStatusBadgeStates } from "../../src/ui/mcp-runtime-status-badge.states";

function getStatusLabel(status: string) {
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
}

function LiveBadge() {
  const step = signal(0);
  return (
    <View class="items-start gap-3 p-4">
      <McpRuntimeStatusBadge
        testID="live-badge"
        status={step() === 4 ? undefined : step() === 0 || step() === 5 ? "connected" : "failed"}
        enabled={step() !== 3}
        variant={step() < 2 ? undefined : "pill"}
        getStatusLabel={step() < 2 ? getStatusLabel : (status) => status}
      />
      <Button testID="next" label="Next" onPress={() => step.set(step() + 1)} />
    </View>
  );
}

export function McpRuntimeStatusBadgeFixture() {
  if (host.params.mode === "live") return <LiveBadge />;

  return (
    <View testID="fixture" class="self-start items-start gap-3 p-4 bg-background text-foreground antialiased">
      {mcpRuntimeStatusBadgeStates.map(({ id, ...props }) => (
        <View
          testID={`${id}-row`}
          class={props.enabled && props.status ? `h-6 items-start ${props.variant === "pill" ? "pt-[3px]" : "pt-[5px]"}` : undefined}
        >
          <McpRuntimeStatusBadge {...props} testID={id} getStatusLabel={getStatusLabel} />
        </View>
      ))}
    </View>
  );
}
