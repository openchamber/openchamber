import { expect, test } from "nsh/test";

import { slotProps } from "../../src/ui/slot";

test("slot keeps the child's host properties and appends the slot's styles", () => {
  const props = slotProps(
    { role: "link", class: "px-2", style: { paddingLeft: 8, paddingRight: 8 } },
    { role: "button", class: "px-4", style: { paddingLeft: 16 } },
  );
  expect(props.role).toBe("link");
  expect(props.class).toBe("px-2 px-4");
  expect(props.style).toEqual([{ paddingLeft: 8, paddingRight: 8 }, { paddingLeft: 16 }]);
});

test("slot presses call the child's handler before the slot's handler", () => {
  const calls: string[] = [];
  const props = slotProps(
    { onPress: () => calls.push("child") },
    { onPress: () => calls.push("slot") },
  );
  props.onPress?.({
    position: { x: 0, y: 0 },
    pagePosition: { x: 0, y: 0 },
    clickCount: 1,
    modifiers: { alt: false, control: false, shift: false, platform: false, altGraph: false },
  });
  expect(calls).toEqual(["child", "slot"]);
});
