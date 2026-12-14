import { host, signal, View } from "nsh";

import type { TrackerAPI, TrackerCommentCreateResult } from "@/lib/api/types";

import { getRuntimeKey } from "../../src/state/runtime-switch";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { TrackerReply } from "../../src/ui/tracker-reply";
import { trackerReplyItem, trackerReplyRows } from "../../src/ui/tracker-reply.states";
import type { TrackerReplyState } from "../../src/ui/tracker-reply.states";
import { probe } from "../probe";

function ReplyCase({ state }: { state: TrackerReplyState }) {
  const { id, width, direction, draft, response } = state;
  const extended = id === "tracker-reply-ready" && host.params.behavior === "extended";
  const baseItem = trackerReplyItem(id);
  const account = signal(extended ? "a" : "");
  const instance = signal(extended ? "work" : "");
  const show = signal(true);
  const draftsByKey = new Map([[
    JSON.stringify([getRuntimeKey(), baseItem.provider, instance(), account(), baseItem.identifier]), draft,
  ]]);
  const drafts = {
    read: (key: string) => draftsByKey.get(key),
    write: (key: string, value: string) => { draftsByKey.set(key, value); },
  };
  let finish: (() => void) | undefined;
  let failed = false;
  const commentCreate: TrackerAPI["commentCreate"] = async (provider, input) => {
    probe(`${id}:post`)();
    probe(JSON.stringify({ provider, input }))();
    if (response === "error" && !failed) {
      failed = true;
      if (host.params.behavior === "disconnected") return { connected: false };
      if (host.params.behavior === "no-comment") return { connected: true, comment: null };
      throw new Error("Tracker unavailable");
    }
    const result: TrackerCommentCreateResult = { connected: true, comment: { id: "c-1" } };
    if (response !== "pending") return result;
    return new Promise((resolve) => { finish = () => resolve(result); });
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <If when={show()}>
        <TrackerReply testID={id} item={{ ...baseItem, instance: instance() || undefined }} account={account()} drafts={drafts}
          commentCreate={commentCreate} onRefresh={probe(`${id}:refresh`)} />
      </If>
      {extended ? (
        <View class="flex-row flex-wrap gap-2">
          <Button testID="tracker-reply-toggle" label="Toggle editor" onPress={() => show.set(!show())} />
          <Button testID="tracker-reply-switch" label="Switch account" onPress={() => account.set(account() === "a" ? "b" : "a")} />
          <Button testID="tracker-reply-switch-instance" label="Switch instance" onPress={() => instance.set(instance() === "work" ? "other" : "work")} />
          <Button testID="tracker-reply-finish" label="Finish posting" onPress={() => finish?.()} />
        </View>
      ) : null}
    </View>
  );
}

export function TrackerReplyFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 bg-background p-4 text-foreground">
      {trackerReplyRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map((state) => <ReplyCase state={state} />)}
        </View>
      ))}
      <Toaster testIDs={{ "toast-1": "tracker-reply-toast" }} />
    </View>
  );
}
