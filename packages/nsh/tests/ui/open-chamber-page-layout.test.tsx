import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { openUnit } from "../helpers/open-unit";

const open = (state: string, params: Record<string, string> = {}) => openUnit("open-chamber-page", {}, { ...params, state: `open-chamber-page-${state}` });

describe("OpenChamberPage layout", () => {
  test("a Windows desktop on a remote server, which has no desktop rows, starts General with its first section where the web page does", async () => {
    const title = `text:${t("settings.openchamber.tools.title")}`;
    const web = await open("general");
    const remote = await open("general-desktop-remote", { desktop: "win32" });
    expect(web.layout(title)?.height ?? 0).toBeGreaterThan(0);
    expect(remote.texts()).not.toContain(t("settings.layout.general.desktopApp.title"));
    expect(remote.layout(title)?.y).toBe(web.layout(title)?.y);
  });

  test("Appearance puts Density & type side by side once the page is 48rem wide, as React's @3xl does", async () => {
    const app = await open("visual");
    const interfaceSize = app.layout(`text:${t("settings.openchamber.visual.field.interfaceFontSize")}`);
    const chatSize = app.layout(`text:${t("settings.openchamber.visual.field.chatFontSize")}`);
    expect(chatSize?.y).toBe(interfaceSize?.y);
    expect(chatSize?.x ?? 0).toBeGreaterThan((interfaceSize?.x ?? 0) + (interfaceSize?.width ?? 0));
  });

  test("a settings number stepper's field is React's 5.75rem + 5ch wide", async () => {
    const app = await open("visual");
    expect(app.layout(`label:${t("settings.openchamber.visual.field.fontSizePercentageAria")}`)?.width).toBe(131);
  });
});
