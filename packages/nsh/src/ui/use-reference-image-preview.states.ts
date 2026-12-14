import type { ReferencePreviewImage } from "./use-reference-image-preview";

export const referencePreviewUnit = "use-reference-image-preview";
export const referencePreviewImageId = (name: string) => `${referencePreviewUnit}-${name}`;

type FixturePicture = Omit<ReferencePreviewImage, "src"> & {
  name: string;
  source: "blue" | "green" | "broken";
  responsiveSource?: "blue" | "green";
};

const before: FixturePicture = {
  name: "before", source: "blue", alt: "Before", inMarkdown: true, complete: true, naturalWidth: 64,
};
const after: FixturePicture = {
  name: "after", source: "green", alt: "After", inMarkdown: true, complete: true, naturalWidth: 64,
};
const pictures: readonly FixturePicture[] = [
  { ...before, name: "avatar", alt: "Avatar", inMarkdown: false },
  before,
  { ...after, name: "badge", alt: "CI", linked: true },
  { ...before, name: "broken", source: "broken", alt: "Broken", naturalWidth: 0 },
  { ...before, name: "decorative", alt: "", ariaHidden: true },
  after,
];
const longTitle = "Detailed reference screenshots showing the comparison before and after applying the proposed interface changes";
const arabicTitle = "لقطة شاشة لمراجعة التغييرات المقترحة ومقارنة نتيجة العمل قبل التعديل وبعده في واجهة المشروع";

type FixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  pictures: readonly FixturePicture[];
  initialImage?: string;
  isMobile?: boolean;
};

export const referencePreviewStates: readonly FixtureState[] = [
  { id: "base", width: 400, direction: "ltr", locale: "en", pictures },
  { id: "gallery", width: 400, direction: "ltr", locale: "en", pictures, initialImage: "after" },
  { id: "single", width: 400, direction: "ltr", locale: "en", pictures: [before], initialImage: "before" },
  { id: "untitled", width: 400, direction: "ltr", locale: "en", pictures: [{ ...before, alt: " " }], initialImage: "before" },
  { id: "narrow", width: 192, direction: "ltr", locale: "en", pictures: [{ ...before, alt: longTitle }, after], initialImage: "before", isMobile: true },
  { id: "rtl", width: 400, direction: "rtl", locale: "ar", pictures: [before, { ...after, alt: arabicTitle }, { ...before, name: "detail", alt: "تفصيل" }], initialImage: "after" },
  { id: "empty", width: 400, direction: "ltr", locale: "en", pictures: [] },
  {
    id: "pending", width: 400, direction: "ltr", locale: "en",
    pictures: [{ ...before, complete: false, naturalWidth: 0, responsiveSource: "green" }],
  },
];

export function referencePreviewState(name: string | null | undefined) {
  return referencePreviewStates.find(({ id }) => id === name || referencePreviewImageId(id) === name)
    ?? referencePreviewStates[0];
}

export const brokenReferencePicture = "data:image/png;base64,AA==";
