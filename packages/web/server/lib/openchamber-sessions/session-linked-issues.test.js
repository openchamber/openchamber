import { describe, expect, test } from 'bun:test';
import { buildExtensionLinksPatch, buildLinkedIssuesPatch, parseExtensionLinkOperation, parseLinkOperation } from './session-linked-issues.js';

const issue = (overrides = {}) => ({
  id: 'owner/repo#12',
  number: 12,
  title: 'Rail badge count',
  url: 'https://github.com/owner/repo/issues/12',
  kind: 'issue',
  author: 'someone',
  linkedAt: 1,
  ...overrides,
});

const stored = { openchamber: { linked_issues: [issue()], goal: { status: 'active' } }, other: 1 };

describe('parseLinkOperation', () => {
  test('accepts one entry to link or unlink and keeps the snapshot fields', () => {
    const entry = { id: 'guest:linear:ENG-1', title: 'Spec', url: 'https://linear.app/x', kind: 'guest', thread: 'pull', data: { deep: true } };
    expect(parseLinkOperation({ entries: [entry], linked: true })).toEqual({ ok: true, entries: [entry], linked: true });
    expect(parseLinkOperation({ entries: [issue()], linked: false }).linked).toBe(false);
  });

  test('rejects what identity or the list cannot use', () => {
    expect(parseLinkOperation({ entries: [issue()], linked: 'yes' }).ok).toBe(false);
    expect(parseLinkOperation({ entries: issue(), linked: true }).ok).toBe(false);
    expect(parseLinkOperation({ entries: [{ ...issue(), id: '' }], linked: true }).ok).toBe(false);
    expect(parseLinkOperation({ entries: [{ ...issue(), title: undefined }], linked: true }).ok).toBe(false);
    expect(parseLinkOperation({ entries: [{ ...issue(), url: 7 }], linked: true }).ok).toBe(false);
    expect(parseLinkOperation({ entries: [{ ...issue(), kind: 'tweet' }], linked: true }).ok).toBe(false);
    expect(parseLinkOperation({ linked: true }).ok).toBe(false);
    expect(parseLinkOperation(undefined).ok).toBe(false);
  });
});

describe('buildLinkedIssuesPatch', () => {
  test('appending keeps the entries already on the record and the sibling metadata', () => {
    const patch = buildLinkedIssuesPatch(stored, [issue({ id: 'linear:ENG-1', number: undefined, url: 'https://linear.app/x', kind: 'linear' })], true);
    expect(patch.openchamber.linked_issues.map((entry) => entry.id)).toEqual(['owner/repo#12', 'linear:ENG-1']);
    expect(patch.openchamber.goal).toBeUndefined();
    // The patch carries only the list: the merge keeps the rest of the record.
    expect(Object.keys(patch.openchamber)).toEqual(['linked_issues']);
  });

  test('a tracker entry is accepted and takes the place of the legacy Linear entry with its id', () => {
    const legacy = { id: 'linear:ENG-1', identifier: 'ENG-1', title: 'Spec', url: 'https://linear.app/x/issue/ENG-1', kind: 'linear', linkedAt: 1 };
    const tracker = { ...legacy, kind: 'tracker', provider: 'linear', linkedAt: 2 };
    const operation = parseLinkOperation({ entries: [tracker], linked: true });
    expect(operation.ok).toBe(true);
    const patch = buildLinkedIssuesPatch({ openchamber: { linked_issues: [legacy] } }, operation.entries, true);
    expect(patch.openchamber.linked_issues).toEqual([tracker]);
  });

  test('re-linking refreshes the entry and moves it to the end', () => {
    const other = issue({ id: 'owner/repo#7', number: 7, url: 'https://github.com/owner/repo/issues/7' });
    const metadata = { openchamber: { linked_issues: [issue(), other] } };
    const patch = buildLinkedIssuesPatch(metadata, [issue({ title: 'Rail badge count (fixed)' })], true);
    expect(patch.openchamber.linked_issues).toEqual([
      other,
      issue({ title: 'Rail badge count (fixed)' }),
    ]);
  });

  test('unlinking removes by id', () => {
    const patch = buildLinkedIssuesPatch(stored, [issue()], false);
    expect(patch.openchamber.linked_issues).toEqual([]);
  });

  test('a stored unlink candidate needs only its id when the id matches', () => {
    expect(buildLinkedIssuesPatch(stored, [{ id: 'owner/repo#12' }], false).openchamber.linked_issues).toEqual([]);
  });

  test('a malformed repository candidate still fails when number matching needs its missing url', () => {
    expect(() => buildLinkedIssuesPatch(stored, [{ id: 'legacy', kind: 'issue', number: 12 }], false))
      .toThrow(new TypeError("Cannot read properties of undefined (reading 'trim')"));
  });

  test('a repository entry stored before ids carried the host is removed by kind, number and address', () => {
    const legacy = {
      id: 'team/repo#12',
      number: 12,
      title: 'Old',
      // Whitespace, a trailing slash and casing the writer did not normalize.
      url: ' https://GitLab.com/team/repo/-/issues/12/ ',
      kind: 'issue',
      linkedAt: 1,
    };
    const metadata = { openchamber: { linked_issues: [legacy] } };
    const unlink = buildLinkedIssuesPatch(metadata, [issue({ url: 'https://gitlab.com/team/repo/-/issues/12' })], false);
    expect(unlink.openchamber.linked_issues).toEqual([]);

    // The fallback never crosses kinds: a pull request with the same number
    // and address shape is a different thread, so unlinking it changes
    // nothing.
    const pull = buildLinkedIssuesPatch(
      metadata,
      [issue({ url: 'https://gitlab.com/team/repo/-/issues/12', kind: 'pull' })],
      false,
    );
    expect(pull).toBeNull();
  });

  test('an operation that changes nothing writes nothing', () => {
    expect(buildLinkedIssuesPatch(stored, [issue()], true)).toBeNull();
    expect(buildLinkedIssuesPatch({}, [issue()], false)).toBeNull();
    expect(buildLinkedIssuesPatch(stored, [], true)).toBeNull();
    // An entry already last, identical in every field: appending it again is
    // the same list.
    const last = { openchamber: { linked_issues: [issue()] } };
    expect(buildLinkedIssuesPatch(last, [issue()], true)).toBeNull();
  });

  test('a record without links is treated as an empty list', () => {
    expect(buildLinkedIssuesPatch({}, [issue()], true).openchamber.linked_issues).toEqual([issue()]);
    expect(buildLinkedIssuesPatch({ openchamber: {} }, [issue()], true).openchamber.linked_issues).toEqual([issue()]);
  });

  test('a batch applies every entry in one pass', () => {
    const second = issue({ id: 'owner/repo#13', number: 13, url: 'https://github.com/owner/repo/issues/13' });
    const patch = buildLinkedIssuesPatch(stored, [issue(), second, issue({ title: 'Again' })], true);
    expect(patch.openchamber.linked_issues).toEqual([second, issue({ title: 'Again' })]);
  });
});

