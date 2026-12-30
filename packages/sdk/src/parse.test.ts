import { describe, expect, test } from 'bun:test';

import { OPENCHAMBER_SDK_API_VERSION } from './api-version.ts';
import { GUEST_PROVIDER_LOGOS_MAX, GUEST_TONES, GUEST_TOOL_CARD_FIELDS_MAX, GUEST_TOOL_CARD_TONES_MAX, GUEST_TOOL_CARD_TONE_KEY_MAX, GUEST_TOOL_TEMPLATE_MAX, guestToolLinkSettingIds, clampStatusSectionHeight, hasGuestPage, requestedGuestCapabilities, toPublicNotifications, toPublicQuota, toPublicSessionEvents, toPublicSourceControl, resolveAttachEntry, resolvePageEntry, resolvePageMobile, resolveStatusSectionEntry, resolveStatusSectionSource, resolveAttachMode, resolveIntegrationApi, toPublicIntegration, type OpenChamberContributes, isOpenCodeProviderId, isTrackerUrlTemplate, toPublicTracker } from './manifest.ts';
import type { JsonValue } from './contract.ts';
import type { LinksContribution } from './manifest.ts';
import { parseManifest, parseManifestJson } from './parse.ts';
import { GUEST_ICON_PACKS_MAX, GUEST_ICON_PACK_ICONS_MAX, GUEST_ICON_PACK_IMAGE_SIDE_MAX, parseGuestIconRef } from './index.ts';
import { guestIconPackSchema, guestIconPacksSchema, isIconPngHeader } from './schemas.ts';
import { WAIT_CHECK_INTERVAL_DEFAULT, toPublicWaits } from './waits.ts';

const validBlock = {
  apiVersion: OPENCHAMBER_SDK_API_VERSION,
  contributes: {
    panel: {
      id: 'acme-hello',
      name: 'Hello',
      icon: 'window',
      entry: 'panel/index.html',
    },
  },
};

describe('parseManifest', () => {
  test('extension settings have one unambiguous key and a valid default per control', () => {
    const parse = (fields: unknown[], integration?: unknown) => parseManifestJson(JSON.stringify({
      ...validBlock, contributes: { ...validBlock.contributes, settings: [{ title: 'Board', fields }], integration },
    }));
    const text = { type: 'text', id: 'name', label: 'Name' };
    const choice = { value: 'list', label: 'List' };
    const select = { type: 'select', id: 'view', label: 'View', options: [choice], default: 'list' };
    const fields = [text, select, { type: 'boolean', id: 'compact', label: 'Compact', default: true }];
    expect(parse(fields)).toMatchObject({ ok: true, manifest: { contributes: { settings: [{ title: 'Board', fields }] } } });
    for (const field of [
      { ...text, id: '__proto__' }, { ...text, id: 'constructor' }, { ...text, id: 'prototype' },
      { ...text, secret: true, default: 'visible' }, { ...text, html: '<input>' },
      { ...select, default: 'missing' }, { ...select, options: [choice, choice] },
      { ...select, secret: true }, { ...text, type: 'boolean', default: 'true' },
    ]) expect(parse([field])).toMatchObject({ ok: false, code: 'invalid-settings' });
    expect(parse([text, text])).toMatchObject({ ok: false, code: 'invalid-settings' });
    expect(parse([text], {
      name: 'Acme', description: 'Tasks', token: { apiOrigin: 'https://api.acme.example' },
      settings: [{ id: 'name', label: 'Name', secret: true }],
    })).toMatchObject({ ok: false, code: 'invalid-settings' });
  });

  test('preserves background action mode without changing legacy actions', () => {
    const actions = [
      { id: 'toast', label: 'Toast', where: 'message', mode: 'background' },
      { id: 'inspect', label: 'Inspect', where: 'session' },
    ];
    const result = parseManifestJson(JSON.stringify({ ...validBlock, contributes: { ...validBlock.contributes, actions } }));
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { actions } } });
    expect(parseManifestJson(JSON.stringify({ ...validBlock, contributes: {
      ...validBlock.contributes, actions: [{ ...actions[0], mode: 'silent' }],
    } }))).toMatchObject({ ok: false, code: 'invalid-actions' });
    expect(parseManifestJson(JSON.stringify({ ...validBlock, contributes: {
      panel: { id: 'toast', name: 'Toast', icon: 'window' }, actions,
    } }))).toMatchObject({ ok: false, code: 'invalid-panel' });
  });

  test('reads a bare manifest block', () => {
    const result = parseManifest(validBlock);
    expect(result).toEqual({
      ok: true,
      manifest: {
        apiVersion: 1,
        contributes: {
          panel: {
            id: 'acme-hello',
            name: 'Hello',
            icon: 'window',
            entry: 'panel/index.html',
          },
        },
      },
    });
  });

  test('preserves optional Work Status visibility and expansion settings', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        statusSection: {
          entry: 'status/index.html',
          defaultExpanded: false,
          requiresProject: true,
        },
      },
    });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { statusSection: {
      entry: 'status/index.html', defaultExpanded: false, requiresProject: true,
    } } } });
    expect(parseManifest({ ...validBlock, contributes: { ...validBlock.contributes, statusSection: { entry: 'status/index.html', defaultExpanded: 'no' } } })).toMatchObject({ ok: false, code: 'invalid-status-section' });
  });

  test('reads package.json openchamber', () => {
    const result = parseManifest({
      openchamber: validBlock,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.panel.id).toBe('acme-hello');
      expect(result.version).toBeUndefined();
    }
  });

  test('reads package.json version', () => {
    const result = parseManifestJson(JSON.stringify({
      name: '@acme/hello-panel',
      version: '1.2.3',
      openchamber: validBlock,
    }));
    expect(result).toMatchObject({
      ok: true,
      version: '1.2.3',
      manifest: { contributes: { panel: { id: 'acme-hello' } } },
    });
  });

  test('rejects a bad package.json version', () => {
    const result = parseManifestJson(JSON.stringify({
      name: '@acme/hello-panel',
      version: 'latest',
      openchamber: validBlock,
    }));
    expect(result).toMatchObject({ ok: false, code: 'invalid-version' });
  });

  test('trims strings and drops extra keys', () => {
    const result = parseManifestJson(JSON.stringify({
      name: '@acme/hello-panel',
      extra: true,
      openchamber: {
        apiVersion: 1,
        extra: true,
        contributes: {
          panel: {
            id: '  acme-hello  ',
            name: ' Hello ',
            icon: ' window ',
            entry: ' panel/index.html ',
            color: 'red',
          },
        },
      },
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.panel).toEqual({
        id: 'acme-hello',
        name: 'Hello',
        icon: 'window',
        entry: 'panel/index.html',
      });
    }
  });

  test('rejects a non-object JSON value', () => {
    expect(parseManifestJson('null')).toEqual({
      ok: false,
      code: 'not-object',
      message: 'Manifest must be a plain object.',
    });
    expect(parseManifestJson('"nope"')).toMatchObject({ ok: false, code: 'not-object' });
  });

  test('rejects a missing or non-object openchamber key', () => {
    const missing = parseManifestJson('{"name":"@acme/hello-panel","openchamber":null}');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe('missing-openchamber');
  });

  test('rejects an unknown apiVersion', () => {
    const result = parseManifestJson(JSON.stringify({ ...validBlock, apiVersion: 99 }));
    expect(result).toMatchObject({ ok: false, code: 'unsupported-api-version' });
  });

  test('accepts a service on apiVersion 1', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: {
        panel: validBlock.contributes.panel,
        service: {
          entry: 'service/main.js',
          runtime: 'host',
          permissions: {
            sockets: ['/var/run/docker.sock'],
            exec: ['docker'],
          },
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.service).toEqual({
        entry: 'service/main.js',
        runtime: 'host',
        permissions: {
          sockets: [{
            id: '/var/run/docker.sock',
            candidatesByPlatform: {
              linux: ['/var/run/docker.sock'],
              darwin: ['/var/run/docker.sock'],
              win32: ['/var/run/docker.sock'],
            },
          }],
          exec: ['docker'],
        },
      });
    }
  });

  test('accepts files in capabilities and a filesystem list, and derives the filesystem grant', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: {
        panel: validBlock.contributes.panel,
        capabilities: ['files'],
        filesystem: ['~/.config/opencode/opencode.json', '/tmp/probe/**'],
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.capabilities).toEqual(['files']);
      expect(result.manifest.contributes.filesystem).toEqual(['~/.config/opencode/opencode.json', '/tmp/probe/**']);
      expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['files', 'filesystem']);
    }
    expect(requestedGuestCapabilities({ capabilities: ['files'] })).toEqual(['files']);
  });

  test('accepts model in capabilities and keeps it in the requested list', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: {
        panel: validBlock.contributes.panel,
        capabilities: ['model', 'prompt'],
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.capabilities).toEqual(['model', 'prompt']);
      expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['prompt', 'model']);
    }
  });

  test('accepts notify in capabilities and keeps it in the requested list', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: {
        panel: validBlock.contributes.panel,
        capabilities: ['notify'],
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.capabilities).toEqual(['notify']);
      expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['notify']);
    }
  });

  test('rejects filesystem patterns that are relative, escape, or are empty', () => {
    const attempt = (filesystem: unknown) => parseManifest({
      apiVersion: 1,
      contributes: {
        panel: validBlock.contributes.panel,
        // Junk on purpose: this is what an untrusted package.json may carry.
        filesystem: filesystem as string[],
      },
    });
    for (const bad of [['relative/path'], ['~/../etc/passwd'], ['/a//b'], ['/a/'], [], ['/x\\y'], ['~'], new Array(17).fill('/ok')]) {
      const result = attempt(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('invalid-filesystem');
      }
    }
  });

  test('accepts declared https origins and derives the origins grant', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: { panel: validBlock.contributes.panel, origins: ['https://fonts.example.com', 'https://api.example.com:8443'] },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.origins).toEqual(['https://fonts.example.com', 'https://api.example.com:8443']);
      expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['origins']);
    }
  });

  test('rejects origins that are not plain unique https origins', () => {
    for (const bad of [['http://fonts.example.com'], ['https://fonts.example.com/path'], ['https://*.example.com'], ['https://a.test', 'https://a.test'], [], ['https://u:p@a.test'], new Array(9).fill(0).map((_, i) => `https://a${i}.test`)]) {
      // Junk on purpose: this is what an untrusted package.json may carry.
      const result = parseManifest({ apiVersion: 1, contributes: { panel: validBlock.contributes.panel, origins: bad as string[] } });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('invalid-origins');
    }
  });

  test('accepts declared app URL schemes and derives the urlSchemes grant', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: { panel: validBlock.contributes.panel, urlSchemes: ['slack', 'x-github-client', 'ms-teams'] },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.urlSchemes).toEqual(['slack', 'x-github-client', 'ms-teams']);
      expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['urlSchemes']);
    }
  });

  test('rejects URL schemes a browser or OpenChamber reserves, malformed ones and repeats', () => {
    const reserved = ['http', 'https', 'mailto', 'file', 'javascript', 'data', 'blob', 'about', 'chrome-extension', 'intent', 'ms-msdt', 'ms-officecmd', 'smb', 'cifs', 'search', 'openchamber', 'capacitor'];
    const malformed = ['Slack', 'slack:', 'slack://', ' slack', '1password', 's', 'a'.repeat(33), 'sl ack'];
    for (const bad of [...reserved.map((scheme) => [scheme]), ...malformed.map((scheme) => [scheme]), ['slack', 'slack'], [], new Array(9).fill(0).map((_, i) => `app${i}`)]) {
      const result = parseManifest({ apiVersion: 1, contributes: { panel: validBlock.contributes.panel, urlSchemes: bad } });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('invalid-url-schemes');
    }
  });

  test('urlSchemes needs a panel or background entry', () => {
    const result = parseManifest({
      apiVersion: 1,
      id: 'desk', name: 'Desk', icon: 'robot-2',
      contributes: { tools: [{ match: 'desk_*' }], urlSchemes: ['slack'] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('contributes.urlSchemes');
  });

  test('accepts object socket bindings with per-platform candidates', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: {
        panel: validBlock.contributes.panel,
        service: {
          entry: 'service/main.js',
          runtime: 'host',
          permissions: {
            sockets: [{
              id: 'docker',
              candidates: {
                linux: ['/var/run/docker.sock'],
                darwin: ['~/.docker/run/docker.sock'],
                win32: ['//./pipe/docker_engine'],
              },
            }],
          },
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.service?.permissions?.sockets).toEqual([{
        id: 'docker',
        candidatesByPlatform: {
          linux: ['/var/run/docker.sock'],
          darwin: ['~/.docker/run/docker.sock'],
          win32: ['//./pipe/docker_engine'],
        },
      }]);
    }
  });

  test('rejects a socket binding without path or candidates', () => {
    const result = parseManifest({
      apiVersion: 1,
      contributes: {
        panel: validBlock.contributes.panel,
        service: {
          entry: 'service/main.js',
          runtime: 'host',
          permissions: {
            sockets: [{ id: 'docker' }],
          },
        },
      },
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('rejects apiVersion 2', () => {
    const result = parseManifestJson(JSON.stringify({
      apiVersion: 2,
      contributes: {
        panel: validBlock.contributes.panel,
      },
    }));
    expect(result).toMatchObject({ ok: false, code: 'unsupported-api-version' });
  });

  test('keeps engines.openchamber', () => {
    const result = parseManifest({
      ...validBlock,
      engines: { openchamber: '>=1.22.0' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.engines).toEqual({ openchamber: '>=1.22.0' });
    }
  });

  test('rejects a junk engines.openchamber range', () => {
    const result = parseManifest({
      ...validBlock,
      engines: { openchamber: '^1.22.0' },
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid-engines' });
  });

  test('checks the host floor before validating an unknown block field', () => {
    const future = {
      ...validBlock,
      engines: { openchamber: ' >=9.9.9 ' },
      contributes: {
        ...validBlock.contributes,
        blocks: [{ name: 'FutureBlock', description: 'A block', args: [], entry: 'block.html', future: true }],
      },
    };
    for (const document of [future, { version: '1.0.0', openchamber: future }, { ...future, openchamber: [] }]) {
      const json = JSON.stringify(document);
      expect(parseManifestJson(json, { hostVersion: '2.7.3' })).toEqual({ ok: false, code: 'host-too-old', required: '9.9.9' });
      expect(parseManifestJson(json, { hostVersion: '9.9.9' })).toMatchObject({ ok: false, code: 'invalid-blocks' });
      expect(parseManifestJson(json)).toMatchObject({ ok: false, code: 'invalid-blocks' });
    }
  });

  test('does not read the outer engines field of a package envelope', () => {
    const root = { ...validBlock, engines: { openchamber: '9.9.9' }, version: '1.0.0' };
    expect(parseManifestJson(JSON.stringify({ ...root, openchamber: validBlock }), { hostVersion: '2.7.3' })).toMatchObject({ ok: true });
    expect(parseManifestJson(JSON.stringify({ ...root, openchamber: null }), { hostVersion: '2.7.3' }))
      .toMatchObject({ ok: false, code: 'missing-openchamber' });
  });

  test('preserves manifest errors when JSON or the engine floor is malformed', () => {
    expect(parseManifestJson('{"engines":{"openchamber":"9.9.9"}', { hostVersion: '2.7.3' })).toMatchObject({ ok: false, code: 'not-object' });
    for (const openchamber of ['^9.9.9', 9]) {
      const json = JSON.stringify({ ...validBlock, engines: { openchamber } });
      expect(parseManifestJson(json, { hostVersion: '2.7.3' })).toMatchObject({ ok: false, code: 'invalid-engines' });
    }
  });

  test('parses an engine declaration when used as an array callback', () => {
    const engines = { openchamber: '>=9.9.9' };
    const documents = [JSON.stringify({ ...validBlock, engines })];
    expect(documents.map(parseManifestJson)).toMatchObject([{ ok: true, manifest: { engines } }]);
  });

  test('keeps attach when it is true', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        attach: true,
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.attach).toBe(true);
    }
  });

  test('keeps attach when it is dialog', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        attach: 'dialog',
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.attach).toBe('dialog');
    }
  });

  test('keeps the object attach form with a dialog entry', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        attach: { mode: 'dialog', entry: 'panel/attach.html' },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.attach).toEqual({ mode: 'dialog', entry: 'panel/attach.html' });
      expect(resolveAttachMode(result.manifest.contributes.attach)).toBe('dialog');
      expect(resolveAttachEntry(result.manifest.contributes)).toBe('panel/attach.html');
    }
  });

  test('object attach without an entry reuses panel.entry', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: { ...validBlock.contributes, attach: { mode: 'panel' } },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(resolveAttachMode(result.manifest.contributes.attach)).toBe('panel');
      expect(resolveAttachEntry(result.manifest.contributes)).toBeNull();
    }
    expect(resolveAttachEntry({ attach: 'dialog' })).toBeNull();
    expect(resolveAttachEntry({ attach: undefined })).toBeNull();
  });

  test('rejects an attach entry that leaves the package or sits on panel mode', () => {
    expect(parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { ...validBlock.contributes, attach: { mode: 'dialog', entry: '../attach.html' } },
    }))).toMatchObject({ ok: false, code: 'invalid-attach' });
    expect(parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { ...validBlock.contributes, attach: { mode: 'dialog', entry: 'https://x.test/a.html' } },
    }))).toMatchObject({ ok: false, code: 'invalid-attach' });
    expect(parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { ...validBlock.contributes, attach: { mode: 'panel', entry: 'panel/attach.html' } },
    }))).toMatchObject({ ok: false, code: 'invalid-attach' });
    expect(parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { ...validBlock.contributes, attach: { mode: 'window' } },
    }))).toMatchObject({ ok: false, code: 'invalid-attach' });
  });

  test('rejects a junk attach value', () => {
    expect(parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { ...validBlock.contributes, attach: 'yes' },
    }))).toMatchObject({ ok: false, code: 'invalid-attach' });
  });

  test('resolves attach modes', () => {
    expect(resolveAttachMode(undefined)).toBeNull();
    expect(resolveAttachMode(false)).toBeNull();
    expect(resolveAttachMode(true)).toBe('panel');
    expect(resolveAttachMode('panel')).toBe('panel');
    expect(resolveAttachMode('dialog')).toBe('dialog');
    expect(resolveAttachMode({ mode: 'dialog', entry: 'panel/attach.html' })).toBe('dialog');
    expect(resolveAttachMode({ mode: 'panel' })).toBe('panel');
  });

  test('rejects a missing panel', () => {
    expect(parseManifestJson('{"apiVersion":1,"contributes":{}}')).toMatchObject({
      ok: false,
      code: 'missing-panel',
    });
  });

  test('rejects a bad panel id', () => {
    const result = parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { panel: { ...validBlock.contributes.panel, id: 'Acme Hello' } },
    }));
    expect(result).toMatchObject({ ok: false, code: 'invalid-panel-id' });
  });

  test('keeps a valid integration block', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'ClickUp',
          description: 'Tasks from a ClickUp list',
          oauth: {
            authorizeUrl: 'https://app.clickup.com/api',
            tokenUrl: 'https://api.clickup.com/api/v2/oauth/token',
            apiOrigin: 'https://api.clickup.com',
            scopes: ['task:read'],
            account: { path: '/api/v2/user', name: 'user.username' },
          },
          settings: [{ id: 'list-id', label: 'List ID' }],
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.integration).toEqual({
        name: 'ClickUp',
        description: 'Tasks from a ClickUp list',
        oauth: {
          authorizeUrl: 'https://app.clickup.com/api',
          tokenUrl: 'https://api.clickup.com/api/v2/oauth/token',
          apiOrigin: 'https://api.clickup.com',
          scopes: ['task:read'],
          account: { path: '/api/v2/user', name: 'user.username' },
        },
        settings: [{ id: 'list-id', label: 'List ID' }],
      });
    }
  });

  test('keeps a token integration block', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'ClickUp',
          description: 'Tasks from a ClickUp list',
          token: {
            apiOrigin: 'https://api.clickup.com',
            account: { path: '/api/v2/user', name: 'user.username' },
          },
          settings: [{ id: 'list-id', label: 'List ID' }],
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.integration).toEqual({
        name: 'ClickUp',
        description: 'Tasks from a ClickUp list',
        token: {
          apiOrigin: 'https://api.clickup.com',
          account: { path: '/api/v2/user', name: 'user.username' },
        },
        settings: [{ id: 'list-id', label: 'List ID' }],
      });
    }
  });

  test('keeps a basic token scheme with its username label', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'Jira',
          description: 'Issues from Jira Cloud',
          token: {
            apiOrigin: 'https://acme.atlassian.net',
            scheme: 'basic',
            usernameLabel: 'Atlassian email',
          },
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const integration = result.manifest.contributes.integration;
      expect(integration?.token).toEqual({
        apiOrigin: 'https://acme.atlassian.net',
        scheme: 'basic',
        usernameLabel: 'Atlassian email',
      });
      expect(resolveIntegrationApi(integration!)?.authorization).toBe('basic');
      expect(toPublicIntegration(integration!).token).toEqual({ scheme: 'basic', usernameLabel: 'Atlassian email' });
    }
  });

  test('keeps a host Linear integration block', () => {
    const result = parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'Linear',
          description: 'Issues from Linear',
          host: { provider: 'linear' },
        },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.integration).toEqual({
        name: 'Linear',
        description: 'Issues from Linear',
        host: { provider: 'linear' },
      });
    }
  });

  test('rejects an integration with both oauth and token, or neither', () => {
    expect(parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'ClickUp',
          description: 'Tasks',
        },
      },
    })).toMatchObject({ ok: false, code: 'invalid-integration' });

    expect(parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'ClickUp',
          description: 'Tasks',
          oauth: {
            authorizeUrl: 'https://app.clickup.com/api',
            tokenUrl: 'https://api.clickup.com/api/v2/oauth/token',
            apiOrigin: 'https://api.clickup.com',
          },
          token: { apiOrigin: 'https://api.clickup.com' },
        },
      },
    })).toMatchObject({ ok: false, code: 'invalid-integration' });

    expect(parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'Linear',
          description: 'Issues',
          host: { provider: 'linear' },
          token: { apiOrigin: 'https://api.linear.app' },
        },
      },
    })).toMatchObject({ ok: false, code: 'invalid-integration' });
  });

  test('rejects http oauth URLs and credentials in the URL', () => {
    expect(parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'ClickUp',
          description: 'Tasks',
          oauth: {
            authorizeUrl: 'http://app.clickup.com/api',
            tokenUrl: 'https://api.clickup.com/api/v2/oauth/token',
            apiOrigin: 'https://api.clickup.com',
          },
        },
      },
    })).toMatchObject({ ok: false, code: 'invalid-integration' });

    expect(parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'ClickUp',
          description: 'Tasks',
          oauth: {
            authorizeUrl: 'https://user:pass@app.clickup.com/api',
            tokenUrl: 'https://api.clickup.com/api/v2/oauth/token',
            apiOrigin: 'https://api.clickup.com',
          },
        },
      },
    })).toMatchObject({ ok: false, code: 'invalid-integration' });

    expect(parseManifest({
      ...validBlock,
      contributes: {
        ...validBlock.contributes,
        integration: {
          name: 'ClickUp',
          description: 'Tasks',
          oauth: {
            authorizeUrl: 'https://app.clickup.com/api',
            tokenUrl: 'https://api.clickup.com/api/v2/oauth/token',
            apiOrigin: 'https://api.clickup.com/v2',
          },
        },
      },
    })).toMatchObject({ ok: false, code: 'invalid-integration' });
  });

  test('rejects a path that escapes the package', () => {
    const traversal = parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { panel: { ...validBlock.contributes.panel, entry: '../secret.html' } },
    }));
    expect(traversal).toMatchObject({ ok: false, code: 'invalid-panel-entry' });

    const absolute = parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { panel: { ...validBlock.contributes.panel, icon: '/etc/passwd' } },
    }));
    expect(absolute).toMatchObject({ ok: false, code: 'invalid-panel-icon' });

    const packagedSvg = parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { panel: { ...validBlock.contributes.panel, icon: 'icon.svg' } },
    }));
    expect(packagedSvg).toMatchObject({ ok: true });
    if (packagedSvg.ok) {
      expect(packagedSvg.manifest.contributes.panel.icon).toBe('icon.svg');
    }

    const nestedSvg = parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { panel: { ...validBlock.contributes.panel, icon: 'assets/mark.svg' } },
    }));
    expect(nestedSvg).toMatchObject({ ok: true });

    const pngIcon = parseManifestJson(JSON.stringify({
      ...validBlock,
      contributes: { panel: { ...validBlock.contributes.panel, icon: 'icon.png' } },
    }));
    expect(pngIcon).toMatchObject({ ok: false, code: 'invalid-panel-icon' });
  });

  test('reads a token integration', () => {
    const result = parseManifestJson(JSON.stringify({
      name: '@openchamber/clickup',
      openchamber: {
        apiVersion: OPENCHAMBER_SDK_API_VERSION,
        contributes: {
          panel: { id: 'clickup', name: 'ClickUp', icon: 'window', entry: 'panel/index.html' },
          integration: {
            name: 'ClickUp',
            description: 'Tasks from a ClickUp list',
            token: { apiOrigin: 'https://api.clickup.com' },
            settings: [{ id: 'list-id', label: 'List ID' }],
          },
        },
      },
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.panel.id).toBe('clickup');
      expect(result.manifest.contributes.integration?.token?.apiOrigin).toBe('https://api.clickup.com');
      expect(result.manifest.contributes.integration?.oauth).toBeUndefined();
      expect(result.manifest.contributes.integration?.settings).toEqual([
        { id: 'list-id', label: 'List ID' },
      ]);
    }
  });

  test('reads a host Linear integration', () => {
    const result = parseManifestJson(JSON.stringify({
      name: '@openchamber/linear',
      openchamber: {
        apiVersion: OPENCHAMBER_SDK_API_VERSION,
        contributes: {
          panel: { id: 'linear-issues', name: 'Linear', icon: 'window', entry: 'panel/index.html' },
          integration: {
            name: 'Linear',
            description: 'Issues from Linear',
            host: { provider: 'linear' },
          },
        },
      },
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.panel.id).toBe('linear-issues');
      expect(result.manifest.contributes.integration?.host).toEqual({ provider: 'linear' });
      expect(result.manifest.contributes.integration?.oauth).toBeUndefined();
      expect(result.manifest.contributes.integration?.token).toBeUndefined();
    }
  });

  test('reads an OAuth integration', () => {
    const result = parseManifestJson(JSON.stringify({
      name: '@openchamber/gitlab',
      openchamber: {
        apiVersion: OPENCHAMBER_SDK_API_VERSION,
        contributes: {
          panel: { id: 'gitlab', name: 'GitLab', icon: 'window', entry: 'panel/index.html' },
          integration: {
            name: 'GitLab',
            description: 'Merge requests from GitLab',
            oauth: {
              authorizeUrl: 'https://gitlab.com/oauth/authorize',
              tokenUrl: 'https://gitlab.com/oauth/token',
              apiOrigin: 'https://gitlab.com',
              scopes: ['api'],
            },
            settings: [{ id: 'project-path', label: 'Project path' }],
          },
        },
      },
    }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.panel.id).toBe('gitlab');
      expect(result.manifest.contributes.integration?.oauth).toMatchObject({
        authorizeUrl: 'https://gitlab.com/oauth/authorize',
        tokenUrl: 'https://gitlab.com/oauth/token',
        apiOrigin: 'https://gitlab.com',
        scopes: ['api'],
      });
      expect(result.manifest.contributes.integration?.settings).toEqual([
        { id: 'project-path', label: 'Project path' },
      ]);
    }
  });
});

