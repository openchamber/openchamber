import { cleanup, signal, untracked } from "nsh";
import type { Accessor, WebViewRef } from "nsh";
import { z } from "zod";

import { focusChatInput } from "@/components/chat/composer/editor/dom";
import { useOptionalThemeSystem } from "@/contexts/useThemeSystem";
import { readComposerAddress } from "@/hooks/useComposerAddress";
import type { BrowserAnnotationOverlayTheme } from "@/lib/browser/annotationOverlay";
import { formatBrowserAnnotationPrompt } from "@/lib/browser/annotationPrompt";
import { saveAnnotationScreenshot } from "@/lib/browser/annotationScreenshotStore";
import { cancelAnnotationSession, runAnnotationSession } from "@/lib/browser/annotationSession";
import type { AnnotationHost } from "@/lib/browser/annotationSession";
import type { BrowserAnnotationPayload } from "@/lib/browser/contract";
import { createInlineCommentDraftId, useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import type { AttachedFile } from "@/stores/types/sessionTypes";
import { useInputStore } from "@/sync/input-store";
import type { Theme } from "@/types/theme";

import { capturePageImage, evaluateInPage } from "../../desktop/browser";
import { t } from "../../lib/i18n";
import { snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { resolveThemeTokens } from "../../state/theme-tokens";
import { toast } from "../../ui/toast";

const WORLD = "openchamber-annotation";
const MAX_OUTPUT_WIDTH = 1600;
const drawnSchema = z.object({ base64: z.base64().min(1) });

const translucent = (hex: string, share: number): string => {
  const match = /^#([\da-f]{6})([\da-f]{2})?$/i.exec(hex);
  if (!match) return hex;
  const alpha = (match[2] ? Number.parseInt(match[2], 16) : 255) * share;
  return `#${match[1]}${Math.round(alpha).toString(16).padStart(2, "0")}`;
};

export function annotationThemeOf(theme: Theme): BrowserAnnotationOverlayTheme {
  const tokens = resolveThemeTokens(theme);
  const dark = theme.metadata.variant === "dark";
  const read = (name: string, fallback: string) => tokens[name] ?? fallback;
  const primary = read("primary", theme.colors.primary.base);
  const elevated = read("surface-elevated", theme.colors.surface.elevated);
  const foreground = theme.colors.surface.foreground;
  return {
    colorScheme: dark ? "dark" : "light",
    primary,
    primarySoft: translucent(primary, 0.16),
    primaryFaint: translucent(primary, 0.1),
    primaryContrast: read("primary-foreground", theme.colors.surface.background),
    surface: read("surface-background", theme.colors.surface.background),
    surfaceElevated: elevated,
    glassSurface: translucent(elevated, dark ? 0.64 : 0.62),
    glassFilter: "blur(26px) saturate(1.16)",
    border: read("border", theme.colors.interactive.border),
    text: read("foreground", foreground),
    mutedText: read("muted-foreground", foreground),
    danger: read("status-error", theme.colors.status.error),
  };
}

type Marks = {
  image: { mime: string; base64: string };
  viewport: BrowserAnnotationPayload["viewport"];
  rects: BrowserAnnotationPayload["regions"][number]["rect"][];
  strokes: BrowserAnnotationPayload["strokes"][number]["points"][];
  line: string;
  fill: string;
};

export function markedScreenshotScript(marks: Marks): string {
  return `(async () => {
  const m = ${JSON.stringify(marks)};
  const bytes = Uint8Array.from(atob(m.image.base64), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: m.image.mime }));
  const sx = image.width / Math.max(1, m.viewport.width), sy = image.height / Math.max(1, m.viewport.height);
  const out = Math.min(1, ${MAX_OUTPUT_WIDTH} / image.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(image.width * out));
  canvas.height = Math.max(1, Math.floor(image.height * out));
  const c = canvas.getContext("2d");
  c.scale(out, out);
  c.drawImage(image, 0, 0);
  const width = Math.max(2, 2.5 * sx / Math.max(out, 0.2));
  c.strokeStyle = m.line; c.fillStyle = m.fill; c.lineWidth = width;
  for (const r of m.rects) {
    c.fillRect(r.x * sx, r.y * sy, r.width * sx, r.height * sy);
    c.strokeRect(r.x * sx, r.y * sy, r.width * sx, r.height * sy);
  }
  c.lineCap = "round"; c.lineJoin = "round"; c.lineWidth = width * 1.4;
  for (const points of m.strokes) {
    if (points.length < 2) continue;
    c.beginPath();
    points.forEach((p, i) => { if (i === 0) c.moveTo(p.x * sx, p.y * sy); else c.lineTo(p.x * sx, p.y * sy); });
    c.stroke();
  }
  return { base64: canvas.toDataURL("image/jpeg", 0.85).split(",")[1] };
})()`;
}

async function markedScreenshot(ref: WebViewRef, payload: BrowserAnnotationPayload, theme: BrowserAnnotationOverlayTheme): Promise<File | null> {
  try {
    const { mime, base64 } = await capturePageImage(ref);
    const drawn = drawnSchema.parse(await evaluateInPage(ref, WORLD, markedScreenshotScript({
      image: { mime, base64 },
      viewport: payload.viewport,
      rects: [...payload.elements.map((entry) => entry.element.bounds), ...payload.regions.map((region) => region.rect)],
      strokes: payload.strokes.map((stroke) => stroke.points),
      line: theme.primary,
      fill: theme.primarySoft,
    })));
    const bytes = Uint8Array.from(atob(drawn.base64), (char) => char.charCodeAt(0));
    return new File([bytes], `browser-annotation-${Date.now()}.jpg`, { type: "image/jpeg" });
  } catch {
    return null;
  }
}

export async function attachPageAnnotation(
  { payload, screenshot }: { payload: BrowserAnnotationPayload; screenshot: File | null },
  directory: string,
  wanted: () => boolean,
): Promise<boolean> {
  const { inline: target, attachments } = readComposerAddress(directory);
  if (!target) {
    toast.error(t("contextPanel.browser.annotate.noSession"));
    return false;
  }
  let attached: AttachedFile | undefined;
  if (screenshot) {
    try {
      await snapshot(useInputStore).addAttachedFile(screenshot, attachments, ([landed]) => { attached = landed; });
    } catch {
      attached = undefined;
    }
  }
  const id = createInlineCommentDraftId();
  if (attached) await saveAnnotationScreenshot(id, attached);
  if (!wanted()) return false;
  snapshot(useInlineCommentDraftStore).addDraft(target, {
    id,
    source: "preview-annotation",
    fileLabel: payload.pageUrl || payload.pageTitle || "browser",
    startLine: 1,
    endLine: 1,
    code: formatBrowserAnnotationPrompt({
      payload: { ...payload, comment: "" },
      screenshotAttached: attached !== undefined,
      intro: t("contextPanel.browser.annotate.intro"),
    }),
    language: "markdown",
    text: payload.comment.trim(),
    screenshot: attached?.filename,
  }, { written: true });
  toast.success(t("contextPanel.browser.annotate.attached"));
  requestAnimationFrame(focusChatInput);
  return true;
}

export type PageAnnotation = { active: Accessor<boolean>; toggle: () => void };

export function createPageAnnotation(options: { page: () => WebViewRef | null; url: () => string; directory: Accessor<string> }): PageAnnotation {
  const theme = useHook(() => useOptionalThemeSystem()?.currentTheme);
  const active = signal(false);
  let run: { cancelled: boolean; host: AnnotationHost } | null = null;

  const cancel = () => {
    if (!run) return;
    const { host } = run;
    run.cancelled = true;
    run = null;
    active.set(false);
    void cancelAnnotationSession(host);
  };
  cleanup(cancel);

  const toggle = () => {
    if (run) {
      cancel();
      return;
    }
    const ref = options.page();
    const shownTheme = untracked(theme);
    if (!ref || !options.url() || !shownTheme) {
      toast.error(t("contextPanel.browser.annotate.noPage"));
      return;
    }
    const overlayTheme = annotationThemeOf(shownTheme);
    const host: AnnotationHost = {
      executeJavaScript: (code) => evaluateInPage(ref, WORLD, code),
      capturePage: async () => null,
    };
    const current = { cancelled: false, host };
    run = current;
    active.set(true);
    const directory = untracked(options.directory);
    void (async () => {
      try {
        const result = await runAnnotationSession({
          host,
          theme: overlayTheme,
          labels: {
            select: t("contextPanel.browser.annotate.tool.element"),
            marquee: t("contextPanel.browser.annotate.tool.region"),
            draw: t("contextPanel.browser.annotate.tool.draw"),
            commentPlaceholder: t("contextPanel.browser.annotate.commentPlaceholder"),
            submit: t("contextPanel.browser.annotate.submit"),
            cancel: t("inlineComment.actions.cancel"),
          },
        });
        const screenshot = result && !current.cancelled ? await markedScreenshot(ref, result.payload, overlayTheme) : null;
        if (run === current) {
          run = null;
          active.set(false);
        }
        if (result && !current.cancelled) await attachPageAnnotation({ payload: result.payload, screenshot }, directory, () => !current.cancelled);
      } catch {
        if (run === current) {
          run = null;
          active.set(false);
        }
        if (!current.cancelled) toast.error(t("contextPanel.browser.annotate.failed"));
      }
    })();
  };

  return { active, toggle };
}
