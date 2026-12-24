import { mount, signal, Text, untracked, View } from "nsh";

import { trackRead } from "../../src/host/open-reads";
import { WholeSwap } from "../../src/ui/whole-swap";

type Page = "first" | "second" | "third";
const page = signal<Page>("first");
const likely = signal<Page | null>(null);
const builds = signal("");
const answer = Promise.withResolvers<void>();
const actions = {
  point: () => likely.set("second"),
  leave: () => likely.set(null),
  answer: () => answer.resolve(),
  open: () => page.set("second"),
};

function Content(props: { page: Page }) {
  untracked(() => builds.set(`${builds()} ${props.page}`));
  if (props.page === "second") void trackRead("/api/config", answer.promise);
  return <Text testID={`page-${props.page}`}>{`page ${props.page}`}</Text>;
}

mount(() => (
  <View class="h-[400px] w-[400px]">
    <Text testID="builds">{`built${builds()}`}</Text>
    {Object.entries(actions).map(([name, act]) => <View testID={name} role="button" onPress={act}><Text>{`do ${name}`}</Text></View>)}
    <View class="relative h-[100px]"><WholeSwap page={page()} likely={likely()} testID="layer">{(shown) => <Content page={shown} />}</WholeSwap></View>
  </View>
));
