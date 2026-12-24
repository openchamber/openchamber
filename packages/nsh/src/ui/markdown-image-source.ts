import type { TextViewImage } from "nsh/base";

// What a browser picks from `srcset` and `<picture>` (React's MarkdownPicture, MarkdownSource and
// useResolvedSrcset hand them to the browser): the first `<source>` whose `media` and `type` match, else
// the image's own `srcset` with `src` as its 1x candidate; of the candidates, the smallest whose density
// (a width candidate's width over the slot `sizes` gives) covers the screen's scale, else the densest.
// A media query's width reads the document's width, not the window's.
type SrcsetCandidate = { url: string; density?: number; width?: number };
const PICTURE_TYPES = /^image\/(?:png|jpe?g|gif|webp)$/i;

function srcsetCandidates(srcset: string): SrcsetCandidate[] {
  return srcset.split(",").flatMap((part): SrcsetCandidate[] => {
    const [url, ...descriptors] = part.trim().split(/\s+/);
    if (!url) return [];
    const descriptor = descriptors.join(" ");
    const width = /^(\d+)w$/i.exec(descriptor);
    if (width) return [{ url, width: Number(width[1]) }];
    const density = /^(\d*\.?\d+)x$/i.exec(descriptor);
    if (density) return [{ url, density: Number(density[1]) }];
    return descriptor ? [] : [{ url, density: 1 }];
  });
}

function mediaMatches(query: string | undefined, width: number, scheme: "light" | "dark"): boolean {
  if (!query?.trim()) return true;
  return query.split(",").some((alternative) => alternative.trim().split(/\s+and\s+/i).every((term) => {
    const condition = term.trim().toLowerCase();
    if (condition === "all" || condition === "screen" || condition === "only screen") return true;
    const feature = /^\(\s*([a-z-]+)\s*:\s*([^)]+?)\s*\)$/.exec(condition);
    if (!feature) return false;
    const [, name, value] = feature;
    if (name === "prefers-color-scheme") return value === scheme;
    const length = /^(-?\d*\.?\d+)px$/.exec(value ?? "");
    if (!length) return false;
    if (name === "min-width") return width >= Number(length[1]);
    if (name === "max-width") return width <= Number(length[1]);
    return false;
  }));
}

function slotWidth(sizes: string | undefined, width: number, scheme: "light" | "dark"): number {
  for (const entry of sizes?.split(",") ?? []) {
    const slot = /^\s*(\(.*\))?\s*(\d*\.?\d+)(px|vw)\s*$/i.exec(entry);
    if (!slot || !mediaMatches(slot[1], width, scheme)) continue;
    const length = Number(slot[2]);
    return slot[3]?.toLowerCase() === "vw" ? (width * length) / 100 : length;
  }
  return width;
}

function pickCandidate(candidates: readonly SrcsetCandidate[], slot: number, scale: number): string | undefined {
  const density = (candidate: SrcsetCandidate) =>
    candidate.width === undefined ? candidate.density ?? 1 : candidate.width / Math.max(slot, 1);
  const sorted = [...candidates].sort((a, b) => density(a) - density(b));
  return (sorted.find((candidate) => density(candidate) >= scale) ?? sorted.at(-1))?.url;
}

/** The source a document image draws: its own, or the `srcset` / `<picture>` candidate for this screen; null until the document is laid out when the choice reads its width. */
export function pickImageSource(image: TextViewImage, width: number, scale: number, scheme: "light" | "dark"): string | null {
  const sources = image.sources ?? [];
  if (!image.srcset && sources.length === 0) return image.src;
  if (width <= 0) return null;
  for (const source of sources) {
    if (source.type && !PICTURE_TYPES.test(source.type)) continue;
    if (!mediaMatches(source.media, width, scheme)) continue;
    const picked = pickCandidate(srcsetCandidates(source.srcset), slotWidth(source.sizes, width, scheme), scale);
    if (picked) return picked;
  }
  if (!image.srcset) return image.src;
  const candidates = srcsetCandidates(image.srcset);
  if (image.src && !candidates.some((candidate) => candidate.width !== undefined || candidate.density === 1)) {
    candidates.push({ url: image.src, density: 1 });
  }
  return pickCandidate(candidates, slotWidth(image.sizes, width, scheme), scale) ?? image.src;
}
