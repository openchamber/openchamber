import { ButtonFixture } from "./button";
import { DiffCountFixture } from "./diff-count";
import { InputFixture } from "./input";
import { MatchHighlightFixture } from "./match-highlight";
import { MobileSheetListFixture } from "./mobile-sheet-list";
import { OpenChamberLogoFixture } from "./openchamber-logo";
import { OverlayScrollbarFixture } from "./overlay-scrollbar";

export const fixtures = new Map([
  ["button", ButtonFixture],
  ["input", InputFixture],
  ["diff-count", DiffCountFixture],
  ["match-highlight", MatchHighlightFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
  ["overlay-scrollbar", OverlayScrollbarFixture],
]);
