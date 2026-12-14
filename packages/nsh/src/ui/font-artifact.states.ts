export type FontArtifactState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  source: "valid" | "invalid" | "pending";
  props: {
    name: string;
    sizeBytes: number | null;
  };
};

export const fontArtifactFixtureLocale = "de";
export const fontArtifactInvalidSrc = "data:font/ttf;base64,AA==";
export const fontArtifactPendingSrc = "data:font/ttf;base64,AAA=";

export const fontArtifactStates: readonly FontArtifactState[] = [
  {
    id: "font-artifact-ready", width: 1200, height: 500, direction: "ltr", source: "valid",
    props: { name: "LiberationSans-Regular.ttf", sizeBytes: 139512 },
  },
  {
    id: "font-artifact-narrow", width: 240, height: 222, direction: "ltr", source: "valid",
    props: { name: "Specimen.ttf", sizeBytes: 0 },
  },
  {
    id: "font-artifact-failed", width: 326, height: 222, direction: "ltr", source: "invalid",
    props: { name: "Schriftprobe mit einem sehr langen Dateinamen für die schmale Vorschau.ttf", sizeBytes: 1 },
  },
  {
    id: "font-artifact-loading", width: 216, height: 222, direction: "ltr", source: "pending",
    props: { name: "Pending.ttf", sizeBytes: null },
  },
  {
    id: "font-artifact-rtl", width: 240, height: 222, direction: "rtl", source: "valid",
    props: { name: "خط المعاينة.ttf", sizeBytes: null },
  },
  {
    id: "font-artifact-empty-meta", width: 130, height: 222, direction: "ltr", source: "pending",
    props: { name: "", sizeBytes: null },
  },
];
