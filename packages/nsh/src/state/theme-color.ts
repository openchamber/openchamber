type Channels = [number, number, number];
type Color = { rgb: Channels; alpha: number };
type Space = "srgb" | "oklab" | "oklch" | "lab";

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const map = (values: Channels, f: (value: number) => number): Channels => [f(values[0]), f(values[1]), f(values[2])];
const linear = (n: number) => Math.abs(n) <= 0.04045 ? n / 12.92 : Math.sign(n) * ((Math.abs(n) + 0.055) / 1.055) ** 2.4;
const gamma = (n: number) => Math.abs(n) <= 0.0031308 ? n * 12.92 : Math.sign(n) * (1.055 * Math.abs(n) ** (1 / 2.4) - 0.055);

function toSpace(rgb: Channels, space: Space): Channels {
  if (space === "srgb") return rgb;
  const [r, g, b] = map(rgb, linear);
  if (space === "lab") {
    // Linear sRGB to D50 XYZ (Bradford adapted), then CIE Lab.
    const f = (n: number) => n > 216 / 24389 ? Math.cbrt(n) : (24389 / 27 * n + 16) / 116;
    const x = f((0.4360657 * r + 0.3851515 * g + 0.1430784 * b) / 0.9642957);
    const y = f(0.2224932 * r + 0.7168871 * g + 0.0606198 * b);
    const z = f((0.0139239 * r + 0.0970813 * g + 0.7140994 * b) / 0.8251046);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const z = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return space === "oklab" ? [lightness, a, z] : [lightness, Math.hypot(a, z), (Math.atan2(z, a) * 180 / Math.PI + 360) % 360];
}

function fromSpace([lightness, a, b]: Channels, space: Space): Channels {
  if (space === "srgb") return [lightness, a, b];
  if (space === "lab") {
    const f = (n: number) => n > 6 / 29 ? n ** 3 : (116 * n - 16) * 27 / 24389;
    const fy = (lightness + 16) / 116;
    const x = 0.9642957 * f(fy + a / 500);
    const y = f(fy);
    const z = 0.8251046 * f(fy - b / 200);
    return map([3.1341359 * x - 1.6173863 * y - 0.4906619 * z, -0.9787955 * x + 1.9162546 * y + 0.0334427 * z, 0.0719554 * x - 0.2289767 * y + 1.405386 * z], gamma);
  }
  if (space === "oklch") {
    const angle = b * Math.PI / 180;
    b = a * Math.sin(angle);
    a *= Math.cos(angle);
  }
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return map([4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s], gamma);
}

const unit = (text: string, scale = 1) => text.endsWith("%") ? Number(text.slice(0, -1)) * scale / 100 : Number(text);

function splitArguments(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth++;
    if (value[i] === ")") depth--;
    if (value[i] === "," && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function mix(args: string, variant: "light" | "dark", depth: number): Color | null {
  const [method, first, second, extra] = splitArguments(args);
  const space = method.slice(3);
  if (!method.startsWith("in ") || (space !== "srgb" && space !== "oklab" && space !== "oklch" && space !== "lab") || !first || !second || extra !== undefined) return null;
  const stop = (value: string) => {
    const match = /^(.*)\s+([\d.]+%)$/.exec(value);
    return { color: parseColor(match?.[1] ?? value, variant, depth + 1), weight: match ? unit(match[2]) : undefined };
  };
  const left = stop(first), right = stop(second);
  if (!left.color || !right.color) return null;
  const p = left.weight ?? (1 - (right.weight ?? 0.5));
  const q = right.weight ?? 1 - p;
  if (![p, q].every((weight) => weight >= 0 && weight <= 1) || p + q === 0) return null;
  const alpha = p * left.color.alpha + q * right.color.alpha;
  if (alpha <= 0) return { rgb: [0, 0, 0], alpha: 0 };
  const x = toSpace(left.color.rgb, space), y = toSpace(right.color.rgb, space);
  const fraction = q * right.color.alpha / alpha;
  const channels: Channels = [x[0] + (y[0] - x[0]) * fraction, x[1] + (y[1] - x[1]) * fraction, x[2] + (y[2] - x[2]) * fraction];
  if (space === "oklch") {
    const powerless = 0.000004;
    const from = x[1] < powerless ? y[2] : x[2];
    const to = y[1] < powerless ? from : y[2];
    const hueWeight = left.color.alpha === 0 || right.color.alpha === 0 ? fraction : q / (p + q);
    channels[2] = from + ((to - from + 540) % 360 - 180) * hueWeight;
  }
  const rgb = fromSpace(channels, space);
  return rgb.every(Number.isFinite) ? { rgb, alpha: alpha / Math.max(1, p + q) } : null;
}

export function parseColor(value: string, variant: "light" | "dark", depth = 0): Color | null {
  if (depth > 24) return null;
  value = value.trim().toLowerCase();
  if (value === "transparent") return { rgb: [0, 0, 0], alpha: 0 };
  if (value === "white") value = "#fff";
  if (value === "black") value = "#000";
  const hex = /^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/.exec(value)?.[1];
  if (hex) {
    const full = hex.length < 5 ? [...hex].map((char) => char + char).join("") : hex;
    const byte = (offset: number) => parseInt(full.slice(offset, offset + 2), 16) / 255;
    return { rgb: [byte(0), byte(2), byte(4)], alpha: full.length === 8 ? byte(6) : 1 };
  }
  const fn = /^([a-z-]+)\((.*)\)$/.exec(value);
  if (!fn) return null;
  const [, name, args] = fn;
  if (name === "color-mix") return mix(args, variant, depth);
  if (name === "light-dark") {
    const choices = splitArguments(args);
    return choices.length === 2 ? parseColor(choices[variant === "dark" ? 1 : 0], variant, depth + 1) : null;
  }
  const relative = /^from (.+) r g b \/ ([\d.%]+)$/.exec(args);
  if (name === "rgb" && relative) {
    const base = parseColor(relative[1], variant, depth + 1);
    const alpha = clamp(unit(relative[2]));
    return base && Number.isFinite(alpha) ? { rgb: base.rgb, alpha } : null;
  }
  const fields = args.trim().split(/[\s,/]+/);
  if (fields.length !== 3 && fields.length !== 4) return null;
  const alpha = clamp(unit(fields[3] ?? "1"));
  let rgb: Channels;
  if (name === "rgb" || name === "rgba") {
    const channel = (field: string) => clamp(unit(field, 255) / 255);
    rgb = [channel(fields[0]), channel(fields[1]), channel(fields[2])];
  } else if (name === "oklch" || name === "oklab" || name === "lab") {
    const chromaScale = name === "lab" ? 125 : 0.4;
    rgb = fromSpace([unit(fields[0], name === "lab" ? 100 : 1), unit(fields[1], chromaScale), unit(fields[2].replace(/deg$/, ""), chromaScale)], name);
  } else if (name === "hsl" || name === "hsla") {
    const hue = Number(fields[0].replace(/deg$/, "")) / 30;
    const saturation = clamp(unit(fields[1]));
    const lightness = clamp(unit(fields[2]));
    const channel = (offset: number) => {
      const k = ((offset + hue) % 12 + 12) % 12;
      return lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    rgb = [channel(0), channel(8), channel(4)];
  } else {
    return null;
  }
  return Number.isFinite(alpha) && rgb.every(Number.isFinite) ? { rgb, alpha } : null;
}

export function paint(color: Color): Color {
  const alpha = Math.round(clamp(color.alpha) * 255);
  const rgb = map(color.rgb, (channel) => alpha ? Math.round(Math.round(clamp(channel) * alpha) * 255 / alpha) / 255 : 0);
  return { rgb, alpha: alpha / 255 };
}

export function composite(top: Color, under: Color): Color {
  const opacity = under.alpha * (1 - top.alpha);
  const alpha = top.alpha + opacity;
  const channel = (i: number) => alpha ? (top.rgb[i] * top.alpha + under.rgb[i] * opacity) / alpha : 0;
  return { rgb: [channel(0), channel(1), channel(2)], alpha };
}

export function colorHex({ rgb, alpha }: Color): string {
  return `#${[...rgb, alpha].map((n) => Math.round(clamp(n) * 255).toString(16).padStart(2, "0")).join("")}`;
}