describe('an extension without a panel', () => {
  const block = { apiVersion: 1, id: 'desk', name: 'Desk', icon: 'robot-2', contributes: { tools: [{ match: 'desk_*' }] } };

  test('names itself beside contributes, in both document forms', () => {
    const bare = parseManifestJson(JSON.stringify(block));
    const wrapped = parseManifestJson(JSON.stringify({ name: 'pkg', version: '1.0.0', openchamber: block }));
    for (const parsed of [bare, wrapped]) {
      expect(parsed).toMatchObject({ ok: true, manifest: { contributes: { panel: { id: 'desk', name: 'Desk', icon: 'robot-2' } } } });
    }
  });

  test('keeps a rail page declared in panel', () => {
    const parsed = parseManifestJson(JSON.stringify({ ...block, contributes: { panel: { entry: 'index.html' } } }));
    expect(parsed).toMatchObject({ ok: true, manifest: { contributes: { panel: { id: 'desk', entry: 'index.html' } } } });
  });

  test('an older package with everything in panel reads the same', () => {
    const { id, name, icon, contributes } = block;
    const parsed = parseManifestJson(JSON.stringify({ apiVersion: 1, contributes: { ...contributes, panel: { id, name, icon } } }));
    expect(parsed).toEqual(parseManifestJson(JSON.stringify(block)));
  });

  test('a package with no name for itself fails', () => {
    expect(parseManifestJson(JSON.stringify({ apiVersion: 1, contributes: {} }))).toMatchObject({ ok: false, code: 'missing-panel' });
  });
});

describe('contributes.actions and contributes.commands', () => {
  test('display belongs to a selection action', () => {
    const contributes = (action: JsonValue) => parseManifestJson(JSON.stringify({ name: 'x', version: '1.0.0', openchamber: { apiVersion: 1, contributes: { panel: { id: 'x', name: 'X', icon: 'window', entry: 'index.html' }, actions: [action] } } }));
    expect(contributes({ id: 'a', label: 'A', where: 'selection', display: 'icon' }).ok).toBe(true);
    expect(contributes({ id: 'a', label: 'A', where: 'file', display: 'icon' }).ok).toBe(false);
  });

  const withContributes = (extra: Record<string, unknown>) => parseManifest({
    apiVersion: 1,
    contributes: { panel: validBlock.contributes.panel, ...extra },
  });

  test('reads actions and derives the conversation capability from a messages payload', () => {
    const result = withContributes({
      actions: [
        { id: 'create-task', label: 'Create task from message', icon: 'add-line', where: 'message', roles: ['assistant'] },
        { id: 'summarize', label: 'Summarize session', where: 'session', payload: ['messages'] },
        { id: 'open-session', label: 'Open in tracker', where: 'session' },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.actions).toEqual([
        { id: 'create-task', label: 'Create task from message', icon: 'add-line', where: 'message', roles: ['assistant'] },
        { id: 'summarize', label: 'Summarize session', where: 'session', payload: ['messages'] },
        { id: 'open-session', label: 'Open in tracker', where: 'session' },
      ]);
      expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['conversation']);
    }
    expect(requestedGuestCapabilities({ actions: [{ id: 'a', label: 'A', where: 'session' }] })).toEqual([]);
    expect(requestedGuestCapabilities({ actions: [{ id: 'a', label: 'A', where: 'message' }] })).toEqual([]);
    expect(requestedGuestCapabilities({
      capabilities: ['files'],
      actions: [{ id: 'a', label: 'A', where: 'session', payload: ['messages'] }],
    })).toEqual(['files', 'conversation']);
  });

  test('rejects malformed actions as invalid-actions', () => {
    const cases: unknown[] = [
      [],
      [{ id: 'Bad Id', label: 'x', where: 'message' }],
      [{ id: 'a', label: '', where: 'message' }],
      [{ id: 'a', label: 'x'.repeat(41), where: 'message' }],
      [{ id: 'a', label: 'x', where: 'nowhere' }],
      [{ id: 'a', label: 'x', where: 'session', roles: ['user'] }],
      [{ id: 'a', label: 'x', where: 'message', payload: ['messages'] }],
      [{ id: 'a', label: 'x', where: 'message', roles: [] }],
      [{ id: 'a', label: 'x', where: 'session', payload: ['files'] }],
      [{ id: 'a', label: 'x', where: 'message', icon: 'https://x/y.svg' }],
      [{ id: 'dup', label: 'x', where: 'message' }, { id: 'dup', label: 'y', where: 'session' }],
      new Array(9).fill(null).map((_, index) => ({ id: `a-${index}`, label: 'x', where: 'message' })),
    ];
    for (const actions of cases) {
      expect(withContributes({ actions })).toMatchObject({ ok: false, code: 'invalid-actions' });
    }
  });

  test('reads commands and rejects malformed ones as invalid-commands', () => {
    const result = withContributes({
      commands: [{ name: 'task', description: 'Attach a task by id' }, { name: 'pr' }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.commands).toEqual([
        { name: 'task', description: 'Attach a task by id' },
        { name: 'pr' },
      ]);
    }
    const cases: unknown[] = [
      [],
      [{ name: 'Task' }],
      [{ name: '1task' }],
      [{ name: 'a'.repeat(25) }],
      [{ name: 'task', description: '' }],
      [{ name: 'task', description: 'x'.repeat(81) }],
      [{ name: 'task' }, { name: 'task' }],
      new Array(9).fill(null).map((_, index) => ({ name: `c-${index}` })),
    ];
    for (const commands of cases) {
      expect(withContributes({ commands })).toMatchObject({ ok: false, code: 'invalid-commands' });
    }
  });
});

test('tool accents work without a panel or tool presentation and only read input fields', () => {
  const labels = { apiVersion: 1, id: 'labels', name: 'Labels', icon: 'tools' };
  const agent = { match: 'subagent', agent: 'input.agent' };
  const status = { match: 'deploy_*', value: 'input.target.env', tones: { production: 'warning' } };
  const result = parseManifest({ ...labels, contributes: { toolAccents: [agent, status] } });
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.manifest.contributes.toolAccents).toEqual([agent, status]);
  for (const invalid of [
    [], Array(17).fill(agent), [{ ...agent, match: '*' }], [{ ...agent, agent: 'output.agent' }],
    [{ ...agent, agent: 'input..name' }], [{ ...agent, color: 'red' }], [{ ...status, ...agent }],
    [{ ...status, tones: {} }], [{ ...status, tones: { production: '#ff0000' } }],
    [{ ...status, tones: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [i, 'info'])) }],
  ]) {
    expect(parseManifest({ ...labels, contributes: { toolAccents: invalid } })).toMatchObject({ ok: false, code: 'invalid-tools' });
  }
});

