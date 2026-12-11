import { context, effect, signal, Text, View } from "nsh";
import type { JSX, ViewProps } from "nsh";
import { Dialog as BaseDialog } from "nsh/base";

import { Button } from "../button";
import type { ButtonProps } from "../button";
import { Edge } from "../edge";
import { Icon } from "../icon";
import type { IconName } from "../icon";
import { InputEscapeAction } from "../input/input";

type DialogRoot = {
  open: () => boolean;
  setOpen: (open: boolean) => void;
};

type DialogSurface = {
  sheet: boolean;
  setTitle: (title: string) => void;
  setDescription: (description: string) => void;
};

const RootContext = context<DialogRoot | null>(null);
const SurfaceContext = context<DialogSurface>({ sheet: false, setTitle: () => {}, setDescription: () => {} });

export const DIALOG_CLOSE_LABEL = "Close";

export type DialogProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: JSX.Element;
};

export function Dialog(props: DialogProps) {
  const own = signal(props.defaultOpen ?? false);
  const root: DialogRoot = {
    open: () => props.open ?? own(),
    setOpen: (next) => {
      own.set(next);
      props.onOpenChange?.(next);
    },
  };
  return <RootContext.Provider value={root}>{props.children}</RootContext.Provider>;
}

export type DialogTriggerProps = Omit<ButtonProps, "onPress">;

export function DialogTrigger(props: DialogTriggerProps) {
  const root = RootContext();
  return <Button {...props} onPress={() => root?.setOpen(true)} />;
}

export type DialogContentProps = {
  children?: JSX.Element;
  showCloseButton?: boolean;
  fullWindow?: boolean;
  sheet?: boolean;
  heldToTop?: boolean;
  role?: "dialog" | "alertdialog";
  accessibilityLabel?: string;
  accessibilityDescription?: string;
  autoFocus?: boolean;
  closeOnEscape?: boolean;
  closeOnBackdropPress?: boolean;
  onCancel?: () => void;
  testID?: string;
  backdropTestID?: string;
  class?: string;
  layerClass?: string;
  layerStyle?: ViewProps["style"];
  backdropClass?: string;
};

const BACKDROP_STYLE = { maskImage: "linear-gradient(#000, #000)" };

const LAYER = "flex-1 items-center justify-center p-4 pointer-events-none";
const LAYER_TOP = "justify-start";
const LAYER_SHEET = "justify-end pt-3 px-0 pb-0";

const POPUP =
  "relative pointer-events-auto w-full max-w-lg max-h-full gap-4 p-5 bg-background text-foreground antialiased shadow-[0_2px_6px_-1px_rgba(0,0,0,0.053),0_12px_28px_-6px_rgba(0,0,0,0.107),0_32px_72px_-12px_rgba(0,0,0,0.16)] dark:shadow-[0_2px_6px_-1px_rgba(0,0,0,0.3),0_12px_28px_-6px_rgba(0,0,0,0.45),0_32px_72px_-12px_rgba(0,0,0,0.6)]";
const POPUP_CORNERS = "rounded-[20px] corner-squircle";
const POPUP_SHEET = "p-4 pb-4 rounded-t-[20px] rounded-b-none corner-squircle";

const CLOSE =
  "absolute top-2.5 end-2.5 z-10 size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function radiusOf(props: DialogContentProps) {
  return props.fullWindow ? 0 : 20;
}

export function DialogContent(props: DialogContentProps) {
  const root = RootContext();
  const title = signal("");
  const description = signal("");
  const sheet = () => props.sheet === true && props.heldToTop !== true;
  const surface: DialogSurface = {
    get sheet() {
      return sheet();
    },
    setTitle: (next) => title.set(next),
    setDescription: (next) => description.set(next),
  };
  const layerClass = () =>
    [LAYER, props.heldToTop ? LAYER_TOP : "", sheet() ? LAYER_SHEET : "", props.layerClass].filter(Boolean).join(" ");
  const popupClass = () =>
    [POPUP, sheet() ? POPUP_SHEET : props.fullWindow ? "" : POPUP_CORNERS, props.class].filter(Boolean).join(" ");
  const escape = () => {
    if (!root?.open()) return;
    props.onCancel?.();
    if (props.closeOnEscape !== false && root.open()) root.setOpen(false);
  };
  return (
    <BaseDialog
      open={root?.open() ?? true}
      animation="fade"
      role={props.role}
      autoFocus={props.autoFocus ?? false}
      closeOnEscape={props.closeOnEscape}
      closeOnBackdropPress={props.closeOnBackdropPress}
      accessibilityLabel={props.accessibilityLabel ?? (title() || undefined)}
      accessibilityDescription={props.accessibilityDescription ?? (description() || undefined)}
      onCancel={props.onCancel}
      onOpenChange={({ open }) => root?.setOpen(open)}
      backdropClass={`bg-settings-backdrop backdrop-blur-[4px] ${props.backdropClass ?? ""}`}
      backdropStyle={BACKDROP_STYLE}
      backdropTestID={props.backdropTestID}
      class={layerClass()}
      style={props.layerStyle}
    >
      <View testID={props.testID} class={popupClass()}>
        <InputEscapeAction.Provider value={root ? escape : null}>
          <SurfaceContext.Provider value={surface}>{props.children}</SurfaceContext.Provider>
        </InputEscapeAction.Provider>
        {props.showCloseButton === false ? null : (
          <View role="button" accessibilityLabel={DIALOG_CLOSE_LABEL} onPress={() => root?.setOpen(false)} class={CLOSE}>
            <Icon name="close" />
          </View>
        )}
        {sheet() || props.fullWindow ? null : <Edge radius={radiusOf(props)} outside class="border-oc-elevation-ring corner-squircle" />}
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
    ["shrink-0 gap-2", surface.sheet ? "text-start pe-8" : "text-center sm:text-start", props.class].filter(Boolean).join(" ");
  return (
    <View testID={props.testID} class={classes()}>
      {props.children}
    </View>
  );
}

export function DialogFooter(props: DialogSectionProps) {
  const surface = SurfaceContext();
  const classes = () =>
    [surface.sheet ? "flex-row flex-wrap justify-end gap-2" : "flex-col-reverse gap-2 sm:flex-row sm:justify-end", props.class]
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

export function DialogTitle(props: DialogTextProps & { icon?: IconName }) {
  const surface = SurfaceContext();
  effect(() => surface.setTitle(props.children));
  const layout = () => (props.icon ? "flex-row items-center gap-2" : textAlign(surface.sheet));
  return (
    <View testID={props.testID} role="header" class={`${layout()} font-semibold text-foreground ${props.class ?? ""}`}>
      {props.icon ? <Icon name={props.icon} class="size-5" /> : null}
      <Text class="text-[14px] leading-[14px]">{props.children}</Text>
    </View>
  );
}

export function DialogDescription(props: DialogTextProps) {
  const surface = SurfaceContext();
  effect(() => surface.setDescription(props.children));
  const size = () => (surface.sheet ? "text-[14px] leading-[20px]" : "text-[12.5px] leading-[18px]");
  return (
    <View testID={props.testID} class={`${textAlign(surface.sheet)} text-muted-foreground ${props.class ?? ""}`}>
      <Text class={size()}>{props.children}</Text>
    </View>
  );
}
