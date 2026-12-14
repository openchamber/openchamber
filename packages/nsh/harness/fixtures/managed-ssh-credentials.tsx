import { View, signal } from "nsh";

import type { GitManagedSshIntent, GitManagedSshResult } from "@/lib/api/types";

import { ManagedSshCredentials, type ManagedSshGit } from "../../src/ui/managed-ssh-credentials";
import { managedSshCredentialsStates, managedSshReplyAt, type ManagedSshCredentialsState, type ManagedSshReplies, type ManagedSshReply } from "../../src/ui/managed-ssh-credentials.states";
import { probe } from "../probe";

const answer = (reply: ManagedSshReply | undefined): Promise<GitManagedSshResult> => {
  if (reply === undefined || reply === "pending") return new Promise<GitManagedSshResult>(() => {});
  if (reply === "fail") return Promise.reject(new Error("offline"));
  return Promise.resolve(reply);
};

const replier = (replies: ManagedSshReplies) => {
  const calls = { inventory: 0, discover: 0, import: 0 };
  return (intent: GitManagedSshIntent) => answer(managedSshReplyAt(replies[intent.operation], calls[intent.operation]++));
};

const intentName = (intent: GitManagedSshIntent) => {
  if (intent.operation === "inventory") return "inventory";
  if (intent.operation === "discover") return `discover:${intent.passphrase ?? ""}`;
  return `import:${intent.candidateId}:${intent.expectedFingerprint}:${intent.passphrase ?? ""}`;
};

function gitFor(state: ManagedSshCredentialsState): ManagedSshGit {
  const replies = state.replies;
  if (!replies) return {};
  const reply = replier(replies);
  return {
    managedSshCredentials: (intent) => {
      probe(`${state.id}:${intentName(intent)}`)();
      return reply(intent);
    },
  };
}

function StateFixture(props: { state: ManagedSshCredentialsState }) {
  const state = props.state;
  const value = signal(state.selection);
  const git = gitFor(state);
  return (
    <ManagedSshCredentials
      testID={state.id}
      git={git}
      selection={{
        get value() {
          return value();
        },
        onChange: (next: string) => {
          probe(`${state.id}:select:${next}`)();
          value.set(next);
        },
      }}
      {...state.props}
    />
  );
}

export function ManagedSshCredentialsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {managedSshCredentialsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <StateFixture state={state} />
        </View>
      ))}
    </View>
  );
}
