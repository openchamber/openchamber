export type MediaArtifactState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  stage: "pending" | "ready" | "same-url" | "rejected-after-metadata";
  download?: "enabled" | "disabled";
  props: {
    kind: "audio" | "video";
    name: string;
    sizeBytes: number | null;
  };
};

export const MEDIA_FRAME_HEIGHT = 232;
export const MEDIA_FIXTURE_LOCALE = "es";

export const mediaArtifactStates: readonly MediaArtifactState[] = [
  {
    id: "media-artifact-audio-pending", width: 380, direction: "ltr", stage: "pending",
    props: { kind: "audio", name: "Field recording.wav", sizeBytes: 0 },
  },
  {
    id: "media-artifact-audio-ready", width: 380, direction: "ltr", stage: "ready",
    props: { kind: "audio", name: "Interview.wav", sizeBytes: null },
  },
  {
    id: "media-artifact-narrow", width: 220, direction: "ltr", stage: "pending",
    props: { kind: "audio", name: "Long field recording from the afternoon session.wav", sizeBytes: null },
  },
  {
    id: "media-artifact-video-pending", width: 380, direction: "ltr", stage: "pending",
    props: { kind: "video", name: "Pending video.webm", sizeBytes: null },
  },
  {
    id: "media-artifact-video-ready", width: 380, direction: "ltr", stage: "ready",
    props: { kind: "video", name: "Video sample.webm", sizeBytes: 4096 },
  },
  {
    id: "media-artifact-error", width: 380, direction: "ltr", stage: "same-url",
    props: { kind: "audio", name: "Damaged recording.wav", sizeBytes: null },
  },
  {
    id: "media-artifact-disabled", width: 380, direction: "ltr", stage: "rejected-after-metadata", download: "disabled",
    props: { kind: "video", name: "Unavailable video.webm", sizeBytes: 512 },
  },
  {
    id: "media-artifact-rtl", width: 380, direction: "rtl", stage: "same-url", download: "enabled",
    props: { kind: "audio", name: "تسجيل المقابلة.wav", sizeBytes: 2048 },
  },
];
