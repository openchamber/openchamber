import React from 'react';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { agentColorsFor } from '@/hooks/useAgentColors';
import { useChatColumnActions } from '@/components/chat/chatColumnSession';
import { agentColorValue, configuredAgentColor } from '@/lib/agentColors';
import type { ToolPart } from '@/lib/opencode/model';
import { isExecuteTool, soleDirectCall } from '@/lib/opencode/tools';
import { readableOnChat, useChatPalette } from '@/lib/theme/chatPalette';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useGuestsHere } from './machine-scope-context';
import { guestToolAccentColor, rulesForCatalog } from './tool-presentation';

export function useGuestToolAccents(directory: string | undefined) {
  const { accents, usesAgent } = rulesForCatalog(useGuestsHere());
  const theme = useOptionalThemeSystem()?.currentTheme;
  const agents = useConfigStore((state) => usesAgent ? selectConfigAgentsForDirectory(state, directory) : undefined);
  const { pinned } = useChatColumnActions();
  const palette = useChatPalette(accents.length ? theme : undefined, pinned);
  return React.useMemo(() => {
    if (!accents.length || !theme || !palette) return undefined;
    const resolve = agents && agentColorsFor(theme, agents);
    const colors: Parameters<typeof guestToolAccentColor>[3] = {
      agent: (name) => {
        if (!resolve) return undefined;
        const own = configuredAgentColor(agents.find((agent) => agent.name === name)?.color);
        return readableOnChat(palette, own ?? agentColorValue(theme, palette.status.success, resolve(name).color));
      },
      tone: (tone) => readableOnChat(palette, palette.status[tone]),
    };
    return ({ tool, state }: ToolPart) => {
      if (state.status === 'error') return;
      if (isExecuteTool(tool)) {
        if (state.status !== 'completed' || state.metadata?.error === true) return;
        const direct = soleDirectCall(state.metadata);
        if (direct) return guestToolAccentColor(accents, direct.tool, direct.input, colors);
        if (Array.isArray(state.metadata?.toolCalls) && state.metadata.toolCalls.length) return;
      }
      return guestToolAccentColor(accents, tool, state.input, colors);
    };
  }, [accents, agents, theme, palette]);
}
