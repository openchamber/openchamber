import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const dir = await fs.mkdtemp(path.join(tmpdir(), 'inspect-'));
const directory = path.join(dir, 'workspace');
async function exercise(root) {
  const { inspectLocalImage } = await import(pathToFileURL(path.resolve(root, 'lib/markdown-image-grants/inspect-image.js')));
  const inspect = source => inspectLocalImage({ source, directory, fsPromises: fs, path });
  const rows = await Promise.all(['pic%20name.png?v=2', '../out.gif', 'link.png', 'movie.mp4', 'fake.jpg', 'missing',
    'file://example.org/a.png', '//other-host/path', pathToFileURL(path.join(directory, 'pic name.png')).href].map(inspect));
  assert.equal(rows[1].outsideWorkspace, true);
  assert.equal(rows[2].status, 'error');
  assert.equal(rows[3].status, 'ready');
  assert.equal(rows[4].status, 'error');
  assert.equal(rows[5].status, 'missing');
  return rows;
}
try {
  await fs.mkdir(directory);
  await fs.writeFile(path.join(directory, 'pic name.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  await fs.writeFile(path.join(dir, 'out.gif'), 'GIF89a');
  await fs.symlink('../out.gif', path.join(directory, 'link.png'));
  await fs.writeFile(path.join(directory, 'movie.mp4'), '0000ftyp');
  await fs.writeFile(path.join(directory, 'fake.jpg'), '0000ftyp');
  assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
} finally { await fs.rm(dir, { recursive: true, force: true }); }
console.log('Image and movie signatures, canonical workspace boundaries, links and network hosts match');
