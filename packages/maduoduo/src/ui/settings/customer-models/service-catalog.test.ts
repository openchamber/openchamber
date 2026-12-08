import { describe, expect, test } from 'bun:test';

import {
  createCustomerProviderID,
  groupCustomerModels,
  inferCustomerServiceID,
  listCustomerServiceChoices,
  type CustomerModelProvider,
} from './service-catalog';

const provider = (
  id: string,
  baseURL: string,
  models: Array<{ id: string; name?: string }> = [{ id: 'model-a', name: 'Model A' }],
): CustomerModelProvider => ({
  id,
  name: id,
  settings: { baseURL },
  models: models.map((model) => ({ id: model.id, name: model.name ?? model.id })),
} as unknown as CustomerModelProvider);

describe('customer model service catalog', () => {
  test('infers the service from the customer provider id, URL or name', () => {
    expect(inferCustomerServiceID(provider('maduoduo-custom-tokenhub-deepseek-v4-1-flash-2610-ze88gj5f', ''))).toBe('tokenhub');
    expect(inferCustomerServiceID(provider('maduoduo-custom-x', 'https://api.deepseek.com/v1'))).toBe('deepseek');
    expect(inferCustomerServiceID(provider('maduoduo-custom-x', 'https://example.test/v1'))).toBe('custom');
  });

  test('groups customer providers by service without leaking internal-only services', () => {
    const groups = groupCustomerModels([
      provider('maduoduo-custom-tokenhub-a', 'https://ai-tokenhub.com/api/v1'),
      provider('maduoduo-custom-modelscope-b', 'https://api-inference.modelscope.cn/v1'),
      provider('maduoduo-custom-custom-c', 'https://example.test/v1'),
    ]);

    expect(groups.map((group) => group.service.id)).toEqual(['tokenhub', 'custom']);
    expect(groups[0].category).toBe('channelDedicated');
    expect(groups[1].category).toBe('custom');
  });

  test('hides the custom provider for the channel build', () => {
    const groups = groupCustomerModels([
      provider('maduoduo-custom-tokenhub-a', 'https://ai-tokenhub.com/api/v1'),
      provider('maduoduo-custom-custom-c', 'https://example.test/v1'),
    ], { isChannel: true });

    expect(groups.map((group) => group.service.id)).toEqual(['tokenhub']);
  });

  test('filters by service, provider and model keywords', () => {
    const groups = groupCustomerModels([
      provider('maduoduo-custom-tokenhub-a', 'https://ai-tokenhub.com/api/v1', [
        { id: 'deepseek-v4-1-flash-261017', name: 'DeepSeek V4.1 Flash' },
      ]),
      provider('maduoduo-custom-deepseek-b', 'https://api.deepseek.com/v1', [
        { id: 'deepseek-chat', name: 'DeepSeek Chat' },
      ]),
    ], { query: 'tokenhub' });

    expect(groups).toHaveLength(1);
    expect(groups[0].service.id).toBe('tokenhub');
  });

  test('creates customer provider ids with the maduoduo prefix and a slug', () => {
    const providerID = createCustomerProviderID('deepseek', 'DeepSeek Chat V4');
    expect(providerID.startsWith('maduoduo-custom-deepseek-deepseek-chat-v4-')).toBe(true);
    expect(providerID).toMatch(/^maduoduo-custom-[a-z0-9-]+$/);
    expect(createCustomerProviderID('', '')).toMatch(/^maduoduo-custom-custom-model-/);
  });

  test('lists selectable services by category and hides internal-only ones', () => {
    const groups = listCustomerServiceChoices();
    expect(groups.map((group) => group.category)).toEqual(['channelDedicated', 'custom', 'vendors']);
    const ids = groups.flatMap((group) => group.services.map((service) => service.id));
    expect(ids).toContain('tokenhub');
    expect(ids).toContain('deepseek');
    expect(ids).not.toContain('modelscope');
    expect(ids).not.toContain('openrouter');
    expect(ids).not.toContain('get-ai-token');
    const channelIDs = listCustomerServiceChoices({ isChannel: true })
      .flatMap((group) => group.services.map((service) => service.id));
    expect(channelIDs).not.toContain('custom');
  });
});
