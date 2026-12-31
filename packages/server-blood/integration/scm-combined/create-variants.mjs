import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Match the two payloads sent by PullRequestSection. Selecting the upstream
// changes the target project, never the bound remote or acting account.
export async function createVariants(provider, context, otherAccount, ask, records, parentFixture) {
  const github = provider === 'github';
  const gitlab = provider === 'gitlab';
  const route = `${provider}/pr/create?instance=${encodeURIComponent(context.instance)}`;
  const user = github ? 21 : gitlab ? 10 : 7;
  const description = 'Ready for review';
  const title = `Ready ${provider}`;
  const request = (fork, draft) => ({
    ...context, provider, idempotencyKey: randomUUID(), title, body: description,
    ...(draft !== undefined && { draft }),
    ...(fork ? { headRemote: provider } : { remote: provider }),
    target: { project: fork ? { owner: 'upstream', name: `${provider}-base` } : { owner: 'team', name: provider },
      head: 'topic', base: 'main' },
  });
  const before = parentFixture.posts;
  await ask(route, { ...request(true, false), accountId: otherAccount }, 401);
  assert.equal(parentFixture.posts, before);
  for (const [fork, draft] of [[false, false], [false, undefined], [true, false]]) {
    const input = request(fork, draft);
    const { owner, name } = input.target.project;
    const id = github ? `${owner}/${name}` : String(fork ? 31 : gitlab ? 11 : 13);
    const path = gitlab ? '/api/v4/projects/11/merge_requests' : `${github ? '' : '/api/v1'}/repos/${owner}/${name}/pulls`;
    const body = gitlab ? { source_branch: 'topic', target_branch: 'main', title, description, target_project_id: id }
      : { head: fork ? 'team:topic' : 'topic', base: 'main', title, body: description, ...(github && draft !== undefined && { draft }) };
    const start = records.length;
    const receipt = await ask(route, input);
    assert.deepEqual(receipt.actor, { provider, instance: context.instance, providerAccountId: `${context.instance}#${user}` });
    assert.deepEqual(receipt.target.project, { owner, name, id });
    assert.equal(receipt.target.primaryRemote, provider);
    assert.equal(receipt.target.head, 'topic');
    assert.equal(receipt.target.base, 'main');
    assert.equal(receipt.target.number, gitlab ? undefined : 7);
    assert.equal(receipt.replayed, false);
    assert.deepEqual(await ask(route, input), { ...receipt, replayed: true });
    if (fork) {
      const different = request(false, false);
      different.idempotencyKey = input.idempotencyKey;
      assert.equal((await ask(route, different, 409)).code, 'SOURCE_CONTROL_MUTATION_CONFLICT');
    }
    assert.deepEqual(records.slice(start), [{ path, body }]);
    console.log(provider, fork ? 'upstream' : 'same', draft === false ? 'draft=false' : 'draft omitted', 'passed');
  }
  const outside = request(true, false);
  outside.target.project.owner = 'unrelated';
  const start = parentFixture.posts;
  await ask(route, outside, 409);
  assert.equal(parentFixture.posts, start);
  if (!github) {
    for (const fault of ['id', 'url']) {
      parentFixture.fault = fault;
      try {
        await ask(route, request(true, false), 409);
        assert.equal(parentFixture.posts, start);
      } finally {
        parentFixture.fault = '';
      }
    }
  }
  console.log(provider, 'invalid targets refused before POST');
}
