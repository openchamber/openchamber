export const READY_IMAGE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwqr+AFTEMLQkA0pFmQeiQS3sAAAAASUVORK5CYII=";
export const BROKEN_IMAGE = "http://127.0.0.1:9/broken.png";
export const HANGING_IMAGE = "http://10.255.255.1/image.png";

export type StatusImageState = {
  id: string;
  src: string;
  variant: "thumbnail" | "large";
  class: string;
};

export const statusImageStates: StatusImageState[] = [
  { id: "image-thumb-ready", src: READY_IMAGE, variant: "thumbnail", class: "size-16 overflow-hidden rounded-lg" },
  { id: "image-thumb-failed", src: BROKEN_IMAGE, variant: "thumbnail", class: "size-16 overflow-hidden rounded-lg" },
  { id: "image-large-failed", src: BROKEN_IMAGE, variant: "large", class: "h-48 w-64 overflow-hidden rounded-lg" },
];
