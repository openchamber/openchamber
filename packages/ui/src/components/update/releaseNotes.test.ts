import { describe, expect, test } from 'bun:test';
import { parseReleaseNotesMarkdown } from './releaseNotes';

describe('parseReleaseNotesMarkdown', () => {
  test('keeps notes readable when a drawing is invalid and accepts only themed paths', () => {
    const notes = (d: string) => parseReleaseNotesMarkdown(`<!--oc-art:{"icons":["mic"],"paths":[{"d":"${d}"}]}-->\n**Talk**\n### New\n- **Voice:** speak.`);
    expect(notes('M0 0h20')?.presentation?.icons).toEqual(['mic']);
    expect(notes('url(bad)')?.presentation).toBeUndefined();
    expect(notes('url(bad)')?.title).toBe('Talk');
  });
  test('reads the title, intro and groups the server writes for a release', () => {
    expect(parseReleaseNotesMarkdown('**Comments everywhere**\n\nA short intro.\n\n### New\n\n- **Comments:** on code.\n\n### Fixes\n\n- Chat: no freeze (thanks to @someone).\n- Git: faster.')).toEqual({
      title: 'Comments everywhere',
      intro: 'A short intro.',
      groups: [
        { key: 'new', bullets: ['**Comments:** on code.'] },
        { key: 'fixes', bullets: ['Chat: no freeze (thanks to @someone).', 'Git: faster.'] },
      ],
    });
  });

  test('a release without a title starts with its groups', () => {
    expect(parseReleaseNotesMarkdown('### Improvements\n\n- Faster.')).toEqual({ title: null, intro: null, groups: [{ key: 'improvements', bullets: ['Faster.'] }] });
  });

  test('other Markdown stays Markdown', () => {
    expect(parseReleaseNotesMarkdown('See release notes at https://github.com/openchamber/openchamber/releases')).toBe(null);
    expect(parseReleaseNotesMarkdown('### Highlights\n\n- Something.')).toBe(null);
    expect(parseReleaseNotesMarkdown('### New\n\nA paragraph under a group.')).toBe(null);
  });
});
