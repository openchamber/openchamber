import { host, mount, Storage } from "nsh";
import { Window } from "nsh/desktop";

import { ChatScreen } from "./src/chat/ChatScreen";
import { fixtureSource } from "./src/sources/transcript-source";
import { SELECTION_KEY } from "./src/perf/selection-probe";

const fixtures = host.params.fixtures ? String(host.params.fixtures) : undefined;
const onSelection = host.params.selectionProbe ? (text: string) => void Storage.setItem(SELECTION_KEY, text) : undefined;

mount(() => (
  <Window id="main" title="OpenChamber">
    {() => <ChatScreen source={fixtureSource({ dir: fixtures })} onSelection={onSelection} />}
  </Window>
));
