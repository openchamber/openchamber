import { expect, open, test } from "nsh/test";

type Params = { tool: string; state: object; output: string };

const texts = async (params: Params) => {
  const app = await open("./guest-tool-call-app.tsx", { platform: "macos", width: 800, height: 600, host: { params } });
  return app.texts();
};
const ticket = JSON.stringify({ id: "LAB-1", title: "Kettle boils over", owner: "Ada" });

test("an extension's finished call has the extension's title and its card instead of the raw answer", async () => {
  const shown = await texts({ tool: "lab_ticket", state: { input: { id: "LAB-1" } }, output: ticket });
  for (const text of ["Ticket LAB-1", "Ada", "Kettle boils over"]) expect(shown).toContain(text);
  expect(shown.join("\n")).not.toContain('"title"');
});

test("a script that only called an extension's tool shows that tool's card and keeps its code", async () => {
  const shown = await texts({
    tool: "execute",
    state: { input: { code: "return 1" }, metadata: { toolCalls: [{ tool: "lab_ticket", status: "completed", input: { id: "LAB-3" } }] } },
    output: ticket,
  });
  for (const text of ["Ticket LAB-3", "Kettle boils over", "Script code"]) expect(shown).toContain(text);
});

test("an extension's table rule draws the answer as a table", async () => {
  const shown = await texts({ tool: "lab_checks", state: { input: {} }, output: JSON.stringify([{ check: "Boil test", state: "passed" }]) });
  for (const text of ["Checks", "check", "state", "Boil test", "passed"]) expect(shown).toContain(text);
});

test("a tool without a rule keeps its own title", async () => {
  const shown = await texts({ tool: "other_tool", state: { input: { id: "LAB-1" } }, output: ticket });
  expect(shown).not.toContain("Ticket LAB-1");
});
