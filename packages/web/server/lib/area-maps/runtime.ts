import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { isAbsolute, join, posix, relative } from 'node:path';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { CHECK_ID, CORRECTION_MAX, CORRECTIONS_KEPT, MAP_TARGET, MAP_WRITE_MAX, type AreaMap, type Correction, type Learned, type MapPatch } from './contracts.js';
import { covers, createMapGit, type Freshness, type RunGit } from './freshness.js';
import { attachedText, mapParts, mapText, shownMap } from './render.js';
import { createAreaMapStore } from './store.js';

const GENERIC_NAME = /^(?:index|main|mod|readme|types|package|documentation)\./i;
const SHORT_ID = 4;

export interface MapWriter { session: string; model?: string | undefined }
export interface AttachedMaps { text: string; terms: string[] }

const missingArea = (id: string, known: string[]) => `No map of area "${id}" in this project. ${known.length ? `Known areas: ${known.join(', ')}.` : 'It has no area maps yet.'}`;

const factTerms = (id: string, map: AreaMap) => [...(id.length >= SHORT_ID ? [id] : []), ...map.files.flatMap(({ path }) => {
  const parts = path.replace(/\/+$/, '').split('/');
  const name = parts.at(-1) ?? path;
  return GENERIC_NAME.test(name) ? [parts.slice(-2).join('/')] : [name];
})].map((term) => term.toLowerCase());

const assertSize = (id: string, map: AreaMap) => {
  const size = mapText(id, map).length;
  if (size <= MAP_WRITE_MAX) return size;
  const [largest] = Object.entries(mapParts(map)).sort(([, a], [, b]) => b.length - a.length);
  throw new OpenChamberControlError(`The map of ${id} would be ${size} characters. Keep it near ${MAP_TARGET}; more than ${MAP_WRITE_MAX} is refused. Its largest part is ${largest?.[0]}, ${largest?.[1].length} characters. Cut at least ${size - MAP_TARGET}, or split the area in two. Nothing was saved.`, 400);
};

const contentHash = ({ title, files, rules, run, traps, corrections }: AreaMap) => createHash('sha256')
  .update(JSON.stringify([title, files, rules, run, traps, corrections.map(({ kind, text }) => [kind, text])])).digest('hex').slice(0, 16);

const checkIdOf = (map: AreaMap, head: string | null) => `${contentHash(map)}.${head ?? 'none'}`;

const partsSent = ({ files, title, rules, run, traps }: MapPatch) => [files, title, rules, run, traps].some((part) => part !== undefined);

const commitChecked = (id: string, map: AreaMap | null, patch: MapPatch, writer: MapWriter | undefined) => {
  const [, hash, head] = CHECK_ID.exec(patch.checked ?? '') ?? [];
  const refuse = (reason: string) => new OpenChamberControlError(`${reason} Nothing was saved.`, 409);
  if (!writer) throw refuse('checked needs the session that checked the map.');
  if (patch.replace || patch.commit) throw refuse('checked does not go with replace or commit. checkId already names the commit you compared with.');
  if (!map || map.writers?.includes(writer.session)) throw refuse('You wrote part of this map since its last check, so another agent must check it. A checker sends its fixes and checked in one map.write.');
  if (hash !== contentHash(map) || (head === 'none' && map.commit)) throw refuse(`The map of ${id} changed after you read it, or git failed then. Read it again with map.read, check what is new and send the new checkId.`);
  if (map.corrections.length && !partsSent(patch)) throw refuse(`Workers sent ${map.corrections.length} corrections that the map does not hold. Compare them with the code and send checked with the parts they change. If none is right, send traps as they are.`);
  return head === 'none' ? null : head ?? null;
};

const mergeFiles = (current: AreaMap['files'], patch: NonNullable<MapPatch['files']>) => {
  const files = new Map(current.map((file) => [file.path, file]));
  for (const { path, what, remove } of patch) {
    if (remove) files.delete(path);
    else if (what !== undefined) files.set(path, { path, what });
  }
  return [...files.values()];
};

export const assertArea = (areas: string[], { area, missing = [], wrong = [] }: Learned) => {
  if (area || areas.length < 2 || (!missing.length && !wrong.length)) return;
  throw new OpenChamberControlError(`You got several maps. Name the one this is about: map:{area:"${areas[0]}",...}, one of ${areas.join(', ')}`, 400);
};

