import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { approvalFooterInputs } from "../../src/ui/approval-footer-inputs";
import { approvalFooterStates } from "../../src/ui/use-approval-footer.states";
import reactDark from "../../units/use-approval-footer/react.dark.layout.json";
import reactLight from "../../units/use-approval-footer/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const liveIdsByState = [
  { id: "use-approval-footer-empty", liveMessageIds: [] },
  { id: "use-approval-footer-idle", liveMessageIds: [] },
  { id: "use-approval-footer-turn", liveMessageIds: ["msg_first", "msg_second"] },
  { id: "use-approval-footer-ungrouped", liveMessageIds: ["msg_second"] },
  { id: "use-approval-footer-rtl", liveMessageIds: [] },
];

type ReferenceNode = {
  testID?: string | null;
  bounds: { height: number };
  background: string | null;
};

describe("useApprovalFooter", () => {
  test("forwards the session, directory and display snapshot along with only the live assistant IDs", () => {
    for (const state of approvalFooterStates) {
      const { id, sessionKey, directory, baseDisplayMessages, trailingStreamingEntry } = state;
      const expected = liveIdsByState.find((item) => item.id === id);
      if (!expected) throw new Error(`Missing expected live IDs: ${id}`);
      const input = approvalFooterInputs(sessionKey, directory, baseDisplayMessages, trailingStreamingEntry);
      expect(input).toEqual({ sessionId: sessionKey, directory, messages: baseDisplayMessages, liveMessageIds: expected.liveMessageIds });
      expect(input.messages).toBe(baseDisplayMessages);
    }
  });

  for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the caller's footer keeps its visibility, height, fill and text in ${colorScheme}`, async () => {
      const app = await openUnit("use-approval-footer", { colorScheme });
      const nodes: readonly ReferenceNode[] = react.nodes;
      const compare = (id: string) => {
        const expected = nodes.find((node) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout node: ${id}`);
        expectReactBox({
          id,
          height: app.layout(`id:${id}`)?.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, { id, height: expected.bounds.height, fill: expected.background });
      };
      for (const { id, footer } of approvalFooterStates) {
        compare(`${id}-frame`);
        if (footer === undefined) {
          expect(nodes.some((node) => node.testID === id)).toBe(false);
          expect(app.count(`id:${id}`)).toBe(0);
        } else {
          compare(id);
          expect(react.nodes.some((node: { text?: string | null }) => node.text === footer)).toBe(true);
          expect(app.texts()).toContain(footer);
        }
      }
    });
  }
});