describe('contributes.tools', () => {
  const withTools = (tools: unknown) => parseManifest({
    apiVersion: 1,
    contributes: { panel: validBlock.contributes.panel, tools },
  });

  test('reads tool presentations as declared', () => {
    const tools = [
      { match: 'mcp.tasks.*', name: 'Tasks', icon: 'checkbox-circle', title: '{input.id}', output: 'table', columns: ['id', 'title', 'status'] },
      { match: 'jira_search', subtitle: '{input.query} ({output.total})', output: 'code', language: 'json' },
      { match: 'recipe_run', inputCode: { field: 'script', language: 'typescript' }, hideInputPreview: true, output: 'code', language: 'json' },
      { match: 'recipe_log', hideInputPreview: true, output: 'card', card: { title: '{output.name}' } },
      { match: 'recipe_explain', inputCode: { field: ' source ', language: 'python' }, hideInputPreview: false },
      { match: 'notes:read', output: 'markdown' },
      { match: 'plain' },
      { match: 'svg', icon: 'icons/tool.svg' },
    ];
    const result = withTools(tools);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.tools).toEqual(tools);
    }
  });

  test('rejects malformed tools as invalid-tools', () => {
    const cases: unknown[] = [
      [],
      [{}],
      [{ match: '' }],
      [{ match: '*' }],
      [{ match: 'mcp.*.search' }],
      [{ match: 'mcp jira' }],
      [{ match: 'a'.repeat(129) }],
      [{ match: 'x', name: '' }],
      [{ match: 'x', name: 'n'.repeat(41) }],
      [{ match: 'x', icon: 'https://x.test/icon.svg' }],
      [{ match: 'x', icon: '../icon.svg' }],
      [{ match: 'x', icon: 'icon.png' }],
      [{ match: 'x', title: 't'.repeat(201) }],
      [{ match: 'x', output: 'html' }],
      [{ match: 'x', output: 'text', language: 'json' }],
      [{ match: 'x', output: 'table' }],
      [{ match: 'x', output: 'json', columns: ['id'] }],
      [{ match: 'x', output: 'table', columns: [] }],
      [{ match: 'x', output: 'table', columns: new Array(17).fill('c') }],
      [{ match: 'x', inputCode: null }],
      [{ match: 'x', inputCode: { field: 'script' } }],
      [{ match: 'x', inputCode: { language: 'typescript' } }],
      [{ match: 'x', inputCode: { field: ' ', language: 'typescript' } }],
      [{ match: 'x', inputCode: { field: '__proto__', language: 'typescript' } }],
      [{ match: 'x', inputCode: { field: 's'.repeat(129), language: 'typescript' } }],
      [{ match: 'x', inputCode: { field: 'script', language: ' ' } }],
      [{ match: 'x', inputCode: { field: 'script', language: 'l'.repeat(33) } }],
      [{ match: 'x', inputCode: { field: 'script', language: 'typescript', output: 'text' } }],
      [{ match: 'x', hideInputPreview: 'true' }],
      new Array(17).fill(null).map((_, index) => ({ match: `t-${index}` })),
    ];
    for (const tools of cases) {
      expect(withTools(tools)).toMatchObject({ ok: false, code: 'invalid-tools' });
    }
  });
});

describe('contributes.tools card', () => {
  const integration = {
    name: 'Tracker',
    description: 'Issues from a tracker',
    token: { scheme: 'bearer' as const, apiOrigin: 'https://api.tracker.example' },
    settings: [{ id: 'site', label: 'Site' }, { id: 'api-key', label: 'API key', secret: true as const }],
  };
  const withCard = (card: JsonValue, extra: { [key: string]: JsonValue } = {}) => parseManifest({
    apiVersion: 1,
    contributes: { panel: validBlock.contributes.panel, tools: [{ match: 'tracker_issue', output: 'card', card }], ...extra },
  });
  const message = (result: ReturnType<typeof parseManifest>): string => (result.ok ? 'ok' : `${result.code}: ${result.message}`);

  test('reads a card with every part, at each bound', () => {
    const card = {
      label: '{output.key} · {output.fields.issuetype.name}',
      title: `{output.fields.summary}${'t'.repeat(GUEST_TOOL_TEMPLATE_MAX - '{output.fields.summary}'.length)}`,
      status: {
        value: '{output.fields.status.name}',
        tones: Object.fromEntries(new Array(GUEST_TOOL_CARD_TONES_MAX).fill(null).map((_, index) => [
          index === 0 ? 's'.repeat(GUEST_TOOL_CARD_TONE_KEY_MAX) : `Status ${index}`, GUEST_TONES[index % GUEST_TONES.length],
        ])),
      },
      fields: new Array(GUEST_TOOL_CARD_FIELDS_MAX).fill(null).map((_, index) => ({ label: `Field ${index}`, value: `{output.fields.${index}}` })),
      link: { label: 'Open in tracker', url: '{output.url}' },
      open: { label: 'l'.repeat(40), item: '{output.key}' },
    };
    const result = withCard(card);
    expect(message(result)).toBe('ok');
    if (result.ok) expect(result.manifest.contributes.tools?.[0]?.card).toEqual(card);
  });

  test('one part is a card, and a link alone is not', () => {
    for (const card of [{ label: '{output.key}' }, { title: '{output}' }, { status: { value: '{output.state}' } }, { fields: [{ label: 'Owner', value: '{output.owner}' }] }]) {
      expect(message(withCard(card))).toBe('ok');
    }
    expect(withCard({ link: { label: 'Open', url: '{output.url}' } })).toMatchObject({
      ok: false, code: 'invalid-tools', message: 'contributes.tools[0].card: needs label, title, status or fields; a link or an open control alone is not a card.',
    });
    expect(withCard({})).toMatchObject({ ok: false, code: 'invalid-tools' });
  });

  test('card requires output "card" or "frame", and output "card" requires card', () => {
    const withTool = (tool: { [key: string]: JsonValue }) => parseManifest({ apiVersion: 1, contributes: { panel: validBlock.contributes.panel, tools: [{ match: 'x', ...tool }] } });
    for (const tool of [
      { output: 'card' },
      { card: { title: '{output.title}' } },
      { output: 'text', card: { title: '{output.title}' } },
      { output: 'table', columns: ['id'], card: { title: '{output.title}' } },
    ]) {
      expect(withTool(tool)).toMatchObject({
        ok: false, code: 'invalid-tools', message: 'contributes.tools[0].card: card requires output "card" or "frame", and output "card" requires card.',
      });
    }
  });

  test('rejects a card outside its shape', () => {
    const cases: unknown[] = [
      null,
      'card',
      { title: '{output.title}', footer: '{output.footer}' },
      { title: '' },
      { title: `{output.t}${'t'.repeat(GUEST_TOOL_TEMPLATE_MAX)}` },
      { title: 7 },
      { status: '{output.state}' },
      { status: { tones: { Done: 'success' } } },
      { status: { value: '{output.state}', tone: 'info' } },
      { status: { value: '{output.state}', tones: { Done: 'green' } } },
      { status: { value: '{output.state}', tones: { Done: 'accent' } } },
      { status: { value: '{output.state}', tones: { ['s'.repeat(GUEST_TOOL_CARD_TONE_KEY_MAX + 1)]: 'info' } } },
      { status: { value: '{output.state}', tones: { '': 'info' } } },
      { status: { value: '{output.state}', tones: Object.fromEntries(new Array(GUEST_TOOL_CARD_TONES_MAX + 1).fill(null).map((_, index) => [`s${index}`, 'info'])) } },
      { status: { value: '{output.state}', tones: ['info'] } },
      { fields: [] },
      { fields: new Array(GUEST_TOOL_CARD_FIELDS_MAX + 1).fill({ label: 'Owner', value: '{output.owner}' }) },
      { fields: [{ value: '{output.owner}' }] },
      { fields: [{ label: 'Owner' }] },
      { fields: [{ label: 'l'.repeat(41), value: '{output.owner}' }] },
      { fields: [{ label: 'Owner', value: '{output.owner}', tone: 'info' }] },
      { title: '{output.title}', link: '{output.url}' },
      { title: '{output.title}', link: { url: '{output.url}' } },
      { title: '{output.title}', link: { label: 'Open', url: '{output.url}', target: '_self' } },
      { title: '{output.title}', link: { label: 'l'.repeat(41), url: '{output.url}' } },
      { open: { label: 'Open', item: '{output.key}' } },
      { title: '{output.title}', open: '{output.key}' },
      { title: '{output.title}', open: { item: '{output.key}' } },
      { title: '{output.title}', open: { label: 'Open' } },
      { title: '{output.title}', open: { label: 'Open', item: '{output.key}', surface: 'dialog' } },
      { title: '{output.title}', open: { label: 'l'.repeat(41), item: '{output.key}' } },
    ];
    for (const card of cases) {
      expect(withCard(card)).toMatchObject({ ok: false, code: 'invalid-tools' });
    }
  });

  test('a card template reads the output and nothing else', () => {
    expect(withCard({ title: 'Issue' })).toMatchObject({
      ok: false, message: 'contributes.tools[0].card.title: needs at least one {output.path} placeholder.',
    });
    expect(withCard({ title: '{output.key} for {input.project}' })).toMatchObject({
      ok: false, message: "contributes.tools[0].card.title: a card reads the tool's output only: write {output.path} where it says {input.project}.",
    });
    for (const card of [
      { label: '{metadata.key}' },
      { status: { value: '{output.state} {settings.site}' } },
      { fields: [{ label: 'Owner', value: '{input.owner}' }] },
      { title: '{output.title}', open: { label: 'Open', item: '{input.key}' } },
      { title: '{output.title}', open: { label: 'Open', item: 'DEMO-1' } },
      { title: '{output.title}', open: { label: 'Open', item: '{output.key} {settings.site}' } },
      // Not placeholders, so nothing reads the output.
      { title: '{output.}' },
      { title: '{ output.title }' },
      { title: '{output.a b}' },
      { title: '{outputs.title}' },
    ]) {
      expect(withCard(card)).toMatchObject({ ok: false, code: 'invalid-tools' });
    }
  });

  test('a link is one placeholder or an https address written around placeholders', () => {
    const link = (url: JsonValue, extra?: { [key: string]: JsonValue }) => withCard({ title: '{output.title}', link: { label: 'Open', url } }, extra);
    for (const url of [
      '{output.url}',
      '{output.links.0.href}',
      'https://tracker.example/browse/{output.key}',
      'https://tracker.example/{output.project}/issues/{output.number}?from=chat#activity',
      'https://{output.site}/browse/{output.key}',
      'https://{output.team}.tracker.example/browse/{output.key}',
      'https://tracker.{output.region}.example/{output.key}',
      'https://tracker.example?issue={output.key}',
    ]) {
      expect(message(link(url))).toBe('ok');
    }
    for (const url of [
      'https://tracker.example/browse',
      'https://tracker.example/browse/{input.key}',
      'https://tracker.example/browse/{metadata.key}',
      'http://tracker.example/browse/{output.key}',
      '{output.origin}/browse/{output.key}',
      '{output.url}?from=chat',
      ' {output.scheme}://tracker.example/{output.key}',
      '//tracker.example/browse/{output.key}',
      '/browse/{output.key}',
      'javascript:open({output.key})',
      'https://user:{output.token}@tracker.example/{output.key}',
      'https://{output.user}@tracker.example/{output.key}',
      'https://tracker.example:{output.port}/browse/{output.key}',
      `https://tracker.example/{output.key}/${'p'.repeat(GUEST_TOOL_TEMPLATE_MAX)}`,
      7,
    ]) {
      expect(link(url)).toMatchObject({ ok: false, code: 'invalid-tools' });
    }
    expect(link('ftp://tracker.example/{output.key}')).toMatchObject({
      message: 'contributes.tools[0].card.link.url: an address written around placeholders starts with https://, has no user name or password, and takes no placeholder as its port.',
    });
    // A value keeps its dots when it is encoded, so a placeholder joined to the host's text could carry the host on.
    for (const url of [
      'https://tracker.example{output.path}',
      'https://tracker.example{output.path}/browse/{output.key}',
      'https://{output.team}tracker.example/{output.key}',
      'https://tracker-{output.region}.example/{output.key}',
      'https://{output.a}{output.b}.example/{output.key}',
    ]) {
      expect(link(url)).toMatchObject({ ok: false, code: 'invalid-tools' });
    }
    expect(link('https://tracker.example{output.path}')).toMatchObject({
      message: 'contributes.tools[0].card.link.url: in the host {output.path} stands between dots or at either end, like https://{settings.site}/… or https://{output.team}.tracker.example/…; start the path with / before a placeholder.',
    });
  });

  test('a link reads a declared setting that is not a secret', () => {
    const link = (url: string, extra: { [key: string]: JsonValue } = { integration }) => withCard({ title: '{output.title}', link: { label: 'Open', url } }, extra);

    expect(message(link('https://{settings.site}/browse/{output.key}'))).toBe('ok');
    expect(link('https://{settings.host}/browse/{output.key}')).toMatchObject({
      ok: false, code: 'invalid-tools', message: 'contributes.tools[0].card.link.url: {settings.host} names no contributes.integration.settings field.',
    });
    expect(link('https://{settings.api-key}/browse/{output.key}')).toMatchObject({
      ok: false, code: 'invalid-tools', message: 'contributes.tools[0].card.link.url: {settings.api-key} names a secret field, and a link reads only a field without "secret".',
    });
    // Without an integration there is no field to name.
    expect(link('https://{settings.site}/browse/{output.key}', {})).toMatchObject({
      ok: false, code: 'invalid-tools', message: 'contributes.tools[0].card.link.url: {settings.site} names no contributes.integration.settings field.',
    });
    for (const url of ['https://{settings.site}/browse', 'https://{settings}/{output.key}', 'https://{settings.site.host}/{output.key}', 'https://{settings.Site}/{output.key}', '{settings.site}']) {
      expect(link(url)).toMatchObject({ ok: false, code: 'invalid-tools' });
    }
    // A title is not a link: there the text stays as written and names nothing.
    expect(message(parseManifest({
      apiVersion: 1,
      contributes: { panel: validBlock.contributes.panel, tools: [{ match: 'x', title: '{settings.site} {input.key}' }] },
    }))).toBe('ok');
  });

  test('an open control opens the panel, so it needs panel.entry', () => {
    const card = { title: '{output.title}', open: { label: 'Open in panel', item: '{output.key}' } };
    expect(message(withCard(card))).toBe('ok');
    expect(parseManifest({
      apiVersion: 1,
      contributes: { panel: { id: 'tools-only', name: 'Tools Only', icon: 'tools' }, tools: [{ match: 'x', output: 'card', card }] },
    })).toMatchObject({
      ok: false, code: 'invalid-tools', message: 'contributes.tools[0].card.open: opens panel.entry with the item the card shows; declare panel.entry.',
    });
  });

  test('names the settings the card links read, each once', () => {
    expect(guestToolLinkSettingIds([
      { match: 'a', output: 'card', card: { title: '{output.t}', link: { label: 'Open', url: 'https://{settings.site}/{settings.space}/{output.key}' } } },
      { match: 'b', output: 'card', card: { title: '{output.t}', link: { label: 'Open', url: 'https://{settings.site}/{output.key}' } } },
      { match: 'c', title: '{settings.other}', output: 'card', card: { title: '{output.t}', link: { label: 'Open', url: '{output.url}' } } },
      { match: 'd' },
    ])).toEqual(['site', 'space']);
    expect(guestToolLinkSettingIds(undefined)).toEqual([]);
  });
});

