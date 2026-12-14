export type ArtifactMetaBarState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    items: readonly string[];
    lead?: string;
    status?: string;
    hint?: string;
  };
};

export const artifactMetaBarStates: readonly ArtifactMetaBarState[] = [
  { id: "artifact-meta-bar-base", width: 320, direction: "ltr", props: {"items":["src/lib/example.ts","42 lines","UTF-8"],"lead":"Example text for the preview","status":"Example text for the preview","hint":"Example text for the preview"} },
  { id: "artifact-meta-bar-items-empty", width: 320, direction: "ltr", props: {"items":[],"lead":"Example text for the preview","status":"Example text for the preview","hint":"Example text for the preview"} },
  { id: "artifact-meta-bar-items-one", width: 320, direction: "ltr", props: {"items":["src/lib/example.ts"],"lead":"Example text for the preview","status":"Example text for the preview","hint":"Example text for the preview"} },
  { id: "artifact-meta-bar-lead-long", width: 320, direction: "ltr", props: {"items":["src/lib/example.ts","42 lines","UTF-8"],"lead":"Example text for the preview that runs long enough to wrap or truncate in a narrow frame","status":"Example text for the preview","hint":"Example text for the preview"} },
  { id: "artifact-meta-bar-status-long", width: 320, direction: "ltr", props: {"items":["src/lib/example.ts","42 lines","UTF-8"],"lead":"Example text for the preview","status":"Example text for the preview that runs long enough to wrap or truncate in a narrow frame","hint":"Example text for the preview"} },
  { id: "artifact-meta-bar-hint-long", width: 320, direction: "ltr", props: {"items":["src/lib/example.ts","42 lines","UTF-8"],"lead":"Example text for the preview","status":"Example text for the preview","hint":"Example text for the preview that runs long enough to wrap or truncate in a narrow frame"} },
  { id: "artifact-meta-bar-narrow", width: 160, direction: "ltr", props: {"items":["src/lib/example.ts","42 lines","UTF-8"],"lead":"Example text for the preview","status":"Example text for the preview","hint":"Example text for the preview"} },
  { id: "artifact-meta-bar-rtl", width: 320, direction: "rtl", props: {"items":["src/lib/example.ts","42 lines","UTF-8"],"lead":"Example text for the preview","status":"Example text for the preview","hint":"Example text for the preview"} },
];
