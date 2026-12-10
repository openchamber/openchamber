import { signal, Text, View } from "nsh";

import { JsonTreeView } from "../../src/ui/json-tree/json-tree-view";
import { jsonTreeStates } from "../../src/ui/json-tree/json-tree.states";
import { probe } from "../probe";

export function JsonTreeFixture() {
  return (
    <View testID="fixture" class="self-start w-[784px] flex-row flex-wrap items-start gap-4 p-4 bg-background text-foreground">
      {jsonTreeStates.map((state) => (
        <View class="w-[360px]" style={state.height === undefined ? undefined : { height: state.height }}>
          <JsonTreeView
            testID={state.id}
            jsonString={state.json}
            format={state.format}
            initiallyExpandedDepth={state.initiallyExpandedDepth}
            class="flex-1"
            onCopyPath={(path) => probe(`copy:${state.id}:${path}`)()}
          />
        </View>
      ))}
    </View>
  );
}

export const LITERAL = 'https://example.com /* text */ ,} ,] "quoted"';

function bigJson(count: number): string {
  return JSON.stringify({ items: Array.from({ length: count }, (_, index) => ({ id: index, name: `item ${index}` })) });
}

export function JsonTreeBehaviorFixture() {
  const source = signal('{"enabled": }');
  const format = signal<"json" | "jsonc">("jsonc");
  return (
    <View testID="fixture" class="self-start w-[400px] gap-4 p-4 bg-background text-foreground">
      <View class="flex-row gap-2">
        <View role="button" accessibilityLabel="Fix the JSON" onPress={() => source.set('{"enabled": true,}')}>
          <Text>x</Text>
        </View>
        <View role="button" accessibilityLabel="Strict JSON" onPress={() => format.set("json")}>
          <Text>x</Text>
        </View>
        <View role="button" accessibilityLabel="JSONC" onPress={() => format.set("jsonc")}>
          <Text>x</Text>
        </View>
        <View
          role="button"
          accessibilityLabel="Literal JSONC"
          onPress={() => source.set(`{// comment\n"value": /* comment */ ${JSON.stringify(LITERAL)}, "items": [1,],}`)}>
          <Text>x</Text>
        </View>
      </View>
      <View class="h-[200px]">
        <JsonTreeView testID="json-editable" jsonString={source()} format={format()} class="flex-1" />
      </View>
      <View class="h-[160px]" style={{ direction: "rtl" }}>
        <JsonTreeView testID="json-rtl" jsonString={jsonTreeStates[0].json} class="flex-1" />
      </View>
      <View class="h-[300px]">
        <JsonTreeView testID="json-big" jsonString={bigJson(400)} initiallyExpandedDepth={3} class="flex-1" />
      </View>
    </View>
  );
}
