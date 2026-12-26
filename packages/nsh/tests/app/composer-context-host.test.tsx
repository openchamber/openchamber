import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";
import { probeCount } from "../helpers/open-unit";

const SEND = "label:Send message";
const INPUT = "id:composer-input";
const PERMISSION = "id:composer-form-footer-permission";

type Prompt = { session: string; text: string };
type Selection = { agent: string | null; model: string | null; variant: string | null };
type Registered = { id: string; directory: string };

const probeCalls = (app: App): string[] => (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);
const cites = (app: App): boolean => (app.value(INPUT) ?? "").includes("[shot");
const deliveryCalls = (app: App): string[] => probeCalls(app).filter((call) => /^(create|note):/.test(call));

const openComposer = (answer: (prompt: Prompt) => void) =>
  open("./composer-context-app.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
    modules: { "openchamber-native": { "Data.prompt": (session: string, text: string) => answer({ session, text }) } },
  });

const openDraftComposer = (hooks: {
  register?: (entry: Registered) => void;
  prompt: (prompt: Prompt) => Promise<void> | void;
  selection?: (selection: Selection) => void;
  openSession?: (id: string) => void;
  lateDirectory?: boolean;
  worktreeDirectory?: string;
  projectFolder?: string;
  agentLoadFails?: boolean;
  holdAttachment?: boolean;
  models?: "loading" | "none";
}) => {
  const names = new Map<string, string>();
  const nameOf = (id: string) => {
    const name = names.get(id) ?? `ses_new_${names.size + 1}`;
    names.set(id, name);
    return name;
  };
  return open("./composer-context-draft-app.tsx", {
    platform: "macos",
    width: 1280,
    height: hooks.agentLoadFails || hooks.holdAttachment ? 960 : 800,
    host: { params: {
      lateDirectory: hooks.lateDirectory ? "1" : "0",
      ...(hooks.worktreeDirectory ? { worktreeDirectory: hooks.worktreeDirectory } : {}),
      ...(hooks.projectFolder ? { projectFolder: hooks.projectFolder } : {}),
      ...(hooks.agentLoadFails ? { agentLoadFails: "1" } : {}),
      ...(hooks.holdAttachment ? { holdAttachment: "1" } : {}),
      models: hooks.models ?? "",
    } },
    modules: {
      "openchamber-native": {
        "Data.registerSession": (id: string, directory: string) => hooks.register?.({ id: nameOf(id), directory }),
        "Data.prompt": (session: string, text: string, _files: unknown, agent: string | null, model: string | null, variant: string | null) => {
          hooks.selection?.({ agent, model, variant });
          return hooks.prompt({ session: nameOf(session), text });
        },
        "Data.openNewSession": (id: string) => {
          const name = nameOf(id);
          hooks.openSession?.(name);
        },
      },
    },
  });
};

