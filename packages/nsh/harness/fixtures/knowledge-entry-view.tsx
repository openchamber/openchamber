import { host, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { addTranslations, t as translate } from "nsh/i18n";

import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { t } from "../../src/lib/i18n";
import { KnowledgeBackButton, KnowledgeEntryView } from "../../src/ui/knowledge-entry-view";
import { knowledgeEntryKeys as keys, knowledgeEntryStatesFor } from "../../src/ui/knowledge-entry-view.states";
import type { KnowledgeEntryState } from "../../src/ui/knowledge-entry-view.states";
import { probe } from "../probe";

function EntryFrame(state: KnowledgeEntryState) {
  const closed = signal(false);
  const id = (part: string) => `${state.id}-${part}`;
  const text = (key: (typeof keys)[keyof typeof keys]) =>
    state.direction === "rtl" ? translate(key, { locale: "ar" }) : t(key);
  const close = () => {
    probe(id("close"))();
    closed.set(true);
  };

  return (
    <View testID={id("frame")} class="shrink-0" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {closed() ? (
        <Text testID={id("returned")}>{text(keys.returned)}</Text>
      ) : state.standalone ? (
        <View class="flex-row">
          <KnowledgeBackButton testID={state.id} label={text(keys.memoryBack)} onClick={close} />
        </View>
      ) : (
        <KnowledgeEntryView
          testID={state.id}
          backLabel={text(keys.notesBack)}
          showBack={state.showBack}
          onClose={close}
          meta={state.empty ? null : (
            <Text testID={id("meta")} class="truncate text-start">{text(state.long ? keys.longMeta : keys.meta)}</Text>
          )}
          actions={state.action ? (
            <View
              testID={id("action")}
              role="button"
              accessibilityLabel={text(keys.action)}
              disabled={state.action === "disabled"}
              onPress={probe(id("action"))}
              class="h-6 items-center justify-center rounded-[7px] px-2 hover:bg-interactive-hover focus-visible:bg-interactive-hover disabled:opacity-40"
            >
              <Text class="whitespace-nowrap">{text(keys.action)}</Text>
            </View>
          ) : null}
        >
          {state.editor ? (
            <Input
              testID={id("editor")}
              class="h-7 w-full rounded-[7px] bg-muted px-2 text-[14px] leading-5 text-foreground"
              accessibilityLabel={text(keys.editor)}
            />
          ) : state.empty ? null : (
            <Text testID={id("body")} class="text-start">{text(state.long ? keys.longBody : keys.body)}</Text>
          )}
        </KnowledgeEntryView>
      )}
    </View>
  );
}

export function KnowledgeEntryViewFixture() {
  addTranslations({ ar: arabic });
  const states = knowledgeEntryStatesFor(String(host.params.state ?? ""));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-[14px] leading-5 text-foreground antialiased">
      {states.map((state) => <EntryFrame {...state} />)}
    </View>
  );
}
