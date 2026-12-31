import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/session-work/${name}.js`)));
const state = await load('state');
const questions = await load('questions');
const { createWorkMembership } = await load('membership');
const hash = createHash('sha256');
const add = value => hash.update(JSON.stringify(value, (_, row) => row && typeof row === 'object' && !Array.isArray(row)
  ? Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))) : row));
for (let mask = 0; mask < 32; mask++) {
  const history = [];
  const ask = Object.fromEntries(['wrapUp', 'nextStep', 'reviewReady', 'recap', 'waitingOnYou'].map((key, index) => [key, !!(mask & (1 << index))]));
  const request = questions.buildTurnEndRequest({ history, request: 'a', answer: 'b', ask });
  if (mask) assert.equal(request.state.history, history);
  add(request);
}
for (const noul of [undefined, null, NaN, 0, 0.3, 0.49, 0.5, 0.7, 1]) {
  const input = { report: { noul: 1 }, review_ready: { noul }, recap: { noul }, agent_continues: { noul }, waits_reader: { noul }, offers_agent: { noul } };
  add([questions.decideAssist(input), questions.decideReviewReady(input), questions.decideWaitingOnYou(input), questions.decideWrapUp(input)]);
}
const membership = createWorkMembership({ chatRoots: ['/chat'] });
const options = { now: 50, requestAt: 12, pinnedInWork: false, state: 'done', forMessageID: 'm', answeredAt: 25, workBefore: null };
for (const work of [undefined, { state: 'open', openedAt: 11, suggestDoneAt: 20 }, { state: 'done', doneAt: 12 }]) {
  const sign = { forMessageID: 'm', at: 12, waits_reader: true };
  const metadata = { openchamber: { work, turnSigns: sign, reviewOffer: { at: 8 } } };
  const closed = state.settleWorkClose(metadata, options);
  if (work?.state !== 'done') assert.equal(closed, metadata);
  add([closed, state.suggestDonePatch(metadata, options), state.offerReviewPatch(metadata, options),
    state.openPatch(metadata, options), state.userStatePatch(metadata, options), state.waitingOnYouPatch(metadata, options),
    state.renewWaitingSignPatch(metadata, sign, options), state.dropWaitingSignPatch(metadata, sign), state.clearSuggestionPatch(metadata)]);
  for (const directory of ['/chat/x', '/chat2', '/repo']) {
    const session = { metadata, location: { directory }, time: { idle: 20 } };
    add([membership.canClassify(session), membership.canBeInWork(session), membership.isInWork(session, false), membership.isDoneSuggested(session, false)]);
  }
}
console.log(hash.digest('hex'));
