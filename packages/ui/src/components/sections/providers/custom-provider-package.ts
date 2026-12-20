export const CUSTOM_PROVIDER_PROTOCOLS = {
  'openai-chat': 'aisdk:@ai-sdk/openai-compatible',
  'openai-responses': 'aisdk:@ai-sdk/openai',
  'anthropic-messages': 'aisdk:@ai-sdk/anthropic',
} as const;
export type CustomProviderProtocol = keyof typeof CUSTOM_PROVIDER_PROTOCOLS;

export const NATIVE_CUSTOM_PROVIDER_PACKAGES = {
  '@opencode/ai/providers/openai-compatible': 'openai-chat',
  '@opencode/ai/providers/openai-compatible/responses': 'openai-responses',
  '@opencode/ai/providers/openai-compatible-responses': 'openai-responses',
  '@opencode/ai/providers/openai': 'openai-responses',
  '@opencode/ai/providers/openai/chat': 'openai-chat',
  '@opencode/ai/providers/openai/responses': 'openai-responses',
  '@opencode/ai/providers/anthropic': 'anthropic-messages',
  '@opencode/ai/providers/anthropic-compatible': 'anthropic-messages',
} as const;

function isNativeCustomProviderPackage(pkg: string | undefined): pkg is keyof typeof NATIVE_CUSTOM_PROVIDER_PACKAGES {
  return pkg !== undefined && Object.hasOwn(NATIVE_CUSTOM_PROVIDER_PACKAGES, pkg);
}

export function knownProtocolOf(pkg: string | undefined): CustomProviderProtocol | undefined {
  if (isNativeCustomProviderPackage(pkg)) return NATIVE_CUSTOM_PROVIDER_PACKAGES[pkg];
  switch (pkg) {
    case 'aisdk:@ai-sdk/openai-compatible':
    case '@ai-sdk/openai-compatible':
      return 'openai-chat';
    case 'aisdk:@ai-sdk/openai':
    case '@ai-sdk/openai':
      return 'openai-responses';
    case 'aisdk:@ai-sdk/anthropic':
    case '@ai-sdk/anthropic':
      return 'anthropic-messages';
    default:
      return undefined;
  }
}

export function protocolFromPackage(pkg: string | undefined): CustomProviderProtocol {
  return knownProtocolOf(pkg) ?? 'openai-chat';
}

export function keptStoredPackage(pkg: string | undefined): string | undefined {
  if (isNativeCustomProviderPackage(pkg)) return pkg;
  if (!pkg || knownProtocolOf(pkg) || pkg.startsWith('aisdk:@opencode/')) return undefined;
  return pkg;
}

export function keptLivePackage(pkg: string | undefined): string | undefined {
  return isNativeCustomProviderPackage(pkg) ? undefined : keptStoredPackage(pkg);
}

export function packageForSave(pkg: string | undefined, protocol: CustomProviderProtocol): string {
  return pkg && protocolFromPackage(pkg) === protocol ? pkg : CUSTOM_PROVIDER_PROTOCOLS[protocol];
}
