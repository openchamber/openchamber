import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const credential = vi.hoisted(() => ({ key: 'test-token' }));

vi.mock('../../opencode/auth.js', () => ({
  readOpenCodeCredentials: async () => ({ 'zhipuai-coding-plan': { key: credential.key } }),
}));

import { fetchQuota } from './zhipuai-coding-plan.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const mockResponse = (body, init = {}) => ({
  ok: init.ok ?? true,
  status: init.status ?? 200,
  json: async () => body,
});

describe('Zhipu AI Coding Plan quota provider', () => {
  it('maps CREDIT_LIMIT entries to 5-hour and weekly windows with credit labels and plan level', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      code: 200,
      msg: '操作成功',
      success: true,
      data: {
        limits: [
          { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 2000, currentValue: 900, remaining: 1100, percentage: 45, nextResetTime: 1797930060000 },
          { type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 10000, currentValue: 6000, remaining: 4000, percentage: 60, nextResetTime: 1798425600000 },
          { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 5, nextResetTime: 1798425600000 },
        ],
        level: 'lite',
      },
    })));

    const result = await fetchQuota();
    const windows = result.usage.windows;

    expect(result.ok).toBe(true);
    expect(result.planLabel).toBe('lite');
    expect(windows['5h']).toMatchObject({
      usedPercent: 45,
      remainingPercent: 55,
      windowSeconds: 5 * 60 * 60,
      resetAt: 1797930060000,
      valueLabel: '900 / 2k credits',
    });
    expect(windows.weekly).toMatchObject({
      usedPercent: 60,
      remainingPercent: 40,
      windowSeconds: 7 * 24 * 60 * 60,
      resetAt: 1798425600000,
      valueLabel: '6k / 10k credits',
      credits: { used: 6000, limit: 10000, remaining: 4000 },
    });
    expect(windows['MCP Tools']).toMatchObject({
      usedPercent: 5,
      windowSeconds: 30 * 24 * 60 * 60,
      resetAt: 1798425600000,
    });
  });

  it('still maps legacy TOKENS_LIMIT entries without credit labels', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      data: {
        limits: [
          { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 30 },
        ],
      },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows['5h']).toMatchObject({
      usedPercent: 30,
      windowSeconds: 5 * 60 * 60,
    });
    expect(result.usage.windows['5h'].valueLabel).toBeUndefined();
  });

  it('derives the used percent from currentValue/usage when percentage is missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      code: 200,
      success: true,
      data: {
        limits: [
          { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 2000, currentValue: 900 },
        ],
      },
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(true);
    expect(result.usage.windows['5h'].usedPercent).toBe(45);
    expect(result.usage.windows['5h'].valueLabel).toBe('900 / 2k credits');
  });

  it('surfaces business failures reported inside HTTP 200 bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      code: 401,
      msg: '令牌已过期或验证不正确',
      success: false,
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.configured).toBe(true);
    expect(result.error).toBe('令牌已过期或验证不正确');
    expect(result.usage).toBeNull();
  });

  it('falls back to the code when the envelope carries no message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockResponse({
      code: 1001,
      success: false,
    })));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.error).toBe('API error: 1001');
  });
});