describe("a comment in the live composer", () => {
  test("added after the composer is shown, it makes Send possible with no text and goes out with it", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer((prompt) => {
      prompts.push(prompt);
    });
    await app.waitFor("id:composer-form-footer");
    expect(app.enabled(SEND)).toBe(false);

    await app.press("id:add-comment");
    await app.waitFor("id:composer-context-rows");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);

    await app.waitUntil(() => prompts.length === 1);
    expect(prompts).toEqual([{ session: "ses_1", text: "" }]);
    expect(probeCount(app, "note:ses_1:comment")).toBe(1);
    await app.waitUntil(() => app.count("id:composer-context-rows") === 0);
    expect(app.texts()).toContain("drafts 0");
    expect(app.enabled(SEND)).toBe(false);
  });

  test("comes back once when its note fails, with the error", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer((prompt) => {
      prompts.push(prompt);
    });
    await app.waitFor("id:composer-form-footer");
    await app.press("id:add-comment");
    await app.press("id:fail-note");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => app.texts().some((text) => text.includes("the server is down")));
    expect(prompts).toEqual([]);
    expect(app.texts()).toContain("drafts 1");
    expect(app.count("id:composer-context-rows")).toBe(1);
    expect(app.enabled(SEND)).toBe(true);
  });

  test("a comments-only draft can retry when the notes land but the prompt fails", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer((prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1) throw new Error("prompt down");
    });
    await app.waitFor("id:composer-form-footer");
    await app.press("id:add-comment");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => app.texts().some((text) => text.includes("prompt down")));
    expect(probeCount(app, "note:ses_1:comment")).toBe(1);
    await app.waitUntil(() => app.enabled(SEND));
    expect(app.texts()).toContain("drafts 1");
    await app.press(SEND);
    await app.waitUntil(() => prompts.length === 2);
    expect(prompts).toEqual([{ session: "ses_1", text: "" }, { session: "ses_1", text: "" }]);
    expect(probeCount(app, "note:ses_1:comment")).toBe(2);
  });

  test("a message sent while the one before it is still leaving goes out after it", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer((prompt) => {
      prompts.push(prompt);
    });
    await app.waitFor(INPUT);
    await app.type(INPUT, "First message");
    // Hold a real send at its note transport inside the app, while the test driver remains free.
    await app.press("id:add-comment");
    await app.press("id:hold-live-note");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => probeCount(app, "live-note-pending") === 1);
    await app.press("id:toggle-composer");
    await app.waitUntil(() => app.count(INPUT) === 0);
    await app.press("id:toggle-composer");
    await app.waitFor(INPUT);
    await app.type(INPUT, "Second message");
    await app.waitUntil(() => app.enabled(SEND));
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.value(INPUT) === "");
    expect(prompts).toEqual([]);
    await app.press("id:finish-live-note");
    await app.waitUntil(() => prompts.length === 2);
    expect(prompts).toEqual([{ session: "ses_1", text: "First message" }, { session: "ses_1", text: "Second message" }]);
  });

  test("added while a send is out, it stays for the next one", async () => {
    const prompts: Prompt[] = [];
    const app = await openComposer((prompt) => {
      prompts.push(prompt);
    });
    await app.waitFor("id:composer-form-footer");
    await app.press("id:add-comment");
    await app.press("id:hold-live-note");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => probeCount(app, "live-note-pending") === 1);
    await app.press("id:add-comment");
    await app.waitUntil(() => app.texts().includes("drafts 1"));
    expect(prompts).toEqual([]);
    await app.press("id:finish-live-note");
    await app.waitUntil(() => prompts.length === 1);
    expect(prompts).toEqual([{ session: "ses_1", text: "" }]);
    expect(app.texts()).toContain("drafts 1");
    expect(probeCount(app, "note:ses_1:comment")).toBe(1);
    await app.press(SEND);
    await app.waitUntil(() => prompts.length === 2);
    expect(prompts).toEqual([{ session: "ses_1", text: "" }, { session: "ses_1", text: "" }]);
    await app.waitUntil(() => app.texts().includes("drafts 0"));
    expect(probeCount(app, "note:ses_1:comment")).toBe(2);
  });
});

