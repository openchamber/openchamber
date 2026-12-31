import { createMiniMaxCodingPlanProvider } from './minimax-shared.js';

export const { providerId, providerName, isConfigured, fetchQuota } = createMiniMaxCodingPlanProvider({
  providerId: 'minimax-cn-coding-plan', providerName: 'MiniMax Coding Plan (minimaxi.com)', aliases: ['minimax-cn-coding-plan'],
  tokenPlanUrl: 'https://api.minimaxi.com/v1/token_plan/remains',
  codingPlanUrl: 'https://www.minimaxi.com/v1/api/openplatform/coding_plan/remains',
});
