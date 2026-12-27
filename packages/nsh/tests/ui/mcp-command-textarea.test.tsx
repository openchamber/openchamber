import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mcpCommandTextareaStates } from "../../src/ui/mcp-command-textarea.states";
import reactDark from "../../units/mcp-command-textarea/react.dark.layout.json";
import reactLight from "../../units/mcp-command-textarea/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const BASE = "mcp-command-textarea-base";
const EMPTY = "mcp-command-textarea-empty";
const TRIGGER = `id:${BASE}-preview`;
const ARGUMENTS = `id:${BASE}-arguments`;
const FIELD = `id:${EMPTY}-input-field`;

describe("CommandTextarea", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mcp-command-textarea", { colorScheme: scheme });
      for (const { id } of mcpCommandTextareaStates) {
        for (const name of [id, `${id}-input`, `${id}-input-field`, `${id}-preview`, `${id}-arguments`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === name);
          if (!expected) {
            expect({ name, shown: app.count(`id:${name}`) }).toEqual({ name, shown: 0 });
            continue;
          }
          expectReactBox({ id: expected?.testID, name, height: app.layout(`id:${name}`)?.height, fill: app.viewStyle(`id:${name}`)?.backgroundColor ?? null }, {
            id: expected?.testID, name, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mcp-command-textarea");
    expectReactTexts(app, reactLight.nodes);
  });

  test("the field, resize handle and disclosure have accessible names", async () => {
    const app = await openUnit("mcp-command-textarea");
    expect(app.accessibility(FIELD)?.name).toBe("npx\n-y\n@modelcontextprotocol/server-postgres\npostgresql://user:pass@host/db");
    expect(app.accessibility(`id:${EMPTY}-input-resize`)).toMatchObject({ role: "adjustable", name: "Resize textarea" });
    expect(app.accessibility(TRIGGER)).toMatchObject({ role: "button", name: "Preview (2 args)", expanded: false });
    expect(app.accessibility("id:mcp-command-textarea-rtl-preview")).toMatchObject({
      role: "button", name: "معاينة (4 وسائط)", expanded: true,
    });
    expect(app.shows(`id:${EMPTY}-preview`)).toBe(false);
  });

  test("one press opens the numbered arguments and the next closes them", async () => {
    const app = await openUnit("mcp-command-textarea");
    expect(app.shows(ARGUMENTS)).toBe(false);
    await app.press(TRIGGER);
    await app.waitFor(`id:${BASE}-arg-1`);
    expect(app.accessibility(TRIGGER)?.expanded).toBe(true);
    expect(probeCount(app, `${BASE}:open`)).toBe(1);
    await app.press(TRIGGER);
    expect(app.shows(ARGUMENTS)).toBe(false);
    expect(app.accessibility(TRIGGER)?.expanded).toBe(false);
    expect(probeCount(app, `${BASE}:close`)).toBe(1);
  });

  test("hover brightens the preview label", async () => {
    const app = await openUnit("mcp-command-textarea");
    const label = `${TRIGGER} >> text:Preview (2 args)`;
    const rest = app.spanStyle(label).color;
    await app.hover(TRIGGER);
    expect(app.spanStyle(label).color).not.toBe(rest);
    expect(app.shows(ARGUMENTS)).toBe(false);
  });

  test("Tab reaches the preview and Enter and Space toggle it once each", async () => {
    const app = await openUnit("mcp-command-textarea");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(`id:${BASE}-arg-1`);
    expect(probeCount(app, `${BASE}:open`)).toBe(1);
    await app.keyboard.press("space");
    expect(app.shows(ARGUMENTS)).toBe(false);
    expect(probeCount(app, `${BASE}:close`)).toBe(1);
  });

  test("Return starts an argument on a new line", async () => {
    const app = await openUnit("mcp-command-textarea");
    await app.type(FIELD, "node");
    await app.keyboard.press("enter");
    await app.type(FIELD, "server.js");
    expect(app.value(FIELD)).toBe("node\nserver.js");
    expect(probeCount(app, `${EMPTY}:change:["node","server.js"]`)).toBe(1);
  });

  test("filters blank arguments and trims trailing whitespace only when leaving the field", async () => {
    const app = await openUnit("mcp-command-textarea");
    await app.paste(FIELD, { text: "node  \n \nserver.js  " });
    expect(app.value(FIELD)).toBe("node  \nserver.js  ");
    expect(probeCount(app, `${EMPTY}:change:["node  ","server.js  "]`)).toBe(1);
    await app.keyboard.press("enter");
    expect(app.value(FIELD)).toBe("node  \nserver.js  \n");
    await app.keyboard.press("tab");
    expect(app.value(FIELD)).toBe("node\nserver.js");
    expect(probeCount(app, `${EMPTY}:change:["node","server.js"]`)).toBe(1);
  });

  test("a command line pasted over the whole field is split into arguments, one pasted inside it is not", async () => {
    const app = await openUnit("mcp-command-textarea");
    await app.paste(FIELD, { text: 'npx -y "my server" --port 1' });
    expect(app.value(FIELD)).toBe("npx\n-y\nmy server\n--port\n1");
    expect(probeCount(app, `${EMPTY}:change:["npx","-y","my server","--port","1"]`)).toBe(1);
    await app.paste(FIELD, { text: " --log all" });
    expect(app.value(FIELD)).toBe("npx\n-y\nmy server\n--port\n1 --log all");
  });

  test("a lone HTTP URL goes to the URL handler only when supplied", async () => {
    const app = await openUnit("mcp-command-textarea");
    const url = "https://example.test/mcp";
    await app.paste(FIELD, { text: ` ${url} ` });
    expect(probeCount(app, `${EMPTY}:url:${url}`)).toBe(1);
    expect(probeCount(app, `${EMPTY}:change:[" ${url} "]`)).toBe(0);
    expect(app.shows(`id:${EMPTY}-preview`)).toBe(false);

    const baseField = `id:${BASE}-input-field`;
    await app.clear(baseField);
    await app.paste(baseField, { text: url });
    expect(probeCount(app, `${BASE}:change:["${url}"]`)).toBe(1);
    expect(app.shows(TRIGGER)).toBe(true);
  });
});
