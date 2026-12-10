import { Image, signal, Text, View } from "nsh";

import { Button } from "./button";
import { waitingBlink } from "./clock";
import { Icon } from "./icon";
import { Spinner } from "./spinner";

type ImageStatus = "loading" | "ready" | "failed";

const LOADING_STATE_DELAY_MS = 200;

export type StatusImageLabels = { loading: string; loadFailed: string; retry: string };

const ENGLISH: StatusImageLabels = { loading: "Loading image", loadFailed: "Image couldn't load", retry: "Retry" };

export type StatusImageProps = {
  src: string;
  alt: string;
  variant: "thumbnail" | "large";
  class?: string;
  imgClass?: string;
  labels?: StatusImageLabels;
  onLoad?: (size: { width: number; height: number }) => void;
  testID?: string;
};

function LoadingState(props: { label: string }) {
  const shown = signal(false);
  setTimeout(() => shown.set(true), LOADING_STATE_DELAY_MS);
  return (
    <View
      role="progressbar"
      accessibilityLabel={props.label}
      class="pointer-events-none absolute inset-0 items-center justify-center gap-2 p-6 text-muted-foreground"
    >
      {shown() ? <Spinner class="size-5" /> : null}
      {shown() ? <Text class="text-[14px] leading-[20px]">{props.label}</Text> : null}
    </View>
  );
}

export function StatusImage(props: StatusImageProps) {
  const labels = () => props.labels ?? ENGLISH;
  const attempt = signal(0);
  const settled = signal<{ src: string; attempt: number; status: ImageStatus } | null>(null);
  const status = (): ImageStatus => {
    const current = settled();
    return current && current.src === props.src && current.attempt === attempt() ? current.status : "loading";
  };
  const blink = waitingBlink(() => props.variant === "thumbnail" && status() === "loading");

  const image = () => {
    const run = attempt();
    const src = props.src;
    return (
      <Image
        testID={props.testID ? `${props.testID}-img` : undefined}
        src={src}
        accessibilityLabel={props.alt}
        role="image"
        class={`${props.imgClass ?? ""} ${status() === "loading" ? "opacity-0" : ""}`}
        onLoad={({ size }) => {
          if (props.src !== src || attempt() !== run) return;
          settled.set({ src, attempt: run, status: "ready" });
          props.onLoad?.(size);
        }}
        onError={() => {
          if (props.src === src && attempt() === run) settled.set({ src, attempt: run, status: "failed" });
        }}
      />
    );
  };

  return (
    <View testID={props.testID} class={`relative ${props.class ?? ""}`}>
      {status() !== "failed" ? image() : null}
      {props.variant === "thumbnail" && status() === "loading" ? (
        <View
          testID={props.testID ? `${props.testID}-placeholder` : undefined}
          accessibilityElementsHidden
          class={`pointer-events-none absolute inset-0 bg-interactive-hover ${blink() ? "opacity-40" : ""}`}
        />
      ) : null}
      {props.variant === "thumbnail" && status() === "failed" ? (
        <View
          testID={props.testID ? `${props.testID}-failed` : undefined}
          role="image"
          accessibilityLabel={labels().loadFailed}
          tooltip={<Text>{labels().loadFailed}</Text>}
          class="absolute inset-0 items-center justify-center text-muted-foreground"
        >
          <Icon name="image" class="size-5" />
        </View>
      ) : null}
      {props.variant === "large" && status() === "loading" ? <LoadingState label={labels().loading} /> : null}
      {props.variant === "large" && status() === "failed" ? (
        <View class="min-h-0 flex-1 items-center justify-center gap-3 p-6">
          <Icon name="image" class="size-10 text-muted-foreground" />
          <View class="max-w-md items-center gap-1">
            <Text class="text-center text-[14px] leading-[20px] text-foreground antialiased">{labels().loadFailed}</Text>
          </View>
          <View class="flex-row flex-wrap items-center justify-center gap-2">
            <Button
              testID={props.testID ? `${props.testID}-retry` : undefined}
              variant="outline"
              size="sm"
              class="px-2"
              onPress={() => attempt.set(attempt() + 1)}
            >
              <>
                <Icon name="refresh" class="me-2 size-4" />
                <Text>{labels().retry}</Text>
              </>
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}