describe('Zhipu AI Coding Plan team scope fallback', () => {
  const CUSTOMER_INFO_URL = 'https://open.bigmodel.cn/api/biz/customer/getCustomerInfo';
  const NO_PERSONAL_PLAN = '当前用户不存在coding plan';
  const noPersonalPlan = mockResponse({ code: 500, msg: NO_PERSONAL_PLAN, success: false });
  const customerInfo = (...projectIds) => mockResponse({
    code: 200,
    success: true,
    data: {
      organizations: projectIds.map((projectId, index) => ({
        organizationId: `org-${index + 1}`,
        projects: [{ projectId, projectType: 2 }],
      })),
    },
  });
  const teamQuota = (percentage) => mockResponse({
    code: 200,
    success: true,
    data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage }], level: 'max' },
  });
  const stubResponses = (...responses) => {
    const fetchMock = vi.fn();
    for (const response of responses) fetchMock.mockResolvedValueOnce(response);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const discoveries = (fetchMock) => fetchMock.mock.calls.filter(([url]) => url === CUSTOMER_INFO_URL).length;

  // The scope is remembered per key, so a key of its own isolates each test.
  let keys = 0;
  beforeEach(() => {
    keys += 1;
    credential.key = `team-key-${keys}`;
  });

  it('falls back to the team scope when the key has no personal coding plan', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        success: true,
        data: {
          organizations: [
            {
              organizationId: 'org-team-1',
              projects: [
                { projectId: 'proj-personal', projectType: 1 },
                { projectId: 'proj-team', projectType: 2 },
              ],
            },
          ],
        },
      }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        msg: '操作成功',
        success: true,
        data: {
          limits: [
            { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 42, nextResetTime: 1797930060000 },
            { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 61, nextResetTime: 1798425600000 },
            { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 5, nextResetTime: 1798425600000 },
          ],
          level: 'max',
        },
      }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchQuota();
    const windows = result.usage.windows;

    expect(result.ok).toBe(true);
    expect(result.planLabel).toBe('max');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe('https://open.bigmodel.cn/api/biz/customer/getCustomerInfo');
    expect(fetchMock.mock.calls[2][0]).toBe('https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2');
    const teamHeaders = fetchMock.mock.calls[2][1].headers;
    expect(teamHeaders['bigmodel-organization']).toBe('org-team-1');
    expect(teamHeaders['bigmodel-project']).toBe('proj-team');
    expect(windows['5h']).toMatchObject({ usedPercent: 42, windowSeconds: 5 * 60 * 60 });
    expect(windows.weekly).toMatchObject({ usedPercent: 61 });
    expect(windows['MCP Tools']).toMatchObject({ usedPercent: 5 });
  });

  it('reuses the cached team scope without discovery on the next refresh', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        success: true,
        data: {
          organizations: [{ organizationId: 'org-1', projects: [{ projectId: 'proj-team', projectType: 2 }] }],
        },
      }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        success: true,
        data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 10 }], level: 'max' },
      }))
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        success: true,
        data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 20 }], level: 'max' },
      }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();
    const second = await fetchQuota();

    expect(second.ok).toBe(true);
    expect(second.planLabel).toBe('max');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[3][0]).toBe('https://open.bigmodel.cn/api/monitor/usage/quota/limit');
    expect(fetchMock.mock.calls[4][0]).toBe('https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2');
    expect(second.usage.windows['5h'].usedPercent).toBe(20);
  });

  it('returns the personal error unchanged when discovery finds no team project', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        success: true,
        data: {
          organizations: [{ organizationId: 'org-1', projects: [{ projectId: 'proj-personal', projectType: 1 }] }],
        },
      }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.configured).toBe(true);
    expect(result.error).toBe('当前用户不存在coding plan');
    expect(result.usage).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('skips discovery while the negative cache is fresh', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }))
      .mockResolvedValueOnce(mockResponse({ code: 200, success: true, data: { organizations: [] } }))
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();
    const second = await fetchQuota();

    expect(second.ok).toBe(false);
    expect(second.error).toBe('当前用户不存在coding plan');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('keeps the cached team scope when its probe fails transiently', async () => {
    const personalError = mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false });
    const customerInfo = mockResponse({
      code: 200,
      success: true,
      data: {
        organizations: [{ organizationId: 'org-1', projects: [{ projectId: 'proj-team', projectType: 2 }] }],
      },
    });
    const teamOk = mockResponse({
      code: 200,
      success: true,
      data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 15 }], level: 'max' },
    });
    const teamError = mockResponse({ code: 500, msg: '无权限', success: false });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(personalError)
      .mockResolvedValueOnce(customerInfo)
      .mockResolvedValueOnce(teamOk)
      .mockResolvedValueOnce(personalError)
      .mockResolvedValueOnce(teamError)
      .mockResolvedValueOnce(personalError)
      .mockResolvedValueOnce(teamOk);
    vi.stubGlobal('fetch', fetchMock);

    await fetchQuota();
    const second = await fetchQuota();
    const third = await fetchQuota();

    expect(second.ok).toBe(false);
    expect(second.error).toBe('当前用户不存在coding plan');
    expect(third.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(fetchMock.mock.calls[4][0]).toBe('https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2');
    expect(fetchMock.mock.calls[6][0]).toBe('https://open.bigmodel.cn/api/monitor/usage/quota/limit?type=2');
    for (const call of fetchMock.mock.calls.slice(3)) {
      expect(call[0]).not.toBe('https://open.bigmodel.cn/api/biz/customer/getCustomerInfo');
    }
  });

  it('retries discovery after a failed customer-info call instead of caching the miss', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }))
      .mockResolvedValueOnce(mockResponse({ code: 502, msg: 'bad gateway', success: false }, { ok: false, status: 502 }))
      .mockResolvedValueOnce(mockResponse({ code: 500, msg: '当前用户不存在coding plan', success: false }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        success: true,
        data: {
          organizations: [{ organizationId: 'org-1', projects: [{ projectId: 'proj-team', projectType: 2 }] }],
        },
      }))
      .mockResolvedValueOnce(mockResponse({
        code: 200,
        success: true,
        data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 15 }], level: 'max' },
      }));
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchQuota();
    const second = await fetchQuota();

    expect(first.ok).toBe(false);
    expect(second.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[3][0]).toBe('https://open.bigmodel.cn/api/biz/customer/getCustomerInfo');
  });

  it('never picks a project when the key has several team projects', async () => {
    const fetchMock = stubResponses(noPersonalPlan, customerInfo('proj-a', 'proj-b'));

    const result = await fetchQuota();

    expect(result.ok).toBe(false);
    expect(result.usage).toBeNull();
    expect(result.error).toBe(`${NO_PERSONAL_PLAN} (this key has several team projects)`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a business failure inside HTTP 200', { code: 500, msg: '系统繁忙', success: false }],
    ['a failure that still carries an empty list', { code: 500, success: false, data: { organizations: [] } }],
    ['no envelope', { data: { organizations: [] } }],
    ['no organizations list', { code: 200, success: true, data: {} }],
    ['an organization without its projects', { code: 200, success: true, data: { organizations: [{ organizationId: 'org-1' }] } }],
    ['a team project without an id', { code: 200, success: true, data: { organizations: [{ organizationId: 'org-1', projects: [{ projectType: 2 }] }] } }],
  ])('asks again after discovery answers with %s', async (_name, body) => {
    const fetchMock = stubResponses(noPersonalPlan, mockResponse(body), noPersonalPlan, customerInfo('proj-team'), teamQuota(15));

    const first = await fetchQuota();
    const second = await fetchQuota();

    expect(first.ok).toBe(false);
    expect(first.error).toBe(NO_PERSONAL_PLAN);
    expect(second.ok).toBe(true);
    expect(discoveries(fetchMock)).toBe(2);
  });

  it.each([
    ['HTTP 503', mockResponse({}, { ok: false, status: 503 })],
    ['a business failure', mockResponse({ code: 500, msg: '系统繁忙', success: false })],
    ['no envelope', mockResponse({ data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 1 }] } })],
    ['no limits', mockResponse({ code: 200, success: true, data: { level: 'max' } })],
    ['limits that are not a list', mockResponse({ code: 200, success: true, data: { limits: {} } })],
    ['a limit without usage', mockResponse({ code: 200, success: true, data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5 }] } })],
    ['a blank percentage', mockResponse({ code: 200, success: true, data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: '' }] } })],
    ['an overflowing percentage', mockResponse({ code: 200, success: true, data: { limits: [{ type: 'TIME_LIMIT', percentage: JSON.parse('1e999') }] } })],
    ['unreadable JSON', { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token'); } }],
  ])('reports the personal error and recovers when the first team quota answer is %s', async (_name, broken) => {
    stubResponses(noPersonalPlan, customerInfo('proj-team'), broken, noPersonalPlan, customerInfo('proj-team'), teamQuota(15));

    const first = await fetchQuota();
    const second = await fetchQuota();

    expect(first.ok).toBe(false);
    expect(first.error).toBe(NO_PERSONAL_PLAN);
    expect(first.usage).toBeNull();
    expect(second.ok).toBe(true);
    expect(second.usage.windows['5h'].usedPercent).toBe(15);
  });

  it('does not reuse the scope of the previous key after a rotation', async () => {
    const fetchMock = stubResponses(
      noPersonalPlan, customerInfo('proj-old'), teamQuota(10),
      noPersonalPlan, customerInfo('proj-new'), teamQuota(20),
    );

    await fetchQuota();
    credential.key = `${credential.key}-rotated`;
    const rotated = await fetchQuota();

    expect(rotated.usage.windows['5h'].usedPercent).toBe(20);
    expect(discoveries(fetchMock)).toBe(2);
    expect(fetchMock.mock.calls[5][1].headers['bigmodel-project']).toBe('proj-new');
  });

  it('looks for team projects again once the scope expires, however often it was used', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fetchMock = stubResponses(
      noPersonalPlan, customerInfo('proj-a'), teamQuota(10),
      noPersonalPlan, teamQuota(11),
      noPersonalPlan, customerInfo('proj-a', 'proj-b'),
    );

    await fetchQuota();
    vi.advanceTimersByTime(20 * 60 * 1000);
    expect((await fetchQuota()).ok).toBe(true);
    vi.advanceTimersByTime(11 * 60 * 1000);
    const expired = await fetchQuota();

    expect(expired.ok).toBe(false);
    expect(expired.error).toContain('several team projects');
    expect(discoveries(fetchMock)).toBe(2);
  });

  it('counts the scope lifetime from discovery when the first team quota answer is slow', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const slowTeamQuota = { ok: true, status: 200, json: async () => {
      vi.advanceTimersByTime(5 * 60 * 1000);
      return teamQuota(10).json();
    } };
    const fetchMock = stubResponses(
      noPersonalPlan, customerInfo('proj-a'), slowTeamQuota,
      noPersonalPlan, customerInfo('proj-a', 'proj-b'),
    );

    expect((await fetchQuota()).ok).toBe(true);
    vi.advanceTimersByTime(26 * 60 * 1000);

    expect((await fetchQuota()).error).toContain('several team projects');
    expect(discoveries(fetchMock)).toBe(2);
  });

  it('looks for team projects again once a verified absence expires', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    stubResponses(noPersonalPlan, customerInfo(), noPersonalPlan, customerInfo('proj-team'), teamQuota(10));

    expect((await fetchQuota()).ok).toBe(false);
    vi.advanceTimersByTime(16 * 60 * 1000);
    expect((await fetchQuota()).ok).toBe(true);
  });
});
