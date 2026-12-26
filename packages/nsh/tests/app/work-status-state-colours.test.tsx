import { expect, open, test } from "nsh/test";

const openApp = (part: string) => open("./work-status-state-colours-app.tsx", { platform: "macos", width: 800, height: 800, host: { params: { part } } });

test("Work status gets every workflow run's icon and colour, and linked items their state's colour", async () => {
  const app = await openApp("data");
  await app.waitFor("text:5 linked, 5 known");
  expect(app.texts()).toEqual([
    "awaiting-approval: time var(--status-warning)",
    "running: record-circle var(--status-info)",
    "waiting: question var(--status-warning)",
    "completed: checkbox-circle var(--status-success)",
    "failed: close-circle var(--status-error)",
    "stopped: stop none",
    "declined: close-circle none",
    "5 linked, 5 known",
    "#21: var(--pr-open) Ready",
    "#22: var(--pr-merged) Merged",
    "#11: var(--pr-open) Open",
    "#12: var(--pr-merged) Completed",
    "#13: var(--pr-closed) Unplanned",
  ]);
});

test("an opened workflow call in the chat lists its runs with drawn states, and the raw answer behind its toggle", async () => {
  const app = await openApp("tool");
  await app.waitFor("text:run-running");
  const drawn = "\uFFFC";
  expect(app.texts()).toEqual([
    "Runs", "run-awaiting-approval", drawn, "Waiting for you", "run-running", drawn, "Running", "run-waiting", drawn, "Needs your answer",
    "run-completed", drawn, "Done", "run-failed", drawn, "Failed", "run-stopped", drawn, "Stopped", "run-declined", drawn, "Not run",
    "Show the raw answer",
  ]);
  await app.press("label:Show the raw answer");
  expect(app.count("text:run-running")).toBe(0);
  expect(app.count("text:Show the summary")).toBe(1);
});
