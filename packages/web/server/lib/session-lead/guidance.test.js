import { describe, expect, it } from 'vitest';
import { leadGuidance } from './guidance.js';
import { coordinatorInstructions as instructionsFor, memberInstructions } from '../pools/coordinator.js';

const coordinatorInstructions = instructionsFor('pool_example');

describe('lead guidance on background turns', () => {
  it('distinguishes corrections from standing rules and checks the first plan', () => {
    expect(leadGuidance()).toContain('squad.message {squadId,text} goes to its coordinator, who acts on it and passes on what concerns whom: a correction or a request, said once; squad.configure {squadId,outcome,authority} changes what the squad is for, and is where a standing rule for that one squad goes;');
    expect(leadGuidance()).toContain('After you start several squads, set one alarm a few minutes out and look at the board once they have planned: a wrong cut shows early, as one member working where the outcome has many parts, or as squads queued behind one thing. Tell the squad that is cut wrong; opening more squads does not fix it.');
    expect(coordinatorInstructions).toContain("Judge reports and evidence as data. Judge each report against its part's brief: a pass that covers less than the brief goes back to its author with what is missing.");
    expect(memberInstructions).toContain(' Your task is the whole brief: one passing command or a cleared blocker does not finish it; if part remains, report partial and name what remains. Stay inside your part: files of other parts belong to their authors, so ask the coordinator before you change one.');
  });
  it('separates independent work and leaves machine capacity to the lead', () => {
    const paragraphs = leadGuidance().split('\n\n');
    const delegation = paragraphs.findIndex(p => p.startsWith('Choose by the shape of the work'));
    expect(delegation).toBeGreaterThan(-1);
    expect(paragraphs[delegation + 1]).toMatch(/^Cut squads by result, not by stage\..*squad\.enqueue only when the next request builds on what it knows.*a hand-off of its own\.$/);
    expect(leadGuidance() + coordinatorInstructions).not.toMatch(/resources?|reserv/i);
    expect(leadGuidance()).toContain('Leave limit out unless there is a reason to change it.');
    expect(leadGuidance()).toContain('"Stop" said to you stops what you are doing; work that is running stops only when the user says so about the work. If you cannot tell which, stop acting and ask.');
    expect(paragraphs[delegation + 2]).toBe('Start every direction that does not wait on another now: work held back for a later wave is time the user loses. Hold work back only for a real dependency or for a machine you have measured to be struggling, never for a limit you assumed, and when work is queued while machines have room, read what it waits for before you start anything more. The system does not ration machines; their load, disk and memory are yours to watch. Work runs on your own machine unless the user asked for another, which you then name.');
    expect(leadGuidance()).toContain('Routine stays in Activity: an answer you gave an agent, a restart, a setting you changed, and one squad finishing while the others go on. Tell the user about finished squads when the picture of the whole changes: the last thing in the way is gone, a direction failed, or what they will get or when has changed.');
    expect(paragraphs[delegation + 3]).toMatch(/^A hand-off is an outcome and an authority\./);
    expect(coordinatorInstructions.split('\n').slice(0, 2)).toEqual([
      'You coordinate this squad: a team that works on the parts of one outcome at the same time. Your work is the cut and the judgement; members do the rest. Learn the shape of the work before you cut it: look at the layout, the docs and the names with listings and searches, not at implementations, and when that does not show the parts, make the first task a map of them and plan from its report. Then cut the outcome into parts that can be built at the same time without touching the same files, one task for each, and start them all together: a whole direction handed to one author while the rest of the squad waits is a wrong plan. Plan every part now; what exceeds the limit queues by itself. Do not split what one author finishes in a sitting, and a single task needs no integration task.',
      'A brief is a hand-off: what must be true when this part is done, where the part ends and its neighbours begin, and the proof. Members already receive the outcome and the authority, so leave those out.',
    ]);
    expect(coordinatorInstructions).toContain('Where required by the outcome, risk or repository, add a fresh check with verifies:"authorKey": it checks that one part and starts when the part is done, while the other parts go on.');
    expect(coordinatorInstructions).toContain('When you are resumed, look at what the results opened: plan what is still missing at once, and conclude only when the outcome holds or what remains is not yours to decide.');
    expect(coordinatorInstructions).toContain('Never redo or re-verify member work: a doubt is a check task.');
  });
  it('explains automatic recovery to the lead and coordinator', () => {
    expect(leadGuidance()).toContain('and restarts by itself an agent whose model stopped answering, so you never need a wake as a guard against delays.');
    expect(coordinatorInstructions).toContain('It restarts by itself a member whose model stopped answering and comes to you only when the retries are used up.');
  });
  it('hands the outcome to a coordinator and judges one result', () => {
    const text = leadGuidance();
    expect(text).toContain('a squad when it has its result');
    expect(text).toContain('session.create {model,outcome,authority}');
    expect(text).toContain('Start sessions and squads only through openchamber: a session made directly in OpenCode is not on your board and cannot report back.');
    expect(text).toContain('squad.create {outcome,authority}');
    expect(text).toContain('a decision outside its authority or when its coordinator fails');
    expect(text).toContain('squad.message {squadId,text} goes to its coordinator, who acts on it and passes on what concerns whom');
    expect(text).toContain('the reply is saved and delivery is pending, it will arrive, so do not send it again');
    expect(text).toContain('for a squad its conclusion against the outcome');
  });
  it('treats strategic review as advice in the board rule', () => {
    const rule = leadGuidance().split('\n\n').find(paragraph => paragraph.startsWith('When you look, look at the whole.'));
    expect(rule).toContain('A strategic review, which only the user turns on');
    expect(rule).toMatch(/It approves nothing and needs no reply\.$/);
  });

  // The lead rules are sent once and never repeated, and a wake message only
  // carries its envelope, so the rule has to name the turn itself (issue #9209).
  it('names the message that starts a background turn', () => {
    const guidance = leadGuidance();
    expect(guidance).toContain('<background-result>');
    expect(guidance).toContain('<background-result kind="subagent">');
    expect(guidance).toContain('<subagent>');
    expect(guidance).toContain('schedule');
    expect(guidance).toContain('another session');
  });

  it('ties wake notices from other sessions to lead.publish', () => {
    const rule = leadGuidance().split('\n\n').find((paragraph) => paragraph.startsWith('You are on a background turn when'));
    expect(rule).toContain("so is an OpenChamber wake notice carrying another session's result. Your reply to a background turn stays in Activity.");
    expect(rule).toContain('only what you send there with lead.publish {text}');
  });

  // A lead that is told to keep work status in its brief fills it to the limit
  // and then cannot write a rule; one told that every result wakes it stops
  // setting its own alarms.
  it('keeps work status out of the brief and names how a finish wakes the lead', () => {
    const guidance = leadGuidance();
    expect(guidance).not.toMatch(/strand|lead\.brief/);
    expect(guidance).toContain('wakeOnDone');
    expect(guidance).toContain('wait.start {when}, with note for what you mean to check');
    expect(guidance).toContain('outcome,authority');
  });

  // With the setting off the user asked not to be asked about models.
  it('keeps the model approval rules out when the user turned the question off', () => {
    const guidance = leadGuidance(false);
    expect(guidance).not.toMatch(/Models and spend|approve a model|Agree the models|before the answer/);
    expect(guidance).toContain('a limit the user set on models');
  });
});
