import { describe, expect, it } from 'vitest';

import { marksHubRoute } from './policy.js';

describe('marksHubRoute', () => {
  it.each([
    ['GET', '/api/environment'],
    ['PUT', '/api/environment'],
    ['GET', '/api/environment/claude-sign-in'],
    ['GET', '/api/environment/projects/path_project'],
    ['PUT', '/api/environment/projects/path_project'],
    ['POST', '/api/environment/projects/path_project/reload'],
    ['GET', '/API/Environment'],
    ['PUT', '/api/quota/credentials/cursor'],
    ['POST', '/api/openchamber/secret/answer'],
  ])('identifies a hub on %s %s', (method, pathname) => {
    expect(marksHubRoute(method, pathname)).toBe(true);
  });

  it.each([
    ['GET', '/api/environments'],
    ['GET', '/api/config/settings'],
    ['GET', '/api/quota/providers'],
  ])('leaves %s %s alone', (method, pathname) => {
    expect(marksHubRoute(method, pathname)).toBe(false);
  });
});
