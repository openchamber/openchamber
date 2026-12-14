export type ProviderLogoImageControlState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    preview: boolean;
    exists?: boolean;
    busy?: boolean;
  };
};

export const providerLogoFixtureImage =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwqr+AFTEMLQkA0pFmQeiQS3sAAAAASUVORK5CYII=";

const WIDTH = 400;

export const providerLogoImageControlStates: readonly ProviderLogoImageControlState[] = [
  { id: "provider-logo-image-control-base", width: WIDTH, direction: "ltr", props: { preview: false } },
  { id: "provider-logo-image-control-preview", width: WIDTH, direction: "ltr", props: { preview: true } },
  { id: "provider-logo-image-control-exists", width: WIDTH, direction: "ltr", props: { preview: false, exists: true } },
  { id: "provider-logo-image-control-preview-only", width: WIDTH, direction: "ltr", props: { preview: true, exists: false } },
  { id: "provider-logo-image-control-busy-empty", width: WIDTH, direction: "ltr", props: { preview: false, busy: true } },
  { id: "provider-logo-image-control-busy-preview", width: WIDTH, direction: "ltr", props: { preview: true, busy: true } },
  { id: "provider-logo-image-control-busy-exists", width: WIDTH, direction: "ltr", props: { preview: false, exists: true, busy: true } },
  { id: "provider-logo-image-control-busy-preview-only", width: WIDTH, direction: "ltr", props: { preview: true, exists: false, busy: true } },
  { id: "provider-logo-image-control-narrow", width: 264, direction: "ltr", props: { preview: true } },
  { id: "provider-logo-image-control-rtl", width: WIDTH, direction: "rtl", props: { preview: true } },
];
