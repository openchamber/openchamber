import React from 'react';
import { useMobileAppActions } from '@/apps/mobileAppContext';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { ClockPausedContext } from '@/hooks/clockPausedContext';
import { useGuestsHere } from '@/lib/guests/machine-scope-context';
import { matchGuestToolRule, rulesForCatalog } from '@/lib/guests/tool-presentation';
import { useGuestToolAccents } from '@/lib/guests/useGuestToolAccents';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useSessionPermissions } from '@/sync/sync-context';
import { useOpenChatLink } from '../../../useOpenChatLink';
import { useOpenSubtask } from '../../../message/parts/toolRow/useOpenSubtask';
import type { NativeContext } from '../types';

export function useNativeToolRowsEnvironment(sessionId: string, directory: string | undefined): NonNullable<NativeContext['toolRows']> {
    const runtime = React.useContext(RuntimeAPIContext);
    const mobileActions = useMobileAppActions();
    const clockPaused = React.useContext(ClockPausedContext);
    const permissions = useSessionPermissions(sessionId, directory);
    const callsAwaitingPermission = React.useMemo(() => new Set(permissions.flatMap(({ source }) => source?.type === 'tool' ? [source.id] : [])), [permissions]);
    const openChatLink = useOpenChatLink(directory ?? '');
    const openSubtask = useOpenSubtask();
    const skills = useSkillsStore((state) => state.skills);
    const skillsByName = React.useMemo(() => new Map(skills.map((skill) => [skill.name, skill])), [skills]);
    const rules = rulesForCatalog(useGuestsHere()).tools;
    const resolvePresentation = React.useCallback((name: string) => matchGuestToolRule(rules, name), [rules]);
    const resolveAccent = useGuestToolAccents(directory);
    const themeVariant = useOptionalThemeSystem()?.currentTheme.metadata.variant === 'light' ? 'light' : 'dark';
    return React.useMemo<NonNullable<NativeContext['toolRows']>>(() => ({
        runtime,
        mobileActions,
        openChatLink,
        openSubtask,
        skillsByName,
        themeVariant,
        resolvePresentation,
        resolveAccent,
        clockPaused,
        callsAwaitingPermission,
    }), [runtime, mobileActions, openChatLink, openSubtask, skillsByName, themeVariant, resolvePresentation, resolveAccent, clockPaused, callsAwaitingPermission]);
}
