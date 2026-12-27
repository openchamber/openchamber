import { expect, open, test } from "nsh/test";

import { ATTACH_SHEET_LOG } from "./attach-sheet-keys";

const ROW = "id:composer-dialogs-repository";

// A row made anew loses the press that is on it, and the focus with it. The test engine can hold only the focus.
for (const answer of [null, "same", "other"]) {
  test(`Enter opens the picker from the focused repository row (answer: ${answer ?? "none"})`, async () => {
    const app = await open("./attach-sheet-app.tsx", { platform: "macos", width: 390, height: 844 });
    await app.waitFor(ROW);
    for (let presses = 0; presses < 3; presses += 1) await app.keyboard.press("tab");
    if (answer) await app.host.send(answer, null);
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.storage()[ATTACH_SHEET_LOG] === "picker");
    expect(app.count(ROW)).toBe(0);
  });
}
