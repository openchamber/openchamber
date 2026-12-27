import { computed, context, effect, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewProps, ViewRef } from "nsh";
import { Dialog as BaseDialog } from "nsh/base";
import { boxFocusReturn } from "./box-focus";
import { DialogCollisionBoundary } from "./collision-boundary";
import { DialogFocusScopeContext, initialFocusTarget } from "./focus-scope";
import type { DialogFocusTarget } from "./focus-scope";
import { dialogGrowth } from "./growth";
import { dialogOpenAbove, holdDialogOpen } from "./open-dialogs";
import { sheetBackdropClass, sheetSlideClass, sheetSlides } from "./sheet-slide";
import { dialogSheetSurface } from "./sheet-surface";
import { WINDOW_CORNERS, WINDOW_CORNERS_TOP, WINDOW_RADIUS } from "../window-corners";

import { Button } from "../button";
import type { ButtonProps } from "../button";
import { direction, t } from "../../lib/i18n";
import { areaHeldByMenu, MenuHeldArea } from "../dropdown-menu/menu-held-area";
import { Edge } from "../edge";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { InputEscapeAction } from "../input/input";
import { OverlayScroll } from "../overlay-scrollbar/overlay-scrollbar";
import { focusedButton, releaseButtonFocus, returnButtonFocus } from "../press-focus";
import { SettingsButtons } from "../settings-buttons";
import { focusElement, stopsIn } from "../../web/page/focus";
import { elementOf } from "../../web/page/view-ref";

type DialogRoot = {
  open: () => boolean;
  setOpen: (open: boolean) => void;
  nested: boolean;
  nestedOpen: () => boolean;
  holdNested: () => () => void;
  opener: ViewRef | null;
};

type DialogSurface = {
  sheet: boolean;
  setTitle: (title: string) => void;
  setDescription: (description: string) => void;
};

export const DialogRootContext = context<DialogRoot | null>(null);
const SurfaceContext = context<DialogSurface>({ sheet: false, setTitle: () => {}, setDescription: () => {} });

export function dialogRoot(readOpen: () => boolean, setOpen: (open: boolean) => void): DialogRoot {
  const open = computed(readOpen);
  const parent = DialogRootContext();
  const openNested = signal(0);
  effect(() => {
    if (!parent || !open()) return;
    return parent.holdNested();
  });
  return {
    open,
    setOpen,
    nested: parent !== null,
    nestedOpen: () => openNested() > 0,
    opener: null,
    holdNested: () => {
      openNested.update((count) => count + 1);
      return () => openNested.update((count) => count - 1);
    },
  };
}

export type DialogProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: JSX.Element;
};

export function Dialog(props: DialogProps) {
  const own = signal(props.defaultOpen ?? false);
  const root = dialogRoot(() => props.open ?? own(), (next) => {
    own.set(next);
    props.onOpenChange?.(next);
  });
  return <DialogRootContext.Provider value={root}>{props.children}</DialogRootContext.Provider>;
}

export type DialogTriggerProps = Omit<ButtonProps, "onPress">;

export function DialogTrigger(props: DialogTriggerProps) {
  const root = DialogRootContext();
  let node: ViewRef | null = null;
  return <Button {...props} ref={(ref) => { node = ref; }} onPress={() => {
    if (root) root.opener = node;
    root?.setOpen(true);
  }} />;
}

export type DialogContentProps = {
  children?: JSX.Element;
  showCloseButton?: boolean;
  fullWindow?: boolean;
  sheet?: boolean;
  ownPadding?: boolean;
  ownScroll?: boolean;
  heldToTop?: boolean;
  role?: "dialog" | "alertdialog";
  /** Unset, the dialog focuses as React's does as it opens: `initialFocus`, else a
   * control marked `autoFocus` (a Button), else its first text field, else its box (no
   * ring). `true` gives the focus to its first control, `false` to nothing. */
  autoFocus?: boolean;
  /** What takes the focus as it opens, over the default choice. */
  initialFocus?: () => DialogFocusTarget | null | undefined;
  accessibilityLabel?: string;
  accessibilityDescription?: string;
  closeOnEscape?: boolean;
  closeOnBackdropPress?: boolean;
  onCancel?: () => void;
  testID?: string;
  backdropTestID?: string;
  closeTestID?: string;
  closeClass?: string;
  /** Laid over the dialog's box (not its backdrop) while it is open: a region that
   * tracks the box, such as WorkStatusPopupRegion. */
  boxOverlay?: JSX.Element;
  clipsPopups?: boolean;
  rim?: "shadow";
  class?: string;
  layerClass?: string;
  layerStyle?: ViewProps["style"];
  backdropClass?: string;
  forceBackdrop?: boolean;
};

