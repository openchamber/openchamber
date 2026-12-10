import { ButtonFixture } from "./button";
import { DateTimeFixture, DateTimeOpenFixture } from "./date-time";
import { DiffCountFixture } from "./diff-count";
import { DropdownMenuFixture } from "./dropdown-menu";
import { DropdownTriggerFixture } from "./dropdown-trigger";
import { InputFixture } from "./input";
import { fireworksFixtures } from "./fireworks";
import { LevitatingLogoFixture } from "./levitating-logo";
import { MatchHighlightFixture } from "./match-highlight";
import { MobileSheetListFixture } from "./mobile-sheet-list";
import { NumberInputFixture, NumberInputMobileFixture } from "./number-input";
import { OpenChamberLogoFixture } from "./openchamber-logo";
import { OverlayScrollbarFixture } from "./overlay-scrollbar";

export const fixtures = new Map([
  ["button", ButtonFixture],
  ["dropdown-menu", DropdownMenuFixture],
  ["dropdown-trigger", DropdownTriggerFixture],
  ["input", InputFixture],
  ...fireworksFixtures,
  ["levitating-logo", LevitatingLogoFixture],
  ["diff-count", DiffCountFixture],
  ["match-highlight", MatchHighlightFixture],
  ["openchamber-logo", OpenChamberLogoFixture],
  ["mobile-sheet-list", MobileSheetListFixture],
  ["overlay-scrollbar", OverlayScrollbarFixture],
  ["date-time", DateTimeFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["number-input", NumberInputFixture],
  ["number-input-mobile", NumberInputMobileFixture],
]);