describe('contributes.tools frame', () => {
  const frameOnlyPanel = { id: 'demo-tool-frame', name: 'Demo Tool Frame', icon: 'bar-chart-2' };
  const withTools = (tools: JsonValue, extra: { [key: string]: JsonValue } = {}) => parseManifestJson(JSON.stringify({
    apiVersion: OPENCHAMBER_SDK_API_VERSION,
    contributes: { panel: frameOnlyPanel, tools, ...extra },
  }));

  test('accepts output "frame" with entry, bounded height, and optional fallback card', () => {
    const tools = [
      { match: 'metrics_query', output: 'frame', frame: { entry: 'tool/index.html' } },
      { match: 'chart_*', output: 'frame', frame: { entry: 'frames/chart.HTML', height: 24 } },
      {
        match: 'deploy_status',
        output: 'frame',
        frame: { entry: 'tool/deploy.html', height: 960 },
        card: { title: '{output.summary}', status: { value: '{output.state}' } },
      },
    ];
    const result = withTools(tools);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.contributes.tools).toEqual(tools);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['toolFrames']);
  });

  test('requests toolFrames capability iff at least one tool declares frame', () => {
    const nonFrame = withTools([
      { match: 'metrics_query', output: 'json' },
      { match: 'deploy_status', output: 'card', card: { title: '{output.summary}' } },
    ]);
    expect(nonFrame.ok).toBe(true);
    if (nonFrame.ok) {
      expect(requestedGuestCapabilities(nonFrame.manifest.contributes)).toEqual([]);
    }

    const mixed = withTools([
      { match: 'metrics_query', output: 'json' },
      { match: 'chart_render', output: 'frame', frame: { entry: 'tool/chart.html' } },
    ]);
    expect(mixed.ok).toBe(true);
    if (mixed.ok) {
      expect(requestedGuestCapabilities(mixed.manifest.contributes)).toEqual(['toolFrames']);
    }
  });

  test('allows standalone tool-frame packages with frame runtime declarations and refuses panel-only hooks', () => {
    const standalone = withTools(
      [{ match: 'metrics_query', output: 'frame', frame: { entry: 'tool/index.html' } }],
      { capabilities: ['files'], origins: ['https://charts.example.com'] },
    );
    expect(standalone.ok).toBe(true);
    if (standalone.ok) {
      expect(requestedGuestCapabilities(standalone.manifest.contributes)).toEqual(['files', 'origins', 'toolFrames']);
    }

    for (const extra of [
      { attach: 'panel' },
      { page: true },
      { actions: [{ id: 'inspect', label: 'Inspect', where: 'message' }] },
      { commands: [{ name: 'inspect' }] },
    ]) {
      expect(withTools(
        [{ match: 'metrics_query', output: 'frame', frame: { entry: 'tool/index.html' } }],
        extra,
      )).toMatchObject({ ok: false, code: 'invalid-panel' });
    }
  });

  test('refuses frame without output "frame" and output "frame" without frame', () => {
    for (const tool of [
      { match: 'metrics_query', output: 'frame' },
      { match: 'metrics_query', frame: { entry: 'tool/index.html' } },
      { match: 'metrics_query', output: 'json', frame: { entry: 'tool/index.html' } },
      { match: 'metrics_query', output: 'card', card: { title: '{output.title}' }, frame: { entry: 'tool/index.html' } },
    ]) {
      expect(withTools([tool])).toMatchObject({
        ok: false,
        code: 'invalid-tools',
        message: 'contributes.tools[0].frame: frame and output "frame" come together: declare both or neither.',
      });
    }
  });

  test('refuses invalid frame entry paths, heights, and unknown keys', () => {
    const cases: JsonValue[] = [
      { entry: '../escape.html' },
      { entry: '/absolute/tool.html' },
      { entry: 'https://example.com/tool.html' },
      { entry: 'tool/main.js' },
      { entry: '' },
      { entry: 'tool/index.html', height: 23 },
      { entry: 'tool/index.html', height: 961 },
      { entry: 'tool/index.html', height: 120.5 },
      { entry: 'tool/index.html', height: '120' },
      { entry: 'tool/index.html', extra: true },
    ];
    for (const frame of cases) {
      expect(withTools([{ match: 'metrics_query', output: 'frame', frame }])).toMatchObject({
        ok: false,
        code: 'invalid-tools',
      });
    }
  });
});