export const DIALOG_BACKDROP = "bg-settings-backdrop backdrop-blur-[4px]";
export const NESTED_DIALOG_BACKDROP = "bg-transparent";

export function NestedDialogShade(props: { root: DialogRoot | null; corners: string; testID?: string }) {
  return (
    <View
      testID={props.testID}
      class={`absolute inset-0 z-50 pointer-events-none bg-black/45 dark:bg-black/60 transition-opacity duration-150 ease-out ${props.corners} ${props.root?.nestedOpen() ? "opacity-100" : "opacity-0"}`}
    />
  );
}

const LAYER = "flex-1 items-center justify-center p-4 pointer-events-none";
const LAYER_TOP = "justify-start";
const LAYER_SHEET = "justify-end pt-3 px-0 pb-0";

const POPUP =
  "relative w-full max-w-lg max-h-full bg-background text-foreground antialiased shadow-[0_2px_6px_-1px_rgba(0,0,0,0.053),0_12px_28px_-6px_rgba(0,0,0,0.107),0_32px_72px_-12px_rgba(0,0,0,0.16)] dark:shadow-[0_2px_6px_-1px_rgba(0,0,0,0.3),0_12px_28px_-6px_rgba(0,0,0,0.45),0_32px_72px_-12px_rgba(0,0,0,0.6)]";
const POPUP_SHEET = `w-full sm:w-full max-w-lg sm:max-w-lg ${WINDOW_CORNERS_TOP}`;
const SHEET_PADDING = "px-4 pt-4 pb-4";
const CONTENT = "gap-4 p-5";
const OWN_OVERFLOW = /(?:^|\s)overflow-(?:hidden|visible)(?:\s|$)/;
const SPACING = /^(?:\S+:)?(?:p[xytbse]?|gap(?:-[xy])?)-/;

function spacingOf(classes: string, wanted: boolean) {
  return classes.split(/\s+/).filter((name) => name && SPACING.test(name) === wanted).join(" ");
}

