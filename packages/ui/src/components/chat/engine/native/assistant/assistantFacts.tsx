import { ProviderLogo } from '@/components/ui/ProviderLogo';
import { builtinAgentLabel } from '@/lib/agentLabel';
import { AgentModelIcon } from '../../../message/body/AgentModelIcon';
import { customProviderIconName } from '@/lib/customProviderIcons';
import { providerLogoUploadSupported } from '@/lib/customProviderLogos';
import { providerLogoIds, providerLogoRetryDelay, providerLogoSources } from '@/hooks/useProviderLogo';
import {
    forgetCachedProviderLogo,
    getCachedProviderLogo,
    refreshProviderLogo,
    rememberProviderLogo,
    shouldRefreshProviderLogo,
    subscribeProviderLogo,
} from '@/lib/providerLogoCache';
import { cn } from '@/lib/utils';
import { shallow } from 'zustand/shallow';
import { fitFacts, observeFactsResizes } from '../../../message/useFactsFit';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { el, iconElement, islandHost, syncAttribute, syncChildren, syncText } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';

const logoClass = 'size-[0.8125rem] flex-shrink-0 text-muted-foreground [&:is(img)]:grayscale [&:is(img)]:opacity-60';

export function createAssistantFacts(root: HTMLElement) {
    const model = el('span', 'flex min-w-0 shrink items-center gap-1.5');
    const modelLabel = el('span', 'truncate', { 'data-fact-model': 'true' });
    const effort = el('span', '-ms-0.5 shrink-0 opacity-60', { 'data-fact-priority': '0' });
    const agent = el('span', 'message-footer__fact', { 'data-fact-priority': '1' });
    const duration = el('span', 'message-footer__fact tabular-nums', { 'data-slot': 'tooltip-trigger' });
    const separator = () => {
        const dot = el('span', 'opacity-60', { 'aria-hidden': 'true' });
        dot.textContent = '·';
        return dot;
    };
    const agentText = document.createTextNode('');
    const durationText = document.createTextNode('');
    const durationDot = separator();
    agent.append(separator(), agentText);
    let release: (() => void) | undefined;
    let logoIsland: IslandHandle | undefined;
    let logoKey: unknown[] = [];
    let logoNodes: Node[] = [];
    let effortNodes: Node[] = [];
    let fittedText: string | null = null;
    let cancelFit: (() => void) | null = null;
    let cancelRetry: (() => void) | undefined;
    let cancelCacheSubscription: (() => void) | undefined;
    let paintVersion = 0;

    const clearRetry = () => {
        cancelRetry?.();
        cancelRetry = undefined;
    };

    const clearCacheSubscription = () => {
        cancelCacheSubscription?.();
        cancelCacheSubscription = undefined;
    };

    function updateLogo(provider: string | undefined, agentName: string | undefined, context: NativeContext) {
        const env = context.assistant?.controls;
        const uploaded = provider && providerLogoUploadSupported() ? env?.uploadedLogos[provider] : undefined;
        const custom = provider ? env?.customIcons[provider] : undefined;
        const guest = provider && !custom ? providerLogoIds(provider).map((id) => env?.guestLogos.get(id)).find(Boolean) : undefined;
        const color = env?.agentColor?.(agentName).color;
        const key = [provider, agentName, color, uploaded, custom, guest];
        if (shallow(logoKey, key)) return;
        clearRetry();
        clearCacheSubscription();
        logoKey = key;
        logoIsland?.dispose();
        logoIsland = undefined;
        const fallback = () => {
            const icon = iconElement('brain-ai-3', 'size-[0.8125rem] flex-shrink-0');
            if (color) icon.style.color = color;
            return [icon];
        };
        const setLogo = (nodes: Node[]) => {
            if (logoKey !== key) return;
            logoNodes = nodes;
            syncChildren(model, [...nodes, modelLabel, ...effortNodes]);
        };
        const paintSource = (
            src: string,
            retryable: boolean,
            attempt = 0,
            waiting = false,
            onLoaded?: () => void,
            onFailure?: () => void,
        ) => {
            const version = ++paintVersion;
            const probe = el('img', undefined, { alt: '', 'aria-hidden': 'true', hidden: '', crossorigin: 'anonymous' });
            const mask = el('span', cn('inline-block bg-current', logoClass), { 'aria-hidden': 'true' });
            Object.assign(mask.style, {
                maskImage: `url("${src}")`, WebkitMaskImage: `url("${src}")`, maskSize: 'contain', WebkitMaskSize: 'contain',
                maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center',
            });
            probe.addEventListener('load', () => {
                if (logoKey !== key || version !== paintVersion) return;
                clearRetry();
                setLogo([probe, mask]);
                onLoaded?.();
            }, { once: true });
            probe.addEventListener('error', () => {
                if (logoKey !== key || version !== paintVersion) return;
                if (onFailure) {
                    onFailure();
                    return;
                }
                const delay = retryable ? providerLogoRetryDelay(attempt) : null;
                if (delay !== null) {
                    setLogo([probe, ...fallback()]);
                    clearRetry();
                    cancelRetry = afterDelay(delay, () => {
                        cancelRetry = undefined;
                        if (logoKey !== key || version !== paintVersion) return;
                        paintSource(src, true, attempt + 1, true, onLoaded);
                    });
                    return;
                }
                setLogo(fallback());
            }, { once: true });
            setLogo(waiting ? [probe, ...fallback()] : [probe, mask]);
            probe.src = src;
        };
        const paintCached = (remoteLogoSrc: string, dataUrl: string) => {
            paintSource(dataUrl, false, 0, false, undefined, () => {
                forgetCachedProviderLogo(remoteLogoSrc);
                paintRemote(remoteLogoSrc);
            });
        };
        function paintRemote(remoteLogoSrc: string) {
            clearCacheSubscription();
            cancelCacheSubscription = subscribeProviderLogo(remoteLogoSrc, () => {
                const next = getCachedProviderLogo(remoteLogoSrc);
                if (!next) return;
                clearRetry();
                paintCached(remoteLogoSrc, next.dataUrl);
            });
            const cached = getCachedProviderLogo(remoteLogoSrc);
            if (cached) {
                paintCached(remoteLogoSrc, cached.dataUrl);
                if (shouldRefreshProviderLogo(cached)) void refreshProviderLogo(remoteLogoSrc);
                return;
            }
            paintSource(remoteLogoSrc, true, 0, false, () => rememberProviderLogo(remoteLogoSrc));
        }
        if (provider && (uploaded || guest)) {
            const host = islandHost('span');
            logoIsland = context.islands.mount(host, <ProviderLogo providerId={provider} alt="" tint className={logoClass}
                fallback={<AgentModelIcon agentName={agentName} />} />);
            setLogo([host]);
        } else if (custom) {
            setLogo([iconElement(customProviderIconName(custom), logoClass)]);
        } else {
            const { localLogoSrc, remoteLogoSrc } = providerLogoSources(provider);
            if (localLogoSrc) {
                paintSource(localLogoSrc, false, 0, false, undefined, remoteLogoSrc ? () => paintRemote(remoteLogoSrc) : undefined);
            } else if (remoteLogoSrc) {
                paintRemote(remoteLogoSrc);
            } else {
                setLogo(fallback());
            }
        }
    }

    return {
        update(info: { modelName?: string; provider?: string; agentName?: string; effort?: string; duration?: string; timestamp: string | null }, context: NativeContext) {
            if (info.modelName) {
                if (info.effort) syncText(effort, `/ ${info.effort}`);
                effortNodes = info.effort ? [effort] : [];
                updateLogo(info.provider, info.agentName, context);
                syncText(modelLabel, info.modelName);
                syncChildren(model, [...logoNodes, modelLabel, ...effortNodes]);
            } else if (logoKey.length) {
                clearRetry();
                clearCacheSubscription();
                logoKey = [];
                logoNodes = [];
                logoIsland?.dispose();
                logoIsland = undefined;
                syncChildren(model, []);
            }
            if (info.agentName) {
                const { locale, t } = context.i18n;
                syncText(agentText, (locale !== 'en' && builtinAgentLabel(info.agentName, t)) || info.agentName);
            }
            if (info.duration) {
                syncText(durationText, info.duration);
                syncChildren(duration, info.modelName || info.agentName ? [durationDot, durationText] : [durationText]);
                syncAttribute(duration, 'data-row-tooltip', info.timestamp ?? undefined);
            }
            const nodes = [info.modelName ? model : null, info.agentName ? agent : null, info.duration ? duration : null];
            syncChildren(root, nodes.filter((node) => node !== null));
            if (!release) {
                release = observeFactsResizes(root);
                fittedText = root.textContent;
            }
            if (fittedText !== root.textContent && !cancelFit) {
                cancelFit = onNextFrame(() => {
                    cancelFit = null;
                    fittedText = root.textContent;
                    fitFacts(root);
                });
            }
        },
        dispose() {
            cancelFit?.();
            cancelFit = null;
            clearRetry();
            clearCacheSubscription();
            logoKey = [];
            release?.();
            logoIsland?.dispose();
        },
    };
}
