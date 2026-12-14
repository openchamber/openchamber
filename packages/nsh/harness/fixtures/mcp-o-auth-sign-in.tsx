import { host, signal, View } from "nsh";

import { McpOAuthSignIn } from "../../src/ui/mcp-o-auth-sign-in";
import { mcpOAuthSignInIDs as ids, mcpOAuthSignInStates } from "../../src/ui/mcp-o-auth-sign-in.states";
import { probe } from "../probe";

export function McpOAuthSignInFixture() {
  const baseDirectory = signal<string | null>(null);
  host.on<string>("mcp-o-auth-sign-in:directory", (directory) => baseDirectory.set(directory));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {mcpOAuthSignInStates.map(({ id, width, direction, props, integration, visible }) => (
        <View testID={ids.frame(id)} style={{ width, direction }}>
          <McpOAuthSignIn
            testID={id}
            {...props}
            directory={id === ids.state("base") ? baseDirectory() : props.directory}
            integration={visible ? integration : null}
            integrationUnavailable={integration !== null && !visible}
            onConnected={probe(`${id}:connected`)}
            onActiveChange={(active) => probe(`${id}:active:${active}`)()}
            onUnavailable={probe(`${id}:unavailable`)}
          />
        </View>
      ))}
    </View>
  );
}
