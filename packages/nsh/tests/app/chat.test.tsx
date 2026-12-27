import { describe, expect, open, test } from "nsh/test";

import { pressOrFocusInput } from "../../scripts/test-build/actions/nsh-driver";
import { probeCount } from "../helpers/open-unit";

const openChat = (scenario: string, width = 1280) =>
  open("./chat-app.tsx", { platform: "macos", width, height: 800, host: { params: { case: scenario } } });

describe("the chat screen", () => {
  test("opens the selected session in the data layer and shows its transcript", async () => {
    const app = await openChat("session");
    await app.waitUntil(() => app.texts().includes("Read File"), { timeout: 5000 });
    expect(probeCount(app, "data.openSession:child")).toBe(1);
    expect(probeCount(app, "source.subscribe")).toBe(1);
    expect(app.count("id:transcript")).toBe(1);
    expect(app.texts()).toContain("Fake Model");
    expect(app.texts()).toContain("2.1s");
    expect(app.count("id:chat-placeholder-hydration")).toBe(0);
  });

  test("returns to the parent the session list names", async () => {
    const app = await openChat("session");
    await app.waitFor("id:chat-parent");
    await app.press("id:chat-parent");
    await app.waitUntil(() => probeCount(app, "openSession:parent:/work/app") === 1);
  });

  test("a plain open goes to the end after the hidden transcript receives its history", async () => {
    const app = await openChat("delayed-transcript");
    await app.waitFor("id:chat-placeholder-hydration");
    await app.press("id:deliver-transcript");
    await app.waitUntil(() => {
      const last = app.layout("id:transcript-row-u:late-23");
      const viewport = app.layout("id:transcript");
      return Boolean(last && viewport && !last.hidden && last.y >= viewport.y && last.y + last.height <= viewport.y + viewport.height);
    });
  });

  test("selection updates from one to two to none and copies the complete answer", async () => {
    const app = await openChat("message-actions");
    await app.hover("id:transcript-row-u:m1");
    await app.press("id:transcript-row-u:m1 >> label:More actions");
    await app.press("label:Pin into context (survives compaction) >> nth=1");
    await app.waitUntil(() => probeCount(app, "message.pin:child:m1:true") === 1);
    await app.hover("id:transcript-row-u:m1");
    await app.press("id:transcript-row-u:m1 >> label:More actions");
    await app.press("label:Select messages");
    await app.waitFor("text:1 selected");
    const keys = async (...pressed: string[]) => { for (const key of pressed) await app.keyboard.press(key); };
    await keys("tab", "tab", "tab", "tab", "tab", "space");
    await app.waitFor("text:2 selected");
    await keys("shift+tab", "shift+tab", "space", "tab", "tab", "space");
    await app.waitFor("text:Nothing selected");
    expect(app.accessibility("label:Copy Markdown")?.disabled).toBe(true);
    await keys("shift+tab", "shift+tab", "space", "tab", "tab", "space");
    await app.waitFor("text:2 selected");
    await app.press("label:Copy Markdown");
    await app.waitUntil(() => app.clipboard() === "**User**\n\nRead the app\n\n---\n\n**Assistant**\n\nI read the source.\n\nDone");
  });

  test("Copy answer joins the assistant records in the turn", async () => {
    const app = await openChat("message-actions");
    await app.hover("id:transcript-row-t:m2:text:0");
    await app.press("id:transcript-row-f:m2 >> label:Copy message text");
    await app.waitUntil(() => app.clipboard() === "I read the source.\n\nDone");
  });

  test("Revert offers the conversation alone or with files, then Restore shows the staged history", async () => {
    const app = await openChat("message-actions");
    await app.hover("id:transcript-row-u:m1");
    await app.press("label:Revert to this message");
    await app.waitFor("label:Rewind conversation and files");
    await app.press("label:Rewind conversation only");
    await app.waitFor("id:chat-reverted-restore");
    expect(probeCount(app, "message.revert:child:m1:conversation")).toBe(1);
    expect(app.count("id:transcript-row-u:m1")).toBe(0);
    await app.press("id:chat-reverted-restore");
    await app.waitFor("id:transcript-row-u:m1");
    expect(probeCount(app, "message.restore:child")).toBe(1);
  });

  test("the open rewind menu stays when the session and its messages are read again", async () => {
    const app = await openChat("message-actions");
    await app.hover("id:transcript-row-u:m1");
    await app.press("label:Revert to this message");
    await app.waitFor("label:Rewind conversation only");
    await app.keyboard.press("ctrl+alt+r");
    await app.waitUntil(() => probeCount(app, "transcript.readAgain") === 1);
    await app.wait(300);
    await app.press("label:Rewind conversation only");
    await app.waitUntil(() => probeCount(app, "message.revert:child:m1:conversation") === 1);
  });

  test("hovering an answer reveals Continue from this answer for its own message", async () => {
    const app = await openChat("message-actions");
    await app.hover("id:transcript-row-t:m2:text:0");
    await app.press("label:Continue from this answer");
    await app.press("label:Fork from here");
    await app.waitUntil(() => probeCount(app, "message.fork:child:m2:true") === 1);
  });

  test("Fork from here is available on a prompt with an attachment", async () => {
    const app = await openChat("message-actions");
    await app.hover("id:transcript-row-u:m1");
    await app.press("id:transcript-row-u:m1 >> label:More actions");
    await app.press("label:Fork from here");
    await app.waitUntil(() => probeCount(app, "message.fork:child:m1:false") === 1);
  });

  test("starting from an answer waits for the instructions dialog to be confirmed", async () => {
    const app = await openChat("message-actions");
    const open = async () => {
      await app.hover("id:transcript-row-t:m2:text:0");
      await app.press("label:Continue from this answer");
      await app.press("label:Start new session from this answer");
      await app.waitFor("id:chat-answer-fork");
    };
    await open();
    await app.press("id:chat-answer-fork-cancel");
    expect(probeCount(app, "message.start:child:Done")).toBe(0);
    await open();
    await app.press("id:chat-answer-fork-send");
    await app.waitUntil(() => probeCount(app, "message.start:child:Done") === 1);
  });

  test("the composer slot sends through the transcript source for the open session", async () => {
    const app = await openChat("session");
    await app.waitFor("id:fake-composer");
    expect(app.texts()).toContain("Send to child");
    await app.press("id:fake-composer");
    await app.waitUntil(() => probeCount(app, "source.send:child:hello") === 1);
  });

  test("the transcript's end fade covers the floating composer's slot and ramps in 48 pt above it, as React's chat-scroll-fade--end", async () => {
    const app = await openChat("session");
    await app.waitFor("id:fake-composer");
    await app.waitUntil(() => (app.layout("id:chat-composer")?.height ?? 0) > 0);
    await app.waitUntil(() => app.layout("id:chat-fade-end")?.height === 48 + Math.round(app.layout("id:chat-composer")?.height ?? 0));
    const slot = app.layout("id:chat-composer");
    const timeline = app.layout("id:chat-timeline");
    const fade = app.layout("id:chat-fade-end");
    expect((fade?.y ?? 0) + (fade?.height ?? 0)).toBe((timeline?.y ?? 0) + (timeline?.height ?? 0));
    expect((fade?.y ?? 0) + (fade?.height ?? 0)).toBe((slot?.y ?? 0) + (slot?.height ?? 0));
    expect(fade?.width).toBe(timeline?.width);
  });

  test("while the session works the end fade is solid under the composer and the status row's reserve", async () => {
    const app = await openChat("subagent-busy");
    await app.waitFor("id:chat-composer-read-only-stop");
    await app.waitUntil(() => (app.layout("id:chat-composer")?.height ?? 0) > 0);
    await app.waitUntil(() => app.layout("id:chat-fade-end")?.height === 48 + Math.round(app.layout("id:chat-composer")?.height ?? 0) + 40);
  });

  test("an operator child's prompt is read-only from its native row, even with subagent prompting allowed", async () => {
    const app = await openChat("operator-child");
    await app.waitFor("id:chat-composer-read-only");
    expect(app.count("id:fake-composer")).toBe(0);
  });

  test("a working subagent's read-only banner stops that session through the native abort", async () => {
    const app = await openChat("subagent-busy");
    await app.waitFor("id:chat-composer-read-only-stop");
    expect(app.count("id:fake-composer")).toBe(0);
    expect(app.accessibility("id:chat-composer-read-only-stop")?.name).toBe("Stop generating");
    await app.press("id:chat-composer-read-only-stop");
    await app.waitUntil(() => probeCount(app, "data.abort:child") === 1);
  });

  test("the timeline dialog follows the UI store", async () => {
    const app = await openChat("timeline");
    await app.waitFor("id:chat-timeline-dialog");
    expect(probeCount(app, "ui.timeline:false")).toBe(0);
  });

  test("the timeline dialog lists the session's prompts, as React's reads the loaded messages", async () => {
    const app = await openChat("timeline");
    await app.waitFor("id:chat-timeline-dialog >> text:Read the app");
  });

  test("the timeline search covers the whole prompt, past the shell's preview, as React's does", async () => {
    const app = await openChat("timeline-long");
    await app.waitFor("id:chat-timeline-dialog-search");
    await app.type("id:chat-timeline-dialog-search", "deepword");
    await app.waitUntil(() => app.count("id:chat-timeline-dialog-empty") === 0 && app.texts().some((text) => text.includes("deepword")));
  });

  test("the timeline can load older history from an empty search until history is exhausted", async () => {
    const app = await openChat("timeline-long");
    await app.waitFor("id:chat-timeline-dialog-search");
    await app.type("id:chat-timeline-dialog-search", "no-matching-prompt");
    await app.waitFor("id:chat-timeline-dialog-empty");
    await app.press("id:chat-timeline-dialog-load");
    await app.waitUntil(() => app.count("id:chat-timeline-dialog-load") === 0);
    expect(probeCount(app, "data.loadOlder:child")).toBe(1);
  });

  test("a floating panel above the composer grows the end fade by its height, as React's clearance", async () => {
    const app = await openChat("panel-clearance");
    await app.waitFor("id:chat-fade-end");
    await app.waitFor("id:open-panel");
    const before = app.layout("id:chat-fade-end")?.height ?? 0;
    await app.press("id:open-panel");
    await app.waitUntil(() => (app.layout("id:chat-fade-end")?.height ?? 0) === before + 120);
    await app.press("id:close-panel");
    await app.waitUntil(() => (app.layout("id:chat-fade-end")?.height ?? 0) === before);
  });

  test("a closed timeline reads no prompt texts while a turn streams", async () => {
    const app = await openChat("timeline-closed");
    await app.waitFor("id:transcript");
    await app.press("id:stream");
    await app.waitUntil(() => probeCount(app, "streamed") === 1);
    expect(probeCount(app, "source.promptTexts")).toBe(0);
  });

  test("an open timeline reads the prompt texts again only when the prompts change, not per streamed change", async () => {
    const app = await openChat("timeline-streaming");
    await app.waitFor("id:chat-timeline-dialog >> text:Read the app");
    const opened = probeCount(app, "source.promptTexts");
    expect(probeCount(app, "streamed")).toBe(0);
    await app.waitUntil(() => probeCount(app, "streamed") === 1, { timeout: 6000 });
    expect(probeCount(app, "source.promptTexts")).toBe(opened);
  });

  test("Alt+Up steps back through the prompts once the transcript has the keyboard focus", async () => {
    const app = await openChat("delayed-transcript");
    await app.waitFor("id:chat-placeholder-hydration");
    await app.press("id:deliver-transcript");
    const inView = (id: string) => {
      const row = app.layout(`id:transcript-row-u:${id}`);
      const viewport = app.layout("id:transcript");
      return Boolean(row && viewport && !row.hidden && row.y >= viewport.y && row.y + row.height <= viewport.y + viewport.height);
    };
    await app.waitUntil(() => inView("late-23"));
    await app.keyboard.press("alt+up");
    expect(inView("late-23")).toBe(true);
    for (let stop = 0; stop < 20 && inView("late-23"); stop += 1) {
      await app.keyboard.press("tab");
      for (let step = 0; step < 16; step += 1) await app.keyboard.press("alt+up");
    }
    await app.waitUntil(() => !inView("late-23"));
  });

  test("three prompts draw the prompt navigator rail, and its panel jumps to a prompt", async () => {
    const app = await openChat("prompts");
    await app.waitFor("id:chat-navigator-indicator");
    await app.press("id:toggle-navigator");
    await app.waitFor("id:chat-navigator-list");
    expect(app.texts()).toContain("Prompt one");
    await app.press("id:chat-navigator-row-p-one");
    await app.waitUntil(() => app.count("id:chat-navigator-list") === 0);
    expect(app.count("id:chat-navigator-indicator")).toBe(1);
  });

  test("the rail stands in the message column's side padding and ends with the column, as React's", async () => {
    const app = await openChat("prompts");
    await app.waitFor("id:chat-navigator-indicator");
    await app.waitFor("id:transcript-row-u:p-one");
    const rail = app.layout("id:chat-navigator-indicator");
    const row = app.layout("id:transcript-row-u:p-one");
    const columnPadding = 24;
    expect(Math.abs((rail?.x ?? 0) + (rail?.width ?? 0) - ((row?.x ?? 0) + (row?.width ?? 0) + columnPadding))).toBeLessThanOrEqual(1);
  });

  test("with the wider chat setting the rail ends where React's 1024 px column does", async () => {
    const app = await openChat("prompts-wider");
    await app.waitFor("id:chat-navigator-indicator");
    const rail = app.layout("id:chat-navigator-indicator");
    const timeline = app.layout("id:chat-timeline");
    expect(Math.abs((rail?.x ?? 0) + (rail?.width ?? 0) - ((timeline?.x ?? 0) + ((timeline?.width ?? 0) + 1024) / 2))).toBeLessThanOrEqual(1);
  });

  test("a single prompt draws no rail, as React's needs three", async () => {
    const app = await openChat("session");
    await app.waitFor("id:transcript");
    expect(app.count("id:chat-navigator-indicator")).toBe(0);
  });

  test("without a session it shows the connection error or asks for a draft", async () => {
    const failed = await openChat("error");
    expect(failed.texts()).toContain("Connection closed");
    expect(failed.count("id:chat-surface")).toBe(0);
    const draft = await openChat("draft");
    await draft.waitUntil(() => probeCount(draft, "autoOpenDraft") === 1);
    expect(draft.count("id:chat-empty")).toBe(0);
  });

  test("a wide desktop chat mounts the work status card in the context zone's host and shows it", async () => {
    const app = await openChat("work-status");
    await app.waitFor("id:work-status-host");
    await app.waitFor("id:chat-work-status");
    await app.waitUntil(() => probeCount(app, "ui.workStatusVisible:true") >= 1);
    expect(app.count("id:chat-work-status-overlay")).toBe(0);
  });

  test("a chat area too narrow for the card hides it and offers the overlay instead, as React does", async () => {
    const app = await openChat("work-status", 800);
    await app.waitFor("id:open-overlay");
    expect(app.shows("id:chat-work-status")).toBe(false);
    expect(app.shows("id:chat-work-status-overlay")).toBe(false);
    await app.press("id:open-overlay");
    await app.waitFor("id:chat-work-status-overlay");
    expect(app.shows("id:chat-work-status")).toBe(false);
    expect(probeCount(app, "ui.workStatusVisible:true")).toBe(0);
  });

  test("a press outside the floating card closes it, and the press still reaches what it landed on", async () => {
    const app = await openChat("work-status-overlay", 800);
    await app.waitFor("label:Work status");
    await app.press("id:outside-work-status");
    await app.waitUntil(() => probeCount(app, "ui.workStatusOverlay:false") === 1);
    expect(probeCount(app, "outside.pressed")).toBe(1);
    await app.waitUntil(() => !app.shows("label:Work status"));
  });

  test("the test build's click on a text field outside the floating card closes it, and the field takes the typing", async () => {
    const app = await openChat("work-status-overlay", 800);
    await app.waitFor("label:Work status");
    await pressOrFocusInput(app, "id:outside-field");
    await app.waitUntil(() => probeCount(app, "ui.workStatusOverlay:false") === 1);
    await app.waitUntil(() => !app.shows("label:Work status"));
    await app.keyboard.press("x");
    expect(app.value("label:Outside field")).toBe("x");
    expect(probeCount(app, "outside.field:x")).toBe(1);
    expect(probeCount(app, "outside.pressed")).toBe(0);
  });

  test("with the card turned off it is neither shown nor offered as an overlay", async () => {
    for (const width of [1280, 800]) {
      const app = await openChat("work-status-disabled", width);
      await app.press("id:open-overlay");
      await app.waitUntil(() => probeCount(app, "ui.workStatusOverlay:true") === 1);
      expect(app.shows("id:chat-work-status")).toBe(false);
      expect(app.shows("id:chat-work-status-overlay")).toBe(false);
      expect(probeCount(app, "ui.workStatusVisible:true")).toBe(0);
    }
  });

  test("the card shows the session's context, project, usage, context sources and turn stats from the session's data", async () => {
    const app = await openChat("work-status-data");
    await app.waitUntil(() => probeCount(app, "workStatus.messages:child") >= 1);
    await app.waitFor("id:chat-work-status-sections-primary-session");
    const texts = () => app.texts();
    await app.waitUntil(() => texts().includes("Turn stats"));
    for (const heading of ["Session", "Context", "Prompt cache", "Project", "main", "Usage", "Context sources", "Turn stats"]) {
      expect(texts()).toContain(heading);
    }
    expect(texts().some((text) => /^\d+\.\d%$/.test(text))).toBe(true);
    expect(texts().some((text) => text.includes("$0.0075"))).toBe(true);
    // Turn stats round a cost to three decimals, as React's do.
    expect(texts()).toContain("2m 1s · $0.007");
    expect(texts().some((text) => text.includes("3 files"))).toBe(true);
    // Without a model of the chat the closed section names no limit of its own, as React's headline.
    await app.press("text:Usage");
    await app.waitUntil(() => texts().some((text) => text.includes("27%")));
    expect(texts()).toContain("Claude");
  });

  test("session data and git status that arrive after the card mounted fill its Context, Prompt cache and Project rows", async () => {
    const app = await openChat("work-status-late");
    const texts = () => app.texts();
    await app.waitUntil(() => texts().includes("Context sources"));
    await app.waitUntil(() => ["Context", "Prompt cache", "Project", "main"].every((text) => texts().includes(text)), { timeout: 5000 });
    expect(texts().some((text) => /^\d+\.\d%$/.test(text))).toBe(true);
    expect(texts().some((text) => text.includes("3 files"))).toBe(true);
  });

  test("while a third turn runs, Turn stats keeps the last completed turn, as React retains it", async () => {
    const app = await openChat("work-status-turns", 1454);
    await app.waitUntil(() => app.texts().some((text) => text.includes("$0.022")));
    expect(app.texts().some((text) => text.includes("Previous turn"))).toBe(false);
    await app.press("id:start-turn");
    await app.waitUntil(() => probeCount(app, "transcript.busy") === 1);
    await app.waitUntil(() => app.texts().some((text) => text.includes("Previous turn")));
    expect(app.texts().some((text) => text.includes("$0.022"))).toBe(true);
    expect(probeCount(app, "workStatus.messages:child")).toBe(1);
    expect(app.texts().some((text) => text.includes("$0.011"))).toBe(false);
    expect(app.texts().some((text) => text.includes("$0.5"))).toBe(true);
  });

  test("docked in a full-height right-zone host, the work status card fills the height and draws its sections", async () => {
    const app = await openChat("work-status-docked", 1454);
    await app.waitFor("id:chat-work-status-sections-primary-session");
    await app.waitUntil(() => (app.layout("id:chat-work-status")?.height ?? 0) > 100, { timeout: 5000 });
    const card = app.layout("id:chat-work-status");
    const row = app.layout("id:chat-work-status-sections-primary-session");
    expect(card?.width).toBe(310);
    expect(card?.height).toBe(600);
    expect(row?.height ?? 0).toBeGreaterThan(0);
    expect(row?.clipped).toBe(false);
    expect((row?.y ?? 0) + (row?.height ?? 0)).toBeLessThanOrEqual((card?.y ?? 0) + (card?.height ?? 0));
  });

  test("a message the agent has not received offers Edit, Send after the current reply and Delete, and no rewind or fork", async () => {
    const app = await open("./chat-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: "message-actions", waiting: "yes" } } });
    await app.hover("id:transcript-row-u:w1");
    expect(app.count("id:transcript-row-u:w1 >> label:Revert to this message")).toBe(0);
    await app.press("id:transcript-row-u:w1 >> label:More actions");
    for (const label of ["Edit", "Send after the current reply", "Delete", "Select messages"]) await app.waitFor(`label:${label}`);
    expect(app.count("label:Fork from here")).toBe(0);
  });

  test("a turn stopped while a prompt waits says it was interrupted, and one with nothing waiting or still running does not", async () => {
    const card = "text:OpenCode interrupted this reply.";
    const openStopped = async (scenario: string, waiting: string) => {
      const app = await open("./chat-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { case: scenario, waiting } } });
      await app.waitFor("id:transcript-row-u:m1");
      return app;
    };
    const queued = await openStopped("stopped", "queue");
    await queued.waitFor(card);
    expect(queued.texts()).toContain("OpenCode reported no details. The status report lists recent errors.");
    expect(queued.count("label:Show diagnostic timeline")).toBe(1);
    for (const [scenario, waiting] of [["stopped", ""], ["stopped-running", "queue"]]) {
      const app = await openStopped(scenario, waiting);
      await app.wait(300);
      expect(app.count(card)).toBe(0);
    }
  });

  test("the space beside the messages is 3% of the chat's own width, from 16 to 24, and 16 in a window under 1024", async () => {
    for (const [width, beside, start, messages] of [[1280, 0, 280, 720], [1280, 500, 29.4, 721.2], [1280, 680, 18, 564], [1280, 880, 16, 368], [1000, 0, 132, 736]]) {
      const app = await open("./chat-app.tsx", { platform: "macos", width, height: 800, host: { params: { case: "session", beside: String(beside || "") } } });
      await app.waitFor("id:transcript-row-u:m1");
      const chat = app.layout("id:chat");
      const row = app.layout("id:transcript-row-u:m1");
      expect(chat?.width).toBe(width - beside);
      expect(Math.abs((row?.x ?? 0) - start)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((row?.width ?? 0) - messages)).toBeLessThanOrEqual(1);
    }
  });
});
