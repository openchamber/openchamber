import { describe, expect, it } from 'vitest';
import { leadGuidance } from './guidance.js';

describe('lead guidance on background turns', () => {
  it('hands the outcome to a coordinator and judges one result', () => {
    const text = leadGuidance();
    expect(text).toContain('a squad when it has its result');
    expect(text).toContain('session.create {model,outcome,authority}');
    expect(text).toContain('squad.create {outcome,authority}');
    expect(text).toContain('a decision outside its authority or when its coordinator fails');
    expect(text).toContain('squad.message {squadId,text} goes to its coordinator, who passes on what concerns whom');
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
