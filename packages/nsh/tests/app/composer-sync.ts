import { signal } from "nsh";
import type { SessionRow, Sessions, SessionsByDirectory } from "openchamber-native";
import { Data } from "openchamber-native";

import { opencodeClient, type OpenCodeClient } from "@/lib/opencode/client";
import type { Metadata } from "@/lib/opencode/model";
import { validateRuntimeResponse } from "@/lib/opencode/runtime-routing";
import { useConfigStore } from "@/stores/useConfigStore";

import { probe } from "../../harness/probe";
import { bridgeSessionActions } from "../../src/state/native-session-actions";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";

let held: Promise<never> | undefined;

/** Keeps the next prompt on its way until the returned function refuses it. */
export function holdNextPrompt(): () => void {
  let refuse = () => {};
  const refused = new Promise<never>((_resolve, reject) => { refuse = () => reject(new Error("The model is not allowed")); });
  refused.catch(() => undefined);
  held = refused;
  return refuse;
}

const names = new Map<string, string>();

/** A name the tests can expect for a session whose ID the composer minted: `ses_new_1`, `ses_new_2`. */
export function nameNewSession(id: string): string {
  const name = names.get(id) ?? `ses_new_${names.size + 1}`;
  names.set(id, name);
  return name;
}
const nameOf = (id: string) => names.get(id) ?? id;
export const newSessionNamed = (name: string) => [...names].find(([, given]) => given === name)?.[0] ?? name;

const picked = new Map<"agent" | "model" | "variant", string | null>();

/** The model and agent a created session starts with, as the server keeps them. */
export function pickAtCreate(options: Parameters<typeof opencodeClient.createSession>[0]): void {
  picked.set("agent", options?.agent ?? null).set("variant", options?.model?.variant ?? null)
    .set("model", options?.model ? `${options.model.providerID}/${options.model.id}` : null);
}

let heldRevert: Promise<void> | undefined;

/** Keeps the next staged revert waiting until the returned function lets it through. */
export function holdNextRevert(): () => void {
  let release = () => {};
  heldRevert = new Promise((resolve) => { release = resolve; });
  return () => release();
}

/** A prompt that fails with this text reached the server: only the answer was lost. */
export const ANSWER_LOST = "Failed to fetch: answer lost";
/** A prompt that fails with this text never left: the connection to the server was down. */
export const NOT_DELIVERED = "Failed to fetch: not delivered";

type Prompt = Parameters<OpenCodeClient["session"]["prompt"]>[0];

/** `target` with the methods in `answers` answered by the test. */
const answering = <Target extends OpenCodeClient | OpenCodeClient[keyof OpenCodeClient], Answers>(target: Target, answers: Answers): Target =>
  Object.create(target, Object.getOwnPropertyDescriptors(answers));

/**
 * The sync runtime the live composer reads and React's send writes to, over no sessions, connected.
 * Sends run packages/ui's own client down to the OpenCode SDK, which answers here as a server would:
 * a context message goes to the test's `opencodeClient.addSessionNote`, the prompt to its
 * `Data.prompt`, and the message list holds what was taken.
 */
export function installComposerSync(directory: string, items: SessionRow[] = []): void {
  const sessions = signal<SessionsByDirectory>({ entries: [{ directory, items }] });
  const live = signal<Sessions>({ items });
  bridgeRuntimeAPIs();
  bridgeSessionActions(bridgeSync({ sessions, live, directory: () => directory, load: async () => undefined }));
  useConfigStore.setState({ isConnected: true, hasEverConnected: true, connectionPhase: "connected" });
  // What the test's server holds: the messages it took, even when its answer got lost.
  const taken = new Map<string, string>();
  const session = {
    switchModel: async ({ model }: { model: { providerID: string; id: string; variant?: string | null } }) => {
      picked.set("model", `${model.providerID}/${model.id}`).set("variant", model.variant ?? null);
    },
    switchAgent: async ({ agent }: { agent: string }) => { picked.set("agent", agent); },
    synthetic: async ({ sessionID, text, metadata }: { sessionID: string; text: string; metadata?: Metadata }) => {
      await opencodeClient.addSessionNote({ runtimeKey: "", sessionId: sessionID, text, metadata: metadata ?? {} });
    },
    interrupt: async ({ sessionID, resume }: { sessionID: string; resume?: boolean }) => {
      probe(`interrupt:${sessionID}:${resume === true ? "resume" : "stop"}`)();
      return { interrupted: true };
    },
    revert: { stage: async ({ sessionID, messageID }: { sessionID: string; messageID: string }) => {
      probe(`stage-revert:${sessionID}`)();
      await heldRevert;
      return { messageID };
    }, commit: async ({ sessionID }: { sessionID: string }) => probe(`commit-revert:${sessionID}`)() },
    shell: async ({ sessionID, command }: { sessionID: string; command: string }) => probe(`shell:${nameOf(sessionID)}:${command}`)(),
    prompt: async (prompt: Prompt) => {
      const id = prompt.id ?? "";
      const holding = held;
      held = undefined;
      await holding;
      if (prompt.delivery) probe(`delivery:${prompt.delivery}:${prompt.text}`)();
      for (const file of prompt.files ?? []) probe(`file:${file.name}:${file.uri.slice(0, 40)}`)();
      try {
        await Data.prompt(prompt.sessionID, prompt.text, [], picked.get("agent") ?? null, picked.get("model") ?? null, picked.get("variant") ?? null);
      } catch (error) {
        if (String(error).includes(ANSWER_LOST)) taken.set(id, prompt.text);
        if (String(error).includes(NOT_DELIVERED)) {
          validateRuntimeResponse(new Response("", { status: 503, headers: { "x-openchamber-error": "opencode-unreachable" } }));
        }
        throw error;
      }
      taken.set(id, prompt.text);
    },
  };
  const message = {
    list: async ({ sessionID }: { sessionID: string }) => {
      probe(`confirm:${sessionID}`)();
      return { data: [...taken].map(([id, text]) => ({ id, type: "user", text, time: { created: 1 } })), cursor: {} };
    },
  };
  const agent = { list: async () => ({ data: [] }) };
  const sdk = opencodeClient.getScopedSdkClient.bind(opencodeClient);
  opencodeClient.getScopedSdkClient = (scope) => {
    const client = sdk(scope);
    return answering(client, { session: answering(client.session, session), message: answering(client.message, message), agent: answering(client.agent, agent) });
  };
}
