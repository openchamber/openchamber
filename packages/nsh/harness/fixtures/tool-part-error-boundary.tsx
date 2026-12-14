import { cleanup, host, signal, Text, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { select, snapshot } from "../../src/state/bind";
import { createStore } from "../../src/state/zustand";
import { ToolPartErrorBoundary, toolPartErrorRowClass } from "../../src/ui/tool-part-error-boundary";
import {
  toolBoundaryAdvance, toolBoundaryId as id, toolBoundaryPeer as peer, toolBoundaryStates as states,
} from "../../src/ui/tool-part-error-boundary.states";
import { probe } from "../probe";

function ThrowToolError(props: { message: string }): never {
  throw new Error(props.message);
}

export function ToolPartErrorBoundaryFixture() {
  const store = createStore(() => ({ index: 0 }));
  const current = select(store, state => states[state.index]);
  const primaryWasTaggedAsFallback = signal(false);
  cleanup(host.on(toolBoundaryAdvance, () => {
    store.setState({ index: Math.min(snapshot(store).index + 1, states.length - 1) });
  }));
  return (
    <View testID={id} class="shrink-0 w-[324.84375px] text-foreground antialiased">
      <View testID={`${id}-primary`}>
        <ToolPartErrorBoundary
          testID={`${id}-fallback`}
          toolName="shell"
          displayName="Shell"
          errorLabel={t("chat.toolPart.error")}
          resetKey={current().resetKey}
          onFailureChange={failed => {
            if (failed) primaryWasTaggedAsFallback.set(true);
            probe(`primary:${failed}`)();
          }}
        >
          {current().error !== null ? <ThrowToolError message={current().error ?? ""} /> : (
            <View testID={primaryWasTaggedAsFallback() ? `${id}-fallback` : undefined}>
              <View testID={`${id}-output`}>
                <Text class="font-mono text-[12px] leading-[22px] text-muted-foreground">{current().output}</Text>
              </View>
            </View>
          )}
        </ToolPartErrorBoundary>
      </View>
      <View testID={`${id}-portal`} class={toolPartErrorRowClass}>
        <ToolPartErrorBoundary
          testID={`${id}-portal`}
          toolName={peer.tool}
          displayName="Read File"
          errorLabel={t("chat.toolPart.error")}
          resetKey={peer}
          renderFallback={content => content}
          onFailureChange={failed => probe(`peer:${failed}`)()}
        >
          <ThrowToolError message={peer.message} />
        </ToolPartErrorBoundary>
      </View>
    </View>
  );
}
