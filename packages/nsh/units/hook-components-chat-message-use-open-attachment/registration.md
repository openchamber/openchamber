# Attachment navigation

`src/ported/components/chat/message/useOpenAttachment.ts` replaces the browser attachment opener. The popup still receives the original `ToolPopupContent`, with a native `ViewRef` as its anchor. The caller supplies the effective directory for its chat column and the existing tracker/link dispatcher. The latter must retain tracker, guest-link and app-link routing and app-link confirmation. On mobile the caller also supplies the Files drawer action.

Local files go to the runtime editor when present, as in VS Code. In browser, desktop and hosted or native mobile without an editor bridge, they open in the existing Files context with the original effective-directory fallback. No runtime transport or URL handling changes.

Use this port from `FileAttachment`, `UserTextPart`, `useComposerReferenceActions`, and the user and assistant transcript environments. The original module has no direct tests.
