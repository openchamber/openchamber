import React from 'react';
import { createPortal } from 'react-dom';
import type { CustomRendererProps } from 'streamdown';
import { ToolbarTooltipButton } from '@/components/ui/action-toolbar';
import { useI18n } from '@/lib/i18n';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useUIStore } from '@/stores/useUIStore';
import { useMarkdownPresentation } from './MarkdownPresentationContext';
import { createMermaidViewerController, MERMAID_BLOCK_SELECTOR } from './mermaidViewer';
import { loadedMermaidRenderer, loadMermaidRenderer, type MermaidRenderer } from './mermaidRenderers';

type MermaidResult = { svg?: string; ascii?: string; width?: number; height?: number };
const renderCache = new Map<string, MermaidResult>();
const screenColors = {
  bg: 'var(--surface-elevated)',
  fg: 'var(--surface-foreground)',
  line: 'var(--surface-muted-foreground)',
  accent: 'var(--primary-base)',
  muted: 'var(--surface-muted-foreground)',
  surface: 'var(--surface-muted)',
  'surface-alt': 'var(--surface-elevated)',
  border: 'var(--interactive-border)',
};

function renderDiagram(renderer: MermaidRenderer, source: string, layoutWidth: number): MermaidResult {
  const key = `${'render' in renderer ? 'svg' : 'ascii'}:${layoutWidth}:${source}`;
  const cached = renderCache.get(key);
  if (cached) {
    renderCache.delete(key);
    renderCache.set(key, cached);
    return cached;
  }

  let result: MermaidResult;
  try {
    if ('renderMermaidASCII' in renderer) {
      result = { ascii: renderer.renderMermaidASCII(source) };
    } else {
      const { svg, width, height } = renderer.render(source, {
        links: false, images: false, fontFamily: 'system-ui, sans-serif',
        maxWidth: layoutWidth || undefined, autoDirection: Boolean(layoutWidth),
        config: layoutWidth && layoutWidth < 640 ? { flowchart: { nodeSpacing: 12, rankSpacing: 32 } } : undefined,
      });
      const clean = renderer.purifier.sanitize(svg, {
        FORCE_BODY: true,
        RETURN_DOM_FRAGMENT: true,
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ['a', 'image', 'foreignObject', 'style'],
        FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset'],
      });
      const root = clean?.querySelector('svg');
      if (!root) return {};
      for (const [key, color] of Object.entries(screenColors)) {
        root.style.setProperty(`--pele-${key}`, layoutWidth && key === 'muted' ? screenColors.fg : color);
      }
      for (const marker of root.querySelectorAll('.pele-marker[fill="var(--_l)"]')) {
        marker.setAttribute('fill', 'var(--pele-accent)');
      }
      result = { svg: root.outerHTML, width, height };
    }
  } catch {
    result = {};
  }
  renderCache.set(key, result);
  if (renderCache.size > 100) {
    const oldest = renderCache.keys().next().value;
    if (oldest !== undefined) renderCache.delete(oldest);
  }
  return result;
}

