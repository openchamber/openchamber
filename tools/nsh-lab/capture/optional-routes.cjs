'use strict';
// Known, unused services contacted by the sealed application's shell. These
// endpoints are offline in the fixture. An unlisted method/path still fails.
const get=[
  '/favicon.ico','/auth/passkey/status','/api/opencode/compatibility','/api/config/themes',
  '/api/openchamber-account/status','/api/openchamber/received-pages','/api/openchamber/share-pages/waiting',
  '/api/openchamber/node/account-consent','/api/fs/reveal','/api/guests','/api/openchamber/spaces/archives',
  '/api/version','/api/auto-review','/api/pr-watch','/api/extension-waits','/api/openchamber/render/later',
  '/api/session-warming','/api/session-drafts','/api/openchamber/enterprise-policy',
  '/api/openchamber/nodes/session-moves/ses_replay0001','/api/small-model','/api/openchamber/received-pages/config',
  '/api/config/external-opencode-plugin','/api/quota/accounts/readable','/api/sessions/status',
  '/api/source-control/providers','/api/source-control/instances','/api/tracker/providers','/api/quota/extensions',
  '/api/source-control/binding','/api/session/ses_replay0001/inbox','/api/session-knowledge/summary',
  '/api/session-todos/ses_replay0001','/api/model/default','/api/openchamber/models-metadata',
  '/api/websearch/provider','/api/integration','/api/project-context/path_L2ZpeHR1cmU','/api/linear/auth/status',
  '/api/openchamber/update-check','/api/opencode/upgrade-status','/api/environment','/api/terminal/shells',
  ...['providers','claude','cline-pass','codex','cursor','github-copilot','kimi-for-coding','nano-gpt',
    'openrouter','zai-coding-plan','zhipuai-coding-plan','minimax-cn-coding-plan','minimax-coding-plan',
    'ollama-cloud','wafer','opencode-go','opencode','deepinfra','deepseek','exe-dev','hyper',
    'neuralwatt','kilo','zenmux','xai','mistral'].map(provider=>`/api/quota/${provider}`),
];
const post=['/auth/url-token','/api/fs/directory-stats','/api/push/visibility','/api/tracked-items/interest',
  '/api/git/projects','/api/sessions/ses_replay0001/view','/api/fs/delete'];
module.exports=new Set([...get.map(route=>`GET ${route}`),...post.map(route=>`POST ${route}`),'PUT /api/config/settings']);
