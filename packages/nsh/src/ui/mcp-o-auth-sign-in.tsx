import { computed, effect, untracked } from "nsh";

import { findMcpIntegration, getMcpOAuthMethods } from "@/components/sections/mcp/mcpOAuthIntegration";
import { useMcpOAuthIntegration } from "@/components/sections/mcp/useMcpOAuthIntegration";
import type { Integration } from "@/lib/opencode/model";

import { useHook } from "../state/hooks/use-hook";
import { ProviderOAuthMethods } from "./provider-o-auth-methods";

export type McpOAuthSignInProps = {
  serverName: string;
  directory: string | null;
  onConnected: () => void | Promise<void>;
  autoStart?: boolean;
  connectLabel?: string;
  showStartButton?: boolean;
  onActiveChange?: (active: boolean) => void;
  onUnavailable?: () => void;
  integration?: Integration | null;
  integrationUnavailable?: boolean;
  testID?: string;
};

export function McpOAuthSignIn(props: McpOAuthSignInProps) {
  const loaded = useHook(() => useMcpOAuthIntegration(props.serverName, props.directory, props.integration === undefined, props.onUnavailable));
  const integration = computed(() => {
    const current = props.integration === undefined ? loaded() : props.integration;
    return current ? findMcpIntegration([current], props.serverName) : undefined;
  });
  const methods = computed(() => getMcpOAuthMethods(integration()));
  const integrationId = computed(() => methods().length > 0 ? integration()?.id : undefined);
  const signIns = computed(() => {
    const id = integrationId();
    return id === undefined ? [] : [{ id, scope: JSON.stringify([props.serverName, props.directory, id]) }];
  });
  const unavailableScope = computed(() =>
    props.integrationUnavailable && !integrationId()
      ? JSON.stringify([props.serverName, props.directory])
      : null,
  );
  effect(() => {
    if (unavailableScope() !== null) untracked(() => props.onUnavailable?.());
  });

  return (
    <Each of={signIns()} key={(signIn) => signIn.scope}>
      {(signIn) => (
        <ProviderOAuthMethods
          testID={props.testID}
          integrationId={signIn().id}
          methods={methods()}
          directory={props.directory}
          onConnected={props.onConnected}
          autoStart={props.autoStart}
          connectLabel={props.connectLabel}
          showStartButton={(props.showStartButton ?? true) || methods().length > 1}
          onActiveChange={props.onActiveChange}
        />
      )}
    </Each>
  );
}