const MermaidSvg = React.memo(function MermaidSvg({ svg, viewer }: { svg: string; viewer: boolean }) {
  return (
    <div
      data-streamdown="mermaid"
      data-oc-mermaid-viewer={viewer ? '' : undefined}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
});

export function MarkdownMermaid({ code, isIncomplete }: CustomRendererProps) {
  const { theme, purpose, mermaidControls: controls, onShowPopup } = useMarkdownPresentation();
  const mode = useUIStore((state) => state.mermaidRenderingMode);
  const { t } = useI18n();
  const host = React.useRef<HTMLDivElement>(null);
  const controller = React.useRef<ReturnType<typeof createMermaidViewerController>>(null);
  const [copied, setCopied] = React.useState(false);
  const copyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const source = code.trimEnd();
  const [loaded, setLoaded] = React.useState<{ mode: string; source: string; renderer: MermaidRenderer }>();
  const renderer = isIncomplete ? undefined : loaded?.mode === mode && loaded.source === source
    ? loaded.renderer
    : loadedMermaidRenderer(mode, source);
  const [failed, setFailed] = React.useState<string>();
  const [width, setWidth] = React.useState(640);
  const layoutWidth = controls.compactLayout && mode === 'svg' ? width : 0;
  const measure = React.useCallback((element: HTMLDivElement | null) => {
    if (!controls.compactLayout || !element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width) setWidth(Math.max(160, Math.floor(entry.contentRect.width / 64) * 64));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [controls.compactLayout]);
  React.useEffect(() => {
    if (renderer || isIncomplete || purpose) return;
    let cancelled = false;
    loadMermaidRenderer(mode, source).then(() => {
      if (cancelled) return;
      const ready = loadedMermaidRenderer(mode, source);
      if (ready) setLoaded({ mode, source, renderer: ready });
      else setFailed(mode + source);
    }, () => { if (!cancelled) setFailed(mode + source); });
    return () => { cancelled = true; };
  }, [renderer, isIncomplete, mode, source, purpose]);
  const result = React.useMemo(
    () => renderer ? renderDiagram(renderer, source, layoutWidth) : null,
    [renderer, source, layoutWidth],
  );
  const svg = result?.svg;
  const drawing = mode === 'svg' && !isIncomplete && !renderer && failed !== mode + source;
  const text = result?.ascii || source;

  React.useEffect(() => {
    if (!host.current || !svg || purpose) return;
    const active = createMermaidViewerController(host.current);
    controller.current = active;
    return () => {
      active?.cleanup();
      controller.current = null;
    };
  }, [svg, purpose]);

  React.useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  const exportSvg = () => {
    const colors = {
      'var(--surface-elevated)': theme.colors.surface.elevated,
      'var(--surface-foreground)': theme.colors.surface.foreground,
      'var(--surface-muted-foreground)': theme.colors.surface.mutedForeground,
      'var(--primary-base)': theme.colors.primary.base,
      'var(--surface-muted)': theme.colors.surface.muted,
      'var(--interactive-border)': theme.colors.interactive.border,
    };
    let exported = svg ?? '';
    for (const [variable, color] of Object.entries(colors)) exported = exported.replaceAll(variable, color);
    return exported;
  };

  const preview = (event: React.MouseEvent) => {
    if (purpose || !onShowPopup || !source || !(event.target instanceof Element)) return;
    if (event.target.closest('button, a, [role="button"]')) return;
    const block = host.current;
    if (!block) return;
    if (block.hasAttribute('data-mermaid-suppress-click')) {
      block.removeAttribute('data-mermaid-suppress-click');
      return;
    }
    const blocks = Array.from(block.closest('[data-markdown-content]')?.querySelectorAll(MERMAID_BLOCK_SELECTOR) ?? []);
    const filename = `${t('layout.mainTab.diagram')} ${blocks.indexOf(block) + 1}`;
    onShowPopup({
      open: true,
      title: filename,
      content: '',
      metadata: { tool: 'mermaid-preview', filename },
      mermaid: { source, url: `data:text/plain;charset=utf-8,${encodeURIComponent(source)}`, filename },
    });
  };

  const copy = async () => {
    const copiedResult = await copyTextToClipboard(svg ? source : text);
    if (!copiedResult.ok) return;
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 2000);
  };

  const download = () => {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([exportSvg()], { type: 'image/svg+xml;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'diagram.svg';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const panZoom = controls.showPanZoomControls && Boolean(svg);
  const canDownload = controls.download && Boolean(svg);
  const showToolbar = !purpose && (panZoom || controls.copy || canDownload);

  const buttons = (
    <>
      {panZoom && (
        <>
          <ToolbarTooltipButton label={t('markdownRenderer.mermaid.actions.zoomInTitle')} icon="zoom-in" onClick={() => controller.current?.zoomIn()} />
          <ToolbarTooltipButton label={t('markdownRenderer.mermaid.actions.zoomOutTitle')} icon="zoom-out" onClick={() => controller.current?.zoomOut()} />
          <ToolbarTooltipButton label={t('markdownRenderer.mermaid.actions.resetViewTitle')} icon="focus-3" onClick={() => controller.current?.fit()} />
        </>
      )}
      {controls.copy && (
        <ToolbarTooltipButton
          label={t(copied ? 'markdownRenderer.code.actions.copiedTitle' : 'markdownRenderer.mermaid.actions.copyTitle')}
          icon="file-copy"
          done={copied}
          onClick={() => { void copy(); }}
        />
      )}
      {canDownload && (
        <ToolbarTooltipButton label={t('markdownRenderer.mermaid.actions.downloadSvgTitle')} icon="download" onClick={download} />
      )}
    </>
  );

  return (
    <div data-streamdown="mermaid-frame" className="group/mermaid">
      {showToolbar && controls.toolbarSlot ? createPortal(buttons, controls.toolbarSlot) : null}
      {showToolbar && !controls.toolbarSlot && (
        <div
          data-streamdown="mermaid-toolbar"
          data-export-ignore
          className="flex h-6 items-center justify-end gap-0.5 opacity-0 transition-opacity duration-150 has-[:focus-visible]:opacity-100 group-hover/mermaid:opacity-100 pointer-coarse:opacity-100"
        >
          {buttons}
        </div>
      )}
      <div
        ref={host}
        dir="ltr"
        data-streamdown="mermaid-block"
        data-oc-mermaid-source={source}
        data-mermaid-render={svg ? 'svg' : 'ascii'}
        onClick={preview}
      >
        <div ref={measure} data-streamdown="mermaid-scroll">
          {svg ? (
            <div data-streamdown="mermaid-viewport" style={layoutWidth && result?.height && result.width ? {
              aspectRatio: `${result.width} / ${result.height}`, height: 'auto', minHeight: 0, maxHeight: result.height * 1.25,
            } : undefined}>
              <MermaidSvg svg={purpose ? exportSvg() : svg} viewer={!purpose} />
            </div>
          ) : drawing ? (
            <div data-streamdown="mermaid-viewport">
              <pre data-streamdown="mermaid-ascii">{text}</pre>
            </div>
          ) : (
            <pre data-streamdown="mermaid-ascii">{text}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