describe("a new-session draft with comments", () => {
  test("changing projects while an attachment is read sends to the project and picks shown at Send", async () => {
    const registered: Registered[] = [];
    const selections: Selection[] = [];
    const app = await openDraftComposer({
      holdAttachment: true,
      register: (entry) => { registered.push(entry); },
      selection: (selection) => { selections.push(selection); },
      prompt: () => {},
    });
    await app.waitFor(INPUT);
    await app.type(INPUT, "Send from the original project");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.waitUntil(() => cites(app));
    await app.waitUntil(() => app.enabled(SEND));
    await app.press("id:hold-attachment");
    await app.press(SEND);
    await app.waitUntil(() => probeCount(app, "attachment-reading") === 1);
    expect(registered).toEqual([]);
    const projectPicker = "id:composer-form-targets-selectors-project";
    await app.press(projectPicker);
    await app.waitFor(`${projectPicker}-popup`);
    await app.press(`${projectPicker}-command-p2`);
    await app.waitUntil(() => app.texts().includes("folder /work/app"));
    await app.press("id:release-attachment");

    await app.waitUntil(() => selections.length === 1);
    expect(registered).toEqual([{ id: "ses_new_1", directory: "/work/wt" }]);
    expect(selections).toEqual([{ agent: "original-agent", model: "original-provider/original-model", variant: "original-effort" }]);
  });

  test("reopening the same folder restores its unsent text, attachment and comment", async () => {
    const app = await openDraftComposer({ prompt: () => {} });
    await app.waitFor(INPUT);
    await app.type(INPUT, "Keep this draft");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.waitUntil(() => cites(app));
    await app.press("id:add-first");
    await app.waitFor("id:composer-context-rows");
    const text = app.value(INPUT);
    expect(text).toContain("Keep this draft");

    await app.press("id:close-draft");
    await app.waitUntil(() => app.count(INPUT) === 0);
    await app.press("id:replace-draft");
    await app.waitFor(INPUT);
    await app.waitUntil(() => cites(app));
    await app.waitFor("id:composer-context-rows");
    expect(app.value(INPUT)).toBe(text);
    expect(app.texts()).toContain("draft-comments 1");
  });

  test("text typed before the shell directory arrives stays in the open draft", async () => {
    const app = await openDraftComposer({ lateDirectory: true, prompt: () => {} });
    await app.waitFor(INPUT);
    await app.type(INPUT, "Typed before the folder");
    expect(app.texts()).toContain("folder null");
    expect(app.enabled(SEND)).toBe(false);
    await app.press("id:seed-directory");
    await app.waitUntil(() => app.enabled(SEND));
    expect(app.value(INPUT)).toBe("Typed before the folder");
    expect(app.texts()).toContain("folder null");
  });

  test("Quick worktree resolution carries the open draft and merges with what is saved in the destination", async () => {
    const app = await openDraftComposer({ prompt: () => {} });
    await app.waitFor(INPUT);
    await app.press("id:open-other-draft");
    await app.waitUntil(() => app.texts().includes("folder /work/app"));
    await app.type(INPUT, "Saved destination");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.waitUntil(() => cites(app));
    await app.press("id:add-second");
    await app.waitUntil(() => app.texts().includes("draft-comments 1"));

    await app.press("id:replace-draft");
    await app.waitUntil(() => app.texts().includes("folder /work/wt") && app.value(INPUT) === "");
    await app.type(INPUT, "Carry from project");
    await app.paste(INPUT, { files: ["tests/fixtures/shot.png"] });
    await app.waitUntil(() => cites(app));
    await app.press("id:add-first");
    await app.waitUntil(() => app.texts().includes("draft-comments 1"));
    await app.press("id:start-worktree");
    await app.waitUntil(() => probeCount(app, "worktree-pending") === 1);
    await app.press("id:resolve-worktree");
    await app.waitUntil(() => app.texts().includes("folder /work/app") && app.texts().includes("draft-comments 2"));
    await app.waitUntil(() => probeCount(app, "worktree-finished") === 1);

    const calls = probeCalls(app);
    const completion = calls.slice(calls.indexOf("worktree-pending"));
    const configActivation = completion.indexOf("config:/work/app:true");
    expect(configActivation).toBeGreaterThan(0);
    expect(completion.indexOf("sdk-directory:/work/app")).toBeGreaterThan(configActivation);

    const merged = app.value(INPUT) ?? "";
    expect(merged).toContain("Saved destination");
    expect(merged).toContain("Carry from project");
    const citations = [...merged.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]);
    expect(new Set(citations).size).toBe(2);

    await app.press("id:replace-draft");
    await app.waitUntil(() => app.texts().includes("folder /work/wt") && app.value(INPUT) === "");
    expect(app.texts()).toContain("draft-comments 0");
    await app.press("id:open-other-draft");
    await app.waitUntil(() => app.value(INPUT) === merged && app.texts().includes("draft-comments 2"));
  });

  for (const duringCheck of [true, false]) {
    test(`a programmatic retarget during ${duringCheck ? "the repository check" : "worktree creation"} keeps the new target`, async () => {
      const app = await openDraftComposer({ worktreeDirectory: "/work/generated", prompt: () => {} });
      await app.waitFor(INPUT);
      await app.type(INPUT, "Keep the selected branch");
      if (duringCheck) await app.press("id:hold-repository");
      await app.press("id:start-worktree");
      const pending = duringCheck ? "repository-pending" : "worktree-pending";
      await app.waitUntil(() => probeCount(app, pending) === 1);
      await app.press("id:retarget-draft");
      await app.waitUntil(() => app.texts().includes("folder /work/app"));
      await app.press(duringCheck ? "id:resolve-repository" : "id:resolve-worktree");
      await app.waitUntil(() => probeCount(app, "worktree-finished") === 1);

      expect(app.texts()).toContain("folder /work/app");
      expect(app.value(INPUT)).toBe("Keep the selected branch");
      expect(app.enabled(SEND)).toBe(true);
      expect(probeCount(app, "worktree-pending")).toBe(duringCheck ? 0 : 1);
      expect(probeCount(app, "config:/work/generated:true")).toBe(0);
      expect(probeCount(app, "sdk-directory:/work/generated")).toBe(0);
    });
  }

  for (const sendWhilePending of [true, false]) {
    test(`Quick worktree uses the registered project subfolder when sending ${sendWhilePending ? "before" : "after"} creation`, async () => {
      const root = "/work/generated";
      const directory = `${root}/nested/app`;
      const registered: Registered[] = [];
      const selections: Selection[] = [];
      const app = await openDraftComposer({
        projectFolder: "nested/app",
        worktreeDirectory: root,
        register: (entry) => { registered.push(entry); },
        selection: (selection) => { selections.push(selection); },
        prompt: () => {},
      });
      await app.waitFor(INPUT);
      await app.type(INPUT, "Start in the project folder");
      await app.press("id:start-worktree");
      await app.waitUntil(() => probeCount(app, "worktree-pending") === 1);
      if (sendWhilePending) {
        await app.waitUntil(() => app.enabled(SEND));
        await app.press(SEND);
      }
      await app.press("id:resolve-worktree");
      await app.waitUntil(() => probeCount(app, `config:${directory}:true`) === 1);
      await app.waitUntil(() => app.accessibility(PERMISSION)?.name === t("chat.chatInput.permissionMode.pluginMissing"));
      expect(probeCount(app, `permission:${directory}`)).toBeGreaterThan(0);
      expect(probeCount(app, `permission:${root}`)).toBe(0);
      if (sendWhilePending) await app.waitUntil(() => probeCount(app, `providers:${directory}`) === 1);
      if (!sendWhilePending) await app.press(SEND);
      expect(app.enabled(SEND)).toBe(false);
      expect(registered).toEqual([]);
      await app.press("id:release-catalog");

      await app.waitUntil(() => selections.length === 1);
      expect(registered).toEqual([{ id: "ses_new_1", directory }]);
      expect(selections).toEqual([{ agent: "nested-agent", model: "nested-provider/nested-model", variant: "nested-effort" }]);
      expect(probeCount(app, `create:ses_new_1:${directory}`)).toBe(1);
      expect(probeCount(app, `config:${root}:true`)).toBe(0);
    });
  }

  test("Quick worktree keeps a picked model and effort on retry after the target agent load fails", async () => {
    const directory = "/work/generated/nested/app";
    const registered: Registered[] = [];
    const selections: Selection[] = [];
    const app = await openDraftComposer({
      projectFolder: "nested/app",
      worktreeDirectory: "/work/generated",
      agentLoadFails: true,
      register: (entry) => { registered.push(entry); },
      selection: (selection) => { selections.push(selection); },
      prompt: () => {},
    });
    await app.waitFor(INPUT);
    await app.type(INPUT, "Retry with the picked model");
    await app.press("id:start-worktree");
    await app.waitUntil(() => probeCount(app, "worktree-pending") === 1);
    await app.press("id:resolve-worktree");
    await app.waitUntil(() => probeCount(app, "worktree-finished") === 1);
    await app.press("id:release-catalog");
    await app.waitUntil(() => probeCount(app, "agent-load-pending") === 1);
    await app.press("id:fail-agent-load");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press("id:composer-model-model-trigger");
    const alternateModel = "id:composer-model-model-picker-row-provider-alternate-provider-alternate-model";
    await app.waitFor(alternateModel);
    await app.press(alternateModel);
    await app.press("id:composer-model-variant-trigger");
    await app.waitFor("label:High");
    await app.press("label:High");
    await app.press("id:hold-create");
    await app.press(SEND);
    await app.waitUntil(() => probeCount(app, `create:ses_new_1:${directory}`) === 1);
    await app.press("id:reject-create");
    await app.waitUntil(() => app.value(INPUT) === "Retry with the picked model" && app.enabled(SEND));
    await app.press(SEND);

    await app.waitUntil(() => selections.length === 1);
    expect(registered).toEqual([{ id: "ses_new_2", directory }]);
    expect(selections).toEqual([{ agent: null, model: "alternate-provider/alternate-model", variant: "high" }]);
    expect(probeCount(app, "agent-load-pending")).toBe(1);
  });

  test("a new chat goes out with the remembered model while the model list loads", async () => {
    const selections: Selection[] = [];
    const app = await openDraftComposer({ models: "loading", selection: (selection) => { selections.push(selection); }, prompt: () => {} });
    await app.type(INPUT, "Do not wait");
    await app.keyboard.press("enter");
    await app.waitUntil(() => selections.length === 1);
    expect(selections[0]?.model).toBe("openchamber/auto");
  });

  test("a new chat without a model says so and keeps the text", async () => {
    const prompts: Prompt[] = [];
    const app = await openDraftComposer({ models: "none", prompt: (prompt) => { prompts.push(prompt); } });
    await app.type(INPUT, "Keep me");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.texts().includes(t("chat.chatInput.toast.noModelSelected")));
    expect(app.value(INPUT)).toBe("Keep me");
    expect(prompts).toEqual([]);
  });

  test("a Quick worktree send waiting for its catalog keeps the session defaults after the draft is replaced", async () => {
    const directory = "/work/generated/nested/app";
    const registered: Registered[] = [];
    const selections: Selection[] = [];
    const app = await openDraftComposer({
      projectFolder: "nested/app",
      worktreeDirectory: "/work/generated",
      register: (entry) => { registered.push(entry); },
      selection: (selection) => { selections.push(selection); },
      prompt: () => {},
    });
    await app.waitFor(INPUT);
    await app.type(INPUT, "Send from the initiating draft");
    await app.press("id:start-worktree");
    await app.waitUntil(() => probeCount(app, "worktree-pending") === 1);
    await app.press(SEND);
    await app.press("id:resolve-worktree");
    await app.waitUntil(() => probeCount(app, `providers:${directory}`) === 1);
    await app.press("id:open-other-draft");
    await app.waitUntil(() => app.texts().includes("folder /work/app"));
    await app.type(INPUT, "Keep the replacement draft open");
    await app.press("id:release-catalog");

    await app.waitUntil(() => selections.length === 1);
    expect(registered).toEqual([{ id: "ses_new_1", directory }]);
    expect(selections).toEqual([{ agent: null, model: null, variant: null }]);
    expect(app.value(INPUT)).toBe("Keep the replacement draft open");
  });

  test("a Quick worktree that finishes after reopening a different draft leaves its folder and send intact", async () => {
    const registered: Registered[] = [];
    const prompts: Prompt[] = [];
    const app = await openDraftComposer({
      worktreeDirectory: "/work/generated",
      register: (entry) => { registered.push(entry); },
      prompt: (prompt) => { prompts.push(prompt); },
    });
    await app.waitFor(INPUT);
    await app.type(INPUT, "Initiating draft");
    await app.press("id:add-first");
    await app.press("id:start-worktree");
    await app.waitUntil(() => probeCount(app, "worktree-pending") === 1);

    await app.press("id:open-other-draft");
    await app.waitUntil(() => app.texts().includes("folder /work/app") && app.value(INPUT) === "");
    await app.type(INPUT, "Replacement draft");
    await app.press("id:add-second");
    await app.press("id:resolve-worktree");
    await app.waitUntil(() => probeCount(app, "worktree-finished") === 1);

    expect(app.texts()).toContain("folder /work/app");
    expect(app.value(INPUT)).toBe("Replacement draft");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => prompts.length === 1);
    expect(registered).toEqual([{ id: "ses_new_1", directory: "/work/app" }]);
    expect(prompts).toEqual([{ session: "ses_new_1", text: "Replacement draft" }]);
    expect(probeCount(app, "note:ses_new_1:second")).toBe(1);
    expect(probeCount(app, "note:ses_new_1:first")).toBe(0);

    await app.press("id:replace-draft");
    await app.waitUntil(() => app.value(INPUT) === "Initiating draft" && app.texts().includes("draft-comments 1"));
  });

  for (const fail of [false, true]) {
    test(`what is typed while the session is created stays in its chat when the first message ${fail ? "fails" : "goes out"}`, async () => {
      const prompts: Prompt[] = [];
      const registered: Registered[] = [];
      const opened: string[] = [];
      const app = await openDraftComposer({
        register: (entry) => { registered.push(entry); },
        prompt: (prompt) => { prompts.push(prompt); },
        openSession: (id) => { opened.push(id); },
      });
      await app.waitFor(INPUT);
      await app.type(INPUT, "First message");
      await app.press("id:add-first");
      await app.press("id:hold-note");
      await app.press("id:hold-create");
      await app.waitUntil(() => app.enabled(SEND));
      await app.press(SEND);
      await app.waitUntil(() => app.texts().includes("session ses_new_1") && probeCount(app, "create:ses_new_1:/work/wt") === 1);
      expect(opened).toEqual(["ses_new_1"]);
      expect(registered).toEqual([]);
      expect(prompts).toEqual([]);
      await app.type(INPUT, "Next message");
      expect(app.enabled(SEND)).toBe(false);
      await app.press("id:accept-create");
      await app.waitUntil(() => probeCount(app, "note-pending") === 1);
      expect(registered).toEqual([{ id: "ses_new_1", directory: "/work/wt" }]);
      expect(app.value(INPUT)).toBe("Next message");
      await app.press(fail ? "id:release-note" : "id:accept-note");
      if (fail) {
        await app.waitUntil(() => app.texts().some((text) => text.includes("held note refused")));
        expect(app.value(INPUT)).toBe("Next message\n\nFirst message");
        expect(app.texts()).toContain("session-comments 1");
        expect(prompts).toEqual([]);
      } else {
        await app.waitUntil(() => prompts.length === 1);
        expect(app.value(INPUT)).toBe("Next message");
        expect(prompts).toEqual([{ session: "ses_new_1", text: "First message" }]);
      }
      expect(app.texts()).toContain("session ses_new_1");
    });
  }

  test("a session the server refuses gives the message, its comment and what was typed since back to the draft", async () => {
    const prompts: Prompt[] = [];
    const registered: Registered[] = [];
    const app = await openDraftComposer({
      register: (entry) => { registered.push(entry); },
      prompt: (prompt) => { prompts.push(prompt); },
    });
    await app.waitFor(INPUT);
    await app.type(INPUT, "First attempt");
    await app.press("id:add-first");
    await app.press("id:hold-create");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => app.texts().includes("session ses_new_1") && probeCount(app, "create:ses_new_1:/work/wt") === 1);
    await app.type(INPUT, "Typed since");
    await app.press("id:reject-create");
    await app.waitUntil(() => app.texts().includes("session draft") && app.enabled(SEND));
    expect(app.value(INPUT)).toBe("Typed since\n\nFirst attempt");
    expect(app.texts()).toContain("folder /work/wt");
    expect(app.texts()).toContain("draft-comments 1");
    expect(registered).toEqual([]);
    expect(prompts).toEqual([]);
    await app.press(SEND);
    await app.waitUntil(() => prompts.length === 1);
    expect(registered).toEqual([{ id: "ses_new_2", directory: "/work/wt" }]);
    expect(prompts).toEqual([{ session: "ses_new_2", text: "Typed since\n\nFirst attempt" }]);
    expect(probeCount(app, "note:ses_new_2:first")).toBe(1);
  });

  test("a failed note keeps its own draft in the created chat and leaves the replacement draft open", async () => {
    const prompts: Prompt[] = [];
    const opened: string[] = [];
    const app = await openDraftComposer({
      prompt: (prompt) => { prompts.push(prompt); },
      openSession: (id) => { opened.push(id); },
    });
    await app.waitFor(INPUT);
    await app.type(INPUT, "Original draft");
    await app.press("id:add-first");
    await app.press("id:hold-note");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => probeCount(app, "note-pending") === 1);
    await app.press("id:replace-draft");
    await app.waitUntil(() => app.enabled(SEND) === false && app.value(INPUT) === "");
    await app.type(INPUT, "Replacement draft");
    await app.press("id:add-second");
    await app.waitFor("id:composer-context-rows");
    expect(app.enabled(SEND)).toBe(true);
    await app.press("id:release-note");
    await app.wait(0);

    expect(app.texts()).toContain("session draft");
    expect(app.value(INPUT)).toBe("Replacement draft");
    expect(app.texts()).toContain("draft-comments 1");
    await app.press("id:open-created");
    await app.waitUntil(() => app.texts().some((text) => text.includes("held note refused")));
    expect(opened).toEqual(["ses_new_1"]);
    expect(app.value(INPUT)).toBe("Original draft");
    expect(app.texts()).toContain("session-comments 1");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => prompts.length === 1);
    expect(prompts[0]).toEqual({ session: "ses_new_1", text: "Original draft" });
    expect(probeCount(app, "note:ses_new_1:first")).toBe(1);
    expect(probeCount(app, "note:ses_new_1:second")).toBe(0);
  });

  test("the created chat opens before the prompt leaves, and takes the next message only after it", async () => {
    const prompts: Prompt[] = [];
    const app = await openDraftComposer({ prompt: (prompt) => { prompts.push(prompt); } });
    await app.waitFor(INPUT);
    await app.type(INPUT, "First message");
    await app.press("id:add-first");
    await app.press("id:hold-note");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => app.texts().includes("session ses_new_1") && probeCount(app, "note-pending") === 1);
    expect(prompts).toEqual([]);
    await app.type(INPUT, "Second message");
    expect(app.enabled(SEND)).toBe(false);
    await app.keyboard.press("enter");
    expect(app.value(INPUT)).toBe("Second message");
    await app.press("id:accept-note");
    await app.waitUntil(() => prompts.length === 1 && app.enabled(SEND));
    expect(app.value(INPUT)).toBe("Second message");
    expect(prompts).toEqual([{ session: "ses_new_1", text: "First message" }]);
  });

  test("a replacement draft cannot send from the same folder until the older create failure is restored", async () => {
    const prompts: Prompt[] = [];
    const app = await openDraftComposer({ prompt: (prompt) => { prompts.push(prompt); } });
    await app.waitFor(INPUT);
    await app.type(INPUT, "First attempt");
    await app.press("id:add-first");
    await app.press("id:hold-create");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => probeCount(app, "create:ses_new_1:/work/wt") === 1);
    await app.press("id:replace-draft");
    await app.waitUntil(() => app.value(INPUT) === "");
    await app.press("id:add-second");
    await app.type(INPUT, "Second draft");
    expect(app.enabled(SEND)).toBe(false);
    await app.keyboard.press("enter");
    expect(app.value(INPUT)).toBe("Second draft");
    expect(probeCount(app, "create:ses_new_2:/work/wt")).toBe(0);

    await app.press("id:reject-create");
    await app.waitUntil(() => app.enabled(SEND) && app.texts().includes("draft-comments 2"));
    expect(app.value(INPUT)).toBe("Second draft\n\nFirst attempt");
    await app.press(SEND);
    await app.waitUntil(() => app.texts().includes("session ses_new_2"));
    expect(prompts).toEqual([{ session: "ses_new_2", text: "Second draft\n\nFirst attempt" }]);
    expect(app.value(INPUT)).toBe("");
    expect(app.texts()).toContain("session-comments 0");
  });

  test("records the session directory right after create, posts notes before the prompt, and opens it", async () => {
    const registered: Registered[] = [];
    const prompts: Prompt[] = [];
    const opened: string[] = [];
    let callsAtRegister: string[] = [];
    let callsAtPrompt: string[] = [];
    let app: App | null = null;
    app = await openDraftComposer({
      register: (entry) => {
        registered.push(entry);
        if (app) callsAtRegister = deliveryCalls(app);
      },
      prompt: (prompt) => {
        prompts.push(prompt);
        if (app) callsAtPrompt = deliveryCalls(app);
      },
      openSession: (id) => {
        opened.push(id);
      },
    });
    await app.waitFor("id:composer-form-footer");
    await app.press("id:add-first");
    await app.press("id:add-second");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);

    await app.waitUntil(() => opened.length === 1);
    expect(registered).toEqual([{ id: "ses_new_1", directory: "/work/wt" }]);
    expect(callsAtRegister).toEqual(["create:ses_new_1:/work/wt"]);
    expect(callsAtPrompt).toEqual([
      "create:ses_new_1:/work/wt",
      "note:ses_new_1:first",
      "note:ses_new_1:second",
    ]);
    expect(prompts).toEqual([{ session: "ses_new_1", text: "" }]);
    expect(opened).toEqual(["ses_new_1"]);
    await app.waitUntil(() => app.texts().includes("session ses_new_1"));
    expect(app.texts()).toContain("draft-comments 0");
    expect(app.texts()).toContain("session-comments 0");
  });

  test("failure after create moves the draft and only undelivered comments into the created session so retry reuses it", async () => {
    const registered: Registered[] = [];
    const prompts: Prompt[] = [];
    const opened: string[] = [];
    const app = await openDraftComposer({
      register: (entry) => registered.push(entry),
      prompt: (prompt) => {
        prompts.push(prompt);
      },
      openSession: (id) => opened.push(id),
    });
    await app.waitFor("id:composer-form-footer");
    await app.type(INPUT, "Ship it");
    await app.press("id:add-first");
    await app.press("id:add-second");
    await app.press("id:fail-second");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);

    await app.waitUntil(() => app.texts().includes("session ses_new_1"));
    await app.waitUntil(() => app.texts().some((text) => text.includes("second note refused")));
    expect(registered).toEqual([{ id: "ses_new_1", directory: "/work/wt" }]);
    expect(opened).toEqual(["ses_new_1"]);
    expect(prompts).toEqual([]);
    expect(probeCount(app, "create:ses_new_1:/work/wt")).toBe(1);
    expect(probeCount(app, "note:ses_new_1:first")).toBe(1);
    expect(probeCount(app, "note:ses_new_1:second")).toBe(0);
    expect(app.texts()).toContain("draft-comments 0");
    expect(app.texts()).toContain("session-comments 1");

    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => prompts.length === 1);
    expect(prompts).toEqual([{ session: "ses_new_1", text: "Ship it" }]);
    expect(probeCount(app, "create:ses_new_1:/work/wt")).toBe(1);
    expect(probeCount(app, "create:ses_new_2:/work/wt")).toBe(0);
    expect(probeCount(app, "note:ses_new_1:first")).toBe(1);
    expect(probeCount(app, "note:ses_new_1:second")).toBe(1);
    await app.waitUntil(() => app.texts().includes("session-comments 0"));
  });

  test("prompt failure after notes moves text into the created session without restoring delivered comments", async () => {
    let failOnce = true;
    const prompts: Prompt[] = [];
    const opened: string[] = [];
    const app = await openDraftComposer({
      prompt: (prompt) => {
        prompts.push(prompt);
        if (failOnce) {
          failOnce = false;
          throw new Error("prompt refused");
        }
      },
      openSession: (id) => opened.push(id),
    });
    await app.waitFor("id:composer-form-footer");
    await app.type(INPUT, "Retry prompt");
    await app.press("id:add-first");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);

    await app.waitUntil(() => app.texts().includes("session ses_new_1"));
    await app.waitUntil(() => app.texts().some((text) => text.includes("prompt refused")));
    expect(opened).toEqual(["ses_new_1"]);
    expect(probeCount(app, "note:ses_new_1:first")).toBe(1);
    expect(app.texts()).toContain("draft-comments 0");
    expect(app.texts()).toContain("session-comments 0");

    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);
    await app.waitUntil(() => prompts.length === 2);
    expect(prompts).toEqual([
      { session: "ses_new_1", text: "Retry prompt" },
      { session: "ses_new_1", text: "Retry prompt" },
    ]);
    expect(probeCount(app, "create:ses_new_1:/work/wt")).toBe(1);
    expect(probeCount(app, "create:ses_new_2:/work/wt")).toBe(0);
    expect(probeCount(app, "note:ses_new_1:first")).toBe(1);
  });

  test("a shell command that starts the session leaves the comments for the next message there", async () => {
    const prompts: Prompt[] = [];
    const app = await openDraftComposer({ prompt: (prompt) => { prompts.push(prompt); } });
    await app.waitFor("id:composer-form-footer");
    await app.press("id:add-first");
    await app.type(INPUT, "!");
    await app.type(INPUT, "ls");
    await app.waitUntil(() => app.enabled(SEND));
    await app.press(SEND);

    await app.waitUntil(() => app.texts().includes("session ses_new_1"));
    // The headless input keeps the "!" that a real one gives back when the mode changes.
    await app.waitUntil(() => probeCount(app, "shell:ses_new_1:!ls") === 1);
    expect(probeCount(app, "note:ses_new_1:first")).toBe(0);
    expect(prompts).toEqual([]);
    expect(app.texts()).toContain("session-comments 1");
  });
});
