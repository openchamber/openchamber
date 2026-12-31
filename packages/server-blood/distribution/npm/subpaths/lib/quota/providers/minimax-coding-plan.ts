import { createMiniMaxCodingPlanProvider } from './minimax-shared.js';

export const { providerId, providerName, isConfigured, fetchQuota } = createMiniMaxCodingPlanProvider({
  providerId: 'minimax-coding-plan', providerName: 'MiniMax Coding Plan (minimax.io)', aliases: ['minimax-coding-plan'],
  tokenPlanUrl: 'https://api.minimax.io/v1/token_plan/remains',
  codingPlanUrl: 'https://api.minimax.io/v1/api/openplatform/coding_plan/remains',
});
