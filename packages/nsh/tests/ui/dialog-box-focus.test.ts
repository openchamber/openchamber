import { expect, test } from "nsh/test";

import { boxFocusReturn } from "../../src/ui/dialog/box-focus";

function dialogBox() {
  const heard: string[] = [];
  const state = { covered: false };
  const box = boxFocusReturn({
    covered: () => state.covered,
    release: () => heard.push("released"),
    focusFirstControl: () => heard.push("first control"),
  });
  return { box, heard, state };
}

test("a box covered by another dialog stays a focus stop and passes the returned focus to its first control once", () => {
  const { box, heard, state } = dialogBox();
  box.reached();
  state.covered = true;
  box.left();
  expect(heard).toEqual([]);
  state.covered = false;
  box.reached();
  expect(heard).toEqual(["first control"]);
  box.left();
  box.reached();
  expect(heard).toEqual(["first control", "released"]);
});

test("a dialog that opens again keeps the focus on its box", () => {
  const { box, heard, state } = dialogBox();
  state.covered = true;
  box.left();
  box.reset();
  box.reached();
  expect(heard).toEqual([]);
});
