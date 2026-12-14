import { open, test } from "nsh/test";

for (const [scenario, focus] of [
  ["hidden", "Composer"],
  ["visible", "Page"],
  ["opening", "Composer, Composer"],
  ["holding", "Page, Composer"],
  ["release", "Composer, Composer, Composer"],
  ["already-in-page", "Page"],
  ["left-before-hold", "Composer, Composer"],
  ["new-field", "Other"],
]) {
  test(`webview focus during ${scenario}`, async () => {
    const app = await open("./useWebviewFocusGuard-app.tsx", { host: { params: { scenario } } });
    await app.press("id:run");
    await app.waitFor(`text:${focus}`);
  });
}
