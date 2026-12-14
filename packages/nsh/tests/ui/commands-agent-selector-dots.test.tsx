import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { getDefaultTheme } from "@/lib/theme/themes";
import { agentSelectorPrefix as unit, planColor } from "../../src/ui/commands-agent-selector.states";
import { openUnit } from "../helpers/open-unit";

const frame = `${unit}-menu-open`;
const id = (name: string) => `id:${name}`;
const fill = (app: App, name: string) => app.viewStyle(id(name))?.backgroundColor ?? null;

describe("Commands AgentSelector option dots", () => {
  test("paint the agent's color", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const app = await openUnit(unit, { colorScheme: scheme }, { state: frame });
      expect(fill(app, `${frame}-dot-build`)).toBe(`${getDefaultTheme(scheme === "dark").colors.status.success}ff`);
      expect(fill(app, `${frame}-dot-plan`)).toBe(`${planColor}ff`);
    }
  });
});