describe('page-less extensions', () => {
  const pageless = { id: 'tools-only', name: 'Tools Only', icon: 'tools' };
  const withContributes = (extra: Partial<Omit<OpenChamberContributes, 'panel'>>) => parseManifest({
    apiVersion: 1,
    contributes: { panel: pageless, ...extra },
  });

  test('icon packs need no page or capability and list distinct package JSON files', () => {
    const iconPacks = ['pixel/icon-pack.json', 'silhouette/icon-pack.json'];
    const result = withContributes({ iconPacks });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { iconPacks } } });
    if (result.ok) expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual([]);
    const longest = `${'a/'.repeat(16)}${'b'.repeat(463)}.json`;
    expect(withContributes({ iconPacks: [longest] }).ok).toBe(true);
    for (const paths of [[], ['a.json', 'a.json'], ['../a.json'], ['https://example.org/a.json'], ['a.png'],
      ['art/.detail/pack.json'], ['art/.pack.json'], [`a${longest}`], [`${'a/'.repeat(17)}pack.json`],
      Array.from({ length: GUEST_ICON_PACKS_MAX + 1 }, (_, i) => `${i}.json`)]) {
      expect(withContributes({ iconPacks: paths })).toMatchObject({ ok: false, code: 'invalid-icon-packs' });
    }
  });

  test('pack and catalog images stay within machine file limits after adding the manifest folder', () => {
    const pack = { id: 'mono', name: 'Mono', tint: true };
    const boundary = `${'a/'.repeat(16)}${'b'.repeat(464)}.png`;
    const catalog = (image: string, detail: string) => guestIconPacksSchema.safeParse([{
      ...pack, icons: { cat: image }, details: { cat: detail },
    }]).success;
    expect(catalog(boundary, 'art/eyes.dark.PNG')).toBe(true);
    for (const path of ['art/.detail/cat.png', 'art/.cat.png', `a${boundary}`, `${'a/'.repeat(17)}cat.png`]) {
      expect(catalog(path, 'eyes.png')).toBe(false);
      expect(catalog('cat.png', path)).toBe(false);
    }
  });

  test('each pack owns its PNG paths and detail layers, and a key from a newer SDK is dropped', () => {
    const pixel = { id: 'pixel', name: 'Pixel', icons: { '025': 'icons/025.png' } };
    const mono = { ...pixel, id: 'mono', tint: true, details: { '025': 'details/025.png' } };
    expect(guestIconPacksSchema.parse([{ ...pixel, labels: { '025': 'Pal' } }, mono])).toEqual([pixel, mono]);
    expect(guestIconPacksSchema.safeParse([pixel, pixel]).success).toBe(false);
    const tooMany = Object.fromEntries(Array.from({ length: GUEST_ICON_PACK_ICONS_MAX + 1 }, (_, i) => [i, `${i}.png`]));
    for (const change of [
      { id: 'pack:id' }, { name: ' ' }, { icons: {} }, { icons: tooMany }, { icons: { 'bad:key': 'icon.png' } },
      { icons: { ...pixel.icons, ['__proto__']: 'icon.png' } },
      { icons: { a: '../icon.png' } }, { icons: { a: 'icon.svg' } }, { details: { '025': '/025.png' } },
      { details: { absent: 'a.png' } }, { tint: 'yes' },
    ]) expect(guestIconPackSchema.safeParse({ ...pixel, ...change }).success).toBe(false);
  });

  test('an icon image is a PNG whose sides fit the limit', () => {
    const header = (width: number, height: number) => {
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0, 0, 0, 0]);
      const view = new DataView(bytes.buffer);
      view.setUint32(16, width);
      view.setUint32(20, height);
      return bytes;
    };
    const max = GUEST_ICON_PACK_IMAGE_SIDE_MAX;
    expect(isIconPngHeader(header(max, max))).toBe(true);
    expect(isIconPngHeader(header(max + 1, 1))).toBe(false);
    expect(isIconPngHeader(header(1, max + 1))).toBe(false);
    expect(isIconPngHeader(header(0, 1))).toBe(false);
    expect(isIconPngHeader(header(1, 1).subarray(0, 20))).toBe(false);
    expect(isIconPngHeader(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(false);
  });

  test('a stored extension icon has three unambiguous identity parts', () => {
    expect(parseGuestIconRef('poke-chamber:Pack.1:025_A')).toEqual({ extensionId: 'poke-chamber', packId: 'Pack.1', iconId: '025_A' });
    for (const value of ['cat', 'X:mono:025', 'x::025', 'x:mono:', 'x:mono:025:', 'x:mono:../a', `x:mono:${'x'.repeat(129)}`]) {
      expect(parseGuestIconRef(value)).toBeNull();
    }
  });

  test('provider logos need no page and no capability', () => {
    const result = withContributes({ providerLogos: { acme: 'assets/acme.svg', 'wafer.ai': 'assets/wafer.PNG' } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.contributes.providerLogos).toEqual({ acme: 'assets/acme.svg', 'wafer.ai': 'assets/wafer.PNG' });
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual([]);
  });

  test('provider logos hold an icon pack, with an alias as another key for the same file', () => {
    const pack = Object.fromEntries(new Array(GUEST_PROVIDER_LOGOS_MAX).fill(null).map((_, index) => [`p${index}`, index % 2 === 0 ? 'a.svg' : 'b.png']));
    const result = withContributes({ providerLogos: pack });

    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.keys(result.manifest.contributes.providerLogos ?? {})).toHaveLength(GUEST_PROVIDER_LOGOS_MAX);
  });

  test('rejects malformed provider logos as invalid-provider-logos', () => {
    const tooMany = Object.fromEntries(new Array(GUEST_PROVIDER_LOGOS_MAX + 1).fill(null).map((_, index) => [`p${index}`, 'logo.svg']));
    const cases: Record<string, string>[] = [
      {},
      tooMany,
      { acme: 'acme.gif' },
      { acme: '../acme.svg' },
      { acme: '/acme.svg' },
      { acme: 'https://example.com/acme.svg' },
      { 'Not An Id': 'acme.svg' },
    ];
    for (const providerLogos of cases) {
      expect(withContributes({ providerLogos })).toMatchObject({ ok: false, code: 'invalid-provider-logos' });
    }
  });

  test('background entry enables actions, commands and granted APIs without a visible panel', () => {
    const result = withContributes({
      background: { entry: 'background/index.html' },
      actions: [{ id: 'inspect', label: 'Inspect', where: 'message', mode: 'background' }],
      commands: [{ name: 'task' }], attach: false,
      capabilities: ['files', 'model', 'sessions', 'prompt'], filesystem: ['~/notes/**'],
      service: { entry: 'service/main.js', runtime: 'host' },
      integration: { name: 'Tasks', description: 'Tasks', token: { apiOrigin: 'https://example.com' } },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(hasGuestPage(result.manifest.contributes)).toBe(false);
    expect(result.manifest.contributes.background).toEqual({ entry: 'background/index.html' });
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['prompt', 'sessions', 'files', 'model', 'service', 'network', 'filesystem']);
    expect(parseManifest({ ...validBlock, contributes: { ...validBlock.contributes, background: { entry: 'background/index.html' } } })).toMatchObject({ ok: true });
  });

  test('background-only packages reject visible surfaces and actions that would open a panel', () => {
    const visible: Partial<Omit<OpenChamberContributes, 'panel'>>[] = [
      { page: true }, { attach: true }, { attach: 'dialog' },
      { actions: [{ id: 'inspect', label: 'Inspect', where: 'message' }] },
      { actions: [{ id: 'inspect', label: 'Inspect', where: 'session', mode: 'open' }] },
    ];
    for (const extra of visible) {
      expect(withContributes({ ...extra, background: { entry: 'background/index.html' } })).toMatchObject({ ok: false, code: 'invalid-panel' });
    }
  });

  test('a full-screen page with its own entry needs no panel page', () => {
    const result = withContributes({ page: { entry: 'page/index.html', title: 'Kitchen' }, capabilities: ['sessions'] });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(hasGuestPage(result.manifest.contributes)).toBe(false);
    expect(resolvePageEntry(result.manifest.contributes)).toBe('page/index.html');
    expect(withContributes({ page: { entry: 'page/index.html' }, background: { entry: 'background/index.html' } })).toMatchObject({ ok: true });
    // `true` reuses panel.entry, so without one there is nothing to load.
    expect(withContributes({ page: true })).toMatchObject({ ok: false, code: 'invalid-panel' });
    // The page only hosts itself: what the host opens or invokes elsewhere still needs a panel or background entry.
    for (const extra of [{ attach: true }, { commands: [{ name: 'task' }] }, { actions: [{ id: 'inspect', label: 'Inspect', where: 'message' as const }] }]) {
      expect(withContributes({ page: { entry: 'page/index.html' }, ...extra })).toMatchObject({ ok: false, code: 'invalid-panel' });
    }
  });

  test('background entries must be package-local HTML', () => {
    for (const background of [{}, { entry: '' }, { entry: '../index.html' }, { entry: '/index.html' },
      { entry: 'https://example.com/index.html' }, { entry: 'background/main.js' }, { entry: 'a\\b.html' }]) {
      expect(parseManifestJson(JSON.stringify({ apiVersion: 1, contributes: { panel: pageless, background } })))
        .toMatchObject({ ok: false, code: 'invalid-background' });
    }
  });

  test('accepts a panel without entry that only declares tools', () => {
    const result = withContributes({ tools: [{ match: 'mcp.*', output: 'json' }] });
    expect(result).toEqual({
      ok: true,
      manifest: {
        apiVersion: 1,
        contributes: {
          panel: pageless,
          tools: [{ match: 'mcp.*', output: 'json' }],
        },
      },
    });
    if (result.ok) {
      expect(hasGuestPage(result.manifest.contributes)).toBe(false);
    }
    expect(withContributes({ attach: false, capabilities: [] })).toMatchObject({ ok: true });
    expect(hasGuestPage(validBlock.contributes)).toBe(true);
  });

  test('refuses every page-only contribution without entry as invalid-panel', () => {
    const cases: Partial<Omit<OpenChamberContributes, 'panel'>>[] = [
      { attach: true },
      { attach: 'panel' },
      { attach: 'dialog' },
      { attach: { mode: 'dialog', entry: 'panel/attach.html' } },
      { actions: [{ id: 'a', label: 'A', where: 'message' }] },
      { commands: [{ name: 'task' }] },
      { service: { entry: 'service/main.js', runtime: 'host' } },
      { integration: { name: 'X', description: 'Y', token: { apiOrigin: 'https://api.x.test' } } },
      { capabilities: ['prompt'] },
      { capabilities: ['sessions'] },
      { capabilities: ['files'] },
      { filesystem: ['~/.config/x/**'] },
    ];
    for (const extra of cases) {
      const result = withContributes({ ...extra, tools: [{ match: 'mcp.*' }] });
      expect(result).toMatchObject({ ok: false, code: 'invalid-panel' });
      if (!result.ok) {
        expect(result.message).toContain('needs panel.entry');
      }
    }
  });

  test('a service that provides the browser needs no panel or background entry', () => {
    const result = withContributes({
      service: { entry: 'service/main.js', runtime: 'host', provides: ['browser'] },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.contributes.service?.provides).toEqual(['browser']);
      expect(hasGuestPage(result.manifest.contributes)).toBe(false);
      expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['service']);
    }
  });

  test('refuses an unknown or repeated provides role as invalid-service', () => {
    expect(withContributes({
      service: { entry: 'service/main.js', runtime: 'host', provides: ['browser', 'browser'] },
    })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(parseManifestJson(JSON.stringify({
      apiVersion: 1,
      contributes: { panel: pageless, service: { entry: 'service/main.js', runtime: 'host', provides: ['printer'] } },
    }))).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(parseManifestJson(JSON.stringify({
      apiVersion: 1,
      contributes: { panel: pageless, service: { entry: 'service/main.js', runtime: 'host', provides: [] } },
    }))).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('a surface service needs no panel entry; with one, panel.dock and panel.size place it', () => {
    const ok = withContributes({ service: { entry: 'service/main.js', runtime: 'host', surface: true } });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.manifest.contributes.service?.surface).toBe(true);

    const withStrip = parseManifest({
      apiVersion: 1,
      contributes: {
        panel: { ...pageless, entry: 'panel/index.html', dock: 'right', size: 240 },
        service: { entry: 'service/main.js', runtime: 'host', surface: true },
      },
    });
    expect(withStrip.ok).toBe(true);
    if (withStrip.ok) expect(withStrip.manifest.contributes.panel).toMatchObject({ dock: 'right', size: 240 });

    expect(parseManifest({
      apiVersion: 1,
      contributes: { panel: { ...pageless, entry: 'panel/index.html', dock: 'bottom' } },
    })).toMatchObject({ ok: false, code: 'invalid-panel' });
    expect(parseManifest({
      apiVersion: 1,
      contributes: {
        panel: { ...pageless, entry: 'panel/index.html', size: 8 },
        service: { entry: 'service/main.js', runtime: 'host', surface: true },
      },
    })).toMatchObject({ ok: false, code: 'invalid-panel' });

    expect(parseManifestJson(JSON.stringify({
      apiVersion: 1,
      contributes: { panel: pageless, service: { entry: 'service/main.js', runtime: 'host', surface: false } },
    }))).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('still reports a malformed page-only field by its own code', () => {
    const bogusAttach = parseManifestJson(JSON.stringify({
      apiVersion: 1,
      contributes: { panel: pageless, attach: 'bogus' },
    }));
    expect(bogusAttach).toMatchObject({ ok: false, code: 'invalid-attach' });
    expect(withContributes({ commands: [] })).toMatchObject({ ok: false, code: 'invalid-commands' });
  });
});

describe('contributes.statusSection', () => {
  const pageless = { id: 'git-graph', name: 'Git graph', icon: 'git-commit' };
  const parse = (contributes: Record<string, unknown>) => parseManifestJson(JSON.stringify({ apiVersion: 1, contributes }));

  test('a status section alone is enough: no panel page, no rail icon', () => {
    const result = parse({ panel: pageless, statusSection: { entry: 'status/index.html', title: 'Recent commits', height: 160 } });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(hasGuestPage(result.manifest.contributes)).toBe(false);
    expect(resolveStatusSectionEntry(result.manifest.contributes)).toBe('status/index.html');
    expect(result.manifest.contributes.statusSection).toEqual({ entry: 'status/index.html', title: 'Recent commits', height: 160 });
  });

  test('the section frame may use a service and granted capabilities', () => {
    const result = parse({
      panel: pageless, statusSection: { entry: 'status/index.html' },
      service: { entry: 'service/main.js', runtime: 'host' }, capabilities: ['files'],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['files', 'service']);
  });

  test('true reuses panel.entry and needs one', () => {
    const result = parse({ panel: { ...pageless, entry: 'panel/index.html' }, statusSection: true });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(resolveStatusSectionEntry(result.manifest.contributes)).toBe('panel/index.html');
    expect(parse({ panel: pageless, statusSection: true })).toMatchObject({ ok: false, code: 'invalid-status-section' });
  });

  test('a status-only package cannot declare things that open or invoke another frame', () => {
    for (const extra of [
      { page: true }, { attach: 'dialog' }, { commands: [{ name: 'graph' }] },
      { actions: [{ id: 'inspect', label: 'Inspect', where: 'message', mode: 'background' }] },
    ]) {
      expect(parse({ panel: pageless, statusSection: { entry: 'status/index.html' }, ...extra })).toMatchObject({ ok: false, code: 'invalid-panel' });
    }
    expect(parse({
      panel: pageless, statusSection: { entry: 'status/index.html' }, background: { entry: 'background/index.html' },
      commands: [{ name: 'graph' }],
    })).toMatchObject({ ok: true });
  });

  test('refuses entries outside the package, non-HTML entries, and out-of-range sizes', () => {
    for (const statusSection of [false, {}, { entry: '../status.html' }, { entry: 'status/main.js' }, { entry: 'https://example.com/a.html' },
      { entry: 'status/index.html', height: 10 }, { entry: 'status/index.html', height: 481 }, { entry: 'status/index.html', height: 100.5 },
      { entry: 'status/index.html', title: '' }, { entry: 'status/index.html', title: 'x'.repeat(61) }]) {
      expect(parse({ panel: pageless, statusSection })).toMatchObject({ ok: false, code: 'invalid-status-section' });
    }
  });

  test('a source section is drawn by the host from the service, so it needs no frame', () => {
    const service = { entry: 'service/main.js', runtime: 'host' };
    const result = parse({ panel: pageless, statusSection: { source: { path: '/status' }, title: 'Resources' }, service });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(resolveStatusSectionEntry(result.manifest.contributes)).toBeNull();
    expect(resolveStatusSectionSource(result.manifest.contributes)).toEqual({ path: '/status', interval: 2000 });
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['service']);
  });

  test('a section may carry both, so hosts without source support load the frame', () => {
    const result = parse({
      panel: pageless, service: { entry: 'service/main.js', runtime: 'host' },
      statusSection: { entry: 'status/index.html', source: { path: '/status', interval: 5000 } },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);
    expect(resolveStatusSectionEntry(result.manifest.contributes)).toBe('status/index.html');
    expect(resolveStatusSectionSource(result.manifest.contributes)).toEqual({ path: '/status', interval: 5000 });
  });

  test('a source needs a service, a request path and an interval in range', () => {
    expect(parse({ panel: pageless, statusSection: { source: { path: '/status' } } }))
      .toMatchObject({ ok: false, code: 'invalid-status-section' });
    const service = { entry: 'service/main.js', runtime: 'host' };
    for (const source of [{ path: 'status' }, { path: '/../x' }, { path: 'https://x.dev/s' }, { path: '/s', interval: 500 },
      { path: '/s', interval: 120_000 }, { path: '/s', interval: 1500.5 }, { path: '/s', every: 2000 }]) {
      expect(parse({ panel: pageless, statusSection: { source }, service })).toMatchObject({ ok: false, code: 'invalid-status-section' });
    }
  });

  test('without a frame, frame-only grants still need a panel or background entry', () => {
    expect(parse({
      panel: pageless, statusSection: { source: { path: '/status' } },
      service: { entry: 'service/main.js', runtime: 'host' }, capabilities: ['files'],
    })).toMatchObject({ ok: false, code: 'invalid-panel' });
  });

  test('clamps heights to the host range', () => {
    expect(parse({ panel: pageless, statusSection: { entry: 'status/index.html', height: 480 } })).toMatchObject({ ok: true });
    expect(clampStatusSectionHeight(5)).toBe(24);
    expect(clampStatusSectionHeight(200.4)).toBe(200);
    expect(clampStatusSectionHeight(400)).toBe(400);
    expect(clampStatusSectionHeight(5000)).toBe(480);
    expect(clampStatusSectionHeight(Number.NaN)).toBe(120);
  });
});

describe('contributes.sourceControl', () => {
  const sourceControl = {
    wire: 1,
    label: 'Teahouse',
    terminology: { changeRequest: 'pullRequest', ci: 'checks' },
    referencePrefix: { changeRequest: '#', issue: '#' },
    repositoryPath: 'owner/name',
    instances: {
      defaultInstances: ['https://tea.example.com'],
      custom: true,
      allowLoopbackHttp: true,
      allowPort: true,
      placeholder: 'https://tea.example.com',
    },
    capabilities: { projects: true, issues: true, changeRequests: true, merge: { methods: ['merge'] }, liveSummaries: true },
    token: { header: 'authorization', scheme: 'token', scopes: ['write:repository'], createPath: '/user/settings/applications' },
    transport: { httpsUsername: { kind: 'login' }, appendDotGitToHttpsClone: false },
    limits: { commentMaxLength: 65_536, reviewerId: 'numeric', labelsMax: 100, reviewersMax: 50 },
    trackedItems: { batchLimit: 50 },
    presentation: {
      abbreviation: 'PR',
      promptNoun: 'pull request',
      sharedNumberSpace: true,
      iconPath: 'M2 6h15v5.5z',
      urls: { changeRequest: ['/{owner}/{repo}/pulls/{number}'], issue: ['/{owner}/{repo}/issues/{number}'] },
      features: {},
      changeRequestTemplates: ['.gitea/pull_request_template.md'],
    },
  };
  const manifest = <T,>(contributes: T, id = 'teahouse') => parseManifestJson(JSON.stringify({
    apiVersion: 1,
    contributes: {
      panel: { id, name: 'Teahouse', icon: 'git-branch-line' },
      service: { entry: 'service/main.js', runtime: 'host', provides: ['source-control'] },
      sourceControl,
      ...contributes,
    },
  }));
  const withSourceControl = <T,>(patch: T) => manifest({ sourceControl: { ...sourceControl, ...patch } });

  test('an optional URL conversion path uses the existing service path grammar', () => {
    const presentation = { ...sourceControl.presentation, urls: { ...sourceControl.presentation.urls, resolve: '/handle-url' } };
    expect(withSourceControl({ presentation })).toMatchObject({ ok: true, manifest: { contributes: { sourceControl: { presentation } } } });
    expect(withSourceControl({ presentation: { ...presentation, urls: { ...presentation.urls, resolve: 'https://other.example.test/handle-url' } } }).ok).toBe(false);
  });

  test('accepts service login alone or beside a token, and requires at least one', () => {
    const login = { kind: 'service', hint: 'Run teahouse auth login on the OpenChamber server' };
    const result = withSourceControl({ token: undefined, login });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { sourceControl: { login } } } });
    if (result.ok) expect(result.manifest.contributes.sourceControl).not.toHaveProperty('token');
    expect(withSourceControl({ login }).ok).toBe(true);
    expect(withSourceControl({ login: { ...login, hint: `  ${login.hint}  ` } }))
      .toMatchObject({ ok: true, manifest: { contributes: { sourceControl: { login } } } });
    expect(withSourceControl({ login: { ...login, hint: '   ' } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ login: { ...login, future: true } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ token: undefined })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ login: { kind: 'service', hint: '' } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ login: { kind: 'cli', hint: 'Sign in' } })).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('a source-control service needs no panel entry, and capabilities left out are off', () => {
    const result = manifest({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const parsed = result.manifest.contributes.sourceControl;
    expect(parsed?.capabilities).toEqual({
      projects: true, issues: true, changeRequests: true, draftChangeRequests: false, merge: { methods: ['merge'] },
      ci: false, comments: false, commentEdit: false, reviews: false, state: false, labels: false, reviewers: false,
      reviewThreads: { reply: false, resolve: false },
      changeRequestPatch: false, liveSummaries: true,
    });
    expect(parsed?.presentation.features).toEqual({ authorCanReview: false, issueCloseReason: false, issueAssignees: false, baseChange: false, updateBranch: false, rebase: false });
    expect(parsed && toPublicSourceControl(parsed)).toEqual({ label: 'Teahouse', defaultInstances: ['https://tea.example.com'], custom: true });
  });

  test('issueAssignees is off unless declared, and a non-boolean reads as off', () => {
    const declared = withSourceControl({
      presentation: { ...sourceControl.presentation, features: { issueAssignees: true } },
    });
    expect(declared.ok).toBe(true);
    if (declared.ok) {
      expect(declared.manifest.contributes.sourceControl?.presentation.features).toMatchObject({ issueAssignees: true });
    }
    const degraded = withSourceControl({
      presentation: { ...sourceControl.presentation, features: { issueAssignees: 'yes' } },
    });
    expect(degraded.ok).toBe(true);
    if (degraded.ok) {
      expect(degraded.manifest.contributes.sourceControl?.presentation.features).toMatchObject({ issueAssignees: false });
    }
  });

  test('the role and the contribution come together', () => {
    const withoutContribution = parseManifestJson(JSON.stringify({
      apiVersion: 1,
      contributes: {
        panel: { id: 'teahouse', name: 'Teahouse', icon: 'window' },
        service: { entry: 'service/main.js', runtime: 'host', provides: ['source-control'] },
      },
    }));
    expect(withoutContribution).toMatchObject({ ok: false, code: 'invalid-service' });
    if (!withoutContribution.ok) expect(withoutContribution.message).toContain('come together');
    expect(manifest({ service: { entry: 'service/main.js', runtime: 'host', provides: ['browser'] } }))
      .toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('the guest id leaves room for the ext- prefix in a 32-character provider id', () => {
    expect(manifest({}, 'a'.repeat(28)).ok).toBe(true);
    const long = manifest({}, 'a'.repeat(29));
    expect(long).toMatchObject({ ok: false, code: 'invalid-service' });
    if (!long.ok) expect(long.message).toContain('ext-<panel.id>');
  });

  test('refuses unknown keys, bad origins and a token header that contradicts its scheme', () => {
    expect(withSourceControl({ id: 'gitea' })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ wire: 2 })).toMatchObject({ ok: false, code: 'invalid-service' });
    const instances = <T,>(patch: T) => withSourceControl({ instances: { ...sourceControl.instances, ...patch } });
    expect(instances({ defaultInstances: ['http://tea.example.com'] })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(instances({ defaultInstances: ['https://tea.example.com/sub'] })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(instances({ defaultInstances: ['https://a.example', 'https://b.example', 'https://c.example', 'https://d.example', 'https://e.example'] }))
      .toMatchObject({ ok: false, code: 'invalid-service' });
    expect(instances({ custom: false, defaultInstances: [] })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(instances({ custom: false }).ok).toBe(true);
    const token = <T,>(patch: T) => withSourceControl({ token: { ...sourceControl.token, ...patch } });
    expect(token({ header: 'private-token', scheme: 'none' }).ok).toBe(true);
    expect(token({ header: 'private-token', scheme: 'bearer' })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(token({ header: 'authorization', scheme: 'none' })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ capabilities: { ...sourceControl.capabilities, uploads: true } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ trackedItems: { batchLimit: 51 } })).toMatchObject({ ok: false, code: 'invalid-service' });
    // Threads are declared through `capabilities.reviewThreads`; this presentation flag is not declarable.
    expect(withSourceControl({ presentation: { ...sourceControl.presentation, features: { startThread: true } } }))
      .toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ presentation: { ...sourceControl.presentation, iconPath: '"/><script>' } }))
      .toMatchObject({ ok: false, code: 'invalid-service' });
    for (const template of ['../secrets.md', '/etc/passwd', '.github/./x.md']) {
      expect(withSourceControl({ presentation: { ...sourceControl.presentation, changeRequestTemplates: [template] } }))
        .toMatchObject({ ok: false, code: 'invalid-service' });
    }
  });

  test('a change-based host declares the change term, votes, revisions, submit and basic auth', () => {
    const result = withSourceControl({
      terminology: { changeRequest: 'change', ci: 'checks' },
      capabilities: { ...sourceControl.capabilities, reviews: true, merge: { methods: ['submit'] }, reviewModel: 'votes', revisions: true },
      token: { header: 'authorization', scheme: 'basic', username: true, scopes: [], createPath: '/settings/' },
      presentation: { ...sourceControl.presentation, features: { submitRequirements: true } },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const parsed = result.manifest.contributes.sourceControl;
    expect(parsed?.terminology.changeRequest).toBe('change');
    expect(parsed?.capabilities).toMatchObject({ merge: { methods: ['submit'] }, reviewModel: 'votes', revisions: true });
    expect(parsed?.token).toMatchObject({ scheme: 'basic', username: true });
    expect(parsed?.presentation.features).toEqual({ authorCanReview: false, issueCloseReason: false, issueAssignees: false, baseChange: false, updateBranch: false, rebase: false, submitRequirements: true });
    expect(withSourceControl({ capabilities: { ...sourceControl.capabilities, reviewModel: 'stars' } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withSourceControl({ terminology: { changeRequest: 'patch', ci: 'checks' } })).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('an edit-capable host declares issueEdit and changeRequestEdit', () => {
    const result = withSourceControl({
      presentation: { ...sourceControl.presentation, features: { issueEdit: true, changeRequestEdit: true } },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.contributes.sourceControl?.presentation.features)
      .toMatchObject({ issueEdit: true, changeRequestEdit: true });
    expect(withSourceControl({ presentation: { ...sourceControl.presentation, features: { issueEdit: 'yes' } } }))
      .toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('a host declares baseChange and updateBranch, and a non-boolean reads as off', () => {
    const declared = withSourceControl({
      presentation: { ...sourceControl.presentation, features: { baseChange: true, updateBranch: true } },
    });
    expect(declared.ok).toBe(true);
    if (declared.ok) {
      expect(declared.manifest.contributes.sourceControl?.presentation.features)
        .toMatchObject({ baseChange: true, updateBranch: true });
    }
    const degraded = withSourceControl({
      presentation: { ...sourceControl.presentation, features: { baseChange: 'yes', updateBranch: 1 } },
    });
    expect(degraded.ok).toBe(true);
    if (degraded.ok) {
      expect(degraded.manifest.contributes.sourceControl?.presentation.features)
        .toMatchObject({ baseChange: false, updateBranch: false });
    }
  });

  test('declares replying to and resolving review threads, and degrades a bad value', () => {
    const threads = withSourceControl({
      capabilities: { ...sourceControl.capabilities, reviewThreads: { reply: true } },
    });
    expect(threads).toMatchObject({
      ok: true,
      manifest: { contributes: { sourceControl: { capabilities: { reviewThreads: { reply: true, resolve: false } } } } },
    });
    const degradedThread = withSourceControl({
      capabilities: { ...sourceControl.capabilities, reviewThreads: { reply: 'yes', resolve: true } },
    });
    if (!degradedThread.ok) throw new Error(degradedThread.message);
    expect(degradedThread.manifest.contributes.sourceControl?.capabilities.reviewThreads)
      .toEqual({ reply: false, resolve: true });
    // Starting a thread is not declarable.
    expect(withSourceControl({
      capabilities: { ...sourceControl.capabilities, reviewThreads: { start: true, reply: true } },
    })).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('declares review drafts and degrades a bad fileComments value', () => {
    const drafts = withSourceControl({
      capabilities: { ...sourceControl.capabilities, reviewDrafts: { fileComments: true } },
    });
    expect(drafts).toMatchObject({
      ok: true,
      manifest: { contributes: { sourceControl: { capabilities: { reviewDrafts: { fileComments: true } } } } },
    });
    const degradedFileComments = withSourceControl({
      capabilities: { ...sourceControl.capabilities, reviewDrafts: { fileComments: 'yes' } },
    });
    if (!degradedFileComments.ok) throw new Error(degradedFileComments.message);
    expect(degradedFileComments.manifest.contributes.sourceControl?.capabilities.reviewDrafts)
      .toEqual({ fileComments: false });
  });

  test('declares review dismissal and degrades a bad value', () => {
    expect(withSourceControl({ capabilities: { ...sourceControl.capabilities, reviewDismiss: 'others' } }))
      .toMatchObject({ ok: true, manifest: { contributes: { sourceControl: { capabilities: { reviewDismiss: 'others' } } } } });
    const degradedDismiss = withSourceControl({ capabilities: { ...sourceControl.capabilities, reviewDismiss: 'mine' } });
    if (!degradedDismiss.ok) throw new Error(degradedDismiss.message);
    expect(degradedDismiss.manifest.contributes.sourceControl?.capabilities.reviewDismiss).toBeUndefined();
  });

  test('submit is the only merge method when present', () => {
    const merge = (methods: string[]) => withSourceControl({ capabilities: { ...sourceControl.capabilities, merge: { methods } } });
    expect(merge(['submit']).ok).toBe(true);
    for (const methods of [['submit', 'merge'], ['squash', 'submit'], ['submit', 'submit']]) {
      const result = merge(methods);
      expect(result).toMatchObject({ ok: false, code: 'invalid-service' });
      if (!result.ok) expect(result.message.startsWith('contributes.sourceControl.capabilities.merge')).toBe(true);
    }
  });

  test('the basic scheme needs a username field, and only basic takes one', () => {
    const token = <T,>(patch: T) => withSourceControl({ token: { ...sourceControl.token, ...patch } });
    expect(token({ scheme: 'basic', username: true }).ok).toBe(true);
    const missing = token({ scheme: 'basic' });
    expect(missing).toMatchObject({ ok: false, code: 'invalid-service' });
    if (!missing.ok) expect(missing.message.startsWith('contributes.sourceControl.token')).toBe(true);
    expect(token({ scheme: 'basic', username: false })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(token({ scheme: 'token', username: true })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(token({ header: 'private-token', scheme: 'basic', username: true })).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('URL templates take only the known placeholders as whole segments, never a pattern', () => {
    const urls = (changeRequest: string[], repositoryPath = 'owner/name') => withSourceControl({
      repositoryPath,
      presentation: { ...sourceControl.presentation, urls: { changeRequest, issue: [] } },
    });
    expect(urls(['/{owner}/{repo}/pulls/{number}']).ok).toBe(true);
    expect(urls(['/{namespace+}/{repo}/-/merge_requests/{number}'], 'namespace/name').ok).toBe(true);
    for (const bad of [
      '{owner}/{repo}/pulls/{number}',
      '/{owner}/{repo}/pulls/(\\d+)',
      '/{owner}/{repo}/pulls/{id}',
      '/{owner}/{repo}/pulls/n{number}',
      '/{owner}/{repo}/pulls',
      '/{owner}/{repo}/{repo}/{number}',
      '/{namespace+}/{repo}/pulls/{number}',
      '/{owner}//{repo}/{number}',
    ]) {
      const result = urls([bad]);
      expect(result).toMatchObject({ ok: false, code: 'invalid-service' });
      if (!result.ok) expect(result.message).toContain('contributes.sourceControl');
    }
    expect(urls(['/{owner}/{repo}/pulls/{number}'], 'namespace/name')).toMatchObject({ ok: false, code: 'invalid-service' });
    // A normalized URL never has these segments, so such a template could never match.
    for (const dotted of ['/{owner}/{repo}/./pulls/{number}', '/{owner}/{repo}/../pulls/{number}']) {
      expect(urls([dotted])).toMatchObject({ ok: false, code: 'invalid-service' });
    }
  });

  test('refuses a template that is both a change request and an issue template', () => {
    const result = withSourceControl({
      presentation: {
        ...sourceControl.presentation,
        urls: { changeRequest: ['/{owner}/{repo}/items/{number}'], issue: ['/{owner}/{repo}/issues/{number}', '/{owner}/{repo}/items/{number}'] },
      },
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid-service' });
    if (!result.ok) expect(result.message).toContain('contributes.sourceControl.presentation.urls.issue[1]');
  });

  test('names the field a refined value failed at', () => {
    const cases: Array<[object, string]> = [
      [{ instances: { ...sourceControl.instances, defaultInstances: ['https://git.example.com/'] } }, 'contributes.sourceControl.instances.defaultInstances[0]'],
      [{ token: { ...sourceControl.token, createPath: '/a/../b' } }, 'contributes.sourceControl.token.createPath'],
      [{ presentation: { ...sourceControl.presentation, changeRequestTemplates: ['ok.md', '../x.md'] } }, 'contributes.sourceControl.presentation.changeRequestTemplates[1]'],
      [{ presentation: { ...sourceControl.presentation, urls: { changeRequest: ['/{owner}/{repo}'], issue: [] } } }, 'contributes.sourceControl.presentation.urls.changeRequest[0]'],
      [{ wire: 2 }, 'contributes.sourceControl.wire'],
    ];
    for (const [patch, field] of cases) {
      const result = withSourceControl(patch);
      expect(result).toMatchObject({ ok: false, code: 'invalid-service' });
      if (!result.ok) expect(result.message.startsWith(field)).toBe(true);
    }
  });
});

describe('contributes.sessionEvents', () => {
  const pageless = { id: 'acme-events', name: 'Events', icon: 'window' };
  const service = { entry: 'service/main.js', runtime: 'host' };
  const parse = <T,>(contributes: T) => parseManifestJson(JSON.stringify({ apiVersion: OPENCHAMBER_SDK_API_VERSION, contributes }));

  test('a service-only package may subscribe to events and asks for transcript only with content', () => {
    const result = parse({ panel: pageless, service, sessionEvents: { events: ['turn-finished', 'question-asked'] } });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { sessionEvents: { events: ['turn-finished', 'question-asked'] } } } });
    if (!result.ok) throw new Error(result.message);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['service']);
    expect(toPublicSessionEvents(result.manifest.contributes.sessionEvents!)).toEqual({ events: ['turn-finished', 'question-asked'], content: false });

    const withContent = parse({ panel: pageless, service, sessionEvents: { events: ['turn-finished'], content: true } });
    if (!withContent.ok) throw new Error(withContent.message);
    expect(requestedGuestCapabilities(withContent.manifest.contributes)).toEqual(['service', 'transcript']);
    expect(toPublicSessionEvents(withContent.manifest.contributes.sessionEvents!)).toEqual({ events: ['turn-finished'], content: true });
  });

  test('needs contributes.service, and its fields are checked', () => {
    expect(parse({ panel: pageless, sessionEvents: { events: ['turn-finished'] } })).toMatchObject({
      ok: false, code: 'invalid-session-events', message: expect.stringContaining('declare contributes.service'),
    });
    expect(parse({ panel: pageless, service, sessionEvents: { events: [] } })).toMatchObject({ ok: false, code: 'invalid-session-events' });
    expect(parse({ panel: pageless, service, sessionEvents: { events: ['turn-finished', 'turn-finished'] } })).toMatchObject({ ok: false, code: 'invalid-session-events' });
    expect(parse({ panel: pageless, service, sessionEvents: { events: ['turn-aborted'] } })).toMatchObject({ ok: false, code: 'invalid-session-events' });
    expect(parse({ panel: pageless, service, sessionEvents: { events: ['turn-finished'], content: false } })).toMatchObject({ ok: false, code: 'invalid-session-events' });
    expect(parse({ panel: pageless, service, sessionEvents: { events: ['turn-finished'], projects: ['/repo'] } })).toMatchObject({ ok: false, code: 'invalid-session-events' });
    expect(parse({ panel: pageless, service, sessionEvents: ['turn-finished'] })).toMatchObject({ ok: false, code: 'invalid-session-events' });
  });

  test('a subscribing service beside a panel keeps the panel\'s other contributions', () => {
    const result = parse({ panel: { ...pageless, entry: 'panel/index.html' }, service, sessionEvents: { events: ['turn-failed'] }, capabilities: ['files'] });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(result.message);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['files', 'service']);
  });
});

describe('contributes.waits', () => {
  const pageless = { id: 'wait-kit', name: 'Wait Kit', icon: 'timer' };
  const service = { entry: 'service/main.js', runtime: 'host' };
  const timer = { id: 'timer', title: 'Timer', description: 'Wakes the session after some seconds', params: { seconds: { type: 'number', required: true } }, interval: 10_000, stop: true };
  const parse = <T,>(contributes: T) => parseManifestJson(JSON.stringify({ apiVersion: OPENCHAMBER_SDK_API_VERSION, contributes }));

  test('a service-only package may declare waits and asks for wake', () => {
    const result = parse({ panel: pageless, service, waits: [timer, { id: 'url-ready', title: 'URL ready', description: 'Wakes when a URL answers' }] });
    if (!result.ok) throw new Error(result.message);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['service', 'wake']);
    expect(result.manifest.contributes.waits?.[0]).toMatchObject({ stop: true });
    expect(toPublicWaits(result.manifest.contributes.waits!)).toEqual([
      { id: 'timer', title: 'Timer', description: 'Wakes the session after some seconds', params: { seconds: { type: 'number', required: true } }, interval: 10_000 },
      { id: 'url-ready', title: 'URL ready', description: 'Wakes when a URL answers', params: {}, interval: WAIT_CHECK_INTERVAL_DEFAULT },
    ]);
  });

  test('needs contributes.service, and its fields are checked', () => {
    expect(parse({ panel: pageless, waits: [timer] })).toMatchObject({
      ok: false, code: 'invalid-waits', message: expect.stringContaining('declare contributes.service'),
    });
    const invalid = [
      [],
      [timer, timer],
      [{ ...timer, id: 'Timer' }],
      [{ ...timer, title: '' }],
      [{ ...timer, interval: 1_000 }],
      [{ ...timer, params: { seconds: { type: 'date' } } }],
      [{ ...timer, params: { seconds: { type: 'number', required: false } } }],
      [{ ...timer, params: { 'two words': { type: 'string' } } }],
      [{ ...timer, params: Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`p${index}`, { type: 'string' }])) }],
      [{ ...timer, schedule: 'daily' }],
      [{ ...timer, stop: false }],
    ];
    for (const waits of invalid) {
      expect(parse({ panel: pageless, service, waits })).toMatchObject({ ok: false, code: 'invalid-waits' });
    }
  });
});

describe('contributes.notifications', () => {
  const pageless = { id: 'slack-bridge', name: 'Slack Bridge', icon: 'notification-3' };
  const role = { entry: 'service/main.js', runtime: 'host', provides: ['notifications'] };
  const channel = {
    label: 'Slack',
    instances: { kind: 'fixed', origin: 'https://slack.com' },
    token: { header: 'authorization', scheme: 'bearer', scopes: ['chat:write'], createPath: '/apps' },
  };
  const parse = <T,>(contributes: T) => parseManifestJson(JSON.stringify({ apiVersion: OPENCHAMBER_SDK_API_VERSION, contributes }));

  test('the role and the contribution come together and name a channel OpenChamber can draw without the service', () => {
    const result = parse({ panel: pageless, service: role, notifications: channel });
    expect(result).toMatchObject({ ok: true, manifest: { contributes: { notifications: channel } } });
    if (!result.ok) throw new Error(result.message);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['service']);
    expect(toPublicNotifications(result.manifest.contributes.notifications!)).toEqual({
      label: 'Slack', instances: { kind: 'fixed', origin: 'https://slack.com' }, token: { scheme: 'bearer', username: false, scopes: ['chat:write'], createPath: '/apps' },
    });
    const typed = parse({ panel: pageless, service: role, notifications: { ...channel, instances: { kind: 'user', label: 'Homeserver', placeholder: 'https://matrix.example.org' } } });
    expect(typed).toMatchObject({ ok: true });

    expect(parse({ panel: pageless, service: role })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('come together') });
    expect(parse({ panel: pageless, service: { ...role, provides: undefined }, notifications: channel })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(parse({ panel: { ...pageless, id: 'a'.repeat(29) }, service: role, notifications: channel })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('28') });
  });

  test('its fields are checked and named', () => {
    const withChannel = <T,>(patch: T) => parse({ panel: pageless, service: role, notifications: { ...channel, ...patch } });
    expect(withChannel({ instances: { kind: 'fixed', origin: 'http://slack.com' } })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('contributes.notifications.instances') });
    expect(withChannel({ instances: { kind: 'fixed', origin: 'https://slack.com/api' } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withChannel({ instances: { kind: 'user' } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withChannel({ token: { header: 'private-token', scheme: 'bearer' } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withChannel({ token: { header: 'authorization', scheme: 'basic' } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withChannel({ token: { header: 'authorization', scheme: 'basic', username: true } })).toMatchObject({ ok: true });
    expect(withChannel({ label: '' })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withChannel({ extra: 1 })).toMatchObject({ ok: false, code: 'invalid-service' });
  });
});

describe('contributes.tracker', () => {
  const pageless = { id: 'youtrack', name: 'YouTrack', icon: 'bug' };
  const role = { entry: 'service/main.js', runtime: 'host', provides: ['tracker'] };
  const tracker = {
    wire: 1,
    label: 'YouTrack',
    instances: { kind: 'user', label: 'Server address', placeholder: 'https://youtrack.example.com' },
    auth: {
      token: { header: 'authorization', scheme: 'bearer', scopes: ['YouTrack'], createPath: '/users/me?tab=account-security' },
      oauth: { authorizeUrl: '/hub/api/rest/oauth2/auth', tokenUrl: '/hub/api/rest/oauth2/token', scopes: ['YouTrack'] },
    },
    capabilities: { stateUpdate: true, labels: true, priority: true, filters: { people: true, saved: true }, projectMapping: true, sessionComments: true },
    stateFilters: ['open', 'all', 'todo', 'in-progress', 'done', 'inReview'],
    identifier: 'key-number',
    urls: { item: ['/issue/{id}', '/{segments+}/issue/{id}', '/agiles/{segment}/current?issue={id}'] },
  };
  const parse = <T,>(contributes: T) => parseManifestJson(JSON.stringify({ apiVersion: OPENCHAMBER_SDK_API_VERSION, contributes }));

  test('the role and the contribution come together and name a tracker OpenChamber can list without the service', () => {
    const result = parse({ panel: pageless, service: role, tracker });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(result.message);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['service']);
    const parsed = result.manifest.contributes.tracker!;
    // Capabilities left out are off; filters default together.
    expect(parsed.capabilities).toEqual({
      multipleAccounts: false, stateUpdate: true, children: false, labels: true, priority: true, fields: false,
      filters: { people: true, priority: false, saved: true }, projectMapping: true, sessionComments: true, comments: false,
    });
    expect(toPublicTracker(parsed)).toEqual({
      label: 'YouTrack',
      instances: { kind: 'user', label: 'Server address', placeholder: 'https://youtrack.example.com' },
      authMethods: ['oauth', 'token'],
      token: { scheme: 'bearer', username: false, scopes: ['YouTrack'], createPath: '/users/me?tab=account-security' },
      oauth: { scopes: ['YouTrack'] },
    });
    const withFields = parse({ panel: pageless, service: role, tracker: { ...tracker, capabilities: { ...tracker.capabilities, fields: true } } });
    expect(withFields).toMatchObject({ ok: true, manifest: { contributes: { tracker: { capabilities: { fields: true } } } } });
    const fixed = parse({ panel: pageless, service: role, tracker: { ...tracker, instances: { kind: 'fixed', origin: 'https://tracker.example.com' }, auth: { token: tracker.auth.token } } });
    expect(fixed).toMatchObject({ ok: true });
    if (!fixed.ok) throw new Error(fixed.message);
    expect(toPublicTracker(fixed.manifest.contributes.tracker!).authMethods).toEqual(['token']);

    expect(parse({ panel: pageless, service: role })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('come together') });
    expect(parse({ panel: pageless, service: { ...role, provides: undefined }, tracker })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(parse({ panel: { ...pageless, id: 'a'.repeat(29) }, service: role, tracker })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('28') });
  });

  test('comments is its own capability: off unless the service writes item comments', () => {
    const off = parse({ panel: pageless, service: role, tracker });
    expect(off).toMatchObject({ ok: true });
    if (!off.ok) throw new Error(off.message);
    expect(off.manifest.contributes.tracker!.capabilities.comments).toBe(false);
    const on = parse({ panel: pageless, service: role, tracker: { ...tracker, capabilities: { ...tracker.capabilities, comments: true } } });
    expect(on).toMatchObject({ ok: true });
    if (!on.ok) throw new Error(on.message);
    expect(on.manifest.contributes.tracker!.capabilities.comments).toBe(true);
  });

  test('an extension is a Git host or a tracker, never both', () => {
    const result = parse({
      panel: pageless,
      service: { ...role, provides: ['tracker', 'source-control'] },
      tracker,
      sourceControl: {
        wire: 1, label: 'Forge', terminology: { changeRequest: 'pullRequest', ci: 'checks' }, referencePrefix: { changeRequest: '#', issue: '#' },
        repositoryPath: 'owner/name', instances: { defaultInstances: ['https://forge.example.com'], custom: false, allowLoopbackHttp: false, allowPort: false, placeholder: '' },
        capabilities: {}, token: { header: 'authorization', scheme: 'token', scopes: [] },
        transport: { httpsUsername: { kind: 'login' }, appendDotGitToHttpsClone: false },
        limits: { commentMaxLength: 1000, reviewerId: 'login', labelsMax: 10, reviewersMax: 5 },
        trackedItems: { batchLimit: 10 },
        presentation: { abbreviation: 'PR', promptNoun: 'pull request', sharedNumberSpace: true, urls: { changeRequest: ['/{owner}/{repo}/pulls/{number}'], issue: ['/{owner}/{repo}/issues/{number}'] }, features: {}, changeRequestTemplates: [] },
      },
    });
    expect(result).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('never both') });
  });

  test('link templates are paths with placeholders, or a query that carries the identifier', () => {
    const ok = ['/browse/{id}', '/issue/{id}/{segment}', '/{segments+}/issue/{id}', '/{segments+}?selectedIssue={id}', '/?issue={id}', '/c/{id}'];
    const bad = [
      'browse/{id}', '/browse', '/browse/{id}/{id}', '/{segments+}/{segments+}/{id}', '/browse/{issue}', '/browse/(.*)',
      '/browse/{id}?x={id}', '/a?selectedIssue=', '/a?selected Issue={id}', '/../{id}', `/${'a'.repeat(260)}/{id}`,
    ];
    for (const template of ok) expect([template, isTrackerUrlTemplate(template)]).toEqual([template, true]);
    for (const template of bad) expect([template, isTrackerUrlTemplate(template)]).toEqual([template, false]);
    const withUrls = (item: string[]) => parse({ panel: pageless, service: role, tracker: { ...tracker, urls: { item } } });
    expect(withUrls(['/browse/(.*)'])).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('contributes.tracker.urls.item[0]') });
    expect(withUrls([])).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withUrls(['/browse/{id}', '/browse/{id}'])).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('its fields are checked and named', () => {
    const withTracker = <T,>(patch: T) => parse({ panel: pageless, service: role, tracker: { ...tracker, ...patch } });
    expect(withTracker({ wire: 2 })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('contributes.tracker.wire') });
    expect(withTracker({ instances: { kind: 'fixed', origin: 'http://tracker.example.com' } })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('contributes.tracker.instances') });
    expect(withTracker({ auth: {} })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('token, oauth, login or a combination') });
    const login = { kind: 'service', hint: 'Connect your account in the Acme panel' };
    const loginOnly = withTracker({ auth: { login: { ...login, hint: `  ${login.hint}  ` } } });
    expect(loginOnly).toMatchObject({ ok: true, manifest: { contributes: { tracker: { auth: { login } } } } });
    if (!loginOnly.ok) throw new Error(loginOnly.message);
    expect(toPublicTracker(loginOnly.manifest.contributes.tracker!)).toMatchObject({ authMethods: [], login: { hint: login.hint } });
    expect(withTracker({ auth: { ...tracker.auth, login } })).toMatchObject({ ok: true });
    expect(withTracker({ auth: { login: { ...login, hint: '   ' } } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ auth: { login: { ...login, kind: 'cli' } } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ auth: { login: { ...login, future: true } } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ auth: { oauth: { authorizeUrl: 'http://auth.example.com/authorize', tokenUrl: '/token' } } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ auth: { oauth: { authorizeUrl: 'https://auth.example.com/authorize', tokenUrl: 'https://auth.example.com/token' } } })).toMatchObject({ ok: true });
    expect(withTracker({ auth: { token: { header: 'authorization', scheme: 'basic' } } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ auth: { token: { header: 'authorization', scheme: 'basic', username: true } } })).toMatchObject({ ok: true });
    expect(withTracker({ stateFilters: ['all', 'open'] })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('start with') });
    expect(withTracker({ stateFilters: ['open', 'all', 'done', 'done'] })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ stateFilters: ['open', 'all', 'In Review'] })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ identifier: 'uuid' })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('contributes.tracker.identifier') });
    expect(withTracker({ capabilities: { hostAccess: true } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ capabilities: { filters: { saved: 'yes' } } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ capabilities: { filters: { saved: true } } })).toMatchObject({ ok: true, manifest: { contributes: { tracker: { capabilities: { filters: { people: false, priority: false, saved: true } } } } } });
    expect(withTracker({ label: '' })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withTracker({ extra: 1 })).toMatchObject({ ok: false, code: 'invalid-service' });
  });
});

