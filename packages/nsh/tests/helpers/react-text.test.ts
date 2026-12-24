import { expect, test } from "nsh/test";
import { expectReactText, reactTextPieces } from "./react-text";

test("a React container's text consists of consecutive complete NSH runs", () => {
  const runs = ["Workshop", "Not connected yet", "Connect"];
  expectReactText(runs, "WorkshopNot connected yetConnect");
  expectReactText(runs, "Connect");
  expect(() => expectReactText(runs, "WorkshopConnect")).toThrow();
  expect(() => expectReactText(runs, "Connected")).toThrow();
  expect(() => expectReactText(runs, "Con")).toThrow();
});

test("React's joined text is found by its pieces, and only when each one is on screen", () => {
  const runs = ["Pick a color", "Color", "Required", "Red", "Blue", "Note", "Submit"];
  const options = (run: string) => run === "Red" || run === "Blue";
  expect(reactTextPieces(runs, "ColorRequiredNote", [], options)).toEqual(["Color", "Required", "Note"]);
  // A text between the pieces that React does not report anywhere is a difference.
  expect(reactTextPieces(runs, "ColorRequiredNote")).toBe(null);
  // A missing, reordered or partial piece fails.
  expect(reactTextPieces(runs, "ColorOptionalNote", [], options)).toBe(null);
  expect(reactTextPieces(runs, "RequiredColor", [], options)).toBe(null);
  expect(reactTextPieces(runs, "ColorReq", [], options)).toBe(null);
});

test("a hidden word counts only when a view carries it as its name", () => {
  expect(reactTextPieces(["Title", "Body"], "TitleBodyClose", ["Close"])).toEqual(["Title", "Body", "Close"]);
  expect(reactTextPieces(["Git preferences"], "GitGit preferences", ["Git"])).toEqual(["Git", "Git preferences"]);
  expect(reactTextPieces(["Title", "Body"], "TitleBodyClose")).toBe(null);
  expect(reactTextPieces(["Title"], "TitleCloseClose", ["Close"])).toBe(null);
});

test("spaces at the ends of a React box are not on screen", () => {
  expect(reactTextPieces(["Reveal"], " Reveal")).toEqual(["Reveal"]);
});
