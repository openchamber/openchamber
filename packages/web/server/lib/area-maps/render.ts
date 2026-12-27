import { MAP_SHOWN_MAX, type AreaMap } from './contracts.js';
import type { Freshness } from './freshness.js';

const CHANGED_NAMES_MAX = 600;

const block = (title: string, lines: string[]) => (lines.length ? `${title}\n${lines.map((line) => `- ${line}`).join('\n')}` : '');

export const mapParts = (map: Pick<AreaMap, 'files' | 'rules' | 'run' | 'traps'>) => ({
  files: block('Files, from the repository root:', map.files.map(({ path, what }) => `${path}: ${what}`)),
  rules: block('Rules, quoted from their source:', map.rules.map(({ text, source }) => `"${text}" (${source})`)),
  run: map.run ? `Run and check: ${map.run}` : '',
  traps: block('Traps:', map.traps),
});

export const mapText = (id: string, map: AreaMap) => {
  const { files, rules, run, traps } = mapParts(map);
  const written = `${map.commit ? `commit ${map.commit.slice(0, 10)}, ` : ''}${new Date(map.updatedAt).toISOString().slice(0, 10)}`;
  return [`Area ${id}: ${map.title} (${written})`, files, rules, run, traps].filter(Boolean).join('\n');
};

const freshnessLine = (id: string, commit: string | null, freshness: Freshness) => {
  if (freshness.state === 'fresh') return '';
  if (freshness.state === 'unknown') return `Freshness unknown: this map was not compared with the code in your folder. ${commit ? `Run git diff --name-only ${commit.slice(0, 10)} HEAD to see what changed, or check` : 'Check'} a file before you rely on its line.`;
  const names: string[] = [];
  let left = CHANGED_NAMES_MAX;
  for (const file of freshness.files) {
    left -= file.length + 2;
    if (left < 0) break;
    names.push(file);
  }
  const more = freshness.files.length - names.length;
  const listed = [names.join(', '), more ? `${more} more` : ''].filter(Boolean).join(' and ');
  return `Changed since this map was written: ${listed}. Check these files, then correct the map with map.write {area:"${id}",map:{files:[{path,what}]}}.`;
};

const checkLine = ({ checked }: AreaMap) => {
  if (!checked) return 'Unchecked: no other agent compared this map with the code. Use it to find files. Before you build on what it says, confirm that line in the code or the quoted source.';
  const by = checked.model ? `another agent (${checked.model})` : 'another agent';
  return `Checked against the code${checked.commit ? ` of commit ${checked.commit.slice(0, 10)}` : ''} by ${by}${checked.edited ? '. Parts were edited since, so confirm a line before you build on it' : ''}.`;
};

export const shownMap = (id: string, map: AreaMap, freshness: Freshness) => {
  const lines = [mapText(id, map), checkLine(map), freshnessLine(id, map.commit, freshness)].filter(Boolean);
  if (!map.corrections.length) return lines.join('\n');
  const heading = 'Corrections from earlier workers, newest first:';
  const reserved = 60;
  let left = MAP_SHOWN_MAX - lines.join('\n').length - heading.length - reserved;
  const shown: string[] = [];
  for (const { kind, text } of map.corrections) {
    const entry = `- ${kind}: ${text}`;
    left -= entry.length + 1;
    if (left < 0) break;
    shown.push(entry);
  }
  const more = map.corrections.length - shown.length;
  return [...lines, heading, ...shown, ...(more ? [`${more} more: map.read`] : [])].join('\n');
};

export const attachedText = (maps: string[], several: boolean) => [
  'Map of your area, written by earlier agents. Start from its files instead of searching the project. Where a map is checked and was not edited since, do not reread the sources of the rules it quotes. Your assignment and the code win where they differ from it.',
  `In your final report, if openchamber_report lists map, say what the map lacked or had wrong: map:{${several ? 'area:"id",' : ''}missing:["..."],wrong:["..."]}, one short line each. Leave it out when the map was enough.`,
  ...maps,
].join('\n');
