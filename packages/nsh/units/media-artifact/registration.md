## packages/nsh/harness/Harness.tsx

```tsx
import { MediaArtifactFixture } from "./fixtures/media-artifact";
  ["media-artifact", MediaArtifactFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MediaArtifactFixture } from "./media-artifact";
  ["media-artifact", MediaArtifactFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/previews/MediaArtifact.tsx": {
      "module": "src/ui/media-artifact.tsx",
      "exports": {
        "MediaArtifact": "MediaArtifact"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Media artifact | `views/files/previews/MediaArtifact.tsx` | `src/ui/media-artifact.tsx`: metadata, native player, renewal and download fallback | NSH supplies the media controls and supported formats. Its Video API can restore the last reported position but does not expose changes to play state or speed made in those controls. |
```

## Lifted props

No values are lifted from unadmitted packages/ui modules. `player` is an optional
native media adapter. An adapter that reports time, speed and play state on
failure receives those values once when metadata arrives for the renewed
source. The default uses NSH `Video` for both media kinds and can report time
only. The fixture supplies a deterministic adapter for metadata and errors
because headless tests do not decode media.

## Needs from other units

`file-type-icon` provides `FileTypeIcon` with `filePath` and `className`, as in
React. `content-state` and `artifact-meta-bar` are already present.

## Native media integration

When Files mounts this unit with a remote source, the host must grant access to
that source. The current app's network capability does not include
`/api/fs/raw`. Browser object URLs require a host-provided native source. The
preview does not fetch files or grant capabilities on its own.

Chromium and NSH draw their own media controls. Their internal roles, keyboard
bindings, focus, hover, pressed visuals and codec support belong to the media
engine, so the shared test IDs name the player and the supplied download action.
