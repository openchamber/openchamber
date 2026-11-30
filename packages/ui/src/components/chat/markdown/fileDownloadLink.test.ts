import { expect, test } from 'bun:test';

import { parseFileDownloadLink } from './fileDownloadLink';

const PACKAGED_WINDOW = 'openchamber-ui://app/index.html';

test('a download link on the window origin keeps its file and outside-workspace grant', () => {
  expect(parseFileDownloadLink('/api/fs/raw?path=%2Ftmp%2Freport.md&download=true&allowOutsideWorkspace=true&outsideFileGrant=g1', PACKAGED_WINDOW))
    .toEqual({ path: '/tmp/report.md', allowOutsideWorkspace: true, outsideFileGrant: 'g1' });
  expect(parseFileDownloadLink('http://localhost:5173/api/fs/raw?path=report.md&download=true', 'http://localhost:5173/'))
    .toEqual({ path: 'report.md', allowOutsideWorkspace: false });
});

test('links that are not downloads from this window are not file downloads', () => {
  for (const href of [
    '/api/fs/raw?path=%2Ftmp%2Freport.md',
    '/api/fs/raw?download=true',
    '/api/fs/read?path=%2Ftmp%2Freport.md&download=true',
    'https://elsewhere.example.test/api/fs/raw?path=%2Ftmp%2Freport.md&download=true',
    'http://localhost:4000/api/fs/raw?path=%2Ftmp%2Freport.md&download=true',
  ]) {
    expect(parseFileDownloadLink(href, PACKAGED_WINDOW)).toBeNull();
  }
  expect(parseFileDownloadLink('http://localhost:4000/api/fs/raw?path=a&download=true', 'http://localhost:5173/')).toBeNull();
});
