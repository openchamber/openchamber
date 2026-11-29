import { createElement } from 'react';
import { readShellCompletion } from '@/lib/opencode/background-shell';
import { readSessionNotice } from '@/lib/opencode/session-notices';
import { isBackgroundReportEntry, isSkippedTimelineMessage, isTimelineNoticeRole } from '../../../lib/timelineRoles';
import { TimelineNotice } from '../../../message/TimelineNotice';
import type { ChatMessageEntry } from '../../../lib/turns/types';

export function timelineNoticeElement({ info }: ChatMessageEntry, isFirstRow?: boolean) {
    if (readSessionNotice(info)) return createElement(TimelineNotice, { message: info });
    const shellCompletion = readShellCompletion(info);
    if (isSkippedTimelineMessage(info) && !shellCompletion) return undefined;
    if (shellCompletion || isTimelineNoticeRole(info.role) || isBackgroundReportEntry(info)) {
        return createElement(TimelineNotice, { message: info, isFirstRow });
    }
    return undefined;
}
