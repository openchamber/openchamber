import { Component, lazy, Suspense, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { MarkdownContent, MarkdownRenderer, SimpleMarkdownRenderer } from "@/components/chat/MarkdownRenderer";
import { loadMarkdownRendererModule } from "@/components/chat/markdownRendererLoader";
import { Button } from "@/components/ui/button";
import { I18nProvider } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n";

import { markdownRendererPendingStates, markdownRendererStates } from "../../../src/ui/markdown-renderer.states";

const mobileTypography = {
  "--text-markdown": "1rem",
  "--text-meta": "0.875rem",
};

class LifecycleBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Lifecycle({ fail }: { fail: boolean }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const [content, setContent] = useState("First preview.");
  const [{ Content, finishLoad }] = useState(() => {
    let resolveLoad = () => {};
    const ready = new Promise<void>((resolve) => { resolveLoad = resolve; });
    const Content = lazy(async () => {
      await ready;
      if (fail) throw new Error("Renderer load failed");
      await loadMarkdownRendererModule();
      return { default: MarkdownContent };
    });
    return { Content, finishLoad: resolveLoad };
  });
  return (
    <div className="w-80" data-testid="fixture">
      <div className="flex gap-1">
        <Button data-testid="markdown-show" onClick={() => setShown(true)}>Show</Button>
        <Button data-testid="markdown-resolve" disabled={!shown} onClick={finishLoad}>Finish loading</Button>
        <Button data-testid="markdown-edit" disabled={!shown} onClick={() => setContent("Second preview.")}>Edit</Button>
      </div>
      <LifecycleBoundary fallback={<span data-testid="markdown-renderer-load-error">{t("errorBoundary.title")}</span>}>
        {shown ? (
          <Suspense fallback={<MarkdownContent content="" enableFileReferences={false} />}>
            <Content content={content} enableFileReferences={false} />
          </Suspense>
        ) : null}
      </LifecycleBoundary>
    </div>
  );
}

function Matrix() {
  const [pendingMarkup, setPendingMarkup] = useState<readonly string[]>();

  useEffect(() => {
    let active = true;
    void import("react-dom/server").then(async ({ renderToStaticMarkup }) => {
      if (!active) return;
      const previousSurface = window.__OPENCHAMBER_SURFACE__;
      let markup: string[];
      try {
        markup = markdownRendererPendingStates.map((state) => {
          window.__OPENCHAMBER_SURFACE__ = state.mobile ? "mobile" : "desktop";
          if (state.kind === "renderer") return renderToStaticMarkup(<MarkdownRenderer {...state.props} />);
          if (state.kind === "content") return renderToStaticMarkup(<MarkdownContent {...state.props} />);
          return renderToStaticMarkup(<SimpleMarkdownRenderer {...state.props} fallbackContent={state.fallback} />);
        });
      } finally {
        window.__OPENCHAMBER_SURFACE__ = previousSurface;
      }
      await loadMarkdownRendererModule();
      if (active) setPendingMarkup(markup);
    });
    return () => { active = false; };
  }, []);

  if (!pendingMarkup) return null;

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
        {markdownRendererPendingStates.map((state, index) => (
          <div
            key={state.id}
            dir={state.direction}
            data-testid={state.id}
            style={{ width: state.width, ...(state.mobile ? mobileTypography : undefined) }}
            dangerouslySetInnerHTML={{ __html: pendingMarkup[index] }}
          />
        ))}
        {markdownRendererStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={state.id} style={{ width: state.width }}>
            {state.kind === "renderer" ? (
              <MarkdownRenderer {...state.props} enableFileReferences={false} />
            ) : state.kind === "content" ? (
              <MarkdownContent {...state.props} enableFileReferences={false} />
            ) : (
              <SimpleMarkdownRenderer {...state.props} enableFileReferences={false} />
            )}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

export function MarkdownRendererFixture() {
  const state = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  if (state === "cold-load" || state === "cold-error") {
    return <I18nProvider><Lifecycle fail={state === "cold-error"} /></I18nProvider>;
  }
  return <Matrix />;
}
