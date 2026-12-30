import type { HarnessMode } from './contracts.js';

export interface BuiltinHarnessProvider {
  id: string;
  kind: 'pi' | 'claude' | 'codex' | 'acp' | 'omp' | 'muse';
  label: string;
  description: string;
  docsUrl: string;
  command: readonly string[];
  env?: Record<string, string> | undefined;
  defaultModes?: HarnessMode[] | undefined;
  defaultModeId?: string | null | undefined;
  enabled?: boolean | undefined;
  requiresConfig?: boolean | undefined;
  order: number;
}

export const CLAUDE_MODES: HarnessMode[] = [
  { id: 'plan', label: 'Plan Mode', description: 'Analyze the codebase without executing tools or edits', icon: 'ShieldEllipsis', colorTier: 'planning', permissionTier: 'planning' },
  { id: 'default', label: 'Always Ask', description: 'Prompts for permission the first time a tool is used', icon: 'Shield', colorTier: 'safe', permissionTier: 'safe' },
  { id: 'acceptEdits', label: 'Accept File Edits', description: 'Automatically approves edit-focused tools without prompting', icon: 'ShieldPlus', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'auto', label: 'Auto mode', description: 'Uses a model classifier to review permission prompts automatically', icon: 'ShieldCheck', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'bypassPermissions', label: 'Bypass', description: 'Skip all permission prompts (use with caution)', icon: 'ShieldOff', colorTier: 'dangerous', permissionTier: 'dangerous', isUnattended: true },
];

export const CODEX_MODES: HarnessMode[] = [
  { id: 'auto', label: 'Default Permissions', description: "Edit files and run commands with Codex's default approval flow.", icon: 'Shield', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'auto-review', label: 'Auto-review', description: 'Same workspace-write permissions as Default, but eligible on-request approvals are routed through the auto-reviewer subagent.', icon: 'ShieldCheck', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'full-access', label: 'Full Access', description: 'Edit files, run commands, and access the network without additional prompts.', icon: 'ShieldOff', colorTier: 'dangerous', permissionTier: 'dangerous', isUnattended: true },
];

const COPILOT_MODES: HarnessMode[] = [
  { id: 'https://agentclientprotocol.com/protocol/session-modes#agent', label: 'Agent', description: 'Default agent mode for conversational interactions', icon: 'Shield', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'https://agentclientprotocol.com/protocol/session-modes#plan', label: 'Plan', description: 'Plan mode for creating and executing multi-step plans', icon: 'ShieldEllipsis', colorTier: 'planning', permissionTier: 'planning' },
  { id: 'allow-all', label: 'Allow All', description: 'Automatically approves all Copilot tool, path, and URL requests.', icon: 'ShieldOff', colorTier: 'dangerous', permissionTier: 'dangerous', isUnattended: true },
];

const MISTRAL_VIBE_MODES: HarnessMode[] = [
  { id: 'ask', label: 'Ask', description: 'Ask before editing files or running most commands', icon: 'Shield', colorTier: 'safe', permissionTier: 'safe' },
  { id: 'accept-edits', label: 'Accept Edits', description: 'Approve file edits automatically', icon: 'ShieldPlus', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'smart-approve', label: 'Smart Approve', description: 'Run safe tool calls and ask about risky ones', icon: 'ShieldCheck', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'auto-approve', label: 'Auto Approve', description: 'Approve every tool call', icon: 'ShieldOff', colorTier: 'dangerous', permissionTier: 'dangerous', isUnattended: true },
];

export const OMP_MODES: HarnessMode[] = [
  { id: 'full', label: 'Full Access', description: 'Launches OMP with yolo approval mode so tools run without prompts.', icon: 'ShieldOff', colorTier: 'dangerous', permissionTier: 'dangerous', isUnattended: true },
  { id: 'write', label: 'Write Approval', description: 'Reads are free, writes require approval.', icon: 'ShieldAlert', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'ask', label: 'Always Ask', description: 'Always ask before write and exec tools.', icon: 'ShieldCheck', colorTier: 'safe', permissionTier: 'safe' },
];

export const MUSE_MODES: HarnessMode[] = [
  { id: 'onRequest', label: 'Default', description: 'Muse default approval flow', icon: 'ShieldCheck', colorTier: 'safe', permissionTier: 'safe' },
  { id: 'promptUnmatched', label: 'Ask', description: 'Ask about tools that do not match an allow rule', icon: 'ShieldAlert', colorTier: 'moderate', permissionTier: 'moderate' },
  { id: 'denyUnmatched', label: 'Strict', description: 'Deny tools that do not match an allow rule', icon: 'ShieldCheck', colorTier: 'safe', permissionTier: 'safe' },
  { id: 'allowAll', label: 'Full access', description: 'Approve escalated tool stages automatically', icon: 'ShieldOff', colorTier: 'dangerous', permissionTier: 'dangerous', isUnattended: true },
];

