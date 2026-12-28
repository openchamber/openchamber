import { cleanup, inputModality, platform, signal, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { JSX } from "nsh";

import { messageFieldHasKeyboard } from "../host/focus";

type Takes = (text: string, removed: string) => boolean;

const COMPOSER_WAIT_MS = 15_000;
const LAST_LETTERS_MS = 1_000;

const shown = signal(platform.os === "macos" || platform.os === "windows" || platform.os === "linux");
let typed = "";
let taken = "";
let composing = false;
let takes: Takes | null = null;
let handedOver = false;
let ending: ReturnType<typeof setTimeout> | undefined;

const end = () => {
  clearTimeout(ending);
  shown.set(false);
  typed = "";
  taken = "";
  composing = false;
};

const handOver = () => {
  if (!untracked(shown) || !takes || composing) return;
  let kept = 0;
  while (kept < taken.length && taken[kept] === typed[kept]) kept += 1;
  if (!takes(typed.slice(kept), taken.slice(kept))) return;
  taken = typed;
  handedOver = true;
  clearTimeout(ending);
  ending = setTimeout(end, LAST_LETTERS_MS);
};

export const dropFirstKeys = (): void => end();

export function RestOfWindow(props: { children: () => JSX.Element }) {
  if (!untracked(shown)) return props.children();
  return (
    <View class="min-h-0 w-full flex-1" onFocusIn={() => { if (!messageFieldHasKeyboard()) end(); }}>
      {props.children}
    </View>
  );
}

export function giveFirstKeys(next: Takes): void {
  if (!untracked(shown)) return;
  takes = next;
  handOver();
}

export function FirstKeys() {
  if (untracked(shown)) ending = setTimeout(end, COMPOSER_WAIT_MS);
  cleanup(end);
  return <>{() => shown() ? (
    <View accessibilityElementsHidden class="pointer-events-none absolute bottom-0 left-1/2 h-5 w-px overflow-hidden opacity-0">
      <Input testID="desktop-first-keys" autoFocus multiline autoCorrect={false} autoCapitalize="none"
        class="h-5 w-40 bg-transparent text-[13px] leading-[1.5]"
        onChange={({ value }) => { typed = value; handOver(); }}
        onCompositionChange={(event) => { composing = event.composing; handOver(); }}
        onBlur={() => { composing = false; handOver(); if (!handedOver && inputModality() === "pointer") end(); }} />
    </View>
  ) : null}</>;
}
