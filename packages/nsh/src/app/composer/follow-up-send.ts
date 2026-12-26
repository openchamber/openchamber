import { untracked } from "nsh";

import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";

import type { ComposerMessage } from "../../ui/composer/Composer";
import { dismissWaiting } from "./dismiss-waiting";
import type { createMessageQueue } from "./message-queue";
import { promptCommandOf } from "./prompt-commands";
import { createSessionPrompt, type PromptOptions, type SessionPromptHost } from "./session-prompt";
import { trackSend } from "./unconfirmed-sends";

type FollowUpHost = Omit<SessionPromptHost, "giveBack"> & {
  queue: ReturnType<typeof createMessageQueue>;
  key: () => string;
  isShown: (key: string) => boolean;
  isShell: () => boolean;
  working: () => boolean;
  reviewing: () => boolean;
  pageWaiting: () => boolean;
  asking: () => boolean;
  lacksModel: () => boolean;
  waiting: () => { permissions: readonly PermissionRequest[]; forms: readonly FormRequest[] };
};

type How = { direct: boolean; shell: boolean };
type Answered = { dismissed: boolean; deferred: FormRequest[] };

const NOTHING_ASKED: Answered = { dismissed: false, deferred: [] };

export function createFollowUpSend(host: FollowUpHost) {
  const { drafts, queue } = host;
  let dismissing = false;

  const sender = () => {
    const from = queue.origin();
    return createSessionPrompt({ ...host, giveBack: (messages) => queue.giveBack(from, messages) });
  };
  const send = (id: string, message: ComposerMessage | null, options: PromptOptions) => sender().prompt(id, message, options);

  const followsAs = ({ direct, shell }: How) => (host.reviewing() && !shell ? "queue" : !direct && !shell && !host.pageWaiting() && host.working() ? queue.followUp() : null);

  const deliver = (id: string, message: ComposerMessage, how: How, { dismissed, deferred }: Answered): boolean => {
    if (how.shell) {
      sender().shell(id, message);
      return true;
    }
    const follows = followsAs(how);
    if (follows === "queue" || (dismissed && follows !== "steer" && deferred.length === 0)) return queue.enqueue(id, message);
    send(id, message, { delivery: follows === "steer" ? follows : undefined, queued: queue.rest(), deferred });
    return true;
  };

  const dismissThenDeliver = (id: string, message: ComposerMessage, how: How) => {
    const from = host.key();
    const identity = host.draftIdentity();
    const unconfirmed = trackSend(identity, message);
    dismissing = true;
    drafts.edit(from, "", []);
    void dismissWaiting({ sessionId: id, directory: host.directory(), ...host.waiting() }).then((answered) => untracked(() => {
      unconfirmed?.settle();
      const since = drafts.draft(from);
      if (host.isShown(from) && deliver(id, message, how, answered)) {
        if (since.text.trim() || since.attachments.length > 0) drafts.edit(from, since.text, since.attachments, since.confirmedMentions);
      } else if (identity) drafts.recover(identity, message.text, message.confirmedMentions ?? [], message.attachments);
    })).finally(() => { dismissing = false; });
  };

  return {
    queues: (text: string, direct: boolean): boolean => untracked(() => (
      !direct && !host.isShell() && !host.pageWaiting() && (host.working() || host.reviewing())
        && queue.followUp() === "queue" && !promptCommandOf(text, true)
    )),
    prompt: (id: string, message: ComposerMessage, direct: boolean): boolean => untracked(() => {
      if (dismissing) return false;
      const how = { direct, shell: host.isShell() };
      const command = !how.shell && promptCommandOf(message.text, true);
      if ((command || followsAs(how) !== "queue") && host.lacksModel()) return false;
      if (command) {
        send(id, message, {});
        return true;
      }
      if (followsAs(how) === "queue" || !host.asking()) return deliver(id, message, how, NOTHING_ASKED);
      dismissThenDeliver(id, message, how);
      return true;
    }),
    sendRest: (id: string) => untracked(() => { if (!host.reviewing() && !host.lacksModel()) send(id, null, { queued: queue.rest() }); }),
    sendQueued: (id: string, messageId: string) => untracked(() => {
      if (host.reviewing()) return;
      const queued = queue.one(messageId);
      if (queued) send(id, null, { queued, delivery: host.working() ? "steer" : undefined });
    }),
  };
}
