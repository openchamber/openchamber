import React from 'react';
import { useDirectoryStore } from '@/sync/directory-sync-hooks';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { getDefaultTheme } from '@/lib/theme/themes';
import { useI18n } from '@/lib/i18n';
import { useTranscriptEngine } from '@/hooks/useTranscriptEngine';
import { getMarkdownSyntaxVars } from '../markdown/markdownSyntaxVars';

type ScrollContainerProps = React.HTMLAttributes<HTMLDivElement> & { [attribute: `data-${string}`]: string };

type EngineTranscriptProps = {
    sessionId: string;
    directory?: string;
    scrollRef: React.RefObject<HTMLDivElement | null>;
    scrollContainerProps: ScrollContainerProps;
    listHeader: React.ReactNode;
    listFooter: React.ReactNode;
};

export const EngineTranscript: React.FC<EngineTranscriptProps> = ({
    sessionId,
    directory,
    scrollRef,
    scrollContainerProps,
    listHeader,
    listFooter,
}) => {
    const { t } = useI18n();
    const store = useDirectoryStore(directory);
    const themeSystem = useOptionalThemeSystem();
    const theme = themeSystem?.currentTheme ?? getDefaultTheme(window.matchMedia('(prefers-color-scheme: dark)').matches);
    const styleVars = React.useMemo(() => getMarkdownSyntaxVars(theme), [theme]);
    const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
    const [list, setList] = React.useState<HTMLDivElement | null>(null);
    const context = React.useMemo(() => ({ directory: directory ?? '', t }), [directory, t]);

    const attachScroller = React.useCallback((node: HTMLDivElement | null) => {
        setScroller(node);
        scrollRef.current = node;
    }, [scrollRef]);

    useTranscriptEngine({ scroller, list, store, sessionId, context, styleVars });

    return (
        <div ref={attachScroller} {...scrollContainerProps} data-transcript-engine="">
            <div>{listHeader}</div>
            <div ref={setList} />
            <div>{listFooter}</div>
        </div>
    );
};
