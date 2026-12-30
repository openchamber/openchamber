import type { IconName } from '@/components/icon/icons';
import { renderGuestToolHeader } from '@/lib/guests/tool-presentation';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import { readShellCompletion, shellCompletionFailed, type ShellCompletion } from '@/lib/opencode/background-shell';
import type { DispatchedSessionResult } from '@/lib/opencode/dispatched-session';
import { readShownSessionResult } from '@/components/chat/lib/timelineRoles';
import type { Agent, Message } from '@/lib/opencode/model';
import { agentLabelById } from '@/lib/agentLabel';
import { readPromptOrigin } from '@/lib/opencode/prompt-origin';
import { readSessionNotice } from '@/lib/opencode/session-notices';
import { readSubagentRun, type SubagentRun } from '@/lib/opencode/subagent-run';
import { readShareAnswer } from '@/lib/share-pages/answer';
import { readWorkflowReport } from '@/lib/workflows/report';
import { codemodeNoticeSummary } from './sessionNoticePresentation';

export const NAME_SLOT = '\u0000';

type Translate = (key: I18nKey, params?: I18nParams) => string;
type AgentCatalog = readonly Pick<Agent, 'name' | 'displayName' | 'native'>[];

interface Wake {
    icon: IconName;
    failed: boolean;
    title: string;
    name: string;
}

const failedIcon = (failed: boolean, icon: IconName): IconName => (failed ? 'error-warning' : icon);

const shellWakeTitleKey = (completion: ShellCompletion): I18nKey => {
    if (completion.state === 'cancelled') return 'chat.exchange.commandStopped';
    return shellCompletionFailed(completion) ? 'chat.exchange.commandFailed' : 'chat.exchange.commandFinished';
};

const SUBAGENT_TITLES = {
    completed: 'chat.exchange.subagentFinished',
    error: 'chat.exchange.subagentFailed',
    cancelled: 'chat.exchange.subagentStopped',
} as const satisfies Record<string, I18nKey>;

const renderSubagentTitle = (template: string, run: SubagentRun, description: string): string | undefined => (
    renderGuestToolHeader({ title: template }, {
        input: { ...(run.agent && { agent: run.agent }), description },
        output: run.output,
        metadata: { sessionID: run.childSessionID },
    }).title?.replaceAll(NAME_SLOT, '')
);

function subagentName(run: SubagentRun, t: Translate, agents: AgentCatalog, template: string | undefined): string {
    const description = run.description?.trim() ?? '';
    const title = template && renderSubagentTitle(template, run, description);
    if (!title) return description || (run.agent ? agentLabelById(agents, run.agent, t) : '');
    const showsDescription = !description || title === description || title !== renderSubagentTitle(template, run, '');
    return showsDescription ? title : `${title} · ${description}`;
}

export function subagentWake(run: SubagentRun, t: Translate, surface: 'notice' | 'line', agents: AgentCatalog, template?: string): Wake {
    const failed = run.state === 'error';
    const icon = failedIcon(failed, run.state === 'cancelled' ? 'close-circle' : 'ai-agent');
    const title = run.state === 'running' && surface === 'line'
        ? NAME_SLOT
        : t(SUBAGENT_TITLES[run.state === 'running' ? 'completed' : run.state], { title: NAME_SLOT });
    return { icon, failed, title, name: subagentName(run, t, agents, template) };
}

const SESSION_WAKES = {
    completed: { icon: 'chat-ai-3', titles: ['chat.dispatchedSession.completed', 'chat.dispatchedSession.completedUntitled'] },
    waiting: { icon: 'time', titles: ['chat.dispatchedSession.waiting', 'chat.dispatchedSession.waitingUntitled'] },
    needsDecision: { icon: 'question', titles: ['chat.dispatchedSession.needsDecision', 'chat.dispatchedSession.needsDecisionUntitled'] },
    error: { icon: 'error-warning', titles: ['chat.dispatchedSession.failed', 'chat.dispatchedSession.failedUntitled'] },
    cancelled: { icon: 'close-circle', titles: ['chat.dispatchedSession.cancelled', 'chat.dispatchedSession.cancelledUntitled'] },
} as const satisfies Record<string, { icon: IconName; titles: readonly [I18nKey, I18nKey] }>;

const REPORTED_WAKES = { done: 'completed', waiting: 'waiting', 'needs-decision': 'needsDecision', failed: 'error' } as const;

const sessionWakeFromReportOrTurn = ({ state, status }: DispatchedSessionResult): keyof typeof SESSION_WAKES => (status ? REPORTED_WAKES[status] : state);

const WORKFLOW_TITLES = {
    completed: 'chat.workflow.report.completed',
    failed: 'chat.workflow.report.failed',
    stopped: 'chat.workflow.report.stopped',
    declined: 'chat.workflow.report.declined',
} as const satisfies Record<string, I18nKey>;

export const WORKFLOW_REPORT_ICONS = { completed: 'flow-chart', failed: 'error-warning', stopped: 'stop', declined: 'close-circle' } as const satisfies Record<string, IconName>;

export const readWake = (message: Message, t: Translate, agents: AgentCatalog = [], subagentTitle?: string): Wake | undefined => {
    const run = readSubagentRun(message);
    if (run) return subagentWake(run, t, 'line', agents, subagentTitle);
    const session = readShownSessionResult(message);
    if (session) {
        const kind = sessionWakeFromReportOrTurn(session);
        const name = session.title?.trim() ?? '';
        const { icon, titles: [titled, untitled] } = SESSION_WAKES[kind];
        return { icon, failed: kind === 'error', name, title: name ? t(titled, { title: NAME_SLOT }) : t(untitled) };
    }
    const workflow = readWorkflowReport(message);
    if (workflow) {
        const failed = workflow.state === 'failed';
        return { icon: failedIcon(failed, 'flow-chart'), failed, name: workflow.name, title: t(WORKFLOW_TITLES[workflow.state], { name: NAME_SLOT }) };
    }
    const share = readShareAnswer(message);
    if (share) return { icon: 'survey', failed: false, name: share.label, title: t('chat.sharePage.answer.titleUntitled', { label: NAME_SLOT }) };
    const shell = readShellCompletion(message);
    if (shell) {
        const failed = shell.state !== 'cancelled' && shellCompletionFailed(shell);
        return { icon: failedIcon(failed, shell.state === 'cancelled' ? 'close-circle' : 'terminal-box'), failed, name: '', title: t(shellWakeTitleKey(shell)) };
    }
    const origin = readPromptOrigin(message);
    if (origin) {
        const name = origin.title ?? '';
        return { icon: 'chat-ai-3', failed: false, name, title: name ? t('chat.message.userText.promptedBy', { title: NAME_SLOT }) : t('chat.message.userText.promptedByUnknown') };
    }
    const notice = readSessionNotice(message);
    if (notice?.kind === 'pull-request') return { icon: 'git-pull-request', failed: notice.events.includes('checks-failed'), name: '', title: `#${notice.number}` };
    if (notice?.kind === 'extension-wait') {
        const title = notice.timerMinutes !== undefined && notice.outcome === 'fired' ? t('chat.waits.timerFired', { minutes: notice.timerMinutes }) : notice.subject;
        return { icon: 'timer', failed: false, name: '', title };
    }
    if (notice?.kind === 'codemode') {
        const { icon, failed, title } = codemodeNoticeSummary(notice, t);
        return { icon, failed, name: '', title };
    }
    return undefined;
};
