export type Hsb = { hue: number; saturation: number; brightness: number };

const HEX = /^#?(?:([\da-f])([\da-f])([\da-f])|([\da-f]{2})([\da-f]{2})([\da-f]{2}))$/i;

export const hue = (degrees: number): string => `hsl(${degrees} 100% 50%)`;

export function toHex({ hue: degrees, saturation, brightness }: Hsb): string {
  const channel = (offset: number) => {
    const sector = (offset + degrees / 60) % 6;
    const share = brightness / 100 * (1 - saturation / 100 * Math.max(0, Math.min(sector, 4 - sector, 1)));
    return Math.round(share * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

export function fromHex(text: string, before?: Hsb): Hsb | undefined {
  const match = HEX.exec(text.trim());
  if (!match) return undefined;
  const digits = match[1] ? match.slice(1, 4).map((digit) => digit + digit) : match.slice(4, 7);
  const [red, green, blue] = digits.map((pair) => Number.parseInt(pair, 16) / 255);
  const most = Math.max(red!, green!, blue!);
  const spread = most - Math.min(red!, green!, blue!);
  const saturation = most === 0 ? before?.saturation ?? 0 : spread / most * 100;
  if (spread === 0) return { hue: before?.hue ?? 0, saturation, brightness: most * 100 };
  const sector = most === red ? (green! - blue!) / spread : most === green ? 2 + (blue! - red!) / spread : 4 + (red! - green!) / spread;
  return { hue: (sector * 60 + 360) % 360, saturation, brightness: most * 100 };
}
