import { describe, expect, test } from 'bun:test';
import {
  WORK_STATUS_SECTION_IDS,
  WORK_STATUS_SECTION_LABEL_KEYS,
  areAllWorkStatusSectionsHidden,
  getWorkStatusPanelPresentation,
  isWorkStatusSectionVisible,
  resolveWorkStatusSectionOrder,
  sanitizeWorkStatusHiddenSections,
  sanitizeWorkStatusSectionOrder,
} from './sections';

describe('section registry', () => {
  test('restores defaults for missing or empty saved order', () => {
    for (const value of [undefined, null, []]) {
      expect(sanitizeWorkStatusSectionOrder(value)).toEqual([...WORK_STATUS_SECTION_IDS]);
    }
  });

  test('preserves chosen positions and appends missing sections once', () => {
    const order = sanitizeWorkStatusSectionOrder(['pinned', 'repository', 'pinned', 'obsolete', 'session']);
    expect(order).toEqual(['pinned', 'repository', 'session', 'recap', 'usage', 'contextSources', 'telemetry', 'subagents', 'tasks', 'workflows', 'mcp']);
    // Tasks, added later, goes after Subagents wherever the user put it.
    expect(sanitizeWorkStatusSectionOrder(['subagents', 'session', 'repository', 'usage', 'contextSources', 'telemetry', 'workflows', 'mcp', 'pinned']))
      .toEqual(['subagents', 'tasks', 'session', 'repository', 'recap', 'usage', 'contextSources', 'telemetry', 'workflows', 'mcp', 'pinned']);
    expect(sanitizeWorkStatusSectionOrder(JSON.parse(JSON.stringify(order)))).toEqual(order);
  });

  test('a saved old default follows Context sources up, however the later sections were appended', () => {
    const moved = ['session', 'repository', 'recap', 'usage', 'contextSources', 'telemetry', 'subagents', 'workflows', 'mcp', 'pinned'];
    const savedDefault = ['session', 'repository', 'usage', 'telemetry', 'subagents', 'workflows', 'mcp', 'pinned', 'contextSources'];
    const withTasks = (order: string[]) => order.flatMap((id) => (id === 'subagents' ? ['subagents', 'tasks'] : [id]));
    expect(sanitizeWorkStatusSectionOrder(savedDefault, false)).toEqual(withTasks(moved));
    expect(sanitizeWorkStatusSectionOrder(withTasks(moved), false)).toEqual(withTasks(moved));
    expect(sanitizeWorkStatusSectionOrder(['session', 'repository', 'usage', 'subagents', 'mcp', 'pinned', 'contextSources', 'telemetry', 'workflows'], false))
      .toEqual(['session', 'repository', 'recap', 'usage', 'contextSources', 'subagents', 'tasks', 'mcp', 'pinned', 'telemetry', 'workflows']);
  });

  test('an arranged order keeps Context sources where it is', () => {
    const savedDefault = ['session', 'repository', 'usage', 'telemetry', 'subagents', 'workflows', 'mcp', 'pinned', 'contextSources'];
    const custom = ['repository', 'session', 'usage', 'telemetry', 'subagents', 'workflows', 'mcp', 'pinned', 'contextSources'];
    const withTasks = (order: string[]) => order.flatMap((id) => {
      if (id === 'usage') return ['recap', 'usage'];
      return id === 'subagents' ? ['subagents', 'tasks'] : [id];
    });
    expect(sanitizeWorkStatusSectionOrder(savedDefault)).toEqual(withTasks(savedDefault));
    expect(sanitizeWorkStatusSectionOrder(custom, false)).toEqual(withTasks(custom));
    expect(sanitizeWorkStatusSectionOrder([...savedDefault, 'ext:git-graph'], false)).toEqual(withTasks([...savedDefault, 'ext:git-graph']));
  });

  test('every section has a label, and every label a section', () => {
    // One list drives the panel and the dialog; a mismatch means a section the
    // user cannot switch, or a switch for nothing.
    expect(Object.keys(WORK_STATUS_SECTION_LABEL_KEYS).sort())
      .toEqual([...WORK_STATUS_SECTION_IDS].sort());
  });
});

describe('isWorkStatusSectionVisible', () => {
  test('everything is visible by default', () => {
    // Storing the hidden set means a section added later is on for everyone,
    // rather than invisible to whoever had settings saved before it existed.
    expect(isWorkStatusSectionVisible([], 'usage')).toBe(true);
    expect(isWorkStatusSectionVisible(undefined, 'usage')).toBe(true);
    expect(isWorkStatusSectionVisible(null, 'usage')).toBe(true);
  });

  test('hides exactly the listed section', () => {
    expect(isWorkStatusSectionVisible(['usage'], 'usage')).toBe(false);
    expect(isWorkStatusSectionVisible(['usage'], 'mcp')).toBe(true);
  });
});

describe('areAllWorkStatusSectionsHidden', () => {
  test('returns false when no sections are hidden', () => {
    expect(areAllWorkStatusSectionsHidden([])).toBe(false);
  });

  test('returns false for null and undefined', () => {
    expect(areAllWorkStatusSectionsHidden(null)).toBe(false);
    expect(areAllWorkStatusSectionsHidden(undefined)).toBe(false);
  });

  test('returns false when only some sections are hidden', () => {
    expect(areAllWorkStatusSectionsHidden(['usage', 'mcp'])).toBe(false);
  });

  test('returns true when every known section is hidden', () => {
    expect(areAllWorkStatusSectionsHidden([...WORK_STATUS_SECTION_IDS])).toBe(true);
  });

  test('ignores stale ids that are no longer in the section list', () => {
    // A future section-ID removal should not trick the length check into
    // reporting all-hidden when real sections are still visible.
    const withStale = [...WORK_STATUS_SECTION_IDS.slice(0, -1), 'removed_section'];
    expect(areAllWorkStatusSectionsHidden(withStale)).toBe(false);
  });

  test('returns true even with extra stale ids alongside all real ones', () => {
    const withExtra = [...WORK_STATUS_SECTION_IDS, 'removed_section'];
    expect(areAllWorkStatusSectionsHidden(withExtra)).toBe(true);
  });
});

