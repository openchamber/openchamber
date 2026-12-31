import path from 'path';

import { savedMcpEntry } from './assessment.js';
import { hasMessage, type OpenCodeTrustStore } from './store.js';
import type { ConfigAssessment, FingerprintedTrustItem, McpEntryUpdate, TrustEvaluation, TrustFileSystem } from './contracts.js';

interface McpWriteDependencies {
  evaluate: (directory: string) => Promise<TrustEvaluation>;
  store: OpenCodeTrustStore;
  fsPromises: TrustFileSystem;
}

const isEntryOf = (server: string) => ({ kind, name }: FingerprintedTrustItem) => kind === 'mcp' && name === server;

const identityOf = ({ kind, source, name, detail, hash, disabled }: FingerprintedTrustItem) => (
  JSON.stringify([kind, source, name, detail, hash, disabled ?? false])
);

export const createMcpWriteTrust = ({ evaluate, store, fsPromises }: McpWriteDependencies) => {
  let recording: Promise<void> = Promise.resolve();
  const recorded = () => recording;

  const coversServer = async ({ assessment, trusted, activationTrusted }: TrustEvaluation, server: string) => {
    const switchedOn = assessment.disabledMcp.get(server);
    if (!switchedOn) return trusted;
    return activationTrusted || await store.has(assessment.repositoryKey, switchedOn);
  };

  const disabledEntries = ({ activation }: ConfigAssessment, server: string) => (
    activation.items.filter((item) => item.disabled && isEntryOf(server)(item))
  );

  const originsOf = (directory: string, entries: FingerprintedTrustItem[]) => Promise.all(entries.map(async ({ source, hash }) => {
    const file = path.resolve(directory, source);
    return JSON.stringify([await fsPromises.realpath(file).catch(() => file), hash]);
  }));

  const refusedMcpUpdate = async (directory: string, server: string, updates: McpEntryUpdate, writtenDirectory: string) => {
    await recorded();
    const requested = await evaluate(directory);
    const written = writtenDirectory === directory ? requested : await evaluate(writtenDirectory);
    const entries = disabledEntries(written.assessment, server);
    const staysDisabled = entries.every(({ afterUpdate }) => afterUpdate?.(updates).disabled);
    if (staysDisabled || await coversServer(written, server)) return null;
    if (await coversServer(requested, server)) {
      const shown = await originsOf(directory, disabledEntries(requested.assessment, server));
      const changed = await originsOf(writtenDirectory, entries);
      if (changed.every((origin) => shown.includes(origin))) return null;
    }
    return requested.assessment.directory;
  };

  const trackMcpWrite = async (directory: string, server: string, changes: McpEntryUpdate) => {
    await recorded();
    const before = await evaluate(directory).catch(() => null);
    if (!before || !await coversServer(before, server)) return null;
    const isServer = isEntryOf(server);
    const { items } = before.assessment.activation;
    const known = new Set(items.map(identityOf));
    const replaced = items.filter(isServer);
    const saved = new Set(replaced.length > 0
      ? replaced.map(({ afterUpdate }) => afterUpdate?.(changes).hash)
      : [savedMcpEntry({}, changes).hash]);
    const othersOf = ({ activation }: ConfigAssessment) => (
      activation.items.filter((item) => !isServer(item)).map(identityOf).sort().join('\n')
    );
    const record = async () => {
      const { assessment } = await evaluate(directory);
      const added = assessment.activation.items.filter((item) => isServer(item) && !known.has(identityOf(item)));
      if (added.length !== 1 || !added.every(({ hash }) => hash !== null && saved.has(hash))) return;
      if (othersOf(assessment) !== othersOf(before.assessment)) return;
      for (const fingerprint of [assessment.fingerprint, assessment.disabledMcp.get(server)]) {
        if (fingerprint) await store.add(assessment.repositoryKey, fingerprint);
      }
    };
    return () => {
      recording = recording.then(record).catch((error) => {
        console.warn('[opencode-trust] Could not record an MCP server saved in Settings:', hasMessage(error) ? error.message ?? error : error);
      });
      return recording;
    };
  };

  return { recorded, coversServer, refusedMcpUpdate, trackMcpWrite };
};
