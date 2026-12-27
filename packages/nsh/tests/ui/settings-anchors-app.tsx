import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { revealSettingsAnchor, settingsAnchor } from "../../src/ui/settings-anchors";

function Row(props: { testID: string; item: string }) {
  const anchor = settingsAnchor(() => props.item);
  return <View ref={anchor.ref} testID={props.testID} class={anchor.highlightClass()}><Text>{`${props.testID} ${anchor.highlightClass() ? "lit" : "dark"}`}</Text></View>;
}

function SettingsAnchorsApp() {
  const first = signal(false);
  const second = signal(true);
  const found = signal("not asked");
  return (
    <View class="h-full w-full bg-background text-foreground">
      <If when={first()}><Row testID="first" item="providers.models" /></If>
      <If when={second()}><Row testID="second" item="providers.models" /></If>
      <Row testID="delivery" item="notifications.delivery" />
      <View testID="show-first" role="button" onPress={() => first.set(true)}><Text>Show first</Text></View>
      <View testID="drop-first" role="button" onPress={() => first.set(false)}><Text>Drop first</Text></View>
      <View testID="drop-second" role="button" onPress={() => second.set(false)}><Text>Drop second</Text></View>
      <View testID="reveal" role="button" onPress={() => found.set(String(revealSettingsAnchor("providers.models")))}><Text>{`found:${found()}`}</Text></View>
      <View testID="reveal-extensions" role="button" onPress={() => found.set(String(revealSettingsAnchor("notifications.extensions")))}><Text>Extensions</Text></View>
    </View>
  );
}

mount(SettingsAnchorsApp);