describe('contributes.quota', () => {
  const pageless = { id: 'teapot-usage', name: 'Teapot Usage', icon: 'cup' };
  const role = { entry: 'service/main.js', runtime: 'host', provides: ['quota'] };
  const quota = { providers: ['openrouter', 'deepinfra'] };
  const parse = <T,>(contributes: T) => parseManifestJson(JSON.stringify({ apiVersion: OPENCHAMBER_SDK_API_VERSION, contributes }));

  test('the role and the contribution come together and name the providers whose credentials the service receives', () => {
    const result = parse({ panel: pageless, service: role, quota });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(result.message);
    expect(requestedGuestCapabilities(result.manifest.contributes)).toEqual(['service']);
    expect(result.manifest.contributes.quota).toEqual({ providers: ['openrouter', 'deepinfra'] });
    expect(toPublicQuota(result.manifest.contributes.quota!)).toEqual({ providers: ['openrouter', 'deepinfra'] });
    // An extension whose provider OpenCode holds no key for lists nothing and receives nothing.
    expect(parse({ panel: pageless, service: role, quota: { providers: [] } })).toMatchObject({ ok: true, manifest: { contributes: { quota: { providers: [] } } } });

    expect(parse({ panel: pageless, service: role })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('come together') });
    expect(parse({ panel: pageless, service: { ...role, provides: undefined }, quota })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(parse({ panel: { ...pageless, id: 'a'.repeat(29) }, service: role, quota })).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('28') });
  });

  test('provider ids are OpenCode ids by shape, unique and bounded, and the failing one is named', () => {
    for (const id of ['openrouter', 'zai-coding-plan', 'google.oauth', 'kimi_code', '0ai']) expect([id, isOpenCodeProviderId(id)]).toEqual([id, true]);
    for (const id of ['OpenRouter', '__proto__', '-dash', 'with space', 'a'.repeat(65), '']) expect([id, isOpenCodeProviderId(id)]).toEqual([id, false]);
    const withProviders = (providers: string[] | string) => parse({ panel: pageless, service: role, quota: { providers } });
    expect(withProviders(['OpenRouter'])).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('contributes.quota.providers[0]') });
    expect(withProviders(['openrouter', 'openrouter'])).toMatchObject({ ok: false, code: 'invalid-service', message: expect.stringContaining('unique') });
    expect(withProviders(Array.from({ length: 17 }, (_, index) => `provider-${index}`))).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(withProviders('openrouter')).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(parse({ panel: pageless, service: role, quota: { ...quota, extra: 1 } })).toMatchObject({ ok: false, code: 'invalid-service' });
  });
});

