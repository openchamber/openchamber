import { cleanup, effect, inputModality, platform, signal, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { JSX, MouseEvent, ViewRef } from "nsh";

import { focusedField, messageFieldHasKeyboard } from "../host/focus";

type Takes = (text: string, removed: string, waits?: boolean) => boolean;

const COMPOSER_WAIT_MS = 15_000;
const LAST_LETTERS_MS = 1_000;
const PRESS_LANDS_MS = 250;
const FOCUS_SETTLES_MS = 32;

const macos = platform.os === "macos";
const shown = signal(macos || platform.os === "windows" || platform.os === "linux");
let typed = "";
let taken = "";
let composing = false;
let takes: Takes | null = null;
let handedOver = false;
let ending: ReturnType<typeof setTimeout> | undefined;
let field: Pick<ViewRef, "focus"> | undefined;
let hasFocus = false;
let landing: ReturnType<typeof setTimeout> | undefined;
let arriving: ReturnType<typeof setTimeout> | undefined;
let pressing = false;
let press: { onNothing: boolean; held: boolean; released: boolean; onChatText?: boolean } | null = null;
let focusInside = false;
let focusOnChatText = false;
let chatTextSelected = false;

const end = () => {
  clearTimeout(ending);
  clearTimeout(landing);
  landing = undefined;
  clearTimeout(arriving);
  arriving = undefined;
  pressing = false;
  press = null;
  shown.set(false);
  typed = "";
  taken = "";
  composing = false;
};

const handOver = () => {
  if (!untracked(shown) || !takes || composing || pressing || arriving !== undefined || (press?.onNothing && press.held)) return;
  let kept = 0;
  while (kept < taken.length && taken[kept] === typed[kept]) kept += 1;
  if (!takes(typed.slice(kept), taken.slice(kept))) return;
  taken = typed;
  handedOver = true;
  clearTimeout(ending);
  ending = setTimeout(end, LAST_LETTERS_MS);
};

const holdPlace = () => {
  if (!handedOver && typed !== "") takes?.("", "", true);
};

const pressLanded = (released: boolean) => {
  landing = undefined;
  const waited = pressing;
  const free = press?.onNothing === true && (!focusInside || focusOnChatText);
  pressing = false;
  if (released) press = null;
  if (!untracked(shown) || handedOver) return;
  if (!free && !messageFieldHasKeyboard()) {
    if (waited && arriving === undefined) end();
    return;
  }
  if (free && released && !hasFocus && !chatTextSelected) field?.focus();
  handOver();
};

const awaitPress = () => {
  if (handedOver || !untracked(shown)) return;
  pressing = true;
  landing ??= setTimeout(() => pressLanded(false), PRESS_LANDS_MS);
};

const pressStarted = () => {
  press = { onNothing: false, held: true, released: false };
  clearTimeout(landing);
  landing = undefined;
  if (macos || pressing) awaitPress();
};

export const pressedNothing = (): void => {
  if (press) press.onNothing = true;
};

export const pressEnded = (): void => {
  if (!press) return;
  press.held = false;
  handOver();
};

const buttonUp = () => {
  if (!press || press.released) return;
  press.held = false;
  press.released = true;
  clearTimeout(landing);
  landing = setTimeout(() => pressLanded(true), FOCUS_SETTLES_MS);
};

const mouseReleased = ({ button }: MouseEvent) => {
  if (button === "left") buttonUp();
};

const mouseMoved = ({ pressedButton }: MouseEvent) => {
  if (!pressedButton) buttonUp();
  else if (pressedButton === "left" && !press) scrollBarPressed();
};

const focusArrived = () => {
  arriving = undefined;
  if (focusInside && !messageFieldHasKeyboard()) end();
  else handOver();
};

const messageFieldCame = () => {
  if (handedOver || !takes || press?.onChatText) return;
  pressing = false;
  if (press) press.onNothing = false;
  handOver();
};

const focusCameInside = () => {
  focusInside = true;
  if (messageFieldHasKeyboard()) return;
  if (inputModality() === "pointer" && !handedOver) awaitPress();
  else if (!takes) end();
  else arriving ??= setTimeout(focusArrived, FOCUS_SETTLES_MS);
};

export const dropFirstKeys = (): void => end();

export const scrollBarPressed = (): void => {
  if (macos && untracked(shown)) press = { onNothing: true, held: false, released: false };
};

export const chatTextTookFocus = (has: boolean, takesLetters: boolean): void => {
  focusOnChatText = has && takesLetters;
  if (has && press) press.onChatText = true;
  if (!has) awaitPress();
};

export const chatTextSelection = (text: string): void => {
  chatTextSelected = text !== "";
};

export function RestOfWindow(props: { children: () => JSX.Element }) {
  if (!untracked(shown)) return props.children();
  return (
    <View class="min-h-0 w-full flex-1" focusable={macos && shown() ? false : undefined} onPressDown={shown() ? pressedNothing : undefined} onPressUp={shown() ? pressEnded : undefined}
      onTouchStartCapture={shown() ? pressStarted : undefined} onMouseUp={shown() ? mouseReleased : undefined} onMouseMove={shown() ? mouseMoved : undefined}
      onFocusIn={focusCameInside} onFocusOut={() => { focusInside = false; }}>
      {props.children}
    </View>
  );
}

export function giveFirstKeys(next: Takes): void {
  if (!untracked(shown)) return;
  takes = next;
  holdPlace();
  handOver();
}

export function FirstKeys() {
  if (untracked(shown)) ending = setTimeout(end, COMPOSER_WAIT_MS);
  cleanup(end);
  effect(() => {
    if (focusedField()?.messageField) untracked(messageFieldCame);
  });
  return <>{() => shown() ? (
    <View accessibilityElementsHidden class="pointer-events-none absolute bottom-0 left-1/2 h-5 w-px overflow-hidden opacity-0">
      <Input testID="desktop-first-keys" ref={(node) => { field = node; }} autoFocus multiline autoCorrect={false} autoCapitalize="none"
        class="h-5 w-40 bg-transparent text-[13px] leading-[1.5]"
        onChange={({ value }) => { typed = value; holdPlace(); handOver(); }}
        onCompositionChange={(event) => { composing = event.composing; handOver(); }}
        onFocus={() => {
          hasFocus = true;
          if (!pressing) return;
          pressing = false;
          if (!press?.held) press = null;
          clearTimeout(landing);
          landing = undefined;
          handOver();
        }}
        onBlur={() => { hasFocus = false; composing = false; handOver(); if (inputModality() === "pointer") awaitPress(); }} />
    </View>
  ) : null}</>;
}
