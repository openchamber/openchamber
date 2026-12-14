import { signal, View } from "nsh";
import type { JSX } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { label, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ToolExpandedContent } from "../../src/ui/tool-expanded-content";
import { toolDirectory, toolExpandedContentStates } from "../../src/ui/tool-expanded-content.states";
import type { ToolExpandedState } from "../../src/ui/tool-expanded-content.states";
import { probe } from "../probe";

function ToolFixture(props: { state: ToolExpandedState }) {
  const state = props.state;
  const actions = signal<(() => JSX.Element) | null>(null);

  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      {state.header ? <View testID={`${state.id}-header`} class="flex-row items-center">{() => actions()?.()}</View> : null}
      <ToolExpandedContent
        testID={state.id}
        part={state.part}
        state={state.part.state}
        currentDirectory={toolDirectory}
        isExpanded={!state.collapsed}
        presentation={state.presentation}
        headerActionsSlot={state.header ? (render) => {
          actions.set(render);
          return () => actions.set(null);
        } : null}
        data={state.data}
        openFile={(target) => probe(`file:${target.absolutePath}:${target.line}`)()}
        openDiff={(target) => probe(`diff:${target.relativePath}:${target.line}`)()}
        onShowPopup={(popup) => probe(`popup:${popup.title}`)()}
      />
    </View>
  );
}

export function ToolExpandedContentFixture() {
  useUIStore.setState({ isMobile: false, diffLayoutPreference: "inline" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Button testID="tool-show-uk" label={label("uk")} onPress={() => void showLocale("uk")} />
      <View class="flex-row items-start gap-3">
        {[toolExpandedContentStates.slice(0, 11), toolExpandedContentStates.slice(11, 22), toolExpandedContentStates.slice(22)].map((column) => (
          <View class="gap-3">{column.map((state) => <ToolFixture state={state} />)}</View>
        ))}
      </View>
    </View>
  );
}
