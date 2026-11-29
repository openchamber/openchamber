import React from 'react';
import type { StoreApi } from 'zustand';
import type { DirectoryStore } from '@/sync/child-store';
import { TranscriptEngine, type EngineContext } from '@/components/chat/engine/transcriptEngine';

type TranscriptEngineMount = {
    scroller: HTMLDivElement | null;
    list: HTMLDivElement | null;
    header: HTMLDivElement;
    footer: HTMLDivElement;
    store: StoreApi<DirectoryStore>;
    sessionId: string;
    context: EngineContext;
    styleVars: Record<string, string>;
};

export const useTranscriptEngine = ({ scroller, list, header, footer, store, sessionId, context, styleVars }: TranscriptEngineMount): void => {
    const contextRef = React.useRef(context);
    contextRef.current = context;

    React.useLayoutEffect(() => {
        if (!list) return;
        for (const name in styleVars) list.style.setProperty(name, styleVars[name]);
    }, [list, styleVars]);

    React.useLayoutEffect(() => {
        if (!scroller || !list) return;
        scroller.insertBefore(header, list);
        scroller.appendChild(footer);
        const engine = new TranscriptEngine(scroller, list, store, sessionId, contextRef.current);
        return () => {
            engine.dispose();
            header.remove();
            footer.remove();
        };
    }, [footer, header, list, scroller, sessionId, store]);
};
