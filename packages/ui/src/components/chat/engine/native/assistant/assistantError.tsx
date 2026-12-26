import { OverlayScrollbar } from '@/components/ui/OverlayScrollbar';
import { buttonVariants } from '@/components/ui/button-variants';
import { useUIStore } from '@/stores/useUIStore';
import { FOCUS_REGION } from '@/lib/pointerFocus';
import { cn } from '@/lib/utils';
import { getLongErrorPreview } from '../../../longErrorPreview';
import type { ToolPopupContent } from '../../../message/types';
import { el, iconElement, islandHost, syncAttribute, syncClass, syncText } from '../dom';
import type { IslandSink } from '../islandHub';
import { NativeMarkdownView } from '../markdown';
import type { NativeContext } from '../types';

const scrollerClass = 'overlay-scrollbar-wrapper relative flex flex-col min-h-0 w-full overflow-hidden';
const scrollTargetClass = 'overlay-scrollbar-target overlay-scrollbar-container flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden';
let nextErrorId = 0;

function mountScrollbar(wrapper: HTMLElement, target: HTMLElement, islands: IslandSink) {
    const host = islandHost();
    wrapper.append(host);
    const handle = islands.mount(host, <OverlayScrollbar containerRef={{ current: target }} disableHorizontal />);
    return () => {
        handle.dispose();
        host.remove();
    };
}

function hiddenScrollbar() {
    const root = el('div', 'overlay-scrollbar', { 'aria-hidden': 'true' });
    const vertical = el('div', 'overlay-scrollbar__thumb overlay-scrollbar__thumb--vertical', { 'data-overlay-scrollbar-thumb': 'vertical' });
    vertical.hidden = true;
    vertical.style.right = '0px';
    const horizontal = el('div', 'overlay-scrollbar__thumb overlay-scrollbar__thumb--horizontal', { 'data-overlay-scrollbar-thumb': 'horizontal' });
    horizontal.hidden = true;
    horizontal.style.bottom = '0px';
    horizontal.style.left = '0px';
    root.append(vertical, horizontal);
    return root;
}

function disclosureButton() {
    return el('button', cn(buttonVariants({ variant: 'link', size: 'xs', className: '-ms-2 normal-case' })), {
        'data-slot': 'button', 'data-size': 'xs', type: 'button',
    });
}

function formatResponseBody(body: string): string {
    try {
        return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
        return body;
    }
}

function createResponseDisclosure(toggle: () => void) {
    const element = el('div', 'mt-1 ps-7');
    const button = disclosureButton();
    button.addEventListener('click', toggle);
    element.append(button);
    let scroller: { wrapper: HTMLElement; target: HTMLElement; dispose: () => void } | undefined;
    let shownBody: string | undefined;
    const close = () => {
        scroller?.dispose();
        scroller?.wrapper.remove();
        scroller = undefined;
        shownBody = undefined;
    };
    return {
        element,
        update(body: string, open: boolean, context: NativeContext) {
            syncAttribute(button, 'aria-expanded', String(open));
            syncText(button, context.i18n.t(open ? 'chat.errorDetails.hide' : 'chat.errorDetails.show'));
            if (!open) {
                close();
                return;
            }
            if (!scroller) {
                const wrapper = el('div', `${scrollerClass} mt-1 max-h-60 rounded-md bg-muted/30`);
                const target = el('pre', `${scrollTargetClass} px-2 py-1 typography-meta font-mono text-muted-foreground whitespace-pre-wrap break-all`);
                wrapper.append(target);
                scroller = { wrapper, target, dispose: mountScrollbar(wrapper, target, context.islands) };
                element.append(wrapper);
            }
            if (shownBody !== body) {
                syncText(scroller.target, formatResponseBody(body));
                shownBody = body;
            }
        },
        dispose() {
            close();
            button.removeEventListener('click', toggle);
            element.remove();
        },
    };
}

