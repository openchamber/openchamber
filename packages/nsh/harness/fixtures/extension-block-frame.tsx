import { effect, host, platform, signal, Text, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import uk from "../../src/lib/i18n/catalogs/uk.json";
import { Button } from "../../src/ui/button";
import { ExtensionBlockFrame } from "../../src/ui/extension-block-frame";
import type { ExtensionBlockPaneProps } from "../../src/ui/extension-block-frame";
import {
  EXTENSION_BLOCK_LOCALE,
  EXTENSION_BLOCK_LONG_ANSWER,
  EXTENSION_BLOCK_RESIZED_HEIGHT,
  extensionBlockFrameStates,
} from "../../src/ui/extension-block-frame.states";
import type { ExtensionBlockFrameState } from "../../src/ui/extension-block-frame.states";
import { probe } from "../probe";

const rootClass = "self-start shrink-0 items-start gap-3 bg-background p-4 text-foreground";
const answer = async () => {};

function BrokenGuest(): never {
  throw new Error("Fixture guest cannot render");
}

function ResizedGuest(props: { id: string; onResize: ExtensionBlockPaneProps["onResize"] }) {
  const ready = signal(false);
  effect(() => props.onResize(EXTENSION_BLOCK_RESIZED_HEIGHT));
  return (
    <View
      testID={ready() ? `${props.id}-content` : undefined}
      class="h-full w-full"
      onLayout={({ bounds }) => ready.set(bounds.size.height === EXTENSION_BLOCK_RESIZED_HEIGHT)}
    />
  );
}

function renderPane(state: ExtensionBlockFrameState): NonNullable<Parameters<typeof ExtensionBlockFrame>[0]["renderBlockPane"]> {
  return function FixturePane(props) {
    const retried = signal(false);
    return () => {
      switch (state.pane) {
        case "throw":
          return <BrokenGuest />;
        case "ready":
          return <View testID={`${state.id}-content`} class="h-full w-full" />;
        default:
          return retried() ? <ResizedGuest id={state.id} onResize={props.onResize} /> : (
            <View class="h-full flex-row items-center justify-center gap-3 px-6">
              <Text class="shrink text-start text-[14px] leading-5 text-muted-foreground">
                {state.pane === "loading" ? t("common.loading") : t("contextPanel.plugin.blockLoadFailed")}
              </Text>
              {state.pane === "retry" ? (
                <Button
                  testID={`${state.id}-button`}
                  size="sm"
                  variant="outline"
                  label={t("terminalView.actions.tryAgain")}
                  onPress={() => {
                    probe("retry")();
                    retried.set(true);
                  }}
                />
              ) : null}
            </View>
          );
      }
    };
  };
}

function FrameStates() {
  return (
    <View testID="fixture" class={rootClass}>
      {extensionBlockFrameStates.map((state) => (
        <View testID={`${state.id}-frame`} class="shrink-0" style={{ width: state.width, direction: state.direction }}>
          <ExtensionBlockFrame {...state.props} answer={answer} renderBlockPane={renderPane(state)} testID={state.id} />
        </View>
      ))}
    </View>
  );
}

function FrameContract() {
  const { props } = extensionBlockFrameStates[1];
  const mounted = signal(true);
  const onScreen = signal(false);
  const complete = signal(false);
  const answered = signal<string | null>(null);
  const renderBlockPane = (pane: ExtensionBlockPaneProps) => (
    <View testID="contract-guest" class="w-full gap-1">
      <Text>{pane.block.call.answered ?? `${pane.mode}/${pane.surface}/${pane.block.entry}/${pane.block.call.args.title}`}</Text>
      <View class="flex-row gap-1">
        <Button
          testID="contract-answer"
          label="Answer"
          disabled={pane.block.call.answered !== null}
          onPress={() => void pane.block.answer(EXTENSION_BLOCK_LONG_ANSWER)}
        />
        <Button testID="contract-resize" label="Resize" onPress={() => pane.onResize(97.6)} />
        <Button testID="contract-shrink" label="Shrink" onPress={() => pane.onResize(1)} />
      </View>
    </View>
  );

  return (
    <View class={rootClass}>
      <Button testID="contract-finish" label="Finish" onPress={() => complete.set(true)} />
      <Button testID="contract-reveal" label="Reveal" onPress={() => onScreen.set(true)} />
      <Button testID="contract-leave" label="Leave viewport" onPress={() => onScreen.set(false)} />
      <Button testID="contract-remount" label="Remount" onPress={() => mounted.set(!mounted())} />
      <View style={{ width: 420 }}>
        {mounted() ? (
          <ExtensionBlockFrame
            {...props}
            block={{ ...props.block, height: 144 }}
            args={{ title: "contract" }}
            testID="contract-frame"
            onScreen={onScreen()}
            complete={complete()}
            answered={answered()}
            renderBlockPane={renderBlockPane}
            answer={async (name, text) => {
              probe(`answer:${name}`)();
              answered.set(text);
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

export function ExtensionBlockFrameFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.exercisePane) return <FrameContract />;
  addTranslations({
    [EXTENSION_BLOCK_LOCALE]: {
      "common.loading": uk["common.loading"],
      "contextPanel.plugin.blockLoadFailed": uk["contextPanel.plugin.blockLoadFailed"],
      "terminalView.actions.tryAgain": uk["terminalView.actions.tryAgain"],
    },
  });
  setLocale(EXTENSION_BLOCK_LOCALE);
  return <FrameStates />;
}
