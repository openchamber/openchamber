import { cleanup, computed, effect, keymap, platform, signal, Text, View } from "nsh";
import type { KeyEvent, ViewRef } from "nsh";
import type { CustomizableShortcutAction, ShortcutActionId, ShortcutBindingConflict, ShortcutCombo } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { reportShortcutCapture } from "../host/focus";
import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { DEFAULT_MAX_KEY_COUNT, emptyRecording, isBareBackspace, modifierReleaseChord, nativeMenuAccepts, settleShortcutRecordingState, updateShortcutRecordingState, usesMacShortcutModifiers } from "./shortcut-recording-state";
import type { RecordingKeyboardEvent } from "./shortcut-recording-state";

export { settleShortcutRecordingState, updateShortcutRecordingState } from "./shortcut-recording-state";

export type ShortcutRecordingDialogProps = {
  action: CustomizableShortcutAction | null;
  overrides: Record<string, string>;
  onSave: (actionId: ShortcutActionId, combo: ShortcutCombo, replaceActionId?: ShortcutActionId) => void;
  onOpenChange: (open: boolean) => void;
  maxChords?: number;
  maxKeys?: number;
  shortcutToken?: (event: RecordingKeyboardEvent) => string;
  formatShortcutForDisplay?: (combo: ShortcutCombo) => string;
  getShortcutBindingConflicts?: (id: ShortcutActionId, combo: ShortcutCombo, overrides: Record<string, string>, overviewFeatureAvailable: boolean) => ShortcutBindingConflict[];
  isShortcutAvailable?: (action: ShortcutBindingConflict["action"], overviewFeatureAvailable: boolean) => boolean;
  isMenuAcceleratorCombo?: (combo: ShortcutCombo) => boolean;
  isRiskyBrowserShortcut?: (combo: ShortcutCombo) => boolean;
  testID?: string;
};

const SECOND_CHORD_TIMEOUT_MS = 3000;
const KEYCAP = "rounded-md px-3 py-2 font-mono text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] whitespace-nowrap";
const KEYCAP_LEGENDS = new Map([
  ["comma", ","], ["period", "."], ["minus", "-"], ["plus", "+"], ["enter", "Enter"], ["backspace", "⌫"], ["delete", "⌦"],
]);

function nativeKeyLabel(token: string): string {
  const legend = KEYCAP_LEGENDS.get(token);
  if (legend) return legend;
  try {
    return keymap.label(token.replace(/^arrow/, ""));
  } catch {
    return token.toUpperCase();
  }
}

function nativeChordLabel(chord: ShortcutCombo): string {
  const mac = usesMacShortcutModifiers();
  const modifiers = new Map([
    ["mod", mac ? "⌘" : "Ctrl"], ["ctrl", mac ? "⌃" : "Ctrl"], ["shift", mac ? "⇧" : "Shift"],
    ["alt", mac ? "⌥" : "Alt"], ["super", platform.os === "windows" ? "Win" : "Super"],
  ]);
  return chord.split("+").map((part) => modifiers.get(part) ?? nativeKeyLabel(part)).join(" + ");
}

function customizable(conflict: ShortcutBindingConflict):
  conflict is ShortcutBindingConflict & { action: CustomizableShortcutAction } {
  return conflict.action.customizable;
}

function actionLabel(action: CustomizableShortcutAction) {
  return translate(action.settingsLabelKey);
}

