import { Storage, Text, View, host, signal } from "nsh";
import type { JSX } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MarkdownMermaid } from "../../src/ui/markdown-mermaid";
import type { MarkdownMermaidProps } from "../../src/ui/markdown-mermaid";
import {
  markdownMermaidRows, mermaidAsciiCode, mermaidCode, mermaidControls, mermaidInput, mermaidLocale,
} from "../../src/ui/markdown-mermaid.states";
import { probe } from "../probe";
import rendered from "./markdown-mermaid.rendered.json";

const renderers: NonNullable<MarkdownMermaidProps["renderers"]> = {
  renderMermaidASCII(source) {
    if (source === mermaidCode) return rendered.asciiFlow;
    if (source === mermaidAsciiCode) return rendered.asciiSequence;
    throw new Error("Unsupported fixture diagram");
  },
  renderMermaidSVG(source) {
    if (source === mermaidCode) return rendered.svg;
    throw new Error("Unsupported fixture diagram");
  },
};

type State = (typeof markdownMermaidRows)[number][number];

function FixtureState({ state }: { state: State }) {
  const slot = signal<(() => JSX.Element) | null>(null);
  const title = signal("");
  const ascii = () => useUIStore((value) => value.mermaidRenderingMode) === "ascii";
  const deferred = host.params.loading === "true" && state.controls === "all";
  const loadRenderers = deferred ? () => new Promise<typeof renderers>((resolve) => {
    setTimeout(() => resolve(renderers), 600);
  }) : undefined;
  const preview: MarkdownMermaidProps["onShowPopup"] = state.preview ? (payload) => {
    probe(`${state.id}-preview`)();
    void Storage.setItem(`${state.id}-popup`, JSON.stringify(payload));
    title.set(payload.title ?? "");
  } : undefined;
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      {state.controls === "slot" ? (
        <View testID={`${state.id}-slot`} class="h-6 flex-row items-center justify-end gap-0.5">
          {() => slot()?.()}
        </View>
      ) : null}
      <MarkdownMermaid
        code={state.code}
        language="mermaid"
        isIncomplete={mermaidInput(state, ascii()).isIncomplete}
        testID={state.id}
        diagramNumber={1}
        purpose={state.purpose}
        renderers={deferred ? null : renderers}
        loadRenderers={loadRenderers}
        mermaidControls={{ ...mermaidControls(state), toolbarSlot: state.controls === "slot" ? slot.set : undefined }}
        onShowPopup={preview}
        onDownloadSvg={(svg, filename) => {
          probe(`${state.id}-download`)();
          void Storage.setItem(`${state.id}-file`, JSON.stringify({ svg, filename }));
        }}
      />
      {title() ? <Text testID={`${state.id}-preview`} class="text-[16px] leading-6">{title()}</Text> : null}
    </View>
  );
}

export function MarkdownMermaidFixture() {
  const ready = signal(false);
  useUIStore.setState({ mermaidRenderingMode: "svg" });
  void showLocale(mermaidLocale).then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? <>
        {markdownMermaidRows.map((row) => (
          <View class="flex-row items-start gap-3">
            {row.map((state) => <FixtureState state={state} />)}
          </View>
        ))}
        <Button
          testID="markdown-mermaid-mode"
          size="xs"
          variant="ghost"
          label={t("settings.openchamber.visual.option.mermaidRendering.ascii.label")}
          onPress={() => useUIStore.setState({ mermaidRenderingMode: "ascii" })}
        />
      </> : null}
    </View>
  );
}
