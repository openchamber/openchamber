import { reduceMotion, signal, Text as NshText, View } from "nsh";
import type { JSX, StyleProp, TextStyle } from "nsh";

export type TextVariant = "static" | "generate-effect" | "glitch" | "hover-enter" | "shake" | "hover-decoration";

export type TextProps = {
  variant?: TextVariant;
  class?: string;
  style?: StyleProp<TextStyle>;
  testID?: string;
  children?: string | number | null;
};

const GENERATE_MS = 280;

function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const sample = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t ** 2 + t ** 3;
  return (x: number) => {
    let low = 0;
    let high = 1;
    for (let step = 0; step < 24; step += 1) {
      const middle = (low + high) / 2;
      if (sample(x1, x2, middle) < x) low = middle;
      else high = middle;
    }
    return sample(y1, y2, (low + high) / 2);
  };
}

const easeOut = cubicBezier(0, 0, 0.58, 1);

export function generateMask(progress: number): string | undefined {
  if (progress >= 1) return undefined;
  const clear = 200 * progress;
  const opaque = clear - 100;
  const alphaAt = (at: number) => Math.min(1, Math.max(0, (clear - at) / 100));
  const stops: string[] = [];
  stops.push(opaque > 0 ? `rgba(0,0,0,1) 0%` : `rgba(0,0,0,${alphaAt(0)}) 0%`);
  if (opaque > 0 && opaque < 100) stops.push(`rgba(0,0,0,1) ${opaque}%`);
  if (clear < 100) stops.push(`rgba(0,0,0,0) ${clear}%`, "rgba(0,0,0,0) 100%");
  else stops.push(`rgba(0,0,0,${alphaAt(100)}) 100%`);
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

function GenerateEffect(props: TextProps) {
  const progress = signal(reduceMotion() ? 1 : 0);
  if (progress() < 1) {
    const start = Date.now();
    const frame = () => {
      const t = Math.min(1, (Date.now() - start) / GENERATE_MS);
      progress.set(t >= 1 ? 1 : easeOut(t));
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  return (
    <View testID={props.testID} class={`self-start ${props.class ?? ""}`} style={{ maskImage: generateMask(progress()) }}>
      <NshText style={props.style}>{props.children}</NshText>
    </View>
  );
}

function letters(text: string): string[] {
  return text.split("").map((letter) => (letter === " " ? " " : letter));
}

export function Text(props: TextProps): JSX.Element {
  const variant = props.variant ?? "static";
  const text = props.children === null || props.children === undefined ? "" : String(props.children);
  if (variant === "generate-effect") {
    if (text === "") return null;
    return <GenerateEffect {...props} />;
  }
  if (variant === "glitch") {
    return (
      <View testID={props.testID} class="group relative self-start overflow-hidden font-medium">
        <NshText class={`opacity-0 ${props.class ?? ""}`} style={props.style}>{text}</NshText>
        <NshText
          class={`absolute top-0 start-0 transition-transform duration-500 ease-in-out group-hover:-translate-y-full group-hover:duration-300 ${props.class ?? ""}`}
          style={props.style}
        >
          {text}
        </NshText>
        <NshText
          class={`absolute top-0 start-0 translate-y-full transition-transform duration-500 ease-in-out group-hover:translate-y-0 group-hover:duration-300 ${props.class ?? ""}`}
          style={props.style}
        >
          {text}
        </NshText>
      </View>
    );
  }
  if (variant === "hover-enter") {
    const row = (from: string, to: string) =>
      letters(text).map((letter, index) => (
        <NshText
          class={`transition-transform duration-[250ms] ease-in-out ${from} ${to}`}
          style={{ transitionDelay: `${index * 25}ms` }}
        >
          {letter}
        </NshText>
      ));
    return (
      <View testID={props.testID} class={`group relative self-start overflow-hidden whitespace-nowrap ${props.class ?? ""}`}>
        <View class="flex-row">{row("translate-y-0", "group-hover:-translate-y-full")}</View>
        <View class="absolute inset-0 flex-row">{row("translate-y-full", "group-hover:translate-y-0")}</View>
      </View>
    );
  }
  if (variant === "shake") {
    return <NshText testID={props.testID} class={props.class} style={props.style}>{text}</NshText>;
  }
  if (variant === "hover-decoration") {
    return (
      <View testID={props.testID} class="group relative self-start">
        <NshText class={props.class} style={props.style}>{text}</NshText>
      </View>
    );
  }
  return <NshText testID={props.testID} class={props.class} style={props.style}>{text}</NshText>;
}