describe('getWorkStatusPanelPresentation', () => {
  test('keeps a visible all-hidden panel interactive and renders its recovery state', () => {
    expect(getWorkStatusPanelPresentation({
      visible: true,
      contentMounted: true,
      renderedSections: 0,
      allSectionsHidden: true,
    })).toEqual({ interactive: true, showEmptyState: true });
  });

  test('covers the optimistic fresh-mount count when all sections are hidden', () => {
    expect(getWorkStatusPanelPresentation({
      visible: true,
      contentMounted: true,
      renderedSections: 1,
      allSectionsHidden: true,
    })).toEqual({ interactive: true, showEmptyState: true });
  });

  test('preserves collapse when no section has data but sections remain enabled', () => {
    expect(getWorkStatusPanelPresentation({
      visible: true,
      contentMounted: true,
      renderedSections: 0,
      allSectionsHidden: false,
    })).toEqual({ interactive: false, showEmptyState: false });
  });

  test('does not expose controls or the empty state during a hidden collapse', () => {
    expect(getWorkStatusPanelPresentation({
      visible: false,
      contentMounted: false,
      renderedSections: 0,
      allSectionsHidden: true,
    })).toEqual({ interactive: false, showEmptyState: false });
  });
});

describe('sanitizeWorkStatusHiddenSections', () => {
  test('keeps known ids and drops everything else', () => {
    expect(sanitizeWorkStatusHiddenSections(['usage', 'nope', 42, null, 'mcp']))
      .toEqual(['usage', 'mcp']);
  });

  test('deduplicates', () => {
    expect(sanitizeWorkStatusHiddenSections(['usage', 'usage'])).toEqual(['usage']);
  });

  test('treats a non-array payload as default hidden preference', () => {
    expect(sanitizeWorkStatusHiddenSections(undefined)).toEqual([]);
    expect(sanitizeWorkStatusHiddenSections('usage')).toEqual([]);
    expect(sanitizeWorkStatusHiddenSections({ usage: true })).toEqual([]);
  });

  test('removes only the old implicit telemetry default', () => {
    expect(sanitizeWorkStatusHiddenSections(['mcp', 'telemetry'], false)).toEqual(['mcp']);
    expect(sanitizeWorkStatusHiddenSections([], false)).toEqual([]);
  });

  test('preserves explicit hiding, including hiding every section', () => {
    expect(sanitizeWorkStatusHiddenSections(['mcp', 'telemetry'], true)).toEqual(['mcp', 'telemetry']);
    expect(sanitizeWorkStatusHiddenSections([...WORK_STATUS_SECTION_IDS], true)).toEqual([...WORK_STATUS_SECTION_IDS]);
  });
});

describe('extension sections', () => {
  test('saved extension ids survive sanitizing, even before the catalog loads', () => {
    const order = sanitizeWorkStatusSectionOrder(['ext:git-graph', 'session', 'ext:Bad', 'ext:', 'plugin:x']);
    expect(order.slice(0, 2)).toEqual(['ext:git-graph', 'session']);
    expect(order).not.toContain('ext:Bad');
    expect(sanitizeWorkStatusHiddenSections(['ext:git-graph', 'ext:../x', 'mcp'])).toEqual(['ext:git-graph', 'mcp']);
  });

  test('machine extension ids survive sanitizing, distinct from the same local extension', () => {
    const machineId = 'ext:node:a1b2c3d4e5f6:quota-display';
    const order = sanitizeWorkStatusSectionOrder([machineId, 'ext:quota-display', 'ext:node:bad:quota', 'ext:node:a1b2c3d4e5f6:Bad', 'session']);
    expect(order.slice(0, 3)).toEqual([machineId, 'ext:quota-display', 'session']);
    expect(sanitizeWorkStatusHiddenSections([machineId, 'ext:node:a1b2c3d4e5f6:', 'mcp'])).toEqual([machineId, 'mcp']);
    expect(resolveWorkStatusSectionOrder([machineId, 'mcp'], [machineId])).toContain(machineId);
    expect(areAllWorkStatusSectionsHidden([...WORK_STATUS_SECTION_IDS, machineId], [machineId])).toBe(true);
    expect(isWorkStatusSectionVisible([machineId], machineId)).toBe(false);
  });

  test('the shown order skips unavailable extensions and appends new ones', () => {
    const shown = resolveWorkStatusSectionOrder(['ext:gone', 'ext:git-graph', 'mcp', 'session'], ['ext:git-graph', 'ext:fresh']);
    expect(shown.slice(0, 3)).toEqual(['ext:git-graph', 'mcp', 'session']);
    expect(shown).not.toContain('ext:gone');
    expect(shown.at(-1)).toBe('ext:fresh');
    expect(resolveWorkStatusSectionOrder(undefined, [])).toEqual([...WORK_STATUS_SECTION_IDS]);
  });

  test('all hidden counts available extension sections too', () => {
    expect(areAllWorkStatusSectionsHidden([...WORK_STATUS_SECTION_IDS], ['ext:git-graph'])).toBe(false);
    expect(areAllWorkStatusSectionsHidden([...WORK_STATUS_SECTION_IDS, 'ext:git-graph'], ['ext:git-graph'])).toBe(true);
    expect(isWorkStatusSectionVisible(['ext:git-graph'], 'ext:git-graph')).toBe(false);
  });
});