describe('services that act on their own', () => {
  const pageless = { id: 'desk', name: 'Desk', icon: 'robot-2' };
  const service = { entry: 'service/main.js', runtime: 'host' };
  const parse = (contributes: JsonValue) => parseManifestJson(JSON.stringify({ apiVersion: OPENCHAMBER_SDK_API_VERSION, contributes }));

  test('keepRunning and a schedule need no frame', () => {
    expect(parse({ panel: pageless, service: { ...service, keepRunning: true } }).ok).toBe(true);
    expect(parse({ panel: pageless, service: { ...service, schedule: [{ id: 'tick', cron: '*/5 * * * *', timezone: 'Europe/Kyiv' }] } }).ok).toBe(true);
  });

  test('a schedule refuses what is not five cron fields, and a repeated id', () => {
    expect(parse({ panel: pageless, service: { ...service, schedule: [{ id: 'tick', cron: 'every minute' }] } })).toMatchObject({ ok: false, code: 'invalid-service' });
    expect(parse({ panel: pageless, service: { ...service, schedule: [{ id: 'a', cron: '* * * * *' }, { id: 'a', cron: '0 * * * *' }] } })).toMatchObject({ ok: false, code: 'invalid-service' });
  });

  test('session control, instructions and mentions need a service', () => {
    expect(parse({ panel: { ...pageless, entry: 'panel/index.html' }, sessionControl: {} })).toMatchObject({ ok: false, code: 'invalid-session-control' });
    expect(parse({ panel: { ...pageless, entry: 'panel/index.html' }, instructions: true })).toMatchObject({ ok: false, code: 'invalid-instructions' });
    expect(parse({ panel: { ...pageless, entry: 'panel/index.html' }, mentions: { label: 'Notes' } })).toMatchObject({ ok: false, code: 'invalid-mentions' });
  });

  test('each one asks for its own capability, and content asks for transcript', () => {
    const declared: OpenChamberContributes['service'] = { entry: 'service/main.js', runtime: 'host' };
    expect(requestedGuestCapabilities({ service: declared, sessionControl: {} })).toEqual(['service', 'sessionControl']);
    expect(requestedGuestCapabilities({ service: declared, sessionControl: { content: true }, instructions: true, skills: 'skills' }))
      .toEqual(['service', 'transcript', 'sessionControl', 'instructions', 'skills']);
    expect(requestedGuestCapabilities({ service: declared, sessionControl: { answers: true } })).toEqual(['service', 'sessionControl', 'sessionAnswers']);
  });

  test('session control takes answers: true and nothing else', () => {
    const running = { ...service, keepRunning: true };
    expect(parse({ panel: pageless, service: running, sessionControl: { answers: true } }).ok).toBe(true);
    expect(parse({ panel: pageless, service: running, sessionControl: { answers: false } })).toMatchObject({ ok: false, code: 'invalid-session-control' });
  });

  test('skills stay inside the package', () => {
    expect(parse({ panel: pageless, skills: 'skills' }).ok).toBe(true);
    expect(parse({ panel: pageless, skills: '../skills' })).toMatchObject({ ok: false, code: 'invalid-skills' });
  });

  test('an OpenCode plugin is a folder inside the package and asks for its own capability', () => {
    const accepted = parse({ panel: pageless, opencodePlugin: 'plugin' });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.manifest.contributes.opencodePlugin).toBe('plugin');
    expect(parse({ panel: pageless, opencodePlugin: 'plugins/teapot' }).ok).toBe(true);
    expect(requestedGuestCapabilities({ opencodePlugin: 'plugin' })).toEqual(['opencodePlugin']);
    expect(requestedGuestCapabilities({ skills: 'skills', opencodePlugin: 'plugin' })).toEqual(['skills', 'opencodePlugin']);
    // The value becomes a path OpenCode executes code from: nothing that leaves the package, no URL, no NUL, no empty value.
    for (const hostile of ['../x', '/etc', 'file:///x', 'https://example.test/plugin', 'plugin\0', '', ' ', 'a//b', './plugin', 'plugin\\win']) {
      expect(parse({ panel: pageless, opencodePlugin: hostile }), hostile).toMatchObject({ ok: false, code: 'invalid-opencode-plugin' });
    }
    expect(requestedGuestCapabilities({ skills: 'skills' })).toEqual(['skills']);
  });

  test('mentions need no frame', () => {
    expect(parse({ panel: pageless, service, mentions: { label: 'Notes' } }).ok).toBe(true);
  });

  test('marks are true, need a service and no frame, and ask for their own capability', () => {
    const running = { ...service, keepRunning: true };
    const accepted = parse({ panel: pageless, service: running, marks: true });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.manifest.contributes.marks).toBe(true);
      expect(requestedGuestCapabilities(accepted.manifest.contributes)).toEqual(['service', 'marks']);
    }
    expect(parse({ panel: { ...pageless, entry: 'panel/index.html' }, marks: true })).toMatchObject({
      ok: false, code: 'invalid-marks', message: "contributes.marks is served by the extension's service; declare contributes.service.",
    });
    const refused: JsonValue[] = [false, 'true', 1, {}, { icon: 'alert' }, [], null];
    for (const hostile of refused) {
      expect(parse({ panel: pageless, service: running, marks: hostile }), JSON.stringify(hostile)).toMatchObject({ ok: false, code: 'invalid-marks', message: 'contributes.marks is true.' });
    }
    expect(requestedGuestCapabilities({ service: { entry: 'service/main.js', runtime: 'host' } })).toEqual(['service']);
  });

  test('provider accounts need a service and ask for one capability without a provider list', () => {
    const panel = { ...pageless, entry: 'panel/index.html' };
    const accepted = parse({ panel, service, providerAccounts: true });
    if (!accepted.ok) throw new Error(accepted.message);
    expect(requestedGuestCapabilities(accepted.manifest.contributes)).toEqual(['service', 'providerAccounts']);
    expect(parse({ panel, providerAccounts: true })).toMatchObject({ ok: false, code: 'invalid-provider-accounts' });
    expect(parse({ panel, service, providerAccounts: { providers: ['openai'] } })).toMatchObject({ ok: false, code: 'invalid-provider-accounts' });
  });
});

