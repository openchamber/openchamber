import { describe, expect, test } from "nsh/test";

import { sidebarPages, toolGroups } from "../../src/screens/fixture";
import { openUnit } from "../helpers/open-unit";

const size = { width: 1440, height: 900 };

describe("chat screen", () => {
  test("every sidebar page is a button named by its label", async () => {
    const app = await openUnit("chat", size);
    for (const page of sidebarPages) {
      expect(app.accessibility(`role:button[${page.label}]`)?.role).toBe("button");
    }
  });

  test("the work-status toggle says it is on", async () => {
    const app = await openUnit("chat", size);
    expect(app.accessibility("role:button[Toggle work-status panel]")?.pressed).toBe("true");
  });
});

describe("settings screen", () => {
  test("each tool's switch says whether it is on", async () => {
    const app = await openUnit("settings", size);
    for (const tool of toolGroups.flatMap((group) => group.tools)) {
      const node = app.accessibility(`role:switch[${tool.label}]`);
      expect({ tool: tool.title, checked: node?.checked }).toEqual({ tool: tool.title, checked: tool.on ? "true" : "false" });
    }
  });

  test("the screen behind the open settings is hidden from assistive technologies", async () => {
    const app = await openUnit("settings", size);
    expect(app.accessibility("role:button[New session]")).toBe(null);
    expect(app.accessibility("role:button[Close settings]")?.role).toBe("button");
  });
});