const CLOSE =
  "pointer-events-auto absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function DialogContent(props: DialogContentProps) {
  const root = DialogRootContext();
  const title = signal("");
  const description = signal("");
  const sheet = () => (props.sheet ?? dialogSheetSurface()) && props.heldToTop !== true;
  const owner = Symbol();
  effect(() => {
    if (!(root?.open() ?? true)) return;
    return holdDialogOpen(owner);
  });
  const surface: DialogSurface = {
    get sheet() {
      return sheet();
    },
    setTitle: (next) => title.set(next),
    setDescription: (next) => description.set(next),
  };
  const layerClass = () =>
    [LAYER, props.heldToTop ? LAYER_TOP : "", props.layerClass, sheet() ? LAYER_SHEET : ""].filter(Boolean).join(" ");
  const heldArea = Symbol("dialog");
  const corners = () => (sheet() ? WINDOW_CORNERS_TOP : props.fullWindow ? "" : WINDOW_CORNERS);
  const shadowRim = () => !sheet() && !props.fullWindow && props.rim === "shadow";
  const scrolls = computed(() => !(props.ownScroll ?? (props.ownPadding === true || props.heldToTop === true || OWN_OVERFLOW.test(props.class ?? ""))));
  const padding = () => (props.ownPadding ? "p-0" : sheet() && SHEET_PADDING);
  const contentClass = () => ["relative", CONTENT, spacingOf(props.class ?? "", true), padding()].filter(Boolean).join(" ");
  const popupClass = () =>
    [POPUP, !scrolls() && CONTENT, areaHeldByMenu(heldArea) ? "pointer-events-none" : "pointer-events-auto", !sheet() && corners(), shadowRim() && "ring-[0.5px] ring-oc-elevation-ring", scrolls() ? spacingOf(props.class ?? "", false) : props.class, sheet() && POPUP_SHEET, !scrolls() && padding()].filter(Boolean).join(" ");
  // The focus as it opens, as React's DialogContent (Base UI's initial focus): a field
  // left focused under the dialog would otherwise keep the keys (macOS gives a focused
  // field Escape before the dialog hears it).
  const preferred: DialogFocusTarget[] = [];
  const fields: DialogFocusTarget[] = [];
  const add = (list: DialogFocusTarget[]) => (target: DialogFocusTarget) => {
    list.push(target);
    return () => {
      const at = list.indexOf(target);
      if (at >= 0) list.splice(at, 1);
    };
  };
  const focusScope = { preferred: add(preferred), field: add(fields) };
  let box: ViewRef | null = null;
  const boundary = signal<ViewRef | null>(null);
  let focusedInside = false;
  // The box is a focus stop only while it holds the focus, as React's popup (tabindex -1)
  // takes it without joining the Tab order.
  const boxFocusable = signal(false);
  const boxTarget: DialogFocusTarget = {
    focus: () => {
      if (!box) return;
      boxFocusable.set(true);
      box.focus();
    },
  };
  let closeControl: ViewRef | null = null;
  const boxFocus = boxFocusReturn({
    covered: () => untracked(() => dialogOpenAbove(owner)),
    release: () => boxFocusable.set(false),
    focusFirstControl: () => {
      const drawn = box && elementOf(box);
      const stop = drawn ? stopsIn(drawn)[0] : undefined;
      if (stop) focusElement(stop);
      else if (!drawn) closeControl?.focus();
    },
  });
  const open = () => root?.open() ?? true;
  const { entered, growthClass, onLayout } = dialogGrowth(open);
  const slides = () => sheet() && sheetSlides();
  const motionClass = () => (slides() ? sheetSlideClass(entered()) : growthClass());
  const backdropClass = () => {
    const look = ownBackdrop() ? `${DIALOG_BACKDROP} ${props.backdropClass ?? ""}` : NESTED_DIALOG_BACKDROP;
    return slides() ? `${look} ${sheetBackdropClass(entered())}` : look;
  };
  effect(() => {
    if (!open() || props.autoFocus !== undefined) return;
    // A view removed with the focus inside it hears no focus-out: start each opening afresh.
    focusedInside = false;
    boxFocus.reset();
    boxFocusable.set(false);
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      if (cancelled || focusedInside) return;
      void untracked(() => initialFocusTarget({ named: props.initialFocus?.(), preferred, fields, box: boxTarget })).then((target) => {
        if (!cancelled && !focusedInside) target?.focus();
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  });
  // Closing gives the focus back to the trigger that opened it, as React's does; without
  // one the platform gives it back to what had it before.
  let wasOpen = untracked(open);
  effect(() => {
    const now = open();
    if (root && !wasOpen && now) root.opener ??= focusedButton();
    if (wasOpen && !now && root?.opener) {
      const opener = root.opener;
      root.opener = null;
      returnButtonFocus(opener);
    }
    wasOpen = now;
  });
  const ownBackdrop = () => !root?.nested || props.forceBackdrop === true;
  const escape = () => {
    if (!root?.open()) return;
    props.onCancel?.();
    if (props.closeOnEscape !== false && root.open()) root.setOpen(false);
  };
  const closeButton = () => props.showCloseButton === false ? null : (
    <View ref={(node) => { closeControl = node; }} testID={props.closeTestID} role="button" accessibilityLabel={t("dialog.common.actions.close")} onPress={() => root?.setOpen(false)} class={props.closeClass ? `${CLOSE} ${props.closeClass}` : CLOSE}>
      <Icon name="close" />
    </View>
  );
  return (
    <BaseDialog
      open={root?.open() ?? true}
      animation={slides() ? "none" : "fade"}
      role={props.role}
      autoFocus={props.autoFocus === true}
      closeOnEscape={props.closeOnEscape}
      closeOnBackdropPress={ownBackdrop() ? props.closeOnBackdropPress : false}
      accessibilityLabel={props.accessibilityLabel ?? (title() || undefined)}
      accessibilityDescription={props.accessibilityDescription ?? (description() || undefined)}
      onCancel={props.onCancel}
      onOpenChange={({ open }) => root?.setOpen(open)}
      backdropClass={backdropClass()}
      backdropTestID={props.backdropTestID}
      class={layerClass()}
      style={props.layerStyle}
    >
      {areaHeldByMenu(heldArea) ? <View class="pointer-events-auto absolute inset-0" accessible={false} /> : null}
      <View
        ref={(node) => { box = node; boundary.set(node); }}
        testID={props.testID}
        class={`${popupClass()} ${motionClass()}`}
        onLayout={onLayout}
        focusable={boxFocusable() || undefined}
        onTouchStartCapture={releaseButtonFocus}
        onFocusIn={() => { focusedInside = true; }}
        onFocusOut={() => { focusedInside = false; }}
        onFocus={boxFocus.reached}
        onBlur={boxFocus.left}
      >
        {props.boxOverlay && (root?.open() ?? true) ? props.boxOverlay : null}
        <InputEscapeAction.Provider value={root ? escape : null}>
          <DialogFocusScopeContext.Provider value={focusScope}>
            <DialogCollisionBoundary.Provider value={props.clipsPopups === false ? null : boundary}>
              <MenuHeldArea.Provider value={heldArea}>
                <SettingsButtons.Provider value={() => false}>
                  <SurfaceContext.Provider value={surface}>
                    {scrolls() ? (
                      <OverlayScroll fitContent class="shrink" contentClass={contentClass()} rtl={direction() === "rtl"}>
                        {props.children}
                        {closeButton()}
                      </OverlayScroll>
                    ) : props.children}
                  </SurfaceContext.Provider>
                </SettingsButtons.Provider>
              </MenuHeldArea.Provider>
            </DialogCollisionBoundary.Provider>
          </DialogFocusScopeContext.Provider>
        </InputEscapeAction.Provider>
        {scrolls() ? null : closeButton()}
        {sheet() || props.fullWindow || shadowRim() ? null : <Edge radius={WINDOW_RADIUS} outside class="border-oc-elevation-ring corner-squircle" />}
        <NestedDialogShade root={root} corners={corners()} testID={props.testID ? `${props.testID}-shade` : undefined} />
      </View>
    </BaseDialog>
  );
}

export type DialogSectionProps = {
  children?: JSX.Element;
  testID?: string;
  class?: string;
};

export function DialogHeader(props: DialogSectionProps) {
  const surface = SurfaceContext();
  const classes = () =>
    ["shrink-0 gap-2", !surface.sheet && "text-center sm:text-start", props.class, surface.sheet && "text-start pe-8"].filter(Boolean).join(" ");
  return (
    <View testID={props.testID} class={classes()}>
      {props.children}
    </View>
  );
}

export function DialogFooter(props: DialogSectionProps) {
  const surface = SurfaceContext();
  const classes = () =>
    ["gap-2", !surface.sheet && "flex-col-reverse sm:flex-row sm:justify-end", props.class, surface.sheet && "flex-row flex-wrap justify-end sm:justify-end pb-0"]
      .filter(Boolean)
      .join(" ");
  return (
    <View testID={props.testID} class={classes()}>
      {props.children}
    </View>
  );
}

export type DialogTextProps = {
  children: string;
  testID?: string;
  class?: string;
};

function textAlign(sheet: boolean) {
  return sheet ? "items-start" : "items-center sm:items-start";
}

export function DialogTitle(props: DialogTextProps & { icon?: IconName; textClass?: string; direction?: "ltr" | "rtl" }) {
  const surface = SurfaceContext();
  effect(() => surface.setTitle(props.children));
  const layout = () => (props.icon ? "flex-row items-center gap-2" : textAlign(surface.sheet));
  return (
    <View testID={props.testID} role="header" class={`${layout()} font-semibold text-foreground ${props.class ?? ""}`} style={{ direction: props.direction }}>
      {props.icon ? <Icon name={props.icon} class="size-5" /> : null}
      <Text class={props.textClass ?? "text-[14px] leading-none max-[1025px]:pointer-coarse:text-[16px]"}>{props.children}</Text>
    </View>
  );
}

export function DialogDescription(props: DialogTextProps) {
  const surface = SurfaceContext();
  effect(() => surface.setDescription(props.children));
  return (
    <View testID={props.testID} class={`${textAlign(surface.sheet)} text-muted-foreground ${props.class ?? ""}`}>
      <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.children}</Text>
    </View>
  );
}
