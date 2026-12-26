import { Routes } from "openchamber-native";

type RouteStreamHeader = { readonly name: string; readonly value: string };

type RouteStreamStep = {
  readonly kind: string;
  readonly status?: number | null;
  readonly contentType?: string | null;
  readonly contentLength?: string | null;
  readonly bytes?: Uint8Array | readonly number[] | null;
  readonly message?: string | null;
};

function abortReason(signal: AbortSignal) {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

const closeOnCollect = "FinalizationRegistry" in globalThis
  ? new FinalizationRegistry<number>((id) => {
      Routes.closeStream(id);
    })
  : null;

const bytesOf = (bytes: Uint8Array | readonly number[]) => (bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));

export function acceptsEventStream(headers: Headers): boolean {
  return (headers.get("accept") ?? "").toLowerCase().includes("text/event-stream");
}

export async function streamedRoute(path: string, headers: readonly RouteStreamHeader[], expectedBase: string | null, connection: number, signal: AbortSignal | null): Promise<Response> {
  if (signal?.aborted) throw abortReason(signal);
  return streamedAnswer(await Routes.openStream(path, [...headers], expectedBase, connection), signal);
}

export async function ownServerWork(signal: AbortSignal): Promise<Response> {
  if (signal.aborted) throw abortReason(signal);
  return streamedAnswer(await Routes.openWorkStream(), signal);
}

async function streamedAnswer(id: number, signal: AbortSignal | null): Promise<Response> {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", close);
    Routes.closeStream(id);
  };
  signal?.addEventListener("abort", close, { once: true });
  if (signal?.aborted) {
    close();
    throw abortReason(signal);
  }
  const queue: RouteStreamStep[] = [];
  const next = async (): Promise<RouteStreamStep | null> => {
    if (queue.length === 0 && !closed) queue.push(...(await Routes.readStream(id)));
    return queue.shift() ?? null;
  };
  const head = await next();
  if (signal?.aborted) {
    close();
    throw abortReason(signal);
  }
  const status = head?.kind === "open" ? (head.status ?? null) : null;
  if (status === null) {
    close();
    throw new TypeError(head?.message ?? "The OpenChamber server did not answer the stream");
  }
  const answerHeaders = new Headers();
  if (head?.contentType) answerHeaders.set("content-type", head.contentType);
  if (head?.contentLength) answerHeaders.set("content-length", head.contentLength);
  if (status !== 200) {
    close();
    return new Response(null, { status, headers: answerHeaders });
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const step = await next();
      if (signal?.aborted) {
        controller.error(abortReason(signal));
        return;
      }
      if (step?.kind === "end") {
        close();
        controller.close();
        return;
      }
      if (step === null || step.kind === "error") {
        close();
        controller.error(new TypeError(step?.message ?? "The OpenChamber server's stream broke off"));
        return;
      }
      if (step.bytes) controller.enqueue(bytesOf(step.bytes));
    },
    cancel() {
      close();
    },
  });
  closeOnCollect?.register(body, id);
  return new Response(body, { status, headers: answerHeaders });
}
