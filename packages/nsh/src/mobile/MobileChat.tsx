import { cleanup, createAnimatedValue, effect, Keyboard, keyboardFrame, safeAreaInsets, signal, Text, UrlScheme, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { Input, Sheet } from "nsh/base";
import { BackHandler, Haptics, isAvailable as mobileAvailable } from "nsh/mobile";
import { Data } from "openchamber-native";

import { Transcript } from "../chat/Transcript";
import { Sidebar } from "../screens/sidebar";
import type { TranscriptSource } from "../sources/transcript-source";
import { sessions as listed, status, transcript as live } from "../sources/desktop-data";
import { liveSource } from "../sources/live-source";
import { createSessionsStore } from "../stores/sessions";
import { createTranscriptStore } from "../stores/transcript";
import { Icon } from "../ui/icon";
import { IconButton } from "../ui/icon-button";
import { Composer } from "../ui/composer/Composer";
import type { ComposerApi } from "../ui/composer/Composer";
import { fixtureCommands, fixtureFiles } from "../ui/composer/composer.states";
import { createMobileComposerShell } from "./composer-shell";
import { connect, parsePairingLink } from "./connect";
import type { ConnectStep, Pairing } from "./connect";
import { mobileMarks } from "./marks";

const HEADER_HEIGHT = 56;
const EDGE_ZONE = 32;
const DRAWER_MS = 320;
const DRAWER_EASING: [number, number, number, number] = [0.22, 1, 0.36, 1];
const FLICK = 0.2;
const STREAM_PROMPT = "Explain the next part in depth.";

const MODELS = [
  { id: "anthropic/claude-opus-5-5", label: "Claude Opus 5.5", context: "1M context" },
  { id: "anthropic/claude-sonnet-5-5", label: "Claude Sonnet 5.5", context: "1M context" },
  { id: "openai/gpt-6.2", label: "GPT-6.2", context: "400K context" },
  { id: "opencode-go/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", context: "128K context" },
  { id: "zai/glm-5.3-flash", label: "GLM 5.3 Flash", context: "200K context" },
];

const HEADER_BUTTON = "size-10 rounded-full text-foreground";

function SheetRow(props: { label: string; detail?: string; selected?: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPress}
      class={`min-h-11 flex-row items-center gap-3 rounded-lg px-3 py-2 active:bg-interactive-hover ${props.selected ? "bg-interactive-selection" : ""}`}
    >
      <View class="flex-1">
        <Text class="text-[15px] leading-[20px] text-foreground">{props.label}</Text>
        {props.detail ? <Text class="text-[12.5px] leading-[17px] text-muted-foreground">{props.detail}</Text> : null}
      </View>
    </View>
  );
}

function OverlayPanel(props: { open: boolean; title: string; onClose: () => void; children: JSX.Element }) {
  const insets = safeAreaInsets();
  return (
    <Sheet
      open={props.open}
      onOpenChange={(event) => {
        if (!event.open) props.onClose();
      }}
      popupClass="mx-auto w-full max-w-lg rounded-t-xl border-x border-t border-border bg-surface-elevated"
      popupStyle={{ paddingBottom: insets().bottom }}
      backdropClass="bg-surface-overlay"
    >
      <View class="flex-row items-center border-b border-border py-2 pe-3 ps-4">
        <Text class="flex-1 text-[14px] font-semibold leading-[20px] text-foreground">{props.title}</Text>
        <IconButton icon="close" label="Close" class="size-8 rounded-lg" onPress={props.onClose} />
      </View>
      <View class="px-2 pb-4 pt-2" style={{ maxHeight: Math.min(windowSize().height * 0.7, 520) }}>
        {props.children}
      </View>
    </Sheet>
  );
}

