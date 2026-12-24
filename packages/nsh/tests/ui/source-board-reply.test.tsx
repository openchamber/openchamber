import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { sourceBoardReplyStates, sourceBoardTrackerReplyStates } from "../../src/ui/source-board-reply.states";
import reactDark from "../../units/source-board-reply/react.dark.layout.json";
import reactLight from "../../units/source-board-reply/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...sourceBoardReplyStates, ...sourceBoardTrackerReplyStates];
const id = (name: string) => `source-board-reply-${name}`;

describe("SourceBoardReply", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("source-board-reply", { colorScheme: scheme });
      let compared = 0;
      for (const { id: stateID } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) {
          expect({ id: stateID, shown: app.count(`id:${stateID}`) }).toEqual({ id: stateID, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id: stateID, height: app.layout(`id:${stateID}`)?.height, fill: app.viewStyle(`id:${stateID}`)?.backgroundColor ?? null }, {
          id: stateID, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("source-board-reply");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("an issue offers only Comment, disabled while the reply is empty", async () => {
    const app = await openUnit("source-board-reply");
    expect(app.accessibility(`id:${id("issue")}-comment`)?.disabled).toBe(true);
    expect(app.count(`id:${id("issue")}-approve`)).toBe(0);
    await pressDisabled(app, `id:${id("issue")}-comment`);
    expect(probeCount(app, `comment:${id("issue")}:issue`)).toBe(0);
  });

  test("an open pull with verdict reviews offers Approve and Request changes; Approve needs no text", async () => {
    const app = await openUnit("source-board-reply");
    const approve = app.accessibility(`id:${id("pull")}-approve`);
    expect({ role: approve?.role, name: approve?.name, disabled: approve?.disabled }).toEqual({ role: "button", name: "Approve", disabled: false });
    expect(app.accessibility(`id:${id("pull")}-request-changes`)?.disabled).toBe(true);
    await app.press(`id:${id("pull")}-approve`);
    expect(probeCount(app, `review:${id("pull")}:approve:13:abc123:`)).toBe(1);
    expect(app.accessibility(`id:${id("pull")}-comment`)?.disabled).toBe(true);
  });

  test("a merged pull offers no review", async () => {
    const app = await openUnit("source-board-reply");
    expect(app.count(`id:${id("merged")}-approve`)).toBe(0);
    expect(app.count(`id:${id("no-reviews")}-approve`)).toBe(0);
  });

  test("a provider that starts threads offers Start thread", async () => {
    const app = await openUnit("source-board-reply");
    expect(app.accessibility(`id:${id("thread")}-start-thread`)?.name).toBe("Start thread");
    expect(app.count(`id:${id("pull")}-start-thread`)).toBe(0);
  });

  test("vote reviews offer Vote on the latest revision and say so on an older one", async () => {
    const app = await openUnit("source-board-reply");
    expect(app.accessibility(`id:${id("votes")}-send-votes`)?.disabled).toBe(true);
    expect(app.count(`id:${id("older")}-send-votes`)).toBe(0);
    expect(app.shows(`id:${id("older")}-older-revision`)).toBe(true);
  });

  test("a comment goes to the call of the reference's kind with the text, the number and the mutation key, and locks the reply while it runs", async () => {
    const app = await openUnit("source-board-reply");
    await app.type(`id:${id("discussion")}-editor`, "Drafts sync through the server");
    expect(app.accessibility(`id:${id("discussion")}-comment`)?.disabled).toBe(false);
    await app.press(`id:${id("discussion")}-comment`);
    expect(probeCount(app, `comment:${id("discussion")}:discussion:11:Drafts sync through the server:key-${id("discussion")}`)).toBe(1);
    expect(app.accessibility(`id:${id("discussion")}-comment`)?.disabled).toBe(true);
    await pressDisabled(app, `id:${id("discussion")}-comment`);
    expect(probeCount(app, `comment:${id("discussion")}:discussion:11:Drafts sync through the server:key-${id("discussion")}`)).toBe(1);

    await app.type(`id:${id("issue")}-editor`, "Repro on 1.4");
    await app.press(`id:${id("issue")}-comment`);
    expect(probeCount(app, `comment:${id("issue")}:issue:12:Repro on 1.4:key-${id("issue")}`)).toBe(1);
  });

  test("a reply of spaces alone counts as empty", async () => {
    const app = await openUnit("source-board-reply");
    await app.type(`id:${id("issue")}-editor`, "   ");
    expect(app.accessibility(`id:${id("issue")}-comment`)?.disabled).toBe(true);
  });

  test("Request changes needs text and sends the verdict on the pull's head with it", async () => {
    const app = await openUnit("source-board-reply");
    await app.type(`id:${id("pull")}-editor`, "Needs a test");
    expect(app.accessibility(`id:${id("pull")}-request-changes`)?.disabled).toBe(false);
    await app.press(`id:${id("pull")}-request-changes`);
    expect(probeCount(app, `review:${id("pull")}:request-changes:13:abc123:Needs a test`)).toBe(1);
    expect(app.accessibility(`id:${id("pull")}-approve`)?.disabled).toBe(true);
  });

  test("Start thread sends the text as a new thread", async () => {
    const app = await openUnit("source-board-reply");
    expect(app.accessibility(`id:${id("thread")}-start-thread`)?.disabled).toBe(true);
    await app.type(`id:${id("thread")}-editor`, "Starting a thread");
    await app.press(`id:${id("thread")}-start-thread`);
    expect(probeCount(app, `thread:${id("thread")}:15:Starting a thread`)).toBe(1);
  });

  test("the reply is a region named for comments, and every action is a button with its name", async () => {
    const app = await openUnit("source-board-reply");
    const region = app.accessibility(`id:${id("pull")}`);
    expect({ role: region?.role, name: region?.name }).toEqual({ role: "region", name: "Comment" });
    for (const [key, name] of [["comment", "Comment"], ["approve", "Approve"], ["request-changes", "Request changes"]] as const) {
      const node = app.accessibility(`id:${id("pull")}-${key}`);
      expect({ role: node?.role, name: node?.name }).toEqual({ role: "button", name });
    }
  });

  test("a tracker reply shows only where the tracker takes comments", async () => {
    const app = await openUnit("source-board-reply");
    expect(app.layout("id:source-board-tracker-reply-no-comments")?.height ?? 0).toBe(0);
    expect(app.layout("id:source-board-tracker-reply")?.height ?? 0).toBeGreaterThan(0);
  });
});
