import { describe, expect, it } from 'vitest';

import { planWorkflowScript } from './script-plan.js';

const plan = (body, args) => planWorkflowScript({ body, typescript: false }, args);
const entry = (phase, change = {}) => ({ phase, models: [], sessionModel: false, scriptModel: false, agents: 1, ...change });

describe('planWorkflowScript', () => {
  it('reads models written in the call, in constants and in args, and counts known lists', () => {
    const body = `
      const models = { find: 'a/find', check: 'a/check', ...(args.models ?? {}) };
      const { writer: WRITER = 'a/writer' } = args;
      phase('Find');
      const found = await parallel(args.files.map((file) => () => agent('Read ' + file, { label: file, model: models.find })));
      phase('Check');
      await agent('Check', { agent: 'build', model: models.check });
      return agent('Write', { phase: 'Write', model: WRITER });`;
    expect(plan(body, { files: ['a', 'b', 'c'], models: { check: 'b/other' } })).toEqual([
      entry('Find', { models: ['a/find'], agents: 3 }),
      entry('Check', { models: ['b/other'] }),
      entry('Write', { models: ['a/writer'] }),
    ]);
  });

  it('says when agents take the session model or the script picks one while it runs', () => {
    const body = `
      phase('Plan');
      const answer = await agent('Which model?');
      phase('Work');
      await agent('One', { model: answer });
      await agent('Two', { model: answer ? 'a/big' : 'a/small' });
      return agent('Three', { phase: 'Fork', forkFrom: 'x' });`;
    expect(plan(body)).toEqual([
      entry('Plan', { sessionModel: true }),
      entry('Work', { models: ['a/big', 'a/small'], scriptModel: true, agents: 2 }),
      entry('Fork', { scriptModel: true }),
    ]);
  });

  it('leaves the count out when a loop, a branch or a helper decides it', () => {
    const body = `
      const ask = (text) => agent(text, { phase: 'Ask', model: 'a/one' });
      while (budget()) await agent('Again', { phase: 'Loop', model: 'a/one' });
      if (args.extra) await agent('Extra', { phase: 'Branch', model: 'a/one' });
      return pipeline(args.items, (item) => agent(item, { phase: 'Pipe', model: 'a/one' }));`;
    expect(plan(body, { items: ['x', 'y'] }).map(({ phase, agents }) => [phase, agents])).toEqual([
      ['Ask', null], ['Loop', null], ['Branch', null], ['Pipe', 2],
    ]);
  });

  it('claims no more than the run would do', () => {
    const model = "model: 'a/one'";
    expect(plan("return agent('x', { forkFrom: 'seed', model: args.model ?? null })", {})).toEqual([entry(null, { scriptModel: true })]);
    expect(plan("return agent('x', { model: args ? 'a/big' : 'a/small' })", null)).toEqual([entry(null, { models: ['a/small'] })]);
    expect(plan("const m = [, 'a/one']; return agent('x', { model: m[0] })")).toEqual([entry(null, { sessionModel: true })]);
    expect(plan(`const tasks = ['a', 'b'].map((item) => () => agent(item, { ${model} })); return tasks.length`)).toEqual([entry(null, { models: ['a/one'], agents: null })]);
    expect(plan(`return pipeline(['a', 'b'], () => null, (item) => agent(item, { ${model} }))`)).toEqual([entry(null, { models: ['a/one'], agents: null })]);
    expect(plan(`return Promise.all(['a', 'b'].map((item) => agent(item, { ${model} })))`)).toEqual([entry(null, { models: ['a/one'], agents: 2 })]);
  });

  it('trusts no name that is reassigned, mutated or declared twice, and no hidden agent call', () => {
    const work = "return agent('x', { model: m.a })";
    for (const setup of ["let m = { a: 'a/one' };", "const m = { a: 'a/one' }; m.a = args.b;", "const m = { a: 'a/one' }; Object.assign(m, args);", "const m = { a: 'a/one' }; const f = (m) => m;"]) {
      expect(plan(`${setup}\n${work}`), setup).toEqual([entry(null, { scriptModel: true })]);
    }
    expect(plan("const run = agent; return run('x', { model: 'a/one' })")).toEqual([]);
  });
});
