import { batch, mount, signal, Text, untracked, View } from "nsh";

import { trackRead } from "../../src/host/open-reads";
import { WholeSwap } from "../../src/ui/whole-swap";

type Page = "first" | "second" | "third";
const page = signal<Page>("first");
const likely = signal<Page | null>(null);
const builds = signal("");
const answered = signal(false);
const never = new Promise<Response>(() => {});
const answersFor = signal<string | null>(null);
const answer = Promise.withResolvers<Response>();
const actions = {
  point: () => likely.set("second"),
  leave: () => likely.set(null),
  answer: () => {
    answer.resolve(new Response());
    answered.set(true);
  },
  open: () => page.set("second"),
  openHovered: () => batch(() => {
    page.set("second");
    likely.set(null);
  }),
  remember: () => answersFor.set("server a"),
  otherServer: () => answersFor.set("server b"),
  back: () => page.set("first"),
  painted: () => {
    page.set("second");
    requestAnimationFrame(() => builds.set(`${builds()} frame`));
  },
  hurry: () => {
    page.set("second");
    queueMicrotask(() => page.set("third"));
  },
};

function Content(props: { page: Page }) {
  untracked(() => builds.set(`${builds()} ${props.page}`));
  if (props.page === "second") void trackRead("/api/config", untracked(answered) ? never : answer.promise);
  return <Text testID={`page-${props.page}`}>{`page ${props.page}`}</Text>;
}

mount(() => (
  <View class="h-[400px] w-[400px]">
    <Text testID="builds">{`built${builds()}`}</Text>
    {Object.entries(actions).map(([name, act]) => <View testID={name} role="button" onPress={act}><Text>{`do ${name}`}</Text></View>)}
    <View class="relative h-[100px]"><WholeSwap page={page()} likely={likely()} answersFor={() => answersFor()} testID="layer">{(shown) => <Content page={shown} />}</WholeSwap></View>
  </View>
));
