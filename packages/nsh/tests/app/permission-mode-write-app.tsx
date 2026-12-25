import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";

import { createPermissionControl } from "../../src/app/composer/permission-control";
import { Button } from "../../src/ui/button";

const SESSION = "ses_1";
const CHILD = "ses_child";
const DIRECTORY = "/work/one";
const metadataOf = (mode: string) => ({ permissions: { mode } });
const rowOf = (mode: string) => ({ id: SESSION, parentId: null, metadata: JSON.stringify(metadataOf(mode)) });

const stored = signal("ask");
const shownSession = signal(SESSION);
const hold = signal(false);
let release = () => {};
const writes = signal(0);
const rows = signal([rowOf("ask")]);

const session = (id = SESSION): Session => ({
  ...(id === CHILD && { parentID: SESSION }),
  id, projectID: "p1", directory: DIRECTORY, title: "One", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 }, metadata: metadataOf(stored()),
});
opencodeClient.getSession = async (id) => session(id);

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input), "http://stand.invalid");
  if (!/^\/api\/openchamber\/sessions\/ses_\w+\/metadata$/.test(pathname)) return nativeFetch(input, init);
  stored.set(JSON.parse(String(init?.body)).patch.permissions.mode);
  if (hold()) await new Promise<void>((resolve) => { release = resolve; });
  writes.set(writes() + 1);
  return new Response(JSON.stringify({ metadata: metadataOf(stored()) }), { headers: { "content-type": "application/json" } });
};

function Control() {
  const control = createPermissionControl({
    sessionId: shownSession, draft: () => false, directory: () => DIRECTORY, rows,
  });
  return (
    <View>
      <Button testID="cycle" label="Cycle" onPress={() => control.footer().onCyclePermissionMode()} />
      <Button testID="announce-ask" label="Another client sets ask" onPress={() => rows.set([{ ...rowOf("ask"), metadata: JSON.stringify({ ...metadataOf("ask"), other: true }) }])} />
      <Button testID="announce-auto" label="The first press is announced" onPress={() => rows.set([rowOf("auto")])} />
      <Button testID="hold" label="Hold the next answer" onPress={() => hold.set(true)} />
      <Button testID="answer-next" label="Answer the next one at once" onPress={() => hold.set(false)} />
      <Button testID="announce-both" label="Both presses are announced" onPress={() => rows.set([{ ...rowOf("ask"), metadata: JSON.stringify({ ...metadataOf("ask"), both: true }) }])} />
      <Button testID="release" label="Answer" onPress={() => { hold.set(false); release(); }} />
      <Button testID="child" label="Open the subagent" onPress={() => shownSession.set(CHILD)} />
      <Text>{() => `mode ${control.footer().permissionMode}`}</Text>
      <Text>{() => `writes ${writes()}`}</Text>
      <Text>{() => `stored ${stored()}`}</Text>
    </View>
  );
}

mount(() => <Control />);
