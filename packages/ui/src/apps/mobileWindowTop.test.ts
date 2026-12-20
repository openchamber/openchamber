import { describe, expect, test } from 'bun:test';

import { shellColumnClasses } from './mobileWindowTop';

const headerHolds = (sidebarOpen: boolean, workspaceOpen: boolean) => {
  const { header } = shellColumnClasses({
    sidebar: { open: sidebarOpen, isResizing: false },
    workspace: { open: workspaceOpen, asPanel: true, isResizing: false, inPlace: workspaceOpen },
  });
  const classes = header.split(' ');
  return { start: !classes.includes('oc-window-top-no-start'), end: !classes.includes('oc-window-top-no-end') };
};

describe('the iPad window buttons and the shell columns', () => {
  test('the chat header makes room only in a corner no side panel holds', () => {
    expect(headerHolds(false, false)).toEqual({ start: true, end: true });
    expect(headerHolds(true, false)).toEqual({ start: false, end: true });
    expect(headerHolds(false, true)).toEqual({ start: true, end: false });
    expect(headerHolds(true, true)).toEqual({ start: false, end: false });
  });
});