export function ShortcutRecordingDialog(props: ShortcutRecordingDialogProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const format = (chord: ShortcutCombo) => props.formatShortcutForDisplay?.(chord) ?? chord.split(" ").map(nativeChordLabel).join(", ");
  const maxChords = () => props.maxChords ?? 2;
  const maxKeys = () => props.maxKeys ?? DEFAULT_MAX_KEY_COUNT;
  const prefixStyle = () => Boolean(props.action && "prefixStyle" in props.action && props.action.prefixStyle);
  const recording = signal(emptyRecording);
  const capture = reportShortcutCapture();
  let target: ViewRef | undefined;
  effect(() => {
    if (props.action) {
      recording.set(emptyRecording);
      target?.focus();
    } else capture.onBlur();
  });

  const waiting = computed(() => Boolean(props.action) && recording().chords.length === 1 && !recording().settled);
  effect(() => {
    if (!waiting()) return;
    const timeout = setTimeout(() => recording.set(settleShortcutRecordingState(recording())), SECOND_CHORD_TIMEOUT_MS);
    cleanup(() => clearTimeout(timeout));
  });

  const combo = computed(() => recording().chords.length <= 2 ? recording().chords.join(" ") : "");
  const overviewAvailable = select(useUIStore, (state) => state.overviewFeatureAvailable);
  const conflicts = computed(() => {
    const action = props.action;
    const current = combo();
    return action && current
      ? props.getShortcutBindingConflicts?.(action.id, current, props.overrides, overviewAvailable()) ?? []
      : [];
  });
  const protectedConflict = () => conflicts().find((conflict) => !conflict.action.customizable && conflict.kind !== "contextual-prefix");
  const editableConflicts = computed(() => conflicts().filter(customizable));
  const replacement = () => editableConflicts().find(({ kind }) => kind === "exact")
    ?? editableConflicts().find(({ kind }) => kind === "hidden-prefix");
  const prefixConflict = () => editableConflicts().find((conflict) =>
    conflict.kind === "prefix" || (conflict.kind === "hidden-prefix" && conflict !== replacement()));
  const contextualConflict = () => conflicts().find(({ kind }) => kind === "contextual-prefix");
  const unsupportedMenuKey = () => Boolean(props.action && "nativeMenu" in props.action && combo()
    && !(props.isMenuAcceleratorCombo ?? nativeMenuAccepts)(combo()));
  const blocked = () => Boolean(protectedConflict() || prefixConflict() || unsupportedMenuKey());

  const close = () => props.onOpenChange(false);
  const confirm = () => {
    const action = props.action;
    const currentCombo = combo();
    const replaced = replacement();
    if (!recording().settled) {
      recording.set(settleShortcutRecordingState(recording()));
      if (replaced && !(props.isShortcutAvailable?.(replaced.action, overviewAvailable())
        ?? (replaced.action.id !== "open_overview" || overviewAvailable()))) return;
    }
    if (!action || !currentCombo || blocked()) return;
    props.onSave(action.id, currentCombo, replaced?.action.id);
    close();
  };

  const clearPreview = () => {
    const current = recording();
    if (current.livePreview) recording.set({ ...current, livePreview: null });
  };
  const handleKey = (event: KeyEvent, phase: "keydown" | "keyup") => {
    if (event.cancelled) {
      clearPreview();
      return;
    }
    const keyEvent: RecordingKeyboardEvent = {
      key: event.key,
      code: event.code,
      altKey: event.modifiers.alt,
      ctrlKey: event.modifiers.control,
      metaKey: event.modifiers.platform,
      shiftKey: event.modifiers.shift,
      isComposing: event.key === "Process",
      repeat: event.repeat,
    };
    const current = recording();
    if (phase === "keyup" && prefixStyle() && current.chords.length === 0) {
      const chord = modifierReleaseChord(keyEvent, maxKeys());
      if (chord) {
        recording.set({ chords: [chord], livePreview: null, settled: true });
        return;
      }
    }
    const next = updateShortcutRecordingState(current, keyEvent, phase, maxChords(), {
      maxKeys: maxKeys(), shortcutToken: props.shortcutToken,
    });
    if (prefixStyle() && next.chords.length > 1) {
      if (isBareBackspace(keyEvent)) recording.set(emptyRecording);
      return;
    }
    recording.set(next);
  };

  const error = () => {
    if (!recording().settled) return null;
    if (unsupportedMenuKey()) return t("settings.openchamber.keyboardShortcuts.error.menuKeyUnsupported");
    if (protectedConflict()) return t("settings.openchamber.keyboardShortcuts.error.internalConflict");
    const prefix = prefixConflict();
    return prefix ? t("settings.openchamber.keyboardShortcuts.error.prefixConflict", { action: actionLabel(prefix.action) }) : null;
  };
  const warnings = computed(() => {
    if (!recording().settled) return [];
    const result: { id: string; text: string }[] = [];
    if (!protectedConflict() && !prefixConflict()) {
      const replaced = replacement();
      if (replaced) result.push({ id: "replacement", text: t("settings.openchamber.keyboardShortcuts.error.exactConflict", { action: actionLabel(replaced.action) }) });
      const contextual = contextualConflict();
      if (contextual) {
        const action = contextual.action.customizable ? actionLabel(contextual.action) : format(contextual.action.defaultBinding);
        result.push({ id: "contextual", text: t("settings.openchamber.keyboardShortcuts.warning.contextualPrefix", { action }) });
      }
    }
    if (combo() && props.isRiskyBrowserShortcut?.(combo())) {
      result.push({ id: "risky", text: t("settings.openchamber.keyboardShortcuts.warning.riskyBrowserShortcut") });
    }
    return result;
  });

  return (
    <Dialog open={props.action !== null}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-md"
        autoFocus
        sheet={platform.idiom === "phone"}
        closeOnEscape={false}
        closeOnBackdropPress={false}
        showCloseButton={false}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>
            {props.action ? t("settings.openchamber.keyboardShortcuts.dialog.title", { action: actionLabel(props.action) }) : ""}
          </DialogTitle>
          <DialogDescription testID={id("description")}>
            {t(maxChords() === 1 || prefixStyle() ? "settings.openchamber.keyboardShortcuts.dialog.instructionsSingle" : "settings.openchamber.keyboardShortcuts.dialog.instructions")}
          </DialogDescription>
        </DialogHeader>
        <View
          testID={id("recorder")}
          ref={(node) => { target = node; }}
          role="group"
          accessibilityLabel={t("settings.openchamber.keyboardShortcuts.dialog.recording")}
          focusable
          captureKeys="all"
          onKeyDown={(event) => handleKey(event, "keydown")}
          onKeyUp={(event) => handleKey(event, "keyup")}
          onFocus={capture.onFocus}
          onBlur={() => { capture.onBlur(); clearPreview(); }}
          onPress={() => target?.focus()}
          class="min-h-28 items-center justify-center rounded-lg border border-border bg-surface-elevated px-4 py-5 text-center focus-visible:ring-2 focus-visible:ring-ring"
        >
          <View class="max-w-full flex-row flex-wrap items-center justify-center gap-2">
            {recording().chords.map((chord, index) => (
              <View testID={id(`chord-${index + 1}`)} class={`${KEYCAP} bg-tile-inset text-foreground`}>
                <Text>{format(chord)}</Text>
              </View>
            ))}
            {recording().livePreview ? (
              <View testID={id("preview")} class={`${KEYCAP} border border-dashed border-border bg-muted text-muted-foreground`}>
                <Text>{format(recording().livePreview ?? "")}</Text>
              </View>
            ) : null}
            {recording().chords.length === 0 && !recording().livePreview ? (
              <Text testID={id("placeholder")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                {t("settings.openchamber.keyboardShortcuts.dialog.recording")}
              </Text>
            ) : null}
          </View>
        </View>
        {error() ? <Text testID={id("error")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">{error()}</Text> : null}
        {warnings().map((warning) => (
          <Text testID={id(warning.id)} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning">{warning.text}</Text>
        ))}
        <DialogFooter testID={id("footer")}>
          <Button testID={id("cancel")} size="sm" variant="ghost" onPress={close} label={t("settings.common.actions.cancel")} />
          <Button
            testID={id("confirm")}
            size="sm"
            disabled={!combo() || (recording().settled && blocked())}
            onPress={confirm}
            label={t("settings.openchamber.keyboardShortcuts.actions.confirm")}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
