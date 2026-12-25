import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

// The app's first batch holds no view: the views wait for an answer, as they wait for the rest of the script on a busy machine.
const answered = signal(false);
const answer = fetch(host.params.from === "server" ? "/health" : "https://example.test/health");

const Late = () => (
  <View testID="late-view" class="h-[100px] w-[200px] bg-background">
    <Text>Drawn late</Text>
  </View>
);

if (host.params.first === "window") mount(() => <>{answered() ? <Late /> : null}</>);

void answer.then(() => {
  answered.set(true);
  if (host.params.first === "nothing") mount(() => <Late />);
});
