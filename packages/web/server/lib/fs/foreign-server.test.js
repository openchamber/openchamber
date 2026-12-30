import express from 'express';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createSettingsNormalizationRuntime } from '../settings/settings-normalization-runtime.js';
import { createForeignServerRefusal, knownFoldersReader } from './foreign-server.js';

const EVIL = '//evil.example/share/a.png';
const IMAGE = { 'sec-fetch-dest': 'image' };

const serve = ({ known = ['C:\\work\\app'], canonical = {}, granted = false, platformPath = path.win32 } = {}) => {
  const disk = vi.fn();
  const app = express();
  app.use('/api', express.json(), createForeignServerRefusal({
    path: { sep: platformPath.sep, resolve: (target) => (target === '.' ? 'C:\\server' : platformPath.resolve(target)) },
    normalizeDirectoryPath: createSettingsNormalizationRuntime({ os, path: platformPath, processLike: { platform: 'win32' } }).normalizeDirectoryPath,
    readKnownFolders: async () => known,
    canonicalFolder: async (folder) => canonical[folder] ?? folder,
    isGrantedPath: () => granted,
  }), (_req, res) => {
    disk();
    res.json({});
  });
  const send = async (route, { query = {}, headers = {}, body } = {}) => {
    const call = body ? request(app).post(route).send(body) : request(app).get(route);
    const { status } = await call.query(query).set(headers);
    return { status, disk: disk.mock.calls.length };
  };
  return send;
};

const refused = { status: 400, disk: 0 };
const passed = { status: 200, disk: 1 };

describe('a file on a foreign network server', () => {
  it.each(['stat', 'read', 'raw', 'RAW', 'raw/'])('is refused by %s before the disk is touched', async (route) => {
    await expect(serve()(`/api/fs/${route}`, { query: { path: EVIL, allowOutsideWorkspace: 'true' } })).resolves.toEqual(refused);
  });

  it.each([
    '\\\\evil.example\\share\\a.png',
    ' //evil.example/share/a.png',
    '"//evil.example/share/a.png"',
    "'//evil.example/share/a.png'",
    ` "'//evil.example/share/a.png'" `,
    '/\\evil.example/share/a.png',
    '//?/UNC/evil.example/share/a.png',
    '//./UNC/evil.example/share/a.png',
    '//nas.evil.example/share/a.png',
  ])('is refused when spelled %s', async (target) => {
    await expect(serve({ known: ['//nas/work'] })('/api/fs/raw', { query: { path: target } })).resolves.toEqual(refused);
  });

  it('is refused for a preview, a repeated path and a folder named by the address itself', async () => {
    await expect(serve()('/api/fs/preview', { body: { path: EVIL } })).resolves.toEqual(refused);
    await expect(serve()('/api/fs/raw', { query: { path: ['a.png', EVIL] } })).resolves.toEqual(refused);
    await expect(serve()('/api/fs/raw', { query: { path: 'a.png', directory: '//evil.example/share' } })).resolves.toEqual(refused);
    await expect(serve()('/api/fs/raw', { query: { path: 'a.png', directory: '"//evil.example/share"' } })).resolves.toEqual(refused);
    await expect(serve()('/api/fs/raw', { query: { path: 'a.png', directory: "'//evil.example/share'" } })).resolves.toEqual(refused);
  });

  it.each([
    ['a picture', IMAGE],
    ['a followed link', { 'sec-fetch-dest': 'document' }],
    ['a picture over plain http', { accept: 'image/avif,image/webp,*/*;q=0.8' }],
    ['a script of an HTML preview', { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'no-cors' }],
    ['a script of an HTML preview that asks for the answer', { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', origin: 'null', 'x-opencode-directory': '//evil.example/share' }],
    ['a video over plain http', { accept: '*/*', range: 'bytes=0-' }],
  ])('is refused on every route when %s names it', async (_name, headers) => {
    await expect(serve()('/api/fs/list', { query: { path: EVIL }, headers })).resolves.toEqual(refused);
    await expect(serve()('/api/git/status', { query: { directory: EVIL }, headers })).resolves.toEqual(refused);
  });
});

describe('a network server the user works with', () => {
  const nas = '//NAS/work/a.png';

  it('stays open for its projects, also from a picture', async () => {
    await expect(serve({ known: ['//nas/work'] })('/api/fs/raw', { query: { path: nas }, headers: IMAGE })).resolves.toEqual(passed);
  });

  it('stays open for a project on a mapped drive', async () => {
    await expect(serve({ known: ['Z:/app'], canonical: { 'Z:/app': '\\\\nas\\work\\app' } })('/api/fs/raw', { query: { path: nas } })).resolves.toEqual(passed);
  });

  it('stays open for the folder the app sends in its header', async () => {
    await expect(serve()('/api/fs/read', { query: { path: nas }, headers: { 'x-opencode-directory': encodeURIComponent('//nas/work') } })).resolves.toEqual(passed);
  });

  it('stays open for a file picked in the system dialog', async () => {
    await expect(serve({ granted: true })('/api/fs/read', { query: { path: nas, outsideFileGrant: 'g1' } })).resolves.toEqual(passed);
  });

  it.each(['//wsl$/Ubuntu/home/me/a.png', '\\\\wsl.localhost\\Ubuntu\\home\\me\\a.png', '//WSL.LOCALHOST/Ubuntu/a.png'])('stays open for WSL on this machine, spelled %s', async (target) => {
    await expect(serve()('/api/fs/raw', { query: { path: target }, headers: IMAGE })).resolves.toEqual(passed);
    await expect(serve({ known: ['//wsl$/Ubuntu/home/me'] })('/api/fs/read', { query: { path: target } })).resolves.toEqual(passed);
  });

  it.each(['//wsl$.evil.example/share/a.png', '//wsl.localhost.evil.example/share/a.png', '//wsl/share/a.png', '//wsl$/../evil.example/a.png'])('does not take %s for WSL', async (target) => {
    await expect(serve()('/api/fs/raw', { query: { path: target } })).resolves.toEqual(refused);
  });

  it('can be browsed by the app before it holds a project', async () => {
    await expect(serve()('/api/fs/list', { query: { path: '//nas/work' }, headers: { 'sec-fetch-dest': 'empty' } })).resolves.toEqual(passed);
  });
});

it('leaves local files and other systems alone', async () => {
  await expect(serve()('/api/fs/raw', { query: { path: 'C:\\tmp\\report.md', allowOutsideWorkspace: 'true' } })).resolves.toEqual(passed);
  await expect(serve({ platformPath: path.posix })('/api/fs/raw', { query: { path: EVIL } })).resolves.toEqual(passed);
});

it('knows the projects and the last folder of the settings, whatever else they hold', async () => {
  const folders = await knownFoldersReader({ OPENCHAMBER_DATA_DIR: ' ' }, async () => ({
    lastDirectory: '//nas/last', projects: [{ id: 'a', path: '//nas/work' }, null, { id: 'b' }],
  }))();
  expect(folders).toEqual([os.homedir(), '//nas/last', '//nas/work']);
  await expect(knownFoldersReader({}, async () => ({}))()).resolves.toEqual([os.homedir()]);
});
