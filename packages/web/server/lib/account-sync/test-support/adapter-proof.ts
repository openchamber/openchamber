import { expect, it } from 'vitest';

import type { ItemBody, SyncAdapter } from '../contracts.js';
import type { KnowledgeMachine } from './knowledge.js';
import { knowledgePair } from './knowledge.js';

type Proof = {
  namespace: string;
  factory: (machine: KnowledgeMachine) => SyncAdapter[];
  seed(machine: KnowledgeMachine): Promise<string>;
  edit(machine: KnowledgeMachine, key: string): Promise<void>;
  racingEdit(machine: KnowledgeMachine, key: string): Promise<void>;
  checkMerge(item: ItemBody): void;
  remove(machine: KnowledgeMachine, key: string): Promise<void>;
  corrupt(machine: KnowledgeMachine): Promise<void>;
};

export const proveAdapter = ({ namespace, factory, seed, edit, racingEdit, checkMerge, remove, corrupt }: Proof) => {
  it('round-trips canonical data, preserves an intervening edit, and carries deletion back', async () => {
    const pair = await knowledgePair(factory);
    const { a, b } = pair;
    try {
      const key = await seed(a);
      const aAdapter = a.adapter(namespace);
      const bAdapter = b.adapter(namespace);
      const initial = await aAdapter.read(key);
      await a.engine.syncNamespace(namespace);
      await b.engine.syncNamespace(namespace);
      expect(await bAdapter.read(key)).toEqual(initial);
      await edit(a, key);
      await a.engine.syncNamespace(namespace);
      const incoming = await aAdapter.read(key);
      b.beforeApply.set(namespace, () => racingEdit(b, key));
      const apply = bAdapter.apply;
      const outcomes: string[] = [];
      bAdapter.apply = async (ops) => {
        const results = await apply(ops);
        outcomes.push(...results.map(({ result }) => result));
        return results;
      };
      await b.engine.syncNamespace(namespace);
      expect(outcomes).toEqual(['changed', 'applied']);
      expect((await bAdapter.read(key)).item).not.toEqual(incoming.item);
      checkMerge((await bAdapter.read(key)).item);
      await a.engine.syncNamespace(namespace);
      expect(await aAdapter.read(key)).toEqual(await bAdapter.read(key));
      await remove(b, key);
      await b.engine.syncNamespace(namespace);
      await a.engine.syncNamespace(namespace);
      expect((await aAdapter.list()).items).toEqual([]);
      expect(pair.server.rows(namespace).map(({ deleted }) => deleted)).toEqual([true]);

      const reverse = await seed(b);
      await b.engine.syncNamespace(namespace);
      await a.engine.syncNamespace(namespace);
      expect(await aAdapter.read(reverse)).toEqual(await bAdapter.read(reverse));
      await edit(a, reverse);
      await a.engine.syncNamespace(namespace);
      await b.engine.syncNamespace(namespace);
      expect(await bAdapter.read(reverse)).toEqual(await aAdapter.read(reverse));
      await remove(a, reverse);
      await a.engine.syncNamespace(namespace);
      await b.engine.syncNamespace(namespace);
      expect((await bAdapter.list()).items).toEqual([]);
    } finally {
      await pair.stop();
    }
  });

  it('does not send a tombstone when the owning store cannot be read', async () => {
    const pair = await knowledgePair(factory);
    const { a, b } = pair;
    try {
      const key = await seed(a);
      await a.engine.syncNamespace(namespace);
      await b.engine.syncNamespace(namespace);
      await edit(a, key);
      await a.engine.syncNamespace(namespace, 'pull-only');
      const adapter = a.adapter(namespace);
      const scope = adapter.scopeOf(key);
      await corrupt(a);
      expect((await adapter.list()).scopes).toContainEqual({ id: scope, complete: false });
      await a.engine.syncNamespace(namespace);
      await b.engine.syncNamespace(namespace);
      expect((await b.adapter(namespace).list()).items.map((item) => item.key)).toContain(key);
      expect(pair.server.rows(namespace).map(({ deleted }) => deleted)).toEqual([false]);
    } finally {
      await pair.stop();
    }
  });
};
