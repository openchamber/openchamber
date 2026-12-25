import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import theme from "../../theme/themes/openchamber.theme.json";
import { literal } from "../helpers/selector";

type Scheme = "light" | "dark";

const openChat = (colorScheme: Scheme) =>
  open("../../App.tsx", {
    platform: "macos",
    width: 1280,
    height: 1600,
    colorScheme,
    host: { params: { fixtures: "tests/fixtures/highlight" } },
  });

const shows = (app: App, part: string) => app.texts().some((text) => text.includes(part));

const look = (scheme: Scheme, token: keyof typeof theme.cssVars.light, bold = false) => ({
  color: theme.cssVars[scheme][token],
  fontWeight: bold ? 700 : 400,
});

const styleAt = (app: App, selector: string) => {
  const style = app.spanStyle(selector);
  return { color: style.color, fontWeight: style.fontWeight };
};

const styleOf = (app: App, text: string) => {
  return styleAt(app, text === "fi" ? "text:/\\bfi$/" : `text:${literal(text)}`);
};

for (const scheme of ["light", "dark"] as const) {
  test(`a chat code block shows React's tokens in the theme's colors (${scheme})`, async () => {
    const app = await openChat(scheme);
    await app.waitUntil(() => shows(app, "retryDelay"), { timeout: 5000 });
    expect(styleOf(app, "retryDelay")).toEqual(look(scheme, "syntax-function", true));
    expect(styleOf(app, "round")).toEqual(look(scheme, "syntax-method", true));
    expect(styleOf(app, "  // full jitter")).toEqual(look(scheme, "syntax-comment"));
  });

  test(`a shell tool's output is highlighted as bash once it is done (${scheme})`, async () => {
    const app = await openChat(scheme);
    await app.waitUntil(() => shows(app, "# greet"), { timeout: 5000 });
    expect(styleOf(app, "# greet")).toEqual(look(scheme, "syntax-comment"));
    expect(styleOf(app, "$HOME")).toEqual(look(scheme, "syntax-variable"));
    expect(styleOf(app, "fi")).toEqual(look(scheme, "syntax-keyword-control"));
  });

  test(`a tool's diff takes the same tokens for its file's language (${scheme})`, async () => {
    const app = await openChat(scheme);
    const doc = "text:/Exponential backoff with full jitter/";
    await app.waitUntil(() => shows(app, "Edit File"), { timeout: 5000 });
    await app.press("text:Edit File >> nth=0");
    await app.press("text:Edit File >> nth=1");
    await app.waitUntil(() => shows(app, "Exponential backoff"), { timeout: 5000 });
    await app.waitUntil(() => app.spanStyle(doc).color === theme.cssVars[scheme]["syntax-comment-doc"], { timeout: 5000 });
    expect(styleAt(app, doc)).toEqual(look(scheme, "syntax-comment-doc"));
    expect(styleAt(app, "text:/^ {6}\\x2f\\x2f A cancelled request/")).toEqual(look(scheme, "syntax-comment"));
  });
}
