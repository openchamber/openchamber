import { effect, host, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import { KeepAlive, KeepAliveVisible } from "../../src/ui/keep-alive/keep-alive";
import { probe } from "../probe";

let instances = 0;

function Content(props: { name: string; text: () => string }) {
  const instance = ++instances;
  const visible = KeepAliveVisible();
  const draft = signal(props.name);
  effect(() => {
    if (!visible()) return;
    probe(`connect:${props.name}`)();
    return () => probe(`disconnect:${props.name}`)();
  });
  return (
    <View testID={`entry-${props.name}`} class="gap-1">
      <Text testID={`instance-${props.name}`}>{`${props.name}#${instance}`}</Text>
      <Input testID={`draft-${props.name}`} accessibilityLabel={`Draft ${props.name}`} value={draft()} onChange={({ value }) => draft.set(value)} class="h-6 w-40" />
      <Text testID={`text-${props.name}`}>{props.text()}</Text>
    </View>
  );
}

function Control(props: { label: string; onPress: () => void }) {
  return <View role="button" accessibilityLabel={props.label} onPress={props.onPress} class="h-6 w-16" />;
}

export function KeepAliveFixture() {
  const key = signal<string | null>("A");
  const text = signal("first");
  const capacity = Number(host.params.capacity ?? 4);
  const dropHidden = host.params.retention === "drop";
  return (
    <View testID="fixture" class="self-start gap-2 p-4 bg-background">
      <View class="flex-row gap-1">
        {["A", "B", "C", "D", "E"].map((name) => (
          <Control label={`Show ${name}`} onPress={() => key.set(name)} />
        ))}
        <Control label="Show none" onPress={() => key.set(null)} />
        <Control label="Update text" onPress={() => text.set("updated")} />
      </View>
      <View testID="entries" class="gap-2">
        <KeepAlive
          cacheKey={key()}
          capacity={capacity}
          onBeforeHide={() => probe(`before-hide:${String(key())}`)()}
          retention={dropHidden ? (entry) => <If when={entry.visible()}>{entry.children()}</If> : undefined}
        >
          {(name) => <Content name={name} text={text} />}
        </KeepAlive>
      </View>
    </View>
  );
}
