import React from 'react';
import { useGuestToolPresentation } from '@/lib/guests/tool-presentation';
import { isExecuteTool, soleDirectCall } from '@/lib/opencode/tools';
import type { ToolPartProps } from './types';

export const useShownToolPart = (part: ToolPartProps['part']): ToolPartProps['part'] => {
    const metadata = 'metadata' in part.state ? part.state.metadata : undefined;
    const finished = part.state.status === 'completed';
    const direct = React.useMemo(
        () => (finished && isExecuteTool(part.tool) ? soleDirectCall(metadata) : undefined),
        [finished, metadata, part.tool],
    );
    const shown = useGuestToolPresentation(direct?.tool) ? direct : undefined;
    return React.useMemo(
        () => (shown ? { ...part, tool: shown.tool, state: { ...part.state, input: shown.input } } : part),
        [part, shown],
    );
};
