import { signal, View } from "nsh";

import { McpAdvancedSharingFields } from "../../src/ui/mcp-advanced-sharing-fields";
import { mcpAdvancedSharingFieldsStates } from "../../src/ui/mcp-advanced-sharing-fields.states";
import type { McpAdvancedSharingFieldsState } from "../../src/ui/mcp-advanced-sharing-fields.states";
import { probe } from "../probe";

function Fields(props: { state: McpAdvancedSharingFieldsState }) {
  const { id, width, direction } = props.state;
  const codemode = signal(props.state.props.codemode);
  const pool = signal(props.state.props.pool);
  const cwd = signal(props.state.props.cwd);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <View testID={id} class="@container flex-col">
        <McpAdvancedSharingFields
          testID={id}
          mcpType={props.state.props.mcpType}
          codemode={codemode()}
          pool={pool()}
          cwd={cwd()}
          onCodemodeChange={(next) => {
            probe(`${id}:onCodemodeChange:${next}`)();
            codemode.set(next);
          }}
          onPoolChange={(next) => {
            probe(`${id}:onPoolChange:${next}`)();
            pool.set(next);
          }}
          onCwdChange={(next) => {
            probe(`${id}:onCwdChange`)();
            cwd.set(next);
          }}
          onCommit={probe(`${id}:onCommit`)}
        />
      </View>
    </View>
  );
}

export function McpAdvancedSharingFieldsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {mcpAdvancedSharingFieldsStates.map((state) => <Fields state={state} />)}
    </View>
  );
}
