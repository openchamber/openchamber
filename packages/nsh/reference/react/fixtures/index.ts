import { ButtonFixture } from "./button";
import { DateTimeFixture, DateTimeOpenFixture } from "./date-time";
import { InputFixture } from "./input";
import { NumberInputFixture, NumberInputMobileFixture } from "./number-input";

export const fixtures = new Map([
  ["button", ButtonFixture],
  ["input", InputFixture],
  ["date-time", DateTimeFixture],
  ["date-time-open", DateTimeOpenFixture],
  ["number-input", NumberInputFixture],
  ["number-input-mobile", NumberInputMobileFixture],
]);
