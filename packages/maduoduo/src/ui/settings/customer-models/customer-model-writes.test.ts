import { describe, expect, test } from 'bun:test';

import {
  buildCustomerModelDiscoveryBody,
  buildCustomerModelUpsertBody,
  customerModelFingerprint,
  emptyCustomerModelDraft,
} from './customer-model-writes';

describe('customer model writes', () => {
  test('builds an OpenCode 2 provider upsert payload for a text model', () => {
    const body = buildCustomerModelUpsertBody({
      providerID: 'maduoduo-custom-deepseek-chat-abc12345',
      providerName: '深度求索',
      providerPackage: 'aisdk:@ai-sdk/openai-compatible',
      baseURL: 'https://api.deepseek.com/v1',
      modelID: 'deepseek-chat',
      modelName: 'DeepSeek Chat',
      context: 1024000,
      output: 131072,
      multimodal: false,
      hasCredential: true,
    });

    expect(body.providerID).toBe('maduoduo-custom-deepseek-chat-abc12345');
    expect(body.scope).toBe('user');
    expect(body.hasCredential).toBe(true);
    expect(body.config.package).toBe('aisdk:@ai-sdk/openai-compatible');
    expect(body.config.name).toBe('深度求索');
    expect(body.config.settings).toEqual({ baseURL: 'https://api.deepseek.com/v1' });
    expect(body.config.models['deepseek-chat']).toEqual({
      name: 'DeepSeek Chat',
      limit: { context: 1024000, output: 131072 },
      capabilities: { input: ['text'] },
    });
  });

  test('adds image and pdf input capabilities for multimodal models', () => {
    const body = buildCustomerModelUpsertBody({
      providerID: 'maduoduo-custom-x',
      providerName: 'X',
      providerPackage: 'aisdk:@ai-sdk/openai-compatible',
      baseURL: 'https://example.test/v1',
      modelID: 'vision',
      modelName: 'Vision',
      context: 200000,
      output: 8192,
      multimodal: true,
      hasCredential: false,
    });

    expect(body.config.models.vision.capabilities).toEqual({ input: ['text', 'image', 'pdf'] });
    expect(body.hasCredential).toBe(false);
  });

  test('builds a discovery payload that omits empty optional fields', () => {
    expect(buildCustomerModelDiscoveryBody({
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test',
    })).toEqual({
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test',
      headers: {},
      enrich: false,
    });

    expect(buildCustomerModelDiscoveryBody({
      providerID: 'maduoduo-custom-x',
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: '',
    })).toEqual({
      providerID: 'maduoduo-custom-x',
      baseURL: 'https://api.deepseek.com/v1',
      headers: {},
      enrich: false,
    });
  });

  test('fingerprints the connection-test inputs', () => {
    expect(customerModelFingerprint({
      url: ' https://api.deepseek.com/v1 ',
      apiKey: ' sk-test ',
      modelName: ' deepseek-chat ',
    })).toBe(JSON.stringify(['https://api.deepseek.com/v1', 'sk-test', 'deepseek-chat']));
  });

  test('provides an empty draft with the product defaults', () => {
    expect(emptyCustomerModelDraft()).toMatchObject({
      serviceID: '',
      url: '',
      apiKey: '',
      modelName: '',
      context: '1024000',
      output: '131072',
      multimodal: false,
    });
  });
});
