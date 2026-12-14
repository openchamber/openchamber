import * as React from "react";
import { useSonner } from "sonner";

import { FieldDictationHost } from "@/components/dictation/FieldDictationHost";
import { DictationClient } from "@/lib/dictation/dictation-client";
import type { DictationClientMessage, DictationServerMessage } from "@/lib/dictation/dictation-client";
import { startFieldDictation, useFieldDictationStore } from "@/lib/dictation/fieldDictation";
import { I18nProvider } from "@/lib/i18n";
import type { RelayTunnelWebSocket } from "@/lib/relay/tunnel-client";

import { fieldDictationHostStates, heldTranscript } from "../../../src/ui/field-dictation-host.states";
import { Tagger } from "./tag";

type FixtureFailure = { error: string; partialTranscript?: string };

class FixtureSocket implements RelayTunnelWebSocket {
  readyState = 1;
  onopen: RelayTunnelWebSocket["onopen"] = null;
  onmessage: RelayTunnelWebSocket["onmessage"] = null;
  onclose: RelayTunnelWebSocket["onclose"] = null;
  onerror: RelayTunnelWebSocket["onerror"] = null;
  constructor(private readonly getFailure: () => FixtureFailure | undefined) {}

  send(data: string) {
    const message: DictationClientMessage = JSON.parse(data);
    const { dictationId } = message;
    if (message.type === "start") this.answer({ type: "ack", dictationId, ackSeq: -1 });
    if (message.type !== "finish") return;
    const failure = this.getFailure();
    if (failure) {
      if (failure.partialTranscript) this.answer({ type: "partial", dictationId, text: failure.partialTranscript });
      this.answer({ type: "error", dictationId, error: failure.error, retryable: true });
    } else {
      this.answer({ type: "final", dictationId, text: heldTranscript });
    }
  }

  answer(message: DictationServerMessage) {
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(message) }));
  }

  close() {
    this.readyState = 3;
  }
}

const audioNode = () => ({ connect: () => {}, disconnect: () => {} });
type Speak = () => void;

function installCapture(ready: (speak: Speak) => void) {
  const audio = Object.getOwnPropertyDescriptor(window, "AudioContext");
  const media = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  class FixtureAudioContext {
    readonly state = "running";
    readonly sampleRate = 16_000;
    readonly destination = audioNode();
    close = async () => {};
    createMediaStreamSource = audioNode;
    createGain = () => ({ ...audioNode(), gain: { value: 1 } });
    createScriptProcessor() {
      const node: ReturnType<typeof audioNode> & {
        onaudioprocess: ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null;
      } = {
        ...audioNode(),
        onaudioprocess: null,
      };
      node.connect = () => ready(() => node.onaudioprocess?.({
        inputBuffer: { getChannelData: () => new Float32Array(16_000).fill(0.1) },
      }));
      return node;
    }
  }
  Object.defineProperty(window, "AudioContext", { configurable: true, writable: true, value: FixtureAudioContext });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }) },
  });
  return () => {
    if (audio) Object.defineProperty(window, "AudioContext", audio);
    else Reflect.deleteProperty(window, "AudioContext");
    if (media) Object.defineProperty(navigator, "mediaDevices", media);
    else Reflect.deleteProperty(navigator, "mediaDevices");
  };
}

function tagNotices(root: HTMLElement) {
  for (const { id } of fieldDictationHostStates) {
    const notice = root.querySelector(`[data-testid="${id}-1"]`);
    const [recover, retry] = notice?.querySelectorAll("button") ?? [];
    recover?.parentElement?.setAttribute("data-testid", `${id}-1-actions`);
    recover?.setAttribute("data-testid", `${id}-1-recover`);
    retry?.setAttribute("data-testid", `${id}-1-retry`);
  }
}

function Fixture({ holdDelivery }: { holdDelivery: boolean }) {
  const { toasts } = useSonner();
  const recordings = useFieldDictationStore((state) => state.recordings);
  const [initialized, setInitialized] = React.useState(false);
  const [delivering, setDelivering] = React.useState<ReadonlySet<string>>(new Set());
  const [{ client, setFailure }] = React.useState(() => {
    let failure: FixtureFailure | undefined;
    const client = new DictationClient(async () => {
      const socket = new FixtureSocket(() => failure);
      queueMicrotask(() => socket.answer({ type: "ready" }));
      return socket;
    });
    return { client, setFailure: (next?: FixtureFailure) => { failure = next; } };
  });

  React.useEffect(() => {
    let active = true;
    let capture: (speak: Speak) => void = () => {};
    const restoreCapture = installCapture((speak) => capture(speak));
    queueMicrotask(async () => {
      const ordered = [...fieldDictationHostStates.filter(({ props }) => !props.recording), ...fieldDictationHostStates.filter(({ props }) => props.recording)];
      for (const { id, props } of ordered) {
        if (!active) return;
        if (props.error === undefined && !props.recording) continue;
        const captured = new Promise<Speak>((resolve) => { capture = resolve; });
        startFieldDictation({
          fieldKey: id,
          panelKey: id,
          showFailureToast: props.showFailureToast,
          insert: async () => {
            if (!holdDelivery) return;
            setDelivering((before) => new Set([...before, id]));
            await new Promise<void>((resolve) => setTimeout(resolve, 250));
            if (active) setDelivering((before) => {
              const next = new Set(before);
              next.delete(id);
              return next;
            });
          },
        });
        const speak = await captured;
        if (!active) return;
        speak();
        if (props.recording) continue;
        if (props.error === undefined) continue;
        setFailure({ error: props.error, partialTranscript: props.partialTranscript });
        await useFieldDictationStore.getState().recordings.find((recording) => recording.fieldKey === id)?.actions?.confirmDictation();
        setFailure();
      }
      if (active) setInitialized(true);
    });
    return () => {
      active = false;
      restoreCapture();
      client.cancelAllForRuntimeSwitch();
      useFieldDictationStore.setState({ recordings: [] });
    };
  }, [client, setFailure, holdDelivery]);

  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
      <FieldDictationHost client={client} />
      <Tagger apply={tagNotices} />
      {fieldDictationHostStates.map(({ id, width, direction, props }) => {
        const failure = initialized ? toasts.find(({ description }) =>
          React.isValidElement<{ error: string | null }>(description) && description.props.error === props.error) : undefined;
        const resolved = initialized && props.error !== undefined && !delivering.has(id) && !recordings.some((recording) => recording.fieldKey === id);
        return (
          <div key={id} dir={direction} data-testid={id} style={{ width }}>
            {failure && React.isValidElement(failure.description) ? (
              <div data-testid={`${id}-1`}>
                <div data-testid={`${id}-1-title`} className="typography-ui-label py-0.5 font-medium">
                  {failure.title instanceof Function ? failure.title() : failure.title}
                </div>
                <div data-testid={`${id}-1-description`} className="typography-meta text-muted-foreground">
                  {failure.description}
                </div>
              </div>
            ) : null}
            {resolved ? <div data-testid={`${id}-resolved`} className="h-px" /> : null}
          </div>
        );
      })}
    </div>
  );
}

export function FieldDictationHostFixture() {
  const params = new URLSearchParams(location.search);
  const holdDelivery = params.get("state") === "delivery-hold" || location.hash === "#delivery-hold" || params.get("holdDelivery") === "true";
  return <I18nProvider><Fixture holdDelivery={holdDelivery} /></I18nProvider>;
}
