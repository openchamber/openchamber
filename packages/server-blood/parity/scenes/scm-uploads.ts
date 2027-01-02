// Files attached to a pull request go through the server as they come: whole, in part, asked for their size only,
// broken off on the way, and larger than the server wants to hold.
import type { Answer, Scene, Step, World } from '../scm/build.ts';
import github from './scm-github.ts';
import gitlab from './scm-gitlab.ts';

const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(9_000, 'picture ')]).toString('base64');
const size = Buffer.from(png, 'base64').length;
const code = (url: string) => Buffer.from(url).toString('base64url');
const asset = 'https://github.com/user-attachments/assets/00000000-0000-4000-8000-000000000001';
const raw = 'https://raw.githubusercontent.com/acme/widget/main/docs/a.png';
const typed = { 'content-type': 'image/png' }, sized = { ...typed, 'content-length': String(size) };
const part: Answer = { status: 206, base64: Buffer.from(png, 'base64').subarray(0, 100).toString('base64'), headers: { ...typed, 'content-length': '100', 'content-range': `bytes 0-99/${size}`, 'accept-ranges': 'bytes' } };
const big: Answer = { text: 'x'.repeat(1_500_000), headers: typed };
const cases: [name: string, answer: Answer, step?: Partial<Step>][] = [
  ['whole', { base64: png, headers: { ...sized, etag: '"one"', 'last-modified': 'Thu, 01 Jan 2026 00:00:00 GMT', 'accept-ranges': 'bytes' } }], ['without a size', { base64: png, headers: typed }], ['a part', part, { headers: { range: 'bytes=0-99' } }],
  ['only the head', { base64: png, headers: sized }, { method: 'HEAD' }], ['empty', { text: '', headers: typed }], ['broken off', { base64: png, headers: { ...typed, 'content-length': '900000' }, part: true }],
  ['of no known kind', { base64: png, headers: { 'content-type': 'application/octet-stream' } }], ['a page', { text: '<p>no</p>', headers: { 'content-type': 'text/html' } }], ['large', big],
  ['twenty-two seconds long', { base64: png, headers: typed, slow: 22_000 }]];
const made = (from: Scene[], name: string, service: string, turn: (target: string) => string, world: (answer: Answer) => World): Scene[] => {
  const one = from.find((item) => item.name === name)!;
  return cases.filter(([what]) => what === 'large' ? service === 'gitlab' : !what.startsWith('twenty') || service === 'github').map(([what, answer, step]) => ({ ...one, name: `${service} attachment: ${what}`, world: { ...one.world, ...world(answer) },
    steps: [one.steps[0]!, { ...one.steps[1]!, target: turn(one.steps[1]!.target), ...step }] }));
};
const to = (url: string) => (target: string) => target.replace(/uploads\/[^?]*/, `uploads/${code(url)}/a.png`);
export default [
  ...made(gitlab, 'gitlab: an upload', 'gitlab', (target) => target, (answer) => ({ 'GET https://gitlab.com/api/v4/projects/10/uploads/0123456789abcdef/a.png': answer })),
  ...made(github, 'github: an upload', 'github', to(asset), (answer) => ({ [`GET ${asset}`]: { status: 302, headers: { location: 'https://raw.githubusercontent.com/signed/a.png?token=x' } }, 'GET https://raw.githubusercontent.com/signed/a.png?token=x': answer })),
  ...made(github, 'github: an upload', 'github, by its path', to(raw), (answer) => ({ 'GET https://api.github.com/repos/acme/widget/contents/docs/a.png?ref=main': { ...answer, headers: { ...answer.headers, 'content-type': 'application/vnd.github.raw' } } })),
] as Scene[];
