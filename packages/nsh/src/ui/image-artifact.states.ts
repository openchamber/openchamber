export const IMAGE_ARTIFACT_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAACgCAIAAAC9uXYyAAACOElEQVR42u3cMQ0AIRBFwdVF0IQQlCEDKWjYhgR2kqun+PtaLtpYqW/Pnvr4/Jt+GJQvaIPyBc3nC5rPFzRf0AblC9qgfEHz+YLm8wXNF7RB+YI2KF/QfL6g+XxB80sFbSD+T76g+YI2KF/QfL6g+XxB8wVtUL6gDcoXNJ8vaD5f0HxBG5QvaIPyBc3nC5rPFzS/VtAG4nuxYlC+oPl8QfP5guYL2qB8QRuUL2g+X9B8vqD5gjYoX9AG5Quazxc0ny9ovqANyvd/aAfge7HC5wuazxc0X9AG5QvawfiC5vMFzecLmi9og/IF7WB8QfP5gubzBc0XtEH5gnYwvv9D8/lerPD5guYL2qB8QfP5gubzBc0XtEH5gjYoX9B8vqD5fEHzBW1QvqANyhc0ny9oPt//oflerBiUL2iD8gXN5wuazxc0X9AG5QvaoHxB8/mC5vMFzRe0QfmCdjC+oPl8QfP5gub7P7QD8L1YcTC+oPl8QfP5guYL2qB8QfP5gubzBc3nC5ovaIPyBc3nC5rPFzRf0AblC9qgfP+H5vO9WOHzBc0XtEH5gjYoX9B8vqD5fEHzBW1QvqANyhc0ny9oPl/QfEEblC9oB+MLms/3f2g+34sVvqANyhe0g/EFzecLms8XNF/QBuUL2sH4gubzBc3nC5ovaIPyBc3nC5rPFzTf/6ENxPdixaB8QfP5gubzBc0XtEH5gjYoX9B8vqD5fEHzBW1QvqANyhc0ny9oPl/QfEEblP+kfwA4d3+KuUFRTgAAAABJRU5ErkJggg==";

export const IMAGE_ARTIFACT_BROKEN = "data:image/png;base64,AAAA";

export type ImageArtifactStateProps = {
  src: string;
  name: string;
  sizeBytes: number | null;
  lead?: string;
  neighbors?: { previous: string; next: string };
  fullscreen?: { active: boolean };
};

export type ImageArtifactState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: ImageArtifactStateProps;
};

const LONG_NAME = "Screenshot of the settings page with the extensions list expanded.png";

export const imageArtifactStates: readonly ImageArtifactState[] = [
  { id: "image-artifact-base", width: 360, height: 280, direction: "ltr", props: { src: IMAGE_ARTIFACT_PNG, name: "chart.png", sizeBytes: 625 } },
  { id: "image-artifact-lead", width: 360, height: 280, direction: "ltr", props: { src: IMAGE_ARTIFACT_PNG, name: "chart.png", sizeBytes: 48_213, lead: LONG_NAME } },
  { id: "image-artifact-small", width: 360, height: 160, direction: "ltr", props: { src: IMAGE_ARTIFACT_PNG, name: "chart.png", sizeBytes: null } },
  { id: "image-artifact-loading", width: 360, height: 200, direction: "ltr", props: { src: "", name: "chart.png", sizeBytes: 625 } },
  { id: "image-artifact-failed", width: 360, height: 320, direction: "ltr", props: { src: IMAGE_ARTIFACT_BROKEN, name: "broken.png", sizeBytes: 4 } },
  { id: "image-artifact-failed-neighbors", width: 360, height: 360, direction: "ltr", props: { src: IMAGE_ARTIFACT_BROKEN, name: "broken.png", sizeBytes: 4, neighbors: { previous: "a.png", next: "c.png" } } },
  { id: "image-artifact-neighbors", width: 360, height: 280, direction: "ltr", props: { src: IMAGE_ARTIFACT_PNG, name: "b.png", sizeBytes: 625, neighbors: { previous: "a.png", next: LONG_NAME } } },
  { id: "image-artifact-fullscreen", width: 360, height: 280, direction: "ltr", props: { src: IMAGE_ARTIFACT_PNG, name: "chart.png", sizeBytes: 625, fullscreen: { active: false } } },
  { id: "image-artifact-fullscreen-active", width: 360, height: 280, direction: "ltr", props: { src: IMAGE_ARTIFACT_PNG, name: "chart.png", sizeBytes: 625, fullscreen: { active: true } } },
  { id: "image-artifact-narrow", width: 220, height: 280, direction: "ltr", props: { src: IMAGE_ARTIFACT_PNG, name: "chart.png", sizeBytes: 2_400_000, lead: LONG_NAME, fullscreen: { active: false } } },
  { id: "image-artifact-rtl", width: 360, height: 280, direction: "rtl", props: { src: IMAGE_ARTIFACT_PNG, name: "b.png", sizeBytes: 625, neighbors: { previous: "a.png", next: "c.png" } } },
];
