type Channels = [number, number, number];
type Color = { rgb: Channels; alpha: number; lch?: Channels };
type Space = "srgb" | "oklab" | "oklch" | "lab";

const f32 = Math.fround;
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
    const x = f((0.4360656738 * r + 0.3851470947 * g + 0.1430664063 * b) / 0.9642);
    const y = f(0.2224884033 * r + 0.7168731689 * g + 0.0606079102 * b);
    const z = f((0.0139160156 * r + 0.0970764160 * g + 0.7140960693 * b) / 0.8251);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const l = Math.cbrt(0.4122550897871 * r + 0.5363614067917 * g + 0.0514320678602 * b);
  const m = Math.cbrt(0.2119122563871 * r + 0.6806760407256 * g + 0.1073749721415 * b);
  const s = Math.cbrt(0.0882978809583 * r + 0.2817014501788 * g + 0.6298922603471 * b);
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
    const x = 0.9642 * f(fy + a / 500);
    const y = f(fy);
    const z = 0.8251 * f(fy - b / 200);
    return map([3.1341121533 * x - 1.6173924596 * y - 0.4906334046 * z, -0.9787872961 * x + 1.9162795864 * y + 0.0334547142 * z, 0.0719830444 * x - 0.2289858502 * y + 1.4053851316 * z], gamma);
  }
  if (space === "oklch") {
    const angle = b * Math.PI / 180;
    b = a * Math.sin(angle);
    a *= Math.cos(angle);
  }
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return map([4.0765481603452 * l - 3.3078599925924 * m + 0.2310174010616 * s, -1.2684804921756 * l + 2.6099301221293 * m - 0.3413291652186 * s, -0.0041559012204 * l - 0.7035236028657 * m + 1.7078390092606 * s], gamma);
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
  const a = left.color.alpha, b = right.color.alpha;
  const share = f32(1 - f32(p / (p + q)));
  const between = (from: number, to: number) => f32(from + f32(f32(to - from) * share));
  const alpha = a === b ? a : f32(f32(a * f32(p / (p + q))) + f32(b * share));
  if (alpha <= 0) return { rgb: [0, 0, 0], alpha: 0 };
  const x = space === "oklch" && left.color.lch || toSpace(left.color.rgb, space);
  const y = space === "oklch" && right.color.lch || toSpace(right.color.rgb, space);
  const channel = (i: number) => f32(between(f32(x[i] * a), f32(y[i] * b)) / alpha);
  const channels: Channels = [channel(0), channel(1), channel(2)];
  if (space === "oklch") {
    const convertedChroma = 0.02;
    const from = !left.color.lch && x[1] < convertedChroma ? y[2] : x[2];
    const to = !right.color.lch && y[1] < convertedChroma ? from : y[2];
    const hueWeight = a === 0 && !left.color.lch ? 1 : b === 0 && !right.color.lch ? 0 : share;
    channels[2] = from + ((to - from + 540) % 360 - 180) * hueWeight;
  }
  const rgb = fromSpace(channels, space);
  return rgb.every(Number.isFinite) ? { rgb, alpha: f32(alpha * Math.min(1, p + q)) } : null;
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
    const byte = (offset: number) => f32(parseInt(full.slice(offset, offset + 2), 16) / 255);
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
  let rgb: Channels, lch: Channels | undefined;
  if (name === "rgb" || name === "rgba") {
    const channel = (field: string) => clamp(unit(field, 255) / 255);
    rgb = [channel(fields[0]), channel(fields[1]), channel(fields[2])];
  } else if (name === "oklch" || name === "oklab" || name === "lab") {
    const chromaScale = name === "lab" ? 125 : 0.4;
    const channels: Channels = [unit(fields[0], name === "lab" ? 100 : 1), unit(fields[1], chromaScale), unit(fields[2].replace(/deg$/, ""), chromaScale)];
    if (name === "oklch") lch = channels;
    rgb = fromSpace(channels, name);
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
  return Number.isFinite(alpha) && rgb.every(Number.isFinite) ? { rgb, alpha, lch } : null;
}

export function composite(top: Color, under: Color): Color {
  const opacity = under.alpha * (1 - top.alpha);
  const alpha = top.alpha + opacity;
  const channel = (i: number) => alpha ? (top.rgb[i] * top.alpha + under.rgb[i] * opacity) / alpha : 0;
  return { rgb: [channel(0), channel(1), channel(2)], alpha };
}

export function colorHex({ rgb, alpha }: Color): string {
  const byte = (n: number) => Math.floor(f32(f32(f32(clamp(n)) * 255) + 0.5));
  const opacity = byte(alpha);
  const fits = opacity === 0 || rgb.every((channel) => channel > -1e-5 && channel < 1 + 1e-5);
  const channel = (n: number) => byte(fits ? n : byte(clamp(n) * alpha) / opacity);
  return `#${[...rgb.map(channel), opacity].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}
