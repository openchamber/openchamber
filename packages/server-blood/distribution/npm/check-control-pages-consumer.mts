import { createLaterPages, type LaterPagesOptions } from '@openchamber/web/server/lib/openchamber-control/later-pages.js';
import { createProjectKnowledgeActions, type KnowledgeDependencies, type PlanEntry } from '@openchamber/web/server/lib/openchamber-control/project-knowledge.js';
import { createPageAnswers, createRenderPageAction, fitRenderPageImages, readPageAnswer, type PageAnswer, type PageImageInspection } from '@openchamber/web/server/lib/openchamber-control/render-page.js';
import { createSessionReport, type SessionReportDependencies } from '@openchamber/web/server/lib/openchamber-control/session-report.js';

declare const options: LaterPagesOptions;
declare const knowledge: KnowledgeDependencies;
declare const reports: SessionReportDependencies;
const laterPages = createLaterPages(options);
const pageAnswers = createPageAnswers({ onWaitChange: change => { change.sessionId.toUpperCase(); } });
const render = createRenderPageAction({ isEnabled: async () => true, pageAnswers, hasUnreadChat: async () => false, laterPages });
const shown = await render({ html: '<p>' }, { sessionId: 's', callId: 'c', onAccepted() {} });
const title: string = shown.title;
const given: PageAnswer = readPageAnswer({ sessionId: 's' }).answer;
const revision: number = laterPages.snapshot('s').revision;
const detach: () => void = laterPages.start(null);
const { images }: { images: PageImageInspection[] } = await fitRenderPageImages('', async () => ({ status: 'missing' }));
const listed = await createProjectKnowledgeActions(knowledge).execute('knowledge.list', {}, '/repo', null);
const plans: (PlanEntry | null)[] = 'plans' in listed ? listed.plans : [];
const accepted: boolean = (await createSessionReport(reports).report({ state: 'done' }, 's')).accepted;
// @ts-expect-error an answered page carries a summary
const missing: PageAnswer = { answered: true, data: null };
void [title, given, revision, detach, images, plans, accepted, missing];