interface CatalogEntry {
  id: string;
  title: string;
  description: string;
  command: readonly string[];
  docsUrl: string;
  env?: Record<string, string>;
}

const ACP_CATALOG: CatalogEntry[] = [
  { id: 'amp-acp', title: 'Amp', description: 'ACP wrapper for Amp - the frontier coding agent', command: ['amp-acp'], docsUrl: 'https://github.com/tao12345666333/amp-acp' },
  { id: 'auggie', title: 'Auggie CLI', description: "Augment Code's software agent", command: ['npx', '-y', '@augmentcode/auggie@0.36.0', '--acp'], docsUrl: 'https://www.augmentcode.com/', env: { AUGMENT_DISABLE_AUTO_UPDATE: '1' } },
  { id: 'autohand', title: 'Autohand Code', description: 'Autohand Code AI coding agent', command: ['npx', '-y', '@autohandai/autohand-acp@0.2.1'], docsUrl: 'https://www.autohand.ai/cli/' },
  { id: 'cline', title: 'Cline', description: 'Autonomous coding agent CLI', command: ['npx', '-y', 'cline@3.0.73', '--acp'], docsUrl: 'https://cline.bot/cli' },
  { id: 'codebuddy-code', title: 'Codebuddy Code', description: "Tencent Cloud's intelligent coding tool", command: ['codebuddy', '--acp'], docsUrl: 'https://www.codebuddy.cn/cli/' },
  { id: 'codewhale', title: 'CodeWhale', description: 'Terminal coding agent for DeepSeek V4 and open models', command: ['codewhale', 'serve', '--acp'], docsUrl: 'https://codewhale.net/' },
  { id: 'cortex-code', title: 'Cortex Code', description: "Snowflake's Cortex Code coding agent", command: ['cortex', 'acp', 'serve'], docsUrl: 'https://docs.snowflake.com/en/user-guide/cortex-code/cortex-code-cli' },
  { id: 'corust-agent', title: 'Corust Agent', description: 'Co-building with a seasoned Rust partner', command: ['corust-agent-acp'], docsUrl: 'https://github.com/Corust-ai/corust-agent-release/releases' },
  { id: 'crow-cli', title: 'crow-cli', description: 'Minimal ACP Native Coding Agent', command: ['crow-cli', 'acp'], docsUrl: 'https://crow-ai.dev/' },
  { id: 'cursor', title: 'Cursor', description: "Cursor's coding agent", command: ['cursor-agent', 'acp'], docsUrl: 'https://docs.cursor.com/en/cli/overview' },
  { id: 'deepagents', title: 'DeepAgents', description: 'AI coding and general purpose agent powered by LangChain', command: ['npx', '-y', 'deepagents-acp@0.1.36'], docsUrl: 'https://docs.langchain.com/oss/javascript/deepagents/overview' },
  { id: 'devin', title: 'Devin CLI', description: "Cognition's Devin for Terminal via Agent Client Protocol", command: ['devin', 'acp'], docsUrl: 'https://cli.devin.ai/docs' },
  { id: 'dimcode', title: 'DimCode', description: 'A coding agent that puts leading models at your command', command: ['npx', '-y', 'dimcode@0.5.21', 'acp'], docsUrl: 'https://dimcode.dev/docs/acp.html' },
  { id: 'dirac', title: 'Dirac', description: 'Open source coding agent with parallel edits and AST manipulation', command: ['npx', '-y', 'dirac-cli@0.5.23', '--acp'], docsUrl: 'https://dirac.run' },
  { id: 'factory-droid', title: 'Factory Droid', description: 'Factory Droid AI coding agent', command: ['npx', '-y', 'droid@1.20.0', 'exec', '--output-format', 'acp-daemon'], docsUrl: 'https://factory.ai/product/cli', env: { DROID_DISABLE_AUTO_UPDATE: 'true', FACTORY_DROID_AUTO_UPDATE_ENABLED: 'false' } },
  { id: 'fast-agent', title: 'fast-agent', description: 'Code and build agents with multi-provider support', command: ['uvx', '--from', 'fast-agent-acp==0.10.47', 'fast-agent-acp', '-x'], docsUrl: 'https://fast-agent.ai/acp/' },
  { id: 'gemini', title: 'Gemini CLI', description: "Google's official CLI for Gemini", command: ['npx', '-y', '@google/gemini-cli@0.65.0', '--acp'], docsUrl: 'https://geminicli.com' },
  { id: 'gjc', title: 'Gajae Code', description: 'Plan-before-mutation workflows with evidence-gated execution', command: ['gjc', 'acp'], docsUrl: 'https://gajae-code.com', env: { GJC_ACP_PERMISSION_MODE: 'prompt' } },
  { id: 'glm-acp-agent', title: 'GLM Agent', description: "ACP agent powered by Zhipu AI's GLM Coding Plan models", command: ['npx', '-y', 'glm-acp-agent@1.15.0'], docsUrl: 'https://github.com/stefandevo/glm-acp-agent' },
  { id: 'goose', title: 'goose', description: 'Local, extensible, open source AI agent for engineering tasks', command: ['goose', 'acp'], docsUrl: 'https://block.github.io/goose/' },
  { id: 'grok', title: 'Grok', description: "xAI's Grok Build agentic coding CLI", command: ['grok', 'agent', 'stdio'], docsUrl: 'https://docs.x.ai/build/overview' },
  { id: 'hermes', title: 'Hermes', description: 'Nous Research self-improving AI agent', command: ['hermes', 'acp'], docsUrl: 'https://hermes-agent.nousresearch.com/docs/user-guide/features/acp' },
  { id: 'junie', title: 'Junie', description: 'AI Coding Agent by JetBrains', command: ['junie', '--acp', 'true'], docsUrl: 'https://junie.jetbrains.com/docs/junie-cli-acp.html' },
  { id: 'kilo', title: 'Kilo', description: 'The open source coding agent', command: ['kilo', 'acp'], docsUrl: 'https://kilo.ai/docs/code-with-ai/platforms/cli' },
  { id: 'kiro', title: 'Kiro CLI', description: "Amazon's AI coding agent with native ACP support", command: ['kiro-cli', 'acp'], docsUrl: 'https://kiro.dev/docs/cli/acp/' },
  { id: 'kimi', title: 'Kimi Code CLI', description: "Moonshot AI's open-source terminal coding agent", command: ['kimi', 'acp'], docsUrl: 'https://github.com/MoonshotAI/kimi-code' },
  { id: 'minimax-code', title: 'MiniMax Code', description: "MiniMax's coding agent for the terminal", command: ['npx', '-y', '-p', '@minimax-ai/code@0.6.13', 'mcode', 'acp'], docsUrl: 'https://agent.minimax.io' },
  { id: 'minion-code', title: 'Minion Code', description: 'AI code assistant built on the Minion framework', command: ['uvx', '--from', 'minion-code==0.1.45', 'minion-code', 'acp'], docsUrl: 'https://github.com/femto/minion-code' },
  { id: 'nova', title: 'Nova', description: 'Nova by Compass AI - a software engineer at your command', command: ['npx', '-y', '@compass-ai/nova@1.1.59', 'acp'], docsUrl: 'https://www.compassap.ai/portfolio/nova.html' },
  { id: 'poolside', title: 'Poolside', description: "Poolside's coding agent", command: ['pool', 'acp'], docsUrl: 'https://docs.poolside.ai/cli/pool' },
  { id: 'qoder', title: 'Qoder CLI', description: 'AI coding assistant with agentic capabilities', command: ['npx', '-y', '@qoder-ai/qodercli@1.1.78', '--acp'], docsUrl: 'https://qoder.com' },
  { id: 'qwen-code', title: 'Qwen Code', description: "Alibaba's Qwen coding assistant", command: ['npx', '-y', '@qwen-code/qwen-code@0.26.0', '--acp', '--experimental-skills'], docsUrl: 'https://qwenlm.github.io/qwen-code-docs/en/users/overview' },
  { id: 'sigit', title: 'siGit Code', description: 'Local-first coding agent', command: ['sigit'], docsUrl: 'https://github.com/getsigit/sigit' },
  { id: 'stakpak', title: 'Stakpak', description: 'Open-source DevOps agent in Rust', command: ['stakpak', 'acp'], docsUrl: 'https://stakpak.dev/' },
  { id: 'traecli', title: 'TRAE CLI', description: "ByteDance's TRAE coding agent with native ACP support", command: ['traecli', 'acp', 'serve'], docsUrl: 'https://docs.trae.cn/cli_get-started-with-trae-cli' },
  { id: 'vtcode', title: 'VT Code', description: 'Open-source coding agent with LLM-native code understanding', command: ['vtcode', 'acp'], docsUrl: 'https://github.com/vinhnx/VTCode/blob/main/docs/guides/zed-acp.md', env: { VT_ACP_ENABLED: '1', VT_ACP_ZED_ENABLED: '1' } },
];

