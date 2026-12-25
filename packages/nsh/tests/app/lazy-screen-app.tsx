import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { subscribePartLoadFailed } from "@/lib/chunkLoadRecovery";

import { lazyScreen } from "../../src/app/lazy-screen";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();

const loads = signal(0);
let loaded = 0;
const open = signal(false);
const label = signal("first");
const shown = signal(true);
let arrive: (() => void) | undefined;
const code = new Promise<void>((resolve) => { arrive = resolve; });

type PageProps = { open: boolean; label: string };
const Page = lazyScreen<PageProps>(async () => {
  loads.set(++loaded);
  await code;
  return (props) => <Text testID="page">{`${props.label} ${props.open ? "open" : "closed"}`}</Text>;
}, undefined, (props) => props.open);
let attempts = 0;
const flaky = signal(false);
const notice = signal("no notice");
subscribePartLoadFailed(() => notice.set("notice"));
const Flaky = lazyScreen<{ open: boolean }>(async () => {
  attempts += 1;
  if (attempts <= 2) throw new Error("https://host/nsh-plot.wasm: HTTP 404");
  return () => <Text>came later</Text>;
}, () => flaky.set(false), (props) => props.open);

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

mount(() => (
  <View class="flex-1 flex-col">
    <Text testID="loads">{String(loads())}</Text>
    <Button id="toggle" onPress={() => open.set(!open())} />
    <Button id="rename" onPress={() => label.set("second")} />
    <Button id="arrive" onPress={() => arrive?.()} />
    <Button id="mount" onPress={() => shown.set(!shown())} />
    <Button id="flaky" onPress={() => flaky.set(!flaky())} />
    {shown() ? <Page open={open()} label={label()} /> : null}
    <Text>{notice()}</Text>
    <Text>{flaky() ? "flaky open" : "flaky closed"}</Text>
    <Flaky open={flaky()} />
  </View>
));
