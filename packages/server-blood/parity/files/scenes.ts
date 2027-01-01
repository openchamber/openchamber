// What the scenes ask. All names and contents are invented.
import { filesScenes } from './scenes-files.ts';
import { terminalScenes } from './scenes-terminal.ts';
import { otherScenes } from './scenes-other.ts';

export type Role = 'owner' | 'none' | 'wrong cookie' | 'foreign origin' | 'no origin' | 'device' | 'hub' | 'revoked';
export type Ask = { path: string; method?: string; body?: unknown; raw?: string; bytes?: () => Buffer; type?: string; as?: Role; headers?: Record<string, string>;
  // Values of the answer later steps use as {{name}}.
  keep?: Record<string, string>;
  // Fields that hold a value of this machine, such as an inode or a process id.
  loose?: string[];
  // The order of lists in the answer is not promised: it is the order of the folder on disk.
  sorted?: boolean;
  // Send the body in chunks of this size, without a length.
  pieces?: number;
  // Hang up before the body ends, or after this many bytes of the answer.
  leave?: boolean; stopAfter?: number;
  later?: string; pause?: number };
export type Step = Ask | { answer: string } | { together: Ask[] } | { sh: string } | { sleep: number }
  | { open: string; to: string; as?: Role; headers?: Record<string, string> }
  | { say: string; frames?: unknown[]; text?: string; bytes?: string }
  // Waits until the text of the frames matches, then compares everything since the last look.
  | { hear: string; until?: string; ms?: number; more?: number; only?: string[] }
  | { shut: string; rude?: boolean }
  // An event stream over HTTP, and its next event of this type. Without a type the next one is taken.
  | { stream: string; to: string; as?: Role } | { take: string; type?: string; keep?: Record<string, string> };
export type Content = string | null | { link: string } | { base64: string } | { make: () => Buffer };
export type Scene = { id: string; steps: Step[]; files?: Record<string, Content>; modes?: Record<string, number>; git?: boolean; sh?: string };

export const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const pattern = (size: number) => { const out = Buffer.alloc(size); for (let i = 0; i < size; i += 1) out[i] = (i * 31 + (i >> 8)) & 255; return out; };
export const fixture: Record<string, Content> = {
  'project/opencode.json': '{}',
  // A file of the profile. The servers fill in settings.json themselves, and a broken one changes every later scene.
  'data/kept.json': '{"kept":true}\n',
  'project/src/app.ts': "export const answer = 42;\n// needle here\n",
  'project/src/util/deep.txt': 'deep needle\n',
  'project/src/Zeta.ts': 'zeta\n', 'project/src/alpha.ts': 'alpha\n',
  'project/docs/Нотатки (1).md': '# Нотатки\n\nneedle і голка\n',
  'project/docs/page.html': '<!doctype html><html><head><title>Page</title></head><body><img src="pic.png"></body></html>',
  'project/docs/pic.png': { base64: PNG },
  'project/docs/pic.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  'project/docs/data.xml': '<a/>', 'project/docs/page.xhtml': '<html xmlns="http://www.w3.org/1999/xhtml"/>',
  'project/docs/run.js': 'let a = 1;\n', 'project/docs/style.css': 'a{}', 'project/docs/table.csv': 'a,b\n1,2\n', 'project/docs/noext': 'plain',
  'project/.hidden/inner.txt': 'hidden needle\n', 'project/.dotfile': 'dot\n',
  'project/.gitignore': 'ignored/\n*.log\n', 'project/ignored/inside.txt': 'ignored needle\n', 'project/noise.log': 'log needle\n',
  'project/empty/': '', 'project/empty.txt': '',
  'project/latin.txt': { base64: Buffer.from('caf\xe9 \x93quoted\x94\n', 'latin1').toString('base64') },
  'project/marked.txt': '\uFEFFwith a mark\n',
  'project/binary.bin': { make: () => pattern(1000) },
  'project/link-file': { link: 'src/app.ts' }, 'project/link-folder': { link: 'src' },
  'project/link-out': { link: '/p/out' }, 'project/link-out-file': { link: '/p/out/secret.txt' }, 'project/link-relative-out': { link: '../out/secret.txt' },
  'project/link-nowhere': { link: 'missing.txt' }, 'project/link-nowhere-out': { link: '/p/out/new.txt' },
  'project/loop': { link: 'loop' },
  'out/secret.txt': 'outside text\n', 'out/folder/inner.txt': 'outside inner\n',
  'data/chats/2026-01-02/session-abc/note.txt': 'chat note\n',
  'home/inside/file.txt': 'in home\n',
};
export const enc = encodeURIComponent;
export const scenes: Scene[] = [...filesScenes, ...terminalScenes, ...otherScenes];
