import { cleanup, host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ChatSearchBar } from "../../src/ui/chat-search-bar";
import type { ChatSearchBarProps } from "../../src/ui/chat-search-bar";
import { chatSearchBarStates, searchFixtureAnswer } from "../../src/ui/chat-search-bar.states";
import type { ChatSearchBarState } from "../../src/ui/chat-search-bar.states";
import { probe } from "../probe";

const searchResults: NonNullable<ChatSearchBarProps["searchResults"]> = ({ query, signal: abort }) => {
  if (!query.split(/\s+/).some((term) => Array.from(term).length >= 3)) return { status: "too-short" };
  const answer = searchFixtureAnswer(query);
  if (answer.status === "error") return Promise.reject(new Error("Fixture search failed"));
  if (answer.status === "loading") {
    return new Promise((resolve) => {
      abort.addEventListener("abort", () => resolve({ status: "unavailable" }), { once: true });
    });
  }
  if (answer.status !== "ready") return answer;
  return { ...answer, terms: [query] };
};

function SearchExample(props: { state: ChatSearchBarState }) {
  const { id, width, direction, query } = props.state;
  const open = signal(true);
  let settle: ((interrupted: boolean) => void) | undefined;
  const manual = host.params.manualLanding === "true";
  if (manual) {
    const release = host.on(`${id}:settle`, () => settle?.(false));
    const interrupt = host.on(`${id}:interrupt`, () => settle?.(true));
    cleanup(release);
    cleanup(interrupt);
  }
  const transcript: NonNullable<ChatSearchBarProps["scrollNode"]> = {
    showSearchMatch: ({ target, place, takeViewport, onShown, onInterrupted }) => {
      probe(`${id}:show:${target.messageId}:${place.kind}:${place.index}`)();
      const land = (interrupted: boolean) => {
        settle = undefined;
        if (interrupted) {
          onInterrupted();
          return;
        }
        takeViewport();
        const row = target.messageId === "unique-message" ? 12 : 2 + place.index * 12;
        onShown({ key: `m:${target.messageId}`, part: `p:${row}`, row, order: 0 });
      };
      if (manual) settle = land;
      else land(false);
      return () => {
        if (settle === land) settle = undefined;
      };
    },
    paintSearchHighlights: ({ current, messageIds, terms }) => {
      if (current) {
        probe(`${id}:highlight:${current.row}`)();
        probe(`${id}:paint:${messageIds.join(",")}:${terms.join(",")}`)();
      } else if (messageIds.length === 0 && terms.length === 0) {
        probe(`${id}:clear-highlights`)();
      }
    },
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      {open() ? (
        <ChatSearchBar
          testID={id}
          sessionId={id}
          scrollNode={transcript}
          focusRequest={0}
          initialQuery={query}
          searchResults={searchResults}
          onTakeViewport={probe(`${id}:onTakeViewport`)}
          onClose={() => {
            probe(`${id}:onClose`)();
            open.set(false);
          }}
        />
      ) : null}
    </View>
  );
}

export function ChatSearchBarFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const localized = signal(false);
  void showLocale("fr").then((loaded) => localized.set(loaded));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {localized() ? chatSearchBarStates.map((state) => <SearchExample state={state} />) : null}
    </View>
  );
}