export function MobileChat(props: { replaySource?: TranscriptSource }) {
  const marks = mobileMarks();
  const replay = props.replaySource;
  const transcript = createTranscriptStore(replay ?? liveSource());
  const sessions = createSessionsStore();
  if (replay) {
    transcript.load();
    for (const turnId of transcript.turnIds().slice(-2)) transcript.openTurn(turnId);
    const session = transcript.session();
    if (session) sessions.show(session, Date.now());
    effect(() => {
      const id = transcript.session()?.id;
      if (id) sessions.setBusy(id, transcript.running());
    });
  } else {
    transcript.follow();
    let loaded = "";
    effect(() => {
      const id = live().session;
      if (!id || id === loaded) return;
      loaded = id;
      transcript.open();
      transcript.scrollToEnd();
    });
  }
  cleanup(() => transcript.dispose());

  const insets = safeAreaInsets();
  const width = () => windowSize().width;
  const offset = createAnimatedValue(-width());
  const drawerOpen = signal(false);
  const model = signal(MODELS[0]);
  const modelSheet = signal(false);
  const modelInfo = signal(false);
  let composer: ComposerApi | undefined;
  const composerExpanded = signal(false);
  const connectSheet = signal(false);
  const serverUrl = signal("");
  const connectSteps = signal<ConnectStep[]>([]);
  const connecting = signal(false);
  const route = signal<string | null>(null);
  const connected = signal("");
  const sending = signal(false);
  const composerShell = createMobileComposerShell({
    alwaysExpanded: () => true,
    draftKey: () => transcript.session()?.id ?? "",
    overlayOpen: () => modelSheet() || modelInfo(),
    holdOpen: () => false,
    focusEditor: () => {
      if (!drawerOpen() && !connectSheet()) composer?.focus();
    },
    exitFullscreen: () => composer?.collapseFullscreen(),
  });

  const runConnect = (url: string, pairing?: Pairing) => {
    if (connecting() || connected()) return;
    serverUrl.set(url);
    connecting.set(true);
    connectSteps.set([]);
    void connect(url, pairing).then(({ steps, token }) => {
      connectSteps.set(steps);
      connecting.set(false);
      for (const step of steps) marks.log(`connect ${step.step} ${step.ok ? "ok" : "fail"} ${step.ms}ms ${step.detail}`);
      if (replay || steps.some((step) => !step.ok)) return;
      Data.connect(url.trim().replace(/\/+$/, ""), undefined, token ?? undefined);
      connected.set(url);
      connectSheet.set(false);
    });
  };

  const stopLinks = UrlScheme.on("open", (open) => {
    marks.log("deeplink received");
    const pairing = parsePairingLink(open.url);
    if (pairing && pairing.candidates[0]) {
      connectSheet.set(true);
      runConnect(pairing.candidates[0], pairing);
      return;
    }
    route.set("Link not recognized");
  });
  cleanup(stopLinks);

  effect(() => {
    const full = width();
    if (!drawerOpen()) offset.set(-full);
  });

  const settle = (open: boolean) => {
    drawerOpen.set(open);
    if (open) {
      composerShell.cancelOverlayCloseRestore();
      Keyboard.dismiss();
    }
    const started = Date.now();
    void offset.timing(open ? 0 : -width(), { duration: DRAWER_MS, easing: DRAWER_EASING }).then(({ finished }) => {
      if (finished) marks.log(`drawer ${open ? "open" : "closed"} ${Date.now() - started}ms`);
    });
  };
  const release = (value: number | undefined, velocity: number) => {
    const full = width();
    const projected = (value ?? -full) + velocity * FLICK;
    settle(projected > -full / 2);
  };

  effect(() => {
    if (!mobileAvailable || !drawerOpen()) return;
    return BackHandler.on("press", () => {
      settle(false);
      return true;
    });
  });

  const titles = () => (replay ? sessions.sessions() : listed().items).map((entry) => entry.title);
  const selectedIndex = () => replay ? undefined : listed().items.findIndex((entry) => entry.id === live().session);
  const panelX = offset.interpolate({ inputRange: [-width(), 0], outputRange: [-width(), 0] });
  const keyboardUp = () => keyboardFrame().height > 0;

  effect(() => marks.log(`keyboard ${Math.round(keyboardFrame().height)}`));
  marks.log(`mounted rows=${transcript.rows().length}`);
  if (marks.enabled) effect(() => marks.log(transcript.running() ? "busy" : "idle"));
  marks.onCommand((command) => {
    if (command === "send" && replay) void transcript.send(transcript.session()?.id ?? "", { text: STREAM_PROMPT, attachments: [] });
    else if (command === "end") transcript.scrollToEnd();
    else if (command === "drawer") settle(true);
    else if (command === "close") {
      settle(false);
      modelSheet.set(false);
      modelInfo.set(false);
    } else if (command === "model") modelSheet.set(true);
    else if (command === "focus") composer?.focus();
    else if (command === "blur") Keyboard.dismiss();
    else if (command.startsWith("row ")) transcript.scrollToRow(Number(command.slice(4)));
    else if (command.startsWith("connect ")) {
      connectSheet.set(true);
      runConnect(command.slice(8).trim());
    } else if (command.startsWith("pair ")) {
      const pairing = parsePairingLink(command.slice(5).trim());
      if (pairing && pairing.candidates[0]) {
        connectSheet.set(true);
        runConnect(pairing.candidates[0], pairing);
      }
    } else if (command === "connect-sheet") connectSheet.set(true);
  });

  return (
    <View
      testID="mobile-chat"
      class="flex-1 bg-background text-[16px] leading-[1.5] antialiased"
      style={{ paddingBottom: "env(keyboard-inset-height)", paddingLeft: insets().left, paddingRight: insets().right }}
      onLayout={() => marks.log("layout")}
    >
      <View class="bg-background" style={{ paddingTop: insets().top }}>
        <View class="flex-row items-center gap-1 px-2" style={{ height: HEADER_HEIGHT }}>
          <IconButton icon="list-unordered" label="Open sessions" class={HEADER_BUTTON} iconClass="size-5" onPress={() => settle(true)} />
          <View role="button" accessibilityLabel="Switch session" onPress={() => settle(true)} class="min-w-0 flex-1 flex-row items-center gap-1 rounded-lg px-2 py-1.5">
            <Text class="min-w-0 shrink truncate text-[15px] font-medium leading-[20px] text-foreground">
              {transcript.session()?.title ?? ""}
            </Text>
            <Icon name="arrow-down-s" class="size-4 text-muted-foreground" />
          </View>
          <IconButton icon="pencil-ruler-2" label="Open workspace" class={HEADER_BUTTON} iconClass="size-5" />
        </View>
      </View>
      <View
        class={composerExpanded() ? "h-0 overflow-hidden" : "min-h-0 flex-1"}
        accessibilityElementsHidden={composerExpanded()}
      >
        <Transcript store={transcript} topInset={12} tailReserve={40} gutter="px-3" phone />
      </View>
      <View
        class={`bg-background px-2 ${composerExpanded() ? "min-h-0 flex-1" : ""}`}
        style={{ paddingBottom: keyboardUp() ? 12 : Math.max(16, insets().bottom * 0.5) }}
      >
        <Composer
          placeholder="Plan, build, or ask"
          files={replay ? fixtureFiles : undefined}
          commands={replay ? fixtureCommands : undefined}
          sendDisabled={!replay && (!live().loaded || live().session !== transcript.session()?.id || transcript.running() || sending())}
          onReady={(api) => (composer = api)}
          onExpandedChange={(expanded) => composerExpanded.set(expanded)}
          onFocusChange={composerShell.onFocusChange}
          onSend={(message) => {
            const id = transcript.session()?.id ?? "";
            if (!replay && (!id || live().session !== id || sending())) return;
            sending.set(true);
            void transcript.send(id, message)
              .catch((error: unknown) => {
                if (transcript.session()?.id !== id) return;
                if (!composer?.text()) composer?.setDraft(message);
                composer?.setNotice(`Message not sent: ${String(error)}`);
              })
              .finally(() => sending.set(false));
            Haptics.impact("light");
          }}
        />
        {replay ? <View class="flex-row items-center justify-between gap-x-2 px-3.5 pt-2">
          <View
            testID="model-chip"
            role="button"
            accessibilityLabel={`Model: ${model().label}`}
            onPress={() => {
              Keyboard.dismiss();
              modelSheet.set(true);
            }}
            onLongPress={() => {
              Haptics.impact("medium");
              Keyboard.dismiss();
              modelInfo.set(true);
            }}
            class="h-8 flex-row items-center gap-1 rounded-full px-1"
          >
            <Text class="text-[13px] font-medium text-foreground">{model().label}</Text>
            <Icon name="arrow-down-s" class="size-4 text-muted-foreground" />
          </View>
          <Text class="text-[13px] font-medium text-muted-foreground">Build</Text>
        </View> : null}
      </View>

      <View
        testID="drawer"
        class="absolute inset-0 bg-background"
        style={{ translate: [panelX, 0], paddingTop: insets().top, paddingBottom: insets().bottom, pointerEvents: drawerOpen() ? "auto" : "none" }}
        accessibilityElementsHidden={!drawerOpen()}
      >
        <View class="flex-row items-center gap-2 px-2" style={{ height: HEADER_HEIGHT }}>
          <IconButton icon="close" label="Close sessions" class={HEADER_BUTTON} iconClass="size-5" onPress={() => settle(false)} />
          <View class="flex-1" />
          <IconButton icon="folder-add" label="Add project" class={HEADER_BUTTON} iconClass="size-5" />
          <IconButton icon="list-settings" label="Display mode" class={HEADER_BUTTON} iconClass="size-5" />
        </View>
        <View class="flex-1">
          <Sidebar
            sessions={titles()}
            selected={transcript.session()?.title}
            selectedIndex={selectedIndex()}
            width={width()}
            onSelectSession={(_, index) => {
              const session = listed().items[index];
              if (!replay && session) Data.openSession(session.id);
              settle(false);
            }}
            onSessionAction={replay ? () => Haptics.selection() : undefined}
          />
        </View>
        <View class="flex-row items-center justify-between gap-2 border-t border-border px-3 pt-1.5">
          <View
            testID="connect-server"
            role="button"
            accessibilityLabel="Connect to a server"
            onPress={() => connectSheet.set(true)}
            class="h-9 flex-row items-center gap-1.5 rounded-full bg-muted px-3"
          >
            <Icon name="server" class="size-4 text-muted-foreground" />
            <Text class="text-[13px] font-medium text-foreground">{connected() || (replay ? "Local fixtures" : "Connect to a server")}</Text>
          </View>
          {route() ? <Text class="shrink truncate text-[12px] text-muted-foreground">{route() ?? ""}</Text> : null}
          <IconButton icon="settings-3" label="Settings" class={HEADER_BUTTON} iconClass="size-5" />
        </View>
        <View
          testID="drawer-close-edge"
          class="absolute bottom-0 right-0 top-0"
          style={{ width: EDGE_ZONE }}
          pan={{ x: offset }}
          onPanEnd={(event) => release(event.value?.x, event.velocity.x)}
        />
      </View>
      <View
        testID="drawer-edge"
        class="absolute bottom-0 left-0"
        style={{ top: insets().top + HEADER_HEIGHT, width: EDGE_ZONE, pointerEvents: drawerOpen() ? "none" : "auto" }}
        pan={{ x: offset }}
        onPanStart={() => Keyboard.dismiss()}
        onPanEnd={(event) => release(event.value?.x, event.velocity.x)}
      />

      <OverlayPanel open={modelSheet()} title="Model" onClose={() => modelSheet.set(false)}>
        <View>
          {MODELS.map((entry) => (
            <SheetRow
              label={entry.label}
              detail={entry.id}
              selected={model().id === entry.id}
              onPress={() => {
                model.set(entry);
                Haptics.selection();
                modelSheet.set(false);
              }}
            />
          ))}
        </View>
      </OverlayPanel>
      <OverlayPanel open={connectSheet()} title="Connect to a server" onClose={() => connectSheet.set(false)}>
        <View class="gap-2 px-2">
          <Input
            testID="server-url"
            value={serverUrl()}
            onChange={({ value }) => serverUrl.set(value)}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmit={() => runConnect(serverUrl())}
            placeholder="http://192.168.1.10:3000"
            submitBehavior="submit"
            class="h-11 rounded-lg border border-border bg-background px-3 text-[15px] text-foreground"
          />
          <View
            testID="connect"
            role="button"
            accessibilityLabel="Connect"
            disabled={connecting() || Boolean(connected()) || !serverUrl()}
            onPress={() => runConnect(serverUrl())}
            class="h-10 items-center justify-center rounded-lg bg-primary"
          >
            <Text class="text-[14px] font-medium text-primary-foreground">{connecting() ? "Connecting…" : "Connect"}</Text>
          </View>
          {connectSteps().map((step) => (
            <Text class={`text-[12.5px] leading-[17px] ${step.ok ? "text-foreground" : "text-destructive"}`}>
              {`${step.ok ? "✓" : "✗"} ${step.step} · ${step.ms} ms · ${step.detail}`}
            </Text>
          ))}
          {status().error ? <Text class="text-destructive">{status().error}</Text> : null}
        </View>
      </OverlayPanel>
      <OverlayPanel open={modelInfo()} title={model().label} onClose={() => modelInfo.set(false)}>
        <View class="gap-1 px-2">
          <Text class="text-[13px] text-muted-foreground">{model().id}</Text>
          <Text class="text-[13px] text-foreground">{model().context}</Text>
        </View>
      </OverlayPanel>
    </View>
  );
}