export function createAreaMaps({ dataDir, runGit, now = Date.now }: { dataDir: string; runGit?: RunGit; now?: () => number }) {
  const store = createAreaMapStore(dataDir);
  const git = createMapGit(runGit);

  const repositoryPath = (root: string, given: string) => {
    const path = posix.normalize((isAbsolute(given) ? relative(root, given) : given).replaceAll('\\', '/')).replace(/\/+$/, '');
    if (!path || path === '.' || path === '..' || path.startsWith('../') || isAbsolute(path)) throw new OpenChamberControlError(`${given} is outside the repository ${root}. Give paths from the repository root`, 400);
    return path;
  };

  const checkedFiles = async ({ root, tracked }: Awaited<ReturnType<typeof git.locate>>, files: NonNullable<MapPatch['files']>) => {
    const checked = files.map((file) => ({ ...file, path: repositoryPath(root, file.path) }));
    const absent: string[] = [];
    for (const { path, remove } of checked) {
      if (!remove && !(existsSync(join(root, path)) && (!tracked || await git.lists(root, path)))) absent.push(path);
    }
    if (absent.length) throw new OpenChamberControlError(`No such file in ${root}: ${absent.slice(0, 10).join(', ')}. Give paths as git spells them, from the repository root, without ignored files, and drop a file from a map with {path,remove:true}. Nothing was saved.`, 400);
    return checked;
  };

  const namedCommit = async (directory: string, ref: string) => {
    const commit = await git.commitOf(directory, ref);
    if (!commit) throw new OpenChamberControlError(`Git does not know the commit ${ref} in ${directory}`, 400);
    return commit;
  };

  const commitAfter = async (directory: string, current: AreaMap | null, patch: MapPatch, files: NonNullable<MapPatch['files']>) => {
    if (patch.commit) return namedCommit(directory, patch.commit);
    const head = await git.commitOf(directory, 'HEAD');
    if (!current || patch.replace) return head;
    const before = await git.freshness(directory, current);
    const all = current.files.every(({ path }) => files.some((file) => file.path === path));
    if (before.state === 'unknown') return all ? head : current.commit;
    const checked = before.state === 'fresh' || before.files.every((changed) => files.some(({ path }) => covers(path, changed)));
    return checked ? head : current.commit;
  };

  const write = async (directory: string, id: string, patch: MapPatch, writer?: MapWriter) => {
    const place = await git.locate(directory);
    const { project } = place;
    const files = await checkedFiles(place, patch.files ?? []);
    const before = store.read(project, id);
    const commit = patch.checked ? commitChecked(id, before, patch, writer) : await commitAfter(directory, before, patch, files);
    let folded: Correction[] = [];
    let size = 0;
    const map = store.change(project, id, (stored) => {
      const current = patch.replace ? null : stored;
      if (patch.checked) commitChecked(id, stored, patch, writer);
      const title = patch.title ?? current?.title;
      const merged = mergeFiles(current?.files ?? [], files);
      if (!title || !merged.length) throw new OpenChamberControlError(`A new map needs title and files. ${missingArea(id, store.ids(project))}`, 400);
      const { rules, run, traps } = patch;
      const rewritten = partsSent(patch);
      folded = rewritten ? stored?.corrections ?? [] : [];
      const earlier = current?.checked && { ...current.checked, edited: current.checked.edited || rewritten };
      const checked = patch.checked && writer ? { by: writer.session, model: writer.model, commit, at: now(), edited: false } : earlier;
      const writers = patch.checked ? [] : current?.writers ?? [];
      const wrote = rewritten && !patch.checked && writer && writer.session !== current?.checked?.by ? [writer.session] : [];
      const next: AreaMap = {
        title, files: merged, rules: rules ?? current?.rules ?? [], run: run ?? current?.run ?? '', traps: traps ?? current?.traps ?? [],
        commit: patch.commit || patch.checked || !stored || stored.commit === before?.commit ? commit : stored.commit,
        updatedAt: now(), corrections: rewritten ? [] : stored?.corrections ?? [],
        writers: [...new Set([...writers, ...wrote])], checked,
      };
      size = assertSize(id, next);
      return next;
    });
    const freshness = await git.freshness(directory, map);
    return {
      area: id, project, title: map.title, files: map.files.length, rules: map.rules.length, traps: map.traps.length,
      characters: size, commit: map.commit, freshness, checked: map.checked ?? null,
      ...(freshness.state !== 'fresh' && map.commit && { note: `Still marked ${freshness.state}: check the files and send their lines, or map:{commit:"HEAD"} when the map already fits them.` }),
      ...(folded.length && { foldedCorrections: folded.map(({ kind, text }) => `${kind}: ${text}`), foldedNote: 'These corrections left the list with this write. Add any the map does not hold yet.' }),
    };
  };

  const read = async (directory: string, id: string) => {
    const { project } = await git.locate(directory);
    const map = store.read(project, id);
    if (!map) throw new OpenChamberControlError(missingArea(id, store.ids(project)), 404);
    return { area: id, project, ...map, checkId: checkIdOf(map, await git.commitOf(directory, 'HEAD')), characters: mapText(id, map).length, freshness: await git.freshness(directory, map) };
  };

  const list = async (directory: string) => {
    const { project } = await git.locate(directory);
    const maps = [];
    for (const { id, map } of store.list(project)) {
      maps.push({ area: id, title: map.title, files: map.files.length, corrections: map.corrections.length, checked: map.checked ?? null, updatedAt: map.updatedAt, freshness: await git.freshness(directory, map) });
    }
    return { project, maps };
  };

  const assertKnown = async (directory: string, areas: string[]) => {
    if (!areas.length) return;
    const { project } = await git.locate(directory);
    const known = store.ids(project);
    const missing = areas.find((id) => !known.includes(id));
    if (missing) throw new OpenChamberControlError(`${missingArea(missing, known)} Nothing was started. Write the map first with map.write, or leave area out.`, 400);
  };

  const attach = async (directory: string, areas: string[], compare = true): Promise<AttachedMaps> => {
    const { project } = await git.locate(directory);
    const shown: string[] = [];
    const absent: string[] = [];
    const terms: string[] = [];
    for (const id of areas) {
      const map = store.read(project, id);
      if (!map) {
        absent.push(missingArea(id, store.ids(project)));
        continue;
      }
      const freshness: Freshness = compare ? await git.freshness(directory, map) : { state: 'unknown' };
      shown.push(shownMap(id, map, freshness));
      terms.push(...factTerms(id, map));
    }
    return { text: shown.length ? attachedText([...shown, ...absent], areas.length > 1) : absent.join('\n'), terms: [...new Set(terms)] };
  };

  const save = (project: string, areas: string[], { area, missing = [], wrong = [] }: Learned, source: string) => {
    if (!missing.length && !wrong.length) return;
    assertArea(areas, { area, missing, wrong });
    const id = area ?? areas[0];
    if (!id) return 'The map part was not saved: no area map came with this work. Name one with map:{area:"id",...} next time.';
    if (!store.read(project, id)) return `The map part was not saved. ${missingArea(id, store.ids(project))}`;
    const at = now();
    const entries = [...wrong.map((text) => ({ kind: 'wrong' as const, text })), ...missing.map((text) => ({ kind: 'missing' as const, text }))]
      .map(({ kind, text }): Correction => ({ kind, text: text.length > CORRECTION_MAX ? `${text.slice(0, CORRECTION_MAX - 1)}…` : text, at, source }));
    store.change(project, id, (current) => {
      if (!current) throw new OpenChamberControlError(missingArea(id, []), 404);
      const kept = current.corrections.filter((old) => !entries.some((entry) => entry.text === old.text));
      return { ...current, corrections: [...entries, ...kept].slice(0, CORRECTIONS_KEPT) };
    });
    return;
  };

  const learn = async (directory: string, areas: string[], learned: Learned, source: string) => save((await git.locate(directory)).project, areas, learned, source);

  const learnFromSession = async (session: string, directory: string, learned: Learned) => {
    const bound = store.bound(session);
    return save(bound?.project ?? (await git.locate(directory)).project, bound?.areas ?? [], learned, session);
  };

  const assertSessionArea = (session: string, learned: Learned) => assertArea(store.bound(session)?.areas ?? [], learned);

  const bind = async (session: string, directory: string, areas: string[]) => store.bind(session, (await git.locate(directory)).project, areas, now());

  return { write, read, list, assertKnown, attach, learn, learnFromSession, assertSessionArea, bind, close: store.close };
}

export type AreaMaps = ReturnType<typeof createAreaMaps>;