export function createAssistantError(messageId: string, onShowPopup: (content: ToolPopupContent) => void) {
    const element = el('div', 'group/assistant-text relative mt-3 max-w-full break-words rounded-2xl bg-[var(--status-info-background)] px-4 py-3 text-base leading-relaxed');
    const label = el('div', 'flex items-center gap-3');
    const textContainer = el('div', 'min-w-0 flex-1 break-words');
    label.append(iconElement('information', 'size-4 shrink-0 text-[var(--status-info)]'), textContainer);
    element.append(label);

    let text: string | undefined;
    let response: string | undefined;
    let preview: string | null = null;
    let expandedText: string | undefined;
    let responseOpen = false;
    let context: NativeContext;
    let markdown: NativeMarkdownView | undefined;
    let disclosure: ReturnType<typeof createLongDisclosure> | undefined;
    let details: ReturnType<typeof createResponseDisclosure> | undefined;

    function toggleText() {
        expandedText = expandedText === text ? undefined : text;
        paintText();
        context.islands.requestCommit?.();
    }

    function toggleResponse() {
        responseOpen = !responseOpen;
        if (response) details?.update(response, responseOpen, context);
        context.islands.requestCommit?.();
    }

    function createLongDisclosure() {
        const region = el('div', undefined, { 'aria-live': 'off' });
        const wrapper = el('div', scrollerClass);
        const id = `oc-error-detail-${++nextErrorId}`;
        const target = el('div', scrollTargetClass, { id, ...FOCUS_REGION });
        const button = disclosureButton();
        const placeholder = hiddenScrollbar();
        let disposeScrollbar: (() => void) | undefined;
        button.setAttribute('aria-controls', id);
        button.addEventListener('click', toggleText);
        wrapper.append(target, placeholder);
        region.append(wrapper, button);
        textContainer.append(region);
        return {
            target,
            update(expanded: boolean) {
                syncAttribute(button, 'aria-expanded', String(expanded));
                syncText(button, context.i18n.t(expanded ? 'chat.longError.collapse' : 'chat.longError.expand'));
                syncClass(wrapper, expanded ? `${scrollerClass} max-h-96` : scrollerClass);
                syncAttribute(target, 'tabindex', expanded ? '0' : undefined);
                if (expanded && !disposeScrollbar) {
                    placeholder.remove();
                    disposeScrollbar = mountScrollbar(wrapper, target, context.islands);
                } else if (!expanded) {
                    disposeScrollbar?.();
                    disposeScrollbar = undefined;
                    if (placeholder.parentNode !== wrapper) wrapper.append(placeholder);
                    syncAttribute(placeholder, 'data-visible', String(useUIStore.getState().alwaysShowScrollbars === true));
                }
            },
            dispose() {
                disposeScrollbar?.();
                button.removeEventListener('click', toggleText);
                region.remove();
            },
        };
    }

    function paintText() {
        if (text === undefined || !markdown) return;
        const expanded = expandedText === text;
        if (preview !== null) {
            disclosure ??= createLongDisclosure();
            disclosure.update(expanded);
        } else {
            disclosure?.dispose();
            disclosure = undefined;
        }
        const target = disclosure?.target ?? textContainer;
        if (markdown.element.parentNode !== target) target.prepend(markdown.element);
        markdown.update(expanded ? text : preview ?? text, false);
    }

    return {
        element,
        update(nextText: string, nextResponse: string | undefined, nextContext: NativeContext) {
            if (!markdown || context.directory !== nextContext.directory) {
                markdown?.dispose();
                markdown?.element.remove();
                markdown = new NativeMarkdownView({
                    messageId, directory: nextContext.directory, theme: nextContext.assistant?.theme,
                    className: '[&_.markdown-content>*:first-child]:mt-0 [&_.markdown-content>*:last-child]:mb-0',
                    mode: 'static', mediaMode: 'local', enableFileReferences: false, uiBlocks: false, onShowPopup,
                    onAsyncUpdate: () => context.islands.requestCommit?.(),
                }, nextContext.islands);
            }
            context = nextContext;
            if (context.assistant?.theme) markdown.setTheme(context.assistant.theme);
            if (text !== nextText) {
                text = nextText;
                preview = getLongErrorPreview(text);
            }
            paintText();
            response = nextResponse;
            if (response) {
                if (!details) {
                    details = createResponseDisclosure(toggleResponse);
                    element.append(details.element);
                }
                details.update(response, responseOpen, context);
            } else if (details) {
                details.dispose();
                details = undefined;
                responseOpen = false;
            }
        },
        dispose() {
            markdown?.dispose();
            disclosure?.dispose();
            details?.dispose();
            element.remove();
        },
    };
}
