import { signal, View } from "nsh";

import type { ReplyCommand } from "@/components/chat/markdown/useReplyCommand";

import { ReplyCommandCode } from "../../src/ui/reply-command";
import {
  REPLY_DIRECTORY,
  REPLY_LANGUAGE,
  REPLY_SESSION,
  replyCommandRun,
  replyCommandStates,
  replyMessageID,
} from "../../src/ui/reply-command.states";
import type { ReplyCommandState } from "../../src/ui/reply-command.states";
import { probe } from "../probe";

function fixtureCommand(state: ReplyCommandState): () => ReplyCommand {
  const starting = signal(false);
  const run = replyCommandRun(state);
  const started = probe(`${state.id}:start`);
  const stopped = probe(`${state.id}:stop`);
  return () => ({
    run,
    starting: starting(),
    running: run?.shell.status === "running",
    start: () => {
      started();
      starting.set(true);
    },
    stop: stopped,
  });
}

function fixtureTerminal(id: string) {
  const started = probe(`${id}:terminal`);
  return () => {
    started();
    return new Promise<string | null>(() => undefined);
  };
}

export function ReplyCommandCodeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {replyCommandStates.map((state) => {
        const command = fixtureCommand(state);
        return (
          <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
            <ReplyCommandCode
              reply={{ sessionId: REPLY_SESSION, messageId: replyMessageID(state.id) }}
              directory={REPLY_DIRECTORY}
              language={REPLY_LANGUAGE}
              source={state.source}
              command={command()}
              terminalAvailable={state.terminal}
              startTerminal={fixtureTerminal(state.id)}
              testID={state.id}
              children={({ button, output }) => (
                <View class="w-full">
                  <View testID={`${state.id}-actions`} class="flex-row items-center">
                    {button}
                  </View>
                  {output}
                </View>
              )}
            />
          </View>
        );
      })}
    </View>
  );
}