const CORE_PROVIDERS: BuiltinHarnessProvider[] = [
  {
    id: 'pi',
    kind: 'pi',
    label: 'Pi',
    description: 'Minimal terminal-based coding agent with multi-provider LLM support',
    docsUrl: 'https://pi.dev/docs/latest/quickstart',
    command: ['pi'],
    order: 10,
  },
  {
    id: 'claude',
    kind: 'claude',
    label: 'Claude',
    description: "Anthropic's multi-tool assistant with MCP support, streaming, and deep reasoning",
    docsUrl: 'https://code.claude.com/docs/en/setup',
    command: ['claude'],
    defaultModes: CLAUDE_MODES,
    defaultModeId: 'auto',
    order: 20,
  },
  {
    id: 'codex',
    kind: 'codex',
    label: 'Codex',
    description: "OpenAI's Codex workspace agent with sandbox controls and optional network access",
    docsUrl: 'https://developers.openai.com/codex/cli',
    command: ['codex', 'app-server'],
    defaultModes: CODEX_MODES,
    defaultModeId: 'auto',
    order: 30,
  },
  {
    id: 'antigravity',
    kind: 'acp',
    label: 'Antigravity',
    description: 'Antigravity CLI through the official agy acp interface',
    docsUrl: 'https://antigravity.google/docs/getting-started?tab=cli',
    command: ['agy', 'acp'],
    order: 40,
  },
  {
    id: 'copilot',
    kind: 'acp',
    label: 'Copilot',
    description: 'GitHub Copilot via Agent Client Protocol with dynamic modes and session support',
    docsUrl: 'https://github.com/features/copilot/cli/',
    command: ['copilot', '--acp'],
    defaultModes: COPILOT_MODES,
    defaultModeId: COPILOT_MODES[0]?.id ?? null,
    order: 50,
  },
  {
    id: 'mistral-vibe',
    kind: 'acp',
    label: 'Mistral Vibe',
    description: "Mistral's open-source coding assistant",
    docsUrl: 'https://docs.mistral.ai/mistral-vibe/introduction/install',
    command: ['vibe-acp'],
    defaultModes: MISTRAL_VIBE_MODES,
    defaultModeId: 'accept-edits',
    order: 60,
  },
  {
    id: 'fx',
    kind: 'acp',
    label: 'fx',
    description: "Vercel Labs' tiny, open, native coding agent",
    docsUrl: 'https://fx.sh/docs/getting-started/installation',
    command: ['fx', 'acp'],
    order: 70,
  },
  {
    id: 'hoplite',
    kind: 'acp',
    label: 'Hoplite',
    description: 'Cloud coding agent through the local hoplite acp bridge',
    docsUrl: 'https://hoplite.sh/docs/cli',
    command: ['hoplite', 'acp'],
    order: 80,
  },
  {
    id: 'omp',
    kind: 'omp',
    label: 'Oh My Pi',
    description: 'Multi-provider coding agent with native approvals, host tools, and subagents',
    docsUrl: 'https://github.com/can1357/oh-my-pi',
    command: ['omp'],
    defaultModes: OMP_MODES,
    defaultModeId: 'full',
    order: 90,
  },
  {
    id: 'muse',
    kind: 'muse',
    label: 'Muse Code',
    description: "Meta's Muse Code through the local muse CLI",
    docsUrl: 'https://dev.meta.ai',
    command: ['muse'],
    defaultModes: MUSE_MODES,
    defaultModeId: 'onRequest',
    order: 100,
  },
];

export const BUILTIN_HARNESS_PROVIDERS: BuiltinHarnessProvider[] = [
  ...CORE_PROVIDERS,
  ...ACP_CATALOG.map((entry, index): BuiltinHarnessProvider => {
    const provider: BuiltinHarnessProvider = {
      id: entry.id,
      kind: 'acp',
      label: entry.title,
      description: entry.description,
      docsUrl: entry.docsUrl,
      command: entry.command,
      requiresConfig: true,
      order: 200 + index,
    };
    if (entry.env) provider.env = entry.env;
    return provider;
  }),
];

export const BUILTIN_PROVIDER_BY_ID = new Map(BUILTIN_HARNESS_PROVIDERS.map((provider) => [provider.id, provider]));