describe('extension links', () => {
  const extension = { id: 'tasknotes', storageId: 'store-1' };
  const owner = { sessionId: 's1', storageId: 'store-1' };
  const note = (identifier, url) => ({ id: identifier, identifier, title: identifier, url, kind: 'guest', linkedAt: 1 });
  const link = (entry) => parseExtensionLinkOperation({ operation: 'link', extension, entry });
  const unlink = (url) => parseExtensionLinkOperation({ operation: 'unlink', extension, url });

  test('an extension links and unlinks a durable app link, never a script or file address', () => {
    expect(link(note('a', 'obsidian://open?vault=V&file=A')).success).toBe(true);
    expect(link(note('a', 'https://tasks.example.com/a')).success).toBe(true);
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'openchamber://session/1', 'not a url']) {
      expect(link(note('a', url)).success).toBe(false);
      expect(unlink(url).success).toBe(false);
    }
  });

  test('unlinking one app link removes only that link', () => {
    let metadata = {};
    for (const [identifier, url] of [['a', 'obsidian://open?vault=V&file=A'], ['b', 'obsidian://open?vault=V&file=B']]) {
      const parsed = link(note(identifier, url));
      metadata = buildExtensionLinksPatch(metadata, parsed.data, owner);
    }
    expect(metadata.openchamber.linked_issues).toHaveLength(2);
    const patch = buildExtensionLinksPatch(metadata, unlink('obsidian://open?vault=V&file=A').data, owner);
    expect(patch.openchamber.linked_issues.map((entry) => entry.url)).toEqual(['obsidian://open?vault=V&file=B']);
  });

  test('stores a machine panel provider key and canonical link id without duplicating it', () => {
    const panel = 'node:abcdef123456:tasknotes';
    const request = { ...note('a', 'obsidian://open?vault=V&file=A'), providerId: panel };
    const parsed = link(request);
    expect(parsed.success).toBe(true);
    let metadata = buildExtensionLinksPatch({}, parsed.data, owner);
    expect(metadata.openchamber.linked_issues).toMatchObject([{
      id: `guest:${panel}:a`, providerId: panel, identifier: 'a', extensionLinkOwner: owner,
    }]);
    expect(buildExtensionLinksPatch(metadata, parsed.data, owner)).toBeNull();

    const legacy = {
      ...note('a', 'obsidian://open?vault=V&file=A'),
      id: 'guest:tasknotes:a', providerId: 'tasknotes', extensionLinkOwner: owner,
    };
    const migrated = buildExtensionLinksPatch({ openchamber: { linked_issues: [legacy] } }, parsed.data, owner);
    expect(migrated.openchamber.linked_issues).toMatchObject([{
      id: `guest:${panel}:a`, providerId: panel, extensionLinkOwner: owner,
    }]);
  });
});
