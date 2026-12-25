import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { isVSCodeRuntime } from "@/lib/desktop";
import { supportsMcpSkillsFlag } from "@/lib/opencode/mcp-flags";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { useSettingsTarget } from "@/lib/settings/machine-target";

import { heldPerDirectory } from "../../host/held-answer";
import { memo } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";

const heldSupport = heldPerDirectory<boolean>();

export function mcpSkillsSupport(open: Accessor<boolean>): Accessor<boolean> {
  const target = useHook(() => useSettingsTarget("library"));
  const available = memo(() => target().available);
  const routeDirectory = memo(() => target().routeDirectory);
  const runtime = signal(getRuntimeKey());
  cleanup(subscribeRuntimeEndpointChanged(() => runtime.set(getRuntimeKey())));
  const supported = signal(false);
  effect(() => {
    runtime();
    const everywhere = isVSCodeRuntime();
    supported.set(false);
    if (!open() || (!everywhere && !available())) return;
    const directory = everywhere ? null : routeDirectory();
    return untracked(() => heldSupport.of(directory ?? "").follow(
      () => supportsMcpSkillsFlag(directory),
      (value) => supported.set(value),
      () => console.warn("Could not check MCP skills support"),
    ));
  });
  return supported;
}