describe('contributes.blocks', () => {
  const block = { name: 'JiraIssue', description: 'A Jira ticket', args: ['key'], entry: 'blocks/issue.html' };
  const parse = (blocks: JsonValue[]) => parseManifestJson(JSON.stringify({
    apiVersion: OPENCHAMBER_SDK_API_VERSION,
    contributes: { panel: { id: 'desk', name: 'Desk', icon: 'robot-2' }, blocks },
  }));

  test('a block is a frame of its own, so a package needs no panel for it', () => {
    expect(parse([block]).ok).toBe(true);
  });

  test('JSON arguments opt in by name without changing argument order', () => {
    const declared = { ...block, args: ['key', 'spec'], jsonArgs: ['spec'] };
    const accepted = parse([declared]);
    if (!accepted.ok) throw new Error(accepted.message);
    expect(accepted.manifest.contributes.blocks).toEqual([declared]);
    for (const jsonArgs of [['missing'], ['spec', 'spec'], 'spec']) {
      expect(parse([{ ...declared, jsonArgs }])).toMatchObject({ ok: false, code: 'invalid-blocks' });
    }
  });

  test('refuses a name an agent could not write, and repeated names or arguments', () => {
    expect(parse([{ ...block, name: 'jira-issue' }])).toMatchObject({ ok: false, code: 'invalid-blocks' });
    expect(parse([block, block])).toMatchObject({ ok: false, code: 'invalid-blocks' });
    expect(parse([{ ...block, args: ['key', 'key'] }])).toMatchObject({ ok: false, code: 'invalid-blocks' });
  });

  test('refuses more than four: each signature is text every session pays for', () => {
    expect(parse(['A', 'B', 'C', 'D', 'E'].map((letter) => ({ ...block, name: `Block${letter}` })))).toMatchObject({ ok: false, code: 'invalid-blocks' });
  });

  test('an entry stays inside the package and is html', () => {
    expect(parse([{ ...block, entry: '../issue.html' }])).toMatchObject({ ok: false, code: 'invalid-blocks' });
    expect(parse([{ ...block, entry: 'blocks/issue.js' }])).toMatchObject({ ok: false, code: 'invalid-blocks' });
  });
});

describe('contributes.links', () => {
  const panel = { id: 'tasks', name: 'Tasks', icon: 'task', entry: 'panel/index.html' };
  const urls: NonNullable<LinksContribution['urls']> = { origin: 'https://tasks.example.com', identifier: 'key-number', item: ['/tasks/{id}'] };
  const parse = (links: JsonValue, withPanel: JsonValue = panel) => parseManifestJson(JSON.stringify({
    apiVersion: OPENCHAMBER_SDK_API_VERSION,
    contributes: { panel: withPanel, links },
  }));

  test('accepts literal keys, link templates under one origin, and asks for its own capability', () => {
    const accepted = parse({ action: 'open', identifier: { keys: ['DEMO', 'OPS_2'] }, urls });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.manifest.contributes.links?.identifier?.keys).toEqual(['DEMO', 'OPS_2']);
    expect(parse({ action: 'attach', urls }).ok).toBe(true);
    expect(parse({ action: 'open', urls: { ...urls, identifier: 'number', item: ['/{segments+}/c/{id}', '/browse?selectedIssue={id}'] } }).ok).toBe(true);
    expect(requestedGuestCapabilities({ links: { action: 'open', urls } })).toEqual(['links']);
  });

  test('refuses keys that are not literal upper-case words', () => {
    for (const key of ['P.*', '(A|B)', 'proj', 'Proj', '1PROJ', 'PROJ-1', '', 'A'.repeat(33)]) {
      expect(parse({ action: 'open', identifier: { keys: [key] } }), key).toMatchObject({ ok: false, code: 'invalid-links' });
    }
    expect(parse({ action: 'open', identifier: { keys: Array.from({ length: 9 }, (_, index) => `K${index}`) } })).toMatchObject({ ok: false, code: 'invalid-links' });
    expect(parse({ action: 'open', identifier: { keys: ['DEMO', 'DEMO'] } })).toMatchObject({ ok: false, code: 'invalid-links' });
  });

  test('refuses an origin that is not a public https origin', () => {
    for (const origin of ['http://tasks.example.com', 'javascript:alert(1)', 'https://tasks.example.com/app', 'https://user@tasks.example.com', 'https://localhost', 'https://127.0.0.1', 'https://[::1]']) {
      expect(parse({ action: 'open', urls: { ...urls, origin } }), origin).toMatchObject({ ok: false, code: 'invalid-links' });
    }
  });

  test('a wildcard origin is the whole leftmost label of a domain with two labels or more, with no port', () => {
    expect(parse({ action: 'open', urls: { ...urls, origin: 'https://*.example.com' } }).ok).toBe(true);
    for (const origin of ['https://*.com', 'https://a.*.example.com', 'https://*example.com', 'http://*.example.com', 'https://*.example.com/x', 'https://*.example.com:8443', 'https://*.*.example.com', 'https://*.10.0.0.1']) {
      expect(parse({ action: 'open', urls: { ...urls, origin } }), origin).toMatchObject({ ok: false, code: 'invalid-links' });
    }
  });

  test('refuses templates outside the tracker grammar', () => {
    for (const template of ['/tasks/(.*)', 'tasks/{id}', '/tasks', '/{segments+}/{segments+}/{id}', '/../{id}', '/tasks/{id}/{id}']) {
      expect(parse({ action: 'open', urls: { ...urls, item: [template] } }), template).toMatchObject({ ok: false, code: 'invalid-links' });
    }
  });

  test('a chip names its link, an open needs a page, and something has to be declared', () => {
    expect(parse({ action: 'attach', identifier: { keys: ['DEMO'] } })).toMatchObject({ ok: false, code: 'invalid-links' });
    expect(parse({ action: 'attach', identifier: { keys: ['SC'] }, urls: { ...urls, identifier: 'number', item: ['/story/{id}'] } })).toMatchObject({ ok: false, code: 'invalid-links' });
    expect(parse({ action: 'open', identifier: { keys: ['SC'] }, urls: { ...urls, identifier: 'number', item: ['/story/{id}'] } }).ok).toBe(true);
    expect(parse({ action: 'attach', identifier: { keys: ['DEMO'] }, urls: { ...urls, origin: 'https://*.example.com' } })).toMatchObject({ ok: false, code: 'invalid-links' });
    expect(parse({ action: 'attach', urls: { ...urls, origin: 'https://*.example.com' } }).ok).toBe(true);
    expect(parse({ action: 'attach', urls: { ...urls, item: ['/{segment}/{id}'] } })).toMatchObject({ ok: false, code: 'invalid-links' });
    expect(parse({ action: 'open', urls }, { id: 'tasks', name: 'Tasks', icon: 'task' })).toMatchObject({ ok: false, code: 'invalid-links' });
    expect(parse({ action: 'attach', urls }, { id: 'tasks', name: 'Tasks', icon: 'task' }).ok).toBe(true);
    expect(parse({ action: 'open' })).toMatchObject({ ok: false, code: 'invalid-links' });
    expect(parse({ action: 'jump', urls })).toMatchObject({ ok: false, code: 'invalid-links' });
  });
});

describe('contributes.inlineWidgets', () => {
  const blocks = [{ name: 'PrCard', description: 'A pull request', args: ['url', 'summary'], entry: 'blocks/pr.html' }];
  const service = { entry: 'service/main.js', runtime: 'host' };
  const urls = { origin: 'https://github.com', identifier: 'number', item: ['/{segment}/{segment}/pull/{id}'] };
  const pr = {
    name: 'PrStatus', description: 'A pull request and its state', args: ['url'], triggers: { urls },
    widget: { parts: [{ icon: 'github' }, { text: '#{id}', mono: true }, { button: { icon: 'eye', title: 'Open {url}', action: { block: { name: 'PrCard', args: { url: '{url}' } } } } }] },
    content: { path: '/widgets/pr' },
  };
  const build = { name: 'CiBuild', description: 'A build', args: ['id'], triggers: { urls: { origin: 'https://ci.example.com', identifier: 'number', item: ['/runs/{id}'] } }, widget: { tone: 'info', parts: [{ icon: 'play' }, { text: '#{id}', mono: true }] } };
  const parse = (inlineWidgets: JsonValue, extra: Record<string, JsonValue> = { blocks, service }) => parseManifestJson(JSON.stringify({
    apiVersion: OPENCHAMBER_SDK_API_VERSION,
    contributes: { panel: { id: 'prs', name: 'PRs', icon: 'git-pull-request' }, ...extra, inlineWidgets },
  }));

  test('accepts a link-placed widget with a service and a static one with no service, and asks for its own capability', () => {
    const accepted = parse([pr, build]);
    if (!accepted.ok) throw new Error(accepted.message);
    expect(accepted.manifest.contributes.inlineWidgets).toEqual([pr, build]);
    expect(requestedGuestCapabilities(accepted.manifest.contributes)).toEqual(['service', 'inlineWidgets']);
    const alone = parse([build], {});
    if (!alone.ok) throw new Error(alone.message);
    expect(requestedGuestCapabilities(alone.manifest.contributes)).toEqual(['inlineWidgets']);
  });

  test('a service source or action needs the service, and a block action a declared block and its args', () => {
    expect(parse([pr], { blocks })).toMatchObject({ ok: false, code: 'invalid-inline-widgets', message: expect.stringContaining('contributes.service') });
    const rerun = { ...build, widget: { parts: [{ button: { icon: 'refresh-line', title: 'Re-run', action: { service: { path: '/runs/rerun', body: { id: '{id}' } } } } }] } };
    expect(parse([rerun], {})).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    expect(parse([rerun], { service }).ok).toBe(true);
    expect(parse([pr], { service })).toMatchObject({ ok: false, message: expect.stringContaining('"PrCard" names no block') });
    const wrongArg = { ...pr, widget: { parts: [{ button: { label: 'Open', title: 'Open', action: { block: { name: 'PrCard', args: { title: '{url}' } } } } }] } };
    expect(parse([wrongArg])).toMatchObject({ ok: false, message: expect.stringContaining('url, summary') });
  });

  test('placeholders are the id and url a link gives', () => {
    expect(parse([{ ...build, widget: { parts: [{ text: '{title}' }] } }])).toMatchObject({ ok: false, message: expect.stringContaining('"{title}" names no arg') });
    expect(parse([{ ...pr, widget: { parts: [{ text: '{id}' }, { text: '{url}' }] } }]).ok).toBe(true);
  });

  test('a widget needs a link trigger, takes only url and id, and keeps the links origin and template rules', () => {
    expect(parse([{ ...pr, args: ['url', 'summary'] }])).toMatchObject({ ok: false, message: expect.stringContaining('"url"') });
    expect(parse([{ ...pr, args: [] }])).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    for (const origin of ['http://github.com', 'https://localhost', 'https://*.com']) {
      expect(parse([{ ...pr, triggers: { urls: { ...urls, origin } } }]), origin).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    }
    expect(parse([{ ...pr, triggers: { urls: { ...urls, item: ['/pull/(.*)'] } } }])).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    const { triggers: _triggers, ...unplaced } = pr;
    expect(parse([unplaced])).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    expect(parse([{ ...pr, triggers: {} }])).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
  });

  test('a widget draws something and stays within its bounds', () => {
    const { widget: _template, ...noTemplate } = build;
    expect(parse([noTemplate])).toMatchObject({ ok: false, message: expect.stringContaining('declare widget, content or both') });
    for (const parts of [
      [],
      Array.from({ length: 17 }, () => ({ icon: 'github' })),
      [{ icon: '../x.svg' }],
      [{ text: 'x'.repeat(121) }],
      [{ badge: 'open' }],
      [{ button: { title: 'Nothing to show', action: { url: 'https://example.com' } } }],
      [{ button: { label: 'Go', title: 'Go', action: { url: 'javascript:alert(1)' } } }],
      [{ progress: { value: 1, max: 0 } }],
      [{ text: 'x', extra: true }],
    ]) {
      expect(parse([{ ...build, widget: { parts } }]), JSON.stringify(parts)).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    }
    expect(parse([{ ...build, widget: { parts: [{ icon: 'prs:states:merged' }, { badge: 'merged', tone: 'success' }, { progress: { value: 3, max: 5 } }] } }]).ok).toBe(true);
    expect(parse([build, build])).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    expect(parse(Array.from({ length: 9 }, (_, index) => ({ ...build, name: `Branch${index}` })))).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
    expect(parse([])).toMatchObject({ ok: false, code: 'invalid-inline-widgets' });
  });
});

describe('phone opt-in', () => {
  const onPhone = (contributes: Partial<OpenChamberContributes>) => parseManifest({
    apiVersion: 1,
    contributes: { panel: { id: 'kit', name: 'Kit', icon: 'box' }, ...contributes },
  });

  test('the panel and the page opt in to the phone; a page of true follows the panel', () => {
    const panelOnPhone = onPhone({ panel: { id: 'kit', name: 'Kit', icon: 'box', entry: 'index.html', mobile: true }, page: true });
    if (!panelOnPhone.ok) throw new Error(panelOnPhone.message);
    expect(panelOnPhone.manifest.contributes.panel.mobile).toBe(true);
    expect(resolvePageMobile(panelOnPhone.manifest.contributes)).toBe(true);

    const pageOnly = onPhone({ page: { entry: 'page/index.html', mobile: true } });
    if (!pageOnly.ok) throw new Error(pageOnly.message);
    expect(pageOnly.manifest.contributes.panel.mobile).toBeUndefined();
    expect(resolvePageMobile(pageOnly.manifest.contributes)).toBe(true);

    // Absent stays desktop-only, and a page object does not inherit the panel's opt-in.
    const absent = onPhone({ panel: { id: 'kit', name: 'Kit', icon: 'box', entry: 'index.html' }, page: true });
    if (!absent.ok) throw new Error(absent.message);
    expect(resolvePageMobile(absent.manifest.contributes)).toBe(false);
    const ownPage = onPhone({ panel: { id: 'kit', name: 'Kit', icon: 'box', entry: 'index.html', mobile: true }, page: { entry: 'page/index.html' } });
    if (!ownPage.ok) throw new Error(ownPage.message);
    expect(resolvePageMobile(ownPage.manifest.contributes)).toBe(false);

    expect(onPhone({ panel: { id: 'kit', name: 'Kit', icon: 'box', entry: 'index.html', mobile: 'yes' } })).toMatchObject({ ok: false, code: 'invalid-panel' });
    expect(onPhone({ page: { entry: 'page/index.html', mobile: false } })).toMatchObject({ ok: false, code: 'invalid-page' });
  });

  test('a host without the phone opt-in drops it and keeps the manifest', () => {
    // Older hosts parse with a schema that has no `mobile`; the non-strict panel and page objects strip unknown keys.
    const result = onPhone({ panel: { id: 'kit', name: 'Kit', icon: 'box', entry: 'index.html', futureKey: true }, page: { entry: 'page/index.html', futureKey: true } });
    if (!result.ok) throw new Error(result.message);
    expect('futureKey' in result.manifest.contributes.panel).toBe(false);
    expect(result.manifest.contributes.page).toEqual({ entry: 'page/index.html' });
  });
});
