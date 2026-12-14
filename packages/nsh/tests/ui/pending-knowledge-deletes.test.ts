import { describe, expect, test } from "nsh/test";

import { moveKnowledgeDeleteToasts, pendingKnowledgeDeletes, scheduleKnowledgeDelete } from "../../src/ui/pending-knowledge-deletes";
import { toasterOf } from "../../src/ui/toast";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messages = (id: string) => {
  const toaster = toasterOf(id);
  return toaster.shown().filter((entry) => entry.status !== "ending").map((entry) => toaster.contents()[entry.id]?.title);
};

describe("scheduleKnowledgeDelete", () => {
  test("the Undo toast shows in the toaster of the window where the delete happened", async () => {
    let runs = 0;
    scheduleKnowledgeDelete({ key: "note:p:1", message: "Note deleted", undoLabel: "Undo", run: async () => { runs += 1; return true; }, onFailure: () => {}, undoWindowMs: 50, toasterId: "context-window" });
    expect(messages("context-window")).toContain("Note deleted");
    expect(messages("default")).not.toContain("Note deleted");
    expect(pendingKnowledgeDeletes().has("note:p:1")).toBe(true);
    await wait(120);
    expect(runs).toBe(1);
    expect(pendingKnowledgeDeletes().has("note:p:1")).toBe(false);
  });

  test("Undo keeps the entry and never runs the delete", async () => {
    let runs = 0;
    scheduleKnowledgeDelete({ key: "note:p:2", message: "Note deleted again", undoLabel: "Undo", run: async () => { runs += 1; return true; }, onFailure: () => {}, undoWindowMs: 50, toasterId: "context-window" });
    const content = Object.values(toasterOf("context-window").contents()).find((entry) => entry.title === "Note deleted again");
    content?.action?.onClick();
    expect(pendingKnowledgeDeletes().has("note:p:2")).toBe(false);
    await wait(120);
    expect(runs).toBe(0);
  });
});

describe("moveKnowledgeDeleteToasts", () => {
  test("closing the window that shows a delete's Undo moves the toast to the main window, where Undo still keeps the note", async () => {
    let runs = 0;
    scheduleKnowledgeDelete({ key: "note:p:3", message: "Moved delete", undoLabel: "Undo", run: async () => { runs += 1; return true; }, onFailure: () => {}, undoWindowMs: 80, toasterId: "closing-window" });
    moveKnowledgeDeleteToasts("closing-window", undefined);
    expect(messages("closing-window")).not.toContain("Moved delete");
    expect(messages("default")).toContain("Moved delete");
    Object.values(toasterOf("default").contents()).find((entry) => entry.title === "Moved delete")?.action?.onClick();
    await wait(150);
    expect(runs).toBe(0);
    expect(pendingKnowledgeDeletes().has("note:p:3")).toBe(false);
  });
});
