import { signal, Text, View } from "nsh";
import type { InputRef, ViewRef } from "nsh";
import { Input } from "nsh/base";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { DocumentSymbolsPanel } from "../../src/ui/document-symbols-panel";
import { documentSymbolsPanelDocuments, documentSymbolsPanelRows, type DocumentSymbolsPanelState } from "../../src/ui/document-symbols-panel.states";
import { probe } from "../probe";

function Frame({ id, width, height, direction, props, interactive }: DocumentSymbolsPanelState) {
  const open = signal(props.open);
  let editor: InputRef | undefined;
  let toggle: ViewRef | null = null;
  let french: ViewRef | null = null;
  return (
    <View testID={`${id}-frame`} class="relative" style={{ width, height, direction }}>
      {interactive ? (
        <>
          <Input ref={(ref) => { editor = ref; }} class="absolute size-px opacity-0" onFocus={probe(`${id}:editorFocused`)} />
          <View class="absolute bottom-0 start-0 flex-row gap-2 text-[12.5px] leading-[18px]">
            <View ref={(node) => { toggle = node; }} testID={`${id}-toggle`} role="button" onPress={() => open.set(!open())}>
              <Text>{t("filesView.editor.symbols")}</Text>
            </View>
            <View testID={`${id}-outside`} role="button" onPress={() => {}}>
              <Text>{t("filesView.editor.goToLine")}</Text>
            </View>
            <View ref={(node) => { french = node; }} testID={`${id}-french${locale() === "fr" ? "-ready" : ""}`} role="button" onPress={() => void showLocale("fr")}>
              <Text>{t("common.language.french")}</Text>
            </View>
          </View>
        </>
      ) : null}
      <DocumentSymbolsPanel
        testID={id}
        open={open()}
        toggles={() => [toggle, french]}
        symbols={props.document ? documentSymbolsPanelDocuments[props.document].symbols : undefined}
        onOpenChange={(next) => {
          if (!interactive) return;
          probe(`${id}:open:${next}`)();
          open.set(next);
        }}
        onFocusEditor={() => editor?.focus()}
        onSelectSymbol={(symbol) => probe(`${id}:select:${JSON.stringify(symbol)}`)()}
      />
    </View>
  );
}

export function DocumentSymbolsPanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {documentSymbolsPanelRows.map((row) => (
        <View class="flex-row gap-3">
          {row.map((state) => <Frame {...state} />)}
        </View>
      ))}
    </View>
  );
}
