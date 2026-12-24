import { computed, host, platform, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { Button } from "../../src/ui/button";
import { ChatErrorBoundary, ChatErrorBoundaryView } from "../../src/ui/chat-error-boundary";
import { baseId, chatErrorBoundaryStates, sessionActions } from "../../src/ui/chat-error-boundary.states";
import { probe } from "../probe";

type Frame = (typeof chatErrorBoundaryStates)[number];

function ThrowChat(props: { error: string | false }): JSX.Element {
  if (props.error === false) throw false;
  throw new Error(props.error);
}

function SessionChat(props: { sessionId: string; broken: boolean }) {
  const count = signal(0);
  const fail = probe("chat-failed");
  const mount = probe("chat-mounted");
  const increment = probe("chat-incremented");
  const check = () => {
    if (!props.broken) return;
    fail();
    throw new Error(`Failed ${props.sessionId}`);
  };
  const failOnceIfBrokenFromTheStart = () => untracked(check);
  failOnceIfBrokenFromTheStart();
  return () => {
    check();
    return (
      <View ref={mount} class="items-start">
        <Button
          testID={`${baseId}-chat`}
          variant="outline"
          size="sm"
          label={`Chat ${props.sessionId}: ${count()}`}
          onPress={() => {
            increment();
            count.set(count() + 1);
          }}
        />
      </View>
    );
  };
}

function InteractiveChat() {
  const session = signal({ sessionId: "A", broken: host.params.initialSession !== "healthy" });
  const broken = computed(() => session().broken);
  return (
    <>
      <ChatErrorBoundary testID={baseId} sessionId={session().sessionId}>
        <SessionChat sessionId={session().sessionId} broken={broken()} />
      </ChatErrorBoundary>
      <View class="absolute top-0 end-0 flex-row gap-1">
        {sessionActions.map((action) => {
          const pressed = probe(action.id);
          return (
            <Button
              testID={action.id}
              size="sm"
              variant="outline"
              label={action.label}
              onPress={() => {
                pressed();
                session.set({ sessionId: action.sessionId, broken: action.broken });
              }}
            />
          );
        })}
      </View>
    </>
  );
}

function StateContent({ state }: { state: Frame }) {
  if (state.interactive) return <InteractiveChat />;
  const child = () => state.error === undefined
    ? (state.content ? <Text testID={state.id} class="text-[16px] leading-[24px]">{state.content}</Text> : null)
    : <ThrowChat error={state.error} />;
  return state.texts ? (
    <ChatErrorBoundaryView
      testID={state.id}
      sessionId={state.sessionId}
      defaultDetailsOpen={state.detailsOpen}
      texts={state.texts}
    >
      {child()}
    </ChatErrorBoundaryView>
  ) : (
    <ChatErrorBoundary testID={state.id} sessionId={state.sessionId} defaultDetailsOpen={state.detailsOpen}>
      {child()}
    </ChatErrorBoundary>
  );
}

export function ChatErrorBoundaryFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="relative self-start bg-background text-foreground antialiased">
      {[false, true].map((failed) => (
        <View class={`flex-row items-start gap-2 ${failed ? "" : "absolute bottom-0 start-0"}`}>
          {chatErrorBoundaryStates.filter((state) => (state.error !== undefined) === failed).map((state) => (
            <View testID={`${state.id}-frame`} class="relative shrink-0" style={{ width: state.width, direction: state.direction }}>
              <StateContent state={state} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
