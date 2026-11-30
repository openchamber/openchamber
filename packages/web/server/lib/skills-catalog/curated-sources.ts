import { readEnterprisePolicy } from '../enterprise-mode.js';
import type { EnterprisePolicyOptions } from '../enterprise-mode.js';

export interface CuratedSkillsSource {
  id: string;
  label: string;
  description: string;
  source: string;
  defaultSubpath?: string;
  sourceType: 'github';
  excludedSkills?: string[];
}

const CURATED_SKILLS_SOURCES: CuratedSkillsSource[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: "Anthropic's public skills repository",
    source: 'anthropics/skills',
    defaultSubpath: 'skills',
    sourceType: 'github',
    excludedSkills: ['docx', 'pdf', 'pptx', 'xlsx'],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: "OpenAI's curated skills",
    source: 'openai/skills',
    defaultSubpath: 'skills/.curated',
    sourceType: 'github',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    description: "Cursor's plugin skills",
    source: 'cursor/plugins',
    defaultSubpath: 'pstack/skills',
    sourceType: 'github',
  },
  {
    id: 'mattpocock',
    label: 'Matt Pocock',
    description: 'Matt Pocock skills collection',
    source: 'mattpocock/skills',
    sourceType: 'github',
  },
  {
    id: 'superpowers',
    label: 'Superpowers',
    description: 'Agentic software engineering workflows (TDD, debugging, planning, code review)',
    source: 'obra/superpowers',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'ui-ux-pro-max',
    label: 'UI/UX Pro Max',
    description: 'Design intelligence for building professional UI/UX across web and mobile',
    source: 'nextlevelbuilder/ui-ux-pro-max-skill',
    defaultSubpath: '.claude/skills',
    sourceType: 'github',
  },
  {
    id: 'vercel',
    label: 'Vercel',
    description: "Vercel's official React, Next.js, and web design skills",
    source: 'vercel-labs/agent-skills',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'google',
    label: 'Google',
    description: 'Official agent skills for Google products, Cloud, Android, and AI',
    source: 'google/skills',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'microsoft',
    label: 'Microsoft',
    description: 'Official Microsoft skills for Azure, .NET, and SDK workflows',
    source: 'microsoft/skills',
    defaultSubpath: '.github/skills',
    sourceType: 'github',
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    description: 'Official skills for Cloudflare Workers, Wrangler, and Agents SDK',
    source: 'cloudflare/skills',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'supabase',
    label: 'Supabase',
    description: 'Official Supabase and PostgreSQL best practices',
    source: 'supabase/agent-skills',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'expo',
    label: 'Expo',
    description: 'Official Expo and React Native app design and EAS skills',
    source: 'expo/skills',
    defaultSubpath: 'plugins',
    sourceType: 'github',
  },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    description: 'Official Hugging Face skills for models, datasets, and training',
    source: 'huggingface/skills',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'trailofbits',
    label: 'Trail of Bits',
    description: 'Security research, vulnerability detection, and audit workflow skills',
    source: 'trailofbits/skills',
    defaultSubpath: 'plugins',
    sourceType: 'github',
  },
  {
    id: 'remotion',
    label: 'Remotion',
    description: 'Official Remotion skills for programmatic video creation in React',
    source: 'remotion-dev/skills',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'stripe',
    label: 'Stripe',
    description: 'Official Stripe skills for payments, billing, and AI integrations',
    source: 'stripe/ai',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'softaworks',
    label: 'Agent Toolkit',
    description: 'Curated development, documentation, planning, and workflow skills',
    source: 'softaworks/agent-toolkit',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
  {
    id: 'marketing',
    label: 'Marketing Skills',
    description: 'CRO, copywriting, SEO, analytics, and growth engineering skills',
    source: 'coreyhaines31/marketingskills',
    defaultSubpath: 'skills',
    sourceType: 'github',
  },
];

export function getCuratedSkillsSources(policyOptions?: EnterprisePolicyOptions) {
  if (readEnterprisePolicy(policyOptions).hideBuiltinSkillCatalogs) return [];
  return CURATED_SKILLS_SOURCES.slice();
}
