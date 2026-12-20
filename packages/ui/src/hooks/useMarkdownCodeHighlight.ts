import React from 'react';
import type { HighlightResult } from 'streamdown';
import type { MarkdownCodePlugin } from '@/components/chat/markdown/streamdownCode';
import type { MarkdownPresentation } from '@/components/chat/markdown/MarkdownPresentationContext';
import { shownCode } from '@/components/chat/markdown/markdownCodeSource';

export function useMarkdownCodeHighlight(source: string, language: string, incomplete: boolean, plugin: MarkdownCodePlugin) {
  const input = React.useMemo(() => ({
    ...shownCode(source, language),
    isIncomplete: incomplete,
    themes: plugin.getThemes(),
  }), [source, language, incomplete, plugin]);
  const initial = React.useMemo(() => plugin.cached(input), [plugin, input]);
  type Display = { input: typeof input; result: HighlightResult };
  const [resolved, setResolved] = React.useState<(Display & { lineage: symbol }) | null>(null);
  const committed = React.useRef<{
    input: typeof input; plugin: MarkdownCodePlugin; lineage: symbol; display: Display; exact: boolean;
  } | null>(null);
  const lineage = React.useMemo(() => {
    const previous = committed.current;
    return previous?.plugin === plugin && previous.input.language === input.language
      && input.code.startsWith(previous.input.code) ? previous.lineage : Symbol();
  }, [input, plugin]);
  const display = React.useMemo<Display>(() => {
    const current = resolved?.lineage === lineage ? resolved : null;
    if (current?.input === input) return current;
    if (initial) return { input, result: initial };
    const previous = committed.current;
    const retained = previous?.lineage === lineage ? previous.display : null;
    if (current && (!retained || current.input.code.length >= retained.input.code.length)) return current;
    if (retained) return retained;
    return { input, result: { tokens: input.code.split('\n').map((content) => [{ content }]) } };
  }, [input, initial, lineage, resolved]);
  React.useLayoutEffect(() => {
    committed.current = { input, plugin, lineage, display, exact: initial !== null };
    return () => { committed.current = null; };
  }, [input, plugin, lineage, display, initial]);
  React.useEffect(() => {
    const publish = (result: HighlightResult) => {
      const latest = committed.current;
      if (latest?.lineage !== lineage || !latest.input.code.startsWith(input.code)) return;
      if (latest.exact && latest.input !== input) return;
      if (input.code.length < latest.display.input.code.length) return;
      setResolved((previous) => {
        if (previous?.input === latest.input && input !== latest.input) return previous;
        if (previous?.lineage === lineage && (previous.input.code.length > input.code.length
          || previous.input === input && previous.result === result)) return previous;
        return { input, result, lineage };
      });
    };
    const result = plugin.highlight(input, publish);
    if (result) publish(result);
  }, [plugin, input, lineage]);
  return display.result.tokens;
}

export function useExportMarkdownCode(
  source: string, language: string, purpose: MarkdownPresentation['purpose'], customRenderer: boolean,
  onExportCode: MarkdownPresentation['onExportCode'],
): void {
  React.useLayoutEffect(() => {
    if (!purpose || customRenderer || !onExportCode) return;
    const shown = shownCode(source, language);
    onExportCode(shown.code, shown.language);
  }, [source, language, purpose, customRenderer, onExportCode]);
}
