import { host, signal, View } from "nsh";

import { WorkflowLiveColumn } from "../../src/ui/workflow-live-column";
import { agentText, calls, sessionID, workflowLiveState } from "../../src/ui/workflow-live-column.states";
import { probe } from "../probe";

export function WorkflowLiveColumnFixture() {
  const state = workflowLiveState(String(host.params.state ?? ""));
  const selected = signal(state.selected);
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View testID={state.id} class="h-[420px]" style={{ width: state.width }}>
        <WorkflowLiveColumn testID={`${state.id}-column`} run={state.run} directory={state.run.directory} selected={selected()}
          onSelect={(key) => { selected.set(key); probe(`selected:${key ?? "none"}`)(); }}
          waitFor={(id) => id === sessionID ? state.wait : null}
          trailFor={(id, directory, limit, withText) => {
            probe(`trail:${id ?? "none"}:${directory}:${limit}:${withText}`)();
            return state.trail && id === sessionID ? { calls: calls.slice(-limit), text: withText ? agentText : null } : { calls: [], text: null };
          }}
          loadHistory={(id, dir) => probe(`history:${id}:${dir}`)()}
          openChildSession={(id, title, dir) => probe(`open:${id}:${title}:${dir}`)()}
        />
      </View>
    </View>
  );
}
