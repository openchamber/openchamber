import { expect, test } from 'bun:test';

import { isCompleteImageVersions, withImageMimeType } from './useDiffViewComparisons';

const STORED = 'data:application/octet-stream;base64,b3JpZ2luYWw=';

test('a stored image version carries the image media type', () => {
  expect(withImageMimeType(STORED, 'shot.png')).toBe('data:image/png;base64,b3JpZ2luYWw=');
  expect(withImageMimeType(STORED, 'logo.svg')).toBe('data:image/svg+xml;base64,b3JpZ2luYWw=');
});

test('a stored office document version keeps its stored media type', () => {
  expect(withImageMimeType(STORED, 'report.docx')).toBe(STORED);
  expect(withImageMimeType('data:image/png;base64,b3JpZ2luYWw=', 'shot.png')).toBe('data:image/png;base64,b3JpZ2luYWw=');
});

test('one image side is enough only for an added or deleted file', () => {
  const added = { original: '', modified: STORED };
  const deleted = { original: STORED, modified: '' };
  expect(isCompleteImageVersions(added, 'A')).toBe(true);
  expect(isCompleteImageVersions(deleted, 'D')).toBe(true);
  for (const status of ['M', 'R', undefined]) {
    expect(isCompleteImageVersions(added, status)).toBe(false);
    expect(isCompleteImageVersions(deleted, status)).toBe(false);
    expect(isCompleteImageVersions({ original: STORED, modified: STORED }, status)).toBe(true);
  }
  expect(isCompleteImageVersions({ original: 'text', modified: STORED }, 'A')).toBe(false);
});
