import { expect, test } from "nsh/test";
import { expectReactText } from "./react-text";

test("a React container's text consists of consecutive complete NSH runs", () => {
  const runs = ["Workshop", "Not connected yet", "Connect"];
  expectReactText(runs, "WorkshopNot connected yetConnect");
  expectReactText(runs, "Connect");
  expect(() => expectReactText(runs, "WorkshopConnect")).toThrow();
  expect(() => expectReactText(runs, "Connected")).toThrow();
  expect(() => expectReactText(runs, "Con")).toThrow();
});
