import { createElement } from 'react';
import {
  hasIncompleteCodeFence, parseMarkdownTree, prepareStreamingMarkdown, renderMarkdownTree, suppressMarkdownCaret,
  type HighlightResult, type PluginConfig, type StreamdownProps,
} from 'streamdown';
import type { Element as HastElement } from 'hast';
import type { Pluggable } from 'unified';
import { isInvisibleText } from '@/lib/invisibleText';
import { cn } from '@/lib/utils';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { formatMessage, useI18nStore } from '@/lib/i18n';
import { getDefaultTheme } from '@/lib/theme/themes';
import { isRunnableLanguage } from '@/lib/opencode/reply-command';
import { isLoopbackHttpUrl } from '@/lib/url';
import { LINK_ICON_CLASS, linkIcon, mountLinkIcon } from '../../../markdown/linkIcon';
import { claimGuestIdentifier, guestLinksVersion } from '@/lib/guests/links';
import { useGuestScopeStore } from '@/lib/guests/folders';
import { guestInWindow, subscribeGuests } from '@/lib/guests/machine-store';
import { ensureFileTypeSymbol } from '@/lib/fileTypeIcons';
import { buildAgentMentionUrl, INLINE_REFERENCE_CHIP_CLASS, INTERACTIVE_REFERENCE_CHIP_CLASS, REFERENCE_CHIP_LABEL_CLASS } from '@/lib/messages/inlineMessageLinks';
import { useUIStore } from '@/stores/useUIStore';
import type { Theme } from '@/types/theme';
import type { MarkdownActions } from '@/hooks/useNativeMarkdownNavigation';
import type { MarkdownContentProps } from '../../../MarkdownRendererImpl';
import { bindMarkdownCopy } from '../../../markdown/bindMarkdownCopy';
import { defaultMermaidControls, markdownComponents, markdownLanguageRenderers, markdownStreamingRepair } from '../../../markdown/markdownComponents';
import {
  activateMarkdownAuxHref, activateMarkdownGuestIdentifier, activateMarkdownHref, activateTappedInlineCode,
  classifyMarkdownHref, markdownGuestIdentifier, markdownLinkText, SHORT_INLINE_CODE_CHARS,
} from '../../../markdown/markdownLinkActions';
import { activateMarkdownFile, confirmCodePaths, createMarkdownFileConfirmer, releaseFileReferenceTabStop, resolveMarkdownFile } from '../../../markdown/markdownFileReferences';
import { parseMarkdownBlocksWithMath } from '../../../markdown/mathBlocks';
import { getMarkdownCjk, getMarkdownProcessingOptions, markdownMath, remarkLiteralText } from '../../../markdown/streamdownPlugins';
import { wholeBareLinkUrl } from '../../../markdown/remarkBareLinks';
import { remarkGuestLinks } from '../../../markdown/remarkGuestLinks';
import { getMarkdownSyntaxVars } from '../../../markdown/markdownSyntaxVars';
import { createMarkdownCodePlugin } from '../../../markdown/streamdownCode';
import { canRenderMarkdownSvg, shownCode } from '../../../markdown/markdownCodeSource';
import { MarkdownDiff } from '../../../markdown/MarkdownDiff';
import { alertTitleKey } from '../../../markdown/markdownAlertPresentation';
import { hastString } from '../../../markdown/hastProperty';
import { plainCodeLines, singleCodeBlock, syncCodeLines, type LiveCode } from './nativeCodeBlock';
import { plainParagraphTextNode, singlePlainParagraphText, updatePlainParagraph } from './plainParagraph';
import { subscribeAppearance } from './markdownAppearance';
import { createCodeActions, syncCommandHosts } from './nativeCodeActions';
import { markdownAlertKind } from '../../../markdown/remarkAlerts';
import { fenceReplyUiBlocks, loadProgramCheck, needsProgramCheck } from '../../../uiBlocks/taggedBlocks';
import { el, iconElement, isInsideIsland, islandHost, setAttributes, syncAttribute } from '../dom';
import type { IslandHandle, IslandSink } from '../islandHub';
import {
  RunnableCodeIsland, NativeMarkdownIslands, type IslandEntry, type IslandRenderState,
} from './markdownIslands';
import { markdownInlineWidgetLink } from '../../../markdown/markdownInlineWidget';
import { renderHast, writeHastProperties } from './markdownDom';

export interface NativeMarkdownOptions extends Pick<MarkdownContentProps,
  'variant' | 'className' | 'mode' | 'mediaMode' | 'directory' | 'sessionId' | 'enableFileReferences'
  | 'disableLinkSafety' | 'onShowPopup' | 'theme' | 'uiBlocks' | 'svgFences' | 'literalText' | 'guestLinks' | 'inlineWidgets'
> {
  messageId: string;
  unsettledPart?: boolean;
  user?: boolean;
  renderUserLink?: (href: string) => HTMLElement | undefined;
  onAsyncUpdate?: () => void;
}

interface Block {
  source: string;
  wrapper: HTMLElement | null;
  nodes: Node[];
  entries: IslandEntry[];
  refresh: (() => void)[];
  refreshGuests: (() => void)[];
  codeActions: (() => void)[];
  cleanup: (() => void)[];
  active: boolean;
  navigation: boolean;
  codeNavigation: number;
  code?: LiveCode;
  plainText?: Text;
}


const text = (node: HastElement): string => node.children.map((child) => child.type === 'text' ? child.value : '').join('');
const classes = (node: HastElement): string => Array.isArray(node.properties.className) ? node.properties.className.join(' ') : String(node.properties.className ?? '');
const fileMetadata = (element: HTMLElement, raw: string, path: string | null) => setAttributes(element, {
  'data-openchamber-file-link': path ? 'true' : undefined,
  'data-openchamber-file-ref': path ? raw : undefined,
  'data-openchamber-file-path': path ?? undefined,
});
const translate: MarkdownActions['t'] = (key, params) => formatMessage(useI18nStore.getState().dictionary, key, params);

function mediaInside(node: HastElement): boolean {
  return ['img', 'picture', 'source', 'video'].includes(node.tagName)
    || node.children.some((child) => child.type === 'element' && mediaInside(child));
}

export class NativeMarkdownView {
  readonly element: HTMLElement;
  private readonly root = el('div', 'whitespace-normal [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 min-w-0 space-y-0');
  private readonly removeCopy: () => void;
  private readonly unsubscribe: () => void;
  private readonly directory: string;
  private readonly variant: NonNullable<NativeMarkdownOptions['variant']>;
  private readonly uiBlocks: boolean;
  private readonly mediaMode: 'assistant' | 'local';
  private readonly isVSCode = isVSCodeRuntime();
  private readonly processing: Pick<StreamdownProps, 'remarkPlugins' | 'rehypePlugins'>;
  private theme: Theme;
  private fileReferencesEnabled: boolean;
  private mode: 'static' | 'streaming' | undefined;
  private blocks: Block[] = [];
  private island: IslandHandle | null = null;
  private actions: MarkdownActions | null = null;
  private state: IslandRenderState | null = null;
  private source: string | null = null;
  private content: string | null = null;
  private broughtIslands = false;
  private failed = false;
  private disposed = false;
  private runtimeKey = getRuntimeKey();
  private caretHidden: Element | null = null;
  private nextIslandId = 0;
  private islandState: { entries: IslandEntry[]; state: IslandRenderState; content: string; navigation: boolean } | null = null;
  private rebuildingUiBlock = false;

  constructor(private readonly options: NativeMarkdownOptions, private readonly islands: IslandSink) {
    this.directory = options.directory ?? '';
    this.variant = options.variant ?? 'assistant';
    this.uiBlocks = options.uiBlocks ?? (!options.user && this.variant === 'assistant');
    this.mediaMode = options.mediaMode ?? (!options.user && this.variant === 'assistant' ? 'assistant' : 'local');
    this.mode = options.mode ?? (options.user ? 'static' : undefined);
    this.fileReferencesEnabled = options.enableFileReferences ?? !options.user;
    this.theme = options.theme ?? getDefaultTheme(window.matchMedia('(prefers-color-scheme: dark)').matches);
    const base = getMarkdownProcessingOptions(false, this.isVSCode, false);
    const cjk = getMarkdownCjk(false);
    const guestRule: Pluggable[] = options.guestLinks?.length ? [[remarkGuestLinks, options.guestLinks]] : [];
    this.processing = {
      remarkPlugins: [
        ...cjk.remarkPluginsBefore,
        ...base.remarkPlugins ?? [],
        ...(options.literalText || options.user ? [remarkLiteralText] : []),
        ...guestRule,
        ...cjk.remarkPluginsAfter,
        markdownMath.remarkPlugin,
      ],
      rehypePlugins: [...base.rehypePlugins ?? [], markdownMath.rehypePlugin],
    };
    this.element = el('div', cn('markdown-content break-words w-full min-w-0', {
      'markdown-tool': this.variant === 'tool',
      'markdown-reasoning': this.variant === 'reasoning',
      'leading-relaxed': this.variant === 'assistant',
    }, options.className), { 'data-markdown-content': '' });
    this.writeSyntaxVars();
    setAttributes(this.root, {
      'data-oc-streamdown': '',
      'data-oc-html-mode': 'text',
      'data-oc-directory': this.directory,
      'data-oc-runtime': this.runtimeKey,
      'data-oc-guest-links': options.guestLinks?.length ? String(guestLinksVersion(options.guestLinks)) : undefined,
    });
    this.element.append(this.root);
    this.element.addEventListener('pointerdown', releaseFileReferenceTabStop);
    this.removeCopy = bindMarkdownCopy(this.element);
    this.syncWrap();
    const unsubscribeAppearance = subscribeAppearance({ wrap: () => this.syncWrap(), locale: () => this.syncLabels() });
    const unsubscribeRuntime = subscribeRuntimeEndpointChanged(() => {
      this.runtimeKey = getRuntimeKey();
      syncAttribute(this.root, 'data-oc-runtime', this.runtimeKey);
      if (this.state) {
        this.state = this.presentation(this.state.streaming);
        this.refresh();
        if (this.commitIslands()) this.options.onAsyncUpdate?.();
      }
    });
    const refreshGuests = () => this.syncGuests();
    const unsubscribeGuests = options.guestLinks?.length ? subscribeGuests(refreshGuests) : undefined;
    const unsubscribeGuestScope = options.guestLinks?.length ? useGuestScopeStore.subscribe(refreshGuests) : undefined;
    this.unsubscribe = () => { unsubscribeAppearance(); unsubscribeRuntime(); unsubscribeGuests?.(); unsubscribeGuestScope?.(); };
  }

  get lastBlock(): HTMLElement | null {
    return this.blocks.at(-1)?.wrapper ?? null;
  }

  get awaitsIslands(): boolean {
    return this.broughtIslands;
  }

  private writeSyntaxVars(): void {
    for (const [key, value] of Object.entries(getMarkdownSyntaxVars(this.theme))) {
      this.element.style.setProperty(key, value);
    }
  }

  setTheme(theme: Theme): void {
    if (this.disposed || this.theme === theme) return;
    this.theme = theme;
    this.writeSyntaxVars();
    if (this.state) {
      this.state = { ...this.state, presentation: { ...this.state.presentation, theme } };
      this.commitIslands();
    }
  }

  setFileReferences(enabled: boolean): void {
    if (this.disposed || this.fileReferencesEnabled === enabled) return;
    this.fileReferencesEnabled = enabled;
    if (!this.state) return;
    this.state = this.presentation(this.state.streaming);
    this.refresh();
    this.commitIslands();
  }

  update(content: string, streaming: boolean): boolean {
    if (this.disposed) return false;
    const streamChanged = this.state?.streaming !== streaming;
    const previous = this.source;
    if (streaming && previous && content.length < previous.length) content = previous;
    if (previous === content && !streamChanged && !this.rebuildingUiBlock) return false;
    this.source = content;
    this.broughtIslands = false;
    this.mode ??= streaming || this.options.unsettledPart ? 'streaming' : 'static';
    const previousFileReferences = this.root.getAttribute('data-oc-file-references');
    if (streamChanged) this.state = this.presentation(streaming);
    const prepared = this.uiBlocks ? fenceReplyUiBlocks(content) : content;
    this.content = prepared;
    if (this.uiBlocks && needsProgramCheck(content)) {
      void loadProgramCheck().then(() => {
        if (this.source !== content || this.disposed || fenceReplyUiBlocks(content) === this.content) return;
        this.rebuildingUiBlock = true;
        if (this.update(content, this.state?.streaming ?? false)) this.options.onAsyncUpdate?.();
        this.rebuildingUiBlock = false;
      }, () => {});
    }
    const split = this.mode === 'streaming';
    let lastSource: string | undefined;
    let changed = previousFileReferences !== this.root.getAttribute('data-oc-file-references');
    try {
      const sources = split ? parseMarkdownBlocksWithMath(streaming ? prepareStreamingMarkdown(prepared, markdownStreamingRepair) : prepared) : [prepared];
      lastSource = sources.at(-1);
      if (this.failed) {
        this.failed = false;
        this.element.replaceChildren(this.root);
        changed = true;
      }
      for (let index = 0; index < sources.length; index += 1) {
        const source = sources[index];
        const previousBlock = this.blocks[index];
        if (previousBlock?.source === source) continue;
        if (split && previousBlock && index < sources.length - 1
          && previousBlock.source.trimEnd() === source.trimEnd()
          && !hasIncompleteCodeFence(previousBlock.source)) {
          previousBlock.source = source;
          continue;
        }
        const incomplete = split && streaming && index === sources.length - 1 && hasIncompleteCodeFence(source);
        if (split && previousBlock?.code && hasIncompleteCodeFence(previousBlock.source) && this.updateCode(previousBlock, source, incomplete)) {
          changed = true;
          continue;
        }
        if (split && previousBlock?.plainText && !isInvisibleText(source) && updatePlainParagraph(
          previousBlock.plainText, source,
          streaming && !this.options.guestLinks?.length && !this.options.literalText,
          (textSource) => parseMarkdownTree(textSource, this.processing).children,
        )) {
          previousBlock.source = source;
          changed = true;
          continue;
        }
        const block = this.build(source, split, incomplete, previousBlock?.wrapper ?? null);
        this.broughtIslands ||= block.entries.length > 0;
        if (previousBlock) this.removeBlock(previousBlock, block.wrapper);
        let cursor: Node | null = null;
        if (index + 1 < this.blocks.length && !previousBlock?.wrapper && block.wrapper) {
          let before = index - 1;
          while (before >= 0 && !this.blocks[before].wrapper) before--;
          const anchor = this.blocks[before]?.wrapper;
          cursor = anchor ? anchor.nextSibling : this.root.firstChild;
        }
        for (const node of block.nodes) {
          if (node.parentNode !== this.root) this.root.insertBefore(node, cursor);
        }
        this.blocks[index] = block;
        changed ||= Boolean(block.nodes.length || previousBlock?.nodes.length);
      }
      while (this.blocks.length > sources.length) {
        const removed = this.blocks.pop();
        if (!removed) break;
        this.removeBlock(removed);
        changed ||= removed.nodes.length > 0;
      }
    } catch {
      for (const block of this.blocks) this.removeBlock(block);
      this.blocks = [];
      this.failed = true;
      const fallback = el('div', 'whitespace-pre-wrap');
      fallback.textContent = prepared;
      this.element.replaceChildren(fallback);
      changed = true;
    }
    const hideCaret = split && streaming && lastSource && suppressMarkdownCaret(lastSource);
    const hidden = hideCaret && !this.failed ? this.root.lastElementChild : null;
    if (hidden !== this.caretHidden) {
      this.caretHidden?.removeAttribute('data-sd-caret-hidden');
      hidden?.setAttribute('data-sd-caret-hidden', '');
      this.caretHidden = hidden;
      changed = true;
    }
    if (streamChanged && previous !== null) this.refresh();
    return this.commitIslands() || changed;
  }

  dispose(): void {
    this.disposed = true;
    this.removeCopy();
    this.unsubscribe();
    this.element.removeEventListener('pointerdown', releaseFileReferenceTabStop);
    for (const block of this.blocks) this.removeBlock(block);
    this.blocks = [];
    this.island?.dispose();
    this.island = null;
    this.islandState = null;
    this.actions = null;
  }

  private presentation(streaming: boolean): IslandRenderState {
    const settled = !streaming;
    const fileNavigation = this.fileReferencesEnabled && settled;
    const fileReferences = fileNavigation && !isMobileSurfaceRuntime();
    const confirmFile = createMarkdownFileConfirmer(this.directory, this.runtimeKey, this.isVSCode, fileReferences);
    const code = createMarkdownCodePlugin({
      isVSCode: this.isVSCode,
      resolvePaths: fileReferences && this.directory
        ? (source) => confirmCodePaths(source, this.directory, this.isVSCode ? 40 : 80, confirmFile)
        : undefined,
    });
    const { sessionId, messageId, guestLinks, inlineWidgets } = this.options;
    const plugins: PluginConfig = { code, math: markdownMath, cjk: getMarkdownCjk(false), renderers: markdownLanguageRenderers };
    syncAttribute(this.root, 'data-oc-file-references', fileReferences ? 'enabled' : 'disabled');
    return {
      streaming,
      plugins,
      presentation: {
        directory: this.directory,
        fileNavigation,
        fileReferences,
        settled,
        loopbackPreview: !this.options.user,
        uiBlocks: this.uiBlocks,
        svgFences: Boolean(this.options.svgFences),
        disableLinkSafety: this.options.disableLinkSafety ?? this.options.user,
        guestLinks: guestLinks?.length ? guestLinks : null,
        inlineWidgets: inlineWidgets?.length ? inlineWidgets : null,
        chatTableExpansion: !this.options.user && this.variant === 'assistant',
        theme: this.theme,
        mermaidControls: defaultMermaidControls,
        settledReply: this.uiBlocks && settled && sessionId ? { sessionId, messageId } : null,
        onShowPopup: this.options.onShowPopup,
        confirmFile,
        code,
      },
    };
  }

  private syncWrap(): void {
    const { codeBlockLineWrap, tableCellWrap } = useUIStore.getState();
    for (const element of [this.element, this.root]) {
      syncAttribute(element, 'data-code-wrap', String(codeBlockLineWrap));
      syncAttribute(element, 'data-table-wrap', String(tableCellWrap));
    }
    for (const node of this.root.querySelectorAll('[data-oc-code-source]')) syncAttribute(node, 'data-code-wrap', String(codeBlockLineWrap));
    this.syncCodeActions();
  }

  private syncCodeActions(): void { for (const block of this.blocks) for (const sync of block.codeActions) sync(); }
  private syncGuests(): void {
    for (const block of this.blocks) for (const apply of block.refreshGuests) apply();
  }

  private syncLabels(): void {
    for (const quote of this.root.querySelectorAll('blockquote[data-oc-alert]')) {
      if (isInsideIsland(quote, this.root)) continue;
      const kind = markdownAlertKind(quote.getAttribute('data-oc-alert'));
      const label = quote.querySelector('[data-oc-alert-title] > span');
      if (kind && label) label.textContent = translate(alertTitleKey[kind]);
    }
    for (const card of this.root.querySelectorAll('[data-streamdown="code-block"][data-language="diff"]')) {
      if (isInsideIsland(card, this.root)) continue;
      const header = card.querySelector('[data-streamdown="code-block-header"]');
      const label = header?.firstElementChild;
      const title = translate('markdownRenderer.code.proposal');
      if (header) syncAttribute(header, 'data-language', title);
      if (label) label.textContent = title;
    }
    this.syncGuests();
    this.syncCodeActions();
  }

  private readonly publishActions = (actions: MarkdownActions | null) => { this.actions = actions; };

  private commitIslands(): boolean {
    if (!this.state) return false;
    const entries = this.blocks.flatMap((block) => block.entries);
    const navigation = this.blocks.some((block) => block.navigation || block.codeNavigation > 0);
    if (!entries.length && !navigation) {
      const changed = this.island !== null;
      this.island?.dispose();
      this.island = null;
      this.islandState = null;
      return changed;
    }
    const content = this.mediaMode === 'assistant' && this.state.presentation.settled ? this.content ?? '' : '';
    const previous = this.islandState;
    if (previous?.state === this.state && previous.content === content && previous.navigation === navigation
      && previous.entries.length === entries.length && previous.entries.every((entry, index) => entry === entries[index])) return false;
    this.islandState = { entries, state: this.state, content, navigation };
    const element = createElement(NativeMarkdownIslands, {
      entries, state: this.state, content, sessionId: this.options.sessionId,
      messageId: this.options.messageId, mediaMode: this.mediaMode, navigation, publish: this.publishActions,
    });
    if (this.island) this.island.update(element);
    else this.island = this.islands.mount(this.element, element);
    return true;
  }

  private refresh(): void {
    for (const block of this.blocks) for (const apply of block.refresh) apply();
  }

  private updateCode(block: Block, source: string, incomplete: boolean): boolean {
    const live = block.code;
    if (!live || isInvisibleText(source)) return false;
    const found = singleCodeBlock(parseMarkdownTree(source, this.processing).children);
    if (!found || (/language-([^\s]+)/.exec(classes(found.code))?.[1] ?? '') !== live.language) return false;
    block.source = source;
    live.source = text(found.code).replace(/\n$/, '');
    live.incomplete = incomplete;
    live.shown = shownCode(live.source, live.language);
    block.entries = block.entries.map((entry) => ({ ...entry }));
    live.sync();
    return true;
  }

  private build(source: string, split: boolean, incomplete: boolean, existing: HTMLElement | null): Block {
    const block: Block = { source, wrapper: null, nodes: [], entries: [], refresh: [], refreshGuests: [], codeActions: [], cleanup: [], active: true, navigation: false, codeNavigation: 0 };
    if (isInvisibleText(source)) return block;
    const tree = parseMarkdownTree(source, this.processing);
    const fragment = document.createDocumentFragment();
    renderHast(fragment, tree.children, (parent, node) => this.decorate(parent, node, block, incomplete), translate);
    if (block.code && !singleCodeBlock(tree.children)) block.code = undefined;
    if (split) {
      const wrapper = existing ?? el('div', undefined, { 'data-oc-markdown-block': '' });
      wrapper.replaceChildren(fragment);
      block.wrapper = wrapper;
      block.nodes = [wrapper];
      if (block.entries.length === 0 && !block.navigation && !block.code && singlePlainParagraphText(tree.children) !== null) {
        block.plainText = plainParagraphTextNode(wrapper) ?? undefined;
      }
    } else {
      block.nodes = Array.from(fragment.childNodes);
    }
    return block;
  }

  private removeBlock(block: Block, retained: HTMLElement | null = null): void {
    block.active = false;
    for (const cleanup of block.cleanup) cleanup();
    for (const node of block.nodes) if (node !== retained) node.parentNode?.removeChild(node);
  }

  private renderChildren(parent: Node, node: HastElement, block: Block, incomplete: boolean): void {
    renderHast(parent, node.children, (target, child) => this.decorate(target, child, block, incomplete), translate);
  }

  private decorate(parent: Node, node: HastElement, block: Block, incomplete: boolean): boolean {
    if (node.tagName === 'pre' && node.children.length === 1 && node.children[0].type === 'element' && node.children[0].tagName === 'code') {
      this.renderCode(parent, node, node.children[0], block, incomplete);
      return true;
    }
    if (node.tagName === 'a') {
      this.renderLink(parent, node, block, incomplete);
      return true;
    }
    if (node.tagName === 'code') {
      this.renderInlineCode(parent, node, block, incomplete);
      return true;
    }
    if (node.tagName === 'table' || node.tagName === 'p' && mediaInside(node)
      || ['img', 'picture', 'source', 'video'].includes(node.tagName)) {
      this.renderIsland(parent, node, block, incomplete, node.tagName === 'p' || node.tagName === 'table' ? 'div' : 'span');
      return true;
    }
    return false;
  }

  private renderIsland(parent: Node, node: HastElement, block: Block, incomplete: boolean, tag: 'div' | 'span'): void {
    const host = islandHost(tag);
    parent.appendChild(host);
    this.attachIsland(block, host, ({ plugins, streaming }) =>
      renderMarkdownTree({ type: 'root', children: [node] }, markdownComponents, incomplete && streaming, plugins, streaming));
  }

  private attachIsland(block: Block, host: HTMLElement, render: IslandEntry['render']): void {
    block.entries.push({ id: this.nextIslandId++, host, render });
  }

  private renderInlineCode(parent: Node, node: HastElement, block: Block, incomplete: boolean): void {
    const code = el('code');
    writeHastProperties(code, node.properties);
    const raw = text(node);
    setAttributes(code, { dir: 'ltr', 'data-streamdown': 'inline-code', 'data-short': raw.length && raw.length <= SHORT_INLINE_CODE_CHARS ? '' : undefined });
    this.renderChildren(code, node, block, incomplete);
    if (!this.options.user && resolveMarkdownFile(raw, this.directory)) {
      block.navigation = true;
      let path: string | null = null;
      const apply = () => {
        const presentation = this.state?.presentation;
        if (!presentation) return;
        path = null;
        fileMetadata(code, raw, null);
        setAttributes(code, { role: undefined, tabindex: undefined });
        if (!presentation.fileReferences || !resolveMarkdownFile(raw, this.directory)) return;
        void presentation.confirmFile(raw).then((confirmed) => {
          if (!block.active || presentation.confirmFile !== this.state?.presentation.confirmFile || !confirmed) return;
          path = confirmed;
          fileMetadata(code, raw, confirmed);
          setAttributes(code, { role: 'button', tabindex: '0' });
        });
      };
      const activate = (event: MouseEvent | KeyboardEvent) => {
        if (path) {
          activateMarkdownFile(event, (external) => { void this.actions?.openTapped(raw, () => block.active, 'path', external, path); });
        } else if (!('key' in event) && this.state?.presentation.fileNavigation && !this.state.presentation.fileReferences) {
          activateTappedInlineCode(event, () => { void this.actions?.openTapped(raw, () => block.active && code.isConnected); });
        }
      };
      code.addEventListener('click', activate);
      code.addEventListener('keydown', activate);
      block.refresh.push(apply);
      apply();
    }
    parent.appendChild(code);
  }

  private renderLink(parent: Node, node: HastElement, block: Block, incomplete: boolean): void {
    const href = hastString(node.properties.href) ?? '';
    const label = markdownLinkText(node);
    const presentation = this.state?.presentation;
    if (!presentation) return;
    const route = classifyMarkdownHref(href, presentation, this.actions?.revealPath ?? null);
    if (node.properties.dataOcGuestLink !== undefined) {
      this.renderGuestLink(parent, node, block, label);
      return;
    }
    const override = !route.attachment && !route.extensionInstall ? this.options.renderUserLink?.(href) : undefined;
    if (override) {
      parent.appendChild(override);
      return;
    }
    if (route.extensionInstall || mediaInside(node) || (
      presentation.loopbackPreview && this.directory && isLoopbackHttpUrl(href)
    ) || markdownInlineWidgetLink(presentation.inlineWidgets, href, route)) {
      this.renderIsland(parent, node, block, incomplete, 'span');
      return;
    }
    if (route.attachment) {
      const { filename, iconId, openable } = route.attachment;
      ensureFileTypeSymbol(iconId);
      const chip = el('span', openable ? INTERACTIVE_REFERENCE_CHIP_CLASS : INLINE_REFERENCE_CHIP_CLASS, {
        'data-attachment-citation': iconId, 'data-attachment-open': openable ? filename : undefined,
        role: openable ? 'button' : undefined, tabindex: openable ? '0' : undefined, title: filename,
      });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'size-[1.1em] shrink-0');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(svg.namespaceURI, 'use');
      use.setAttribute('href', `#${iconId}`);
      svg.append(use);
      const name = el('span', REFERENCE_CHIP_LABEL_CLASS);
      name.textContent = filename;
      chip.append(svg, name);
      parent.appendChild(chip);
      return;
    }
    const link = el('a');
    if (route.agent) {
      link.className = 'text-primary hover:underline';
      setAttributes(link, { 'data-openchamber-agent-mention': 'true', href: buildAgentMentionUrl(route.agent), target: '_blank', rel: 'noopener noreferrer' });
      this.renderChildren(link, node, block, incomplete);
      parent.appendChild(link);
      return;
    }
    writeHastProperties(link, node.properties);
    if (!href) {
      setAttributes(link, { href: undefined, target: undefined, rel: undefined });
      this.renderChildren(link, node, block, incomplete);
      parent.appendChild(link);
      return;
    }
    block.navigation = true;
    setAttributes(link, { target: '_blank', rel: 'noopener noreferrer' });
    if (label === href || wholeBareLinkUrl(label) === href) link.dir = 'ltr';
    if (route.skill) {
      link.className = INTERACTIVE_REFERENCE_CHIP_CLASS;
      setAttributes(link, { 'data-skill-name': route.skill, title: `$${route.skill}` });
      const name = el('span', REFERENCE_CHIP_LABEL_CLASS);
      name.textContent = route.skill;
      link.append(iconElement('book-open', 'size-[1.1em] shrink-0'), name);
    } else {
      this.renderChildren(link, node, block, incomplete);
    }
    const favicon = route.external && node.properties.dataOcReference === undefined && node.properties.dataOcBareLink === undefined
      ? linkIcon(href) : null;
    const frame = favicon ? el('span', LINK_ICON_CLASS, {
      'data-message-image-export-exclude': 'true',
    }) : null;
    if (frame && favicon) {
      const cleanup = mountLinkIcon(frame, favicon);
      if (cleanup) block.cleanup.push(cleanup);
      parent.appendChild(frame);
    }
    parent.appendChild(link);
    let path: string | null = null;
    const apply = () => {
      const current = this.state?.presentation;
      if (!current) return;
      path = null;
      fileMetadata(link, '', null);
      if (frame && !frame.parentNode) link.before(frame);
      const { probeHref } = classifyMarkdownHref(href, current, this.actions?.revealPath ?? null);
      const probe = probeHref ? href : label;
      const kind = probeHref ? 'href' : 'path';
      if (!current.fileReferences || !resolveMarkdownFile(probe, this.directory, 'probe', kind)) return;
      void current.confirmFile(probe, kind).then((confirmed) => {
        if (!block.active || current.confirmFile !== this.state?.presentation.confirmFile || !confirmed) return;
        path = confirmed;
        fileMetadata(link, probe, confirmed);
        frame?.remove();
      });
    };
    link.addEventListener('click', (event) => {
      if (this.actions && this.state) activateMarkdownHref(event, href, label, path, this.state.presentation, this.actions);
    });
    link.addEventListener('auxclick', (event) => activateMarkdownAuxHref(event, href, route.app, route.desktopMailto));
    if (route.app) link.addEventListener('dragstart', (event) => event.preventDefault());
    block.refresh.push(apply);
    apply();
  }

  private renderGuestLink(parent: Node, node: HastElement, block: Block, label: string): void {
    const rules = this.options.guestLinks;
    const claim = rules ? claimGuestIdentifier(rules, label) : null;
    const fallback = document.createTextNode(label);
    if (!claim) {
      parent.appendChild(fallback);
      return;
    }
    block.navigation = true;
    const link = el('a', cn(classes(node), 'cursor-pointer'), { role: 'button', tabindex: '0', 'data-oc-guest-link': claim.guestId });
    link.textContent = label;
    let action: ReturnType<typeof markdownGuestIdentifier> = null;
    let current: Text | HTMLAnchorElement = fallback;
    const apply = () => {
      action = markdownGuestIdentifier(claim, guestInWindow(claim.guestId), useGuestScopeStore.getState().paths, translate);
      if (action) setAttributes(link, { title: action.label, 'aria-label': action.label });
      const next = action ? link : fallback;
      if (next === current) return;
      current.replaceWith(next);
      current = next;
    };
    const activate = (event: MouseEvent | KeyboardEvent) => {
      if (action && this.actions) activateMarkdownGuestIdentifier(event, action, this.actions.openChatLink, this.actions.t, this.actions.guestAttachTarget);
    };
    link.addEventListener('click', activate);
    link.addEventListener('keydown', activate);
    parent.appendChild(fallback);
    block.refreshGuests.push(apply);
    apply();
  }

  private renderCode(parent: Node, pre: HastElement, node: HastElement, block: Block, incomplete: boolean): void {
    const source = text(node).replace(/\n$/, '');
    const language = /language-([^\s]+)/.exec(classes(node))?.[1] ?? '';
    if (language === 'mermaid' || language === 'openui-lang' && this.uiBlocks
      || language === 'svg' && this.options.svgFences && canRenderMarkdownSvg(text(node))) {
      this.renderIsland(parent, pre, block, incomplete, 'div');
      return;
    }
    const proposal = language.toLowerCase() === 'diff';
    const outer = el('div', undefined, { 'data-code-wrap': String(useUIStore.getState().codeBlockLineWrap), 'data-oc-code-source': source });
    const live: LiveCode = { language, source, incomplete, shown: shownCode(source, language), sync: () => {} };
    const card = el('div', 'relative my-4 flex w-full flex-col gap-2 rounded-xl border border-border bg-sidebar p-2', {
      'data-incomplete': incomplete ? 'true' : undefined, 'data-language': language, 'data-streamdown': 'code-block', dir: 'ltr',
    });
    card.style.setProperty('content-visibility', 'auto');
    card.style.setProperty('contain-intrinsic-size', 'auto 200px');
    const title = proposal ? translate('markdownRenderer.code.proposal') : language.toLowerCase() || 'text';
    const header = el('div', 'flex h-8 items-center text-muted-foreground text-xs', {
      'data-language': title, 'data-streamdown': 'code-block-header',
    });
    const label = el('span', 'ml-1 font-mono lowercase');
    label.textContent = title;
    header.append(label);
    const controls = el('div', 'pointer-events-none absolute top-0 end-0 flex items-center');
    const actions = createCodeActions(proposal, () => live.source, translate);
    controls.append(actions.element);
    block.codeActions.push(actions.sync);
    block.cleanup.push(actions.dispose);
    card.append(header, controls);
    if (proposal) {
      const diff = islandHost('div');
      card.append(diff);
      this.attachIsland(block, diff, ({ streaming }) => createElement(MarkdownDiff, { source, incomplete: incomplete && streaming }));
      block.refresh.push(() => syncAttribute(card, 'data-incomplete', incomplete && this.state?.streaming ? 'true' : undefined));
    } else {
      this.renderCodeBody(card, outer, live, block);
      block.code = live;
    }
    if (isRunnableLanguage(language)) {
      const syncHosts = syncCommandHosts(actions.element, card, (host, output) => {
        this.attachIsland(block, host, ({ presentation }) => presentation.settledReply && createElement(RunnableCodeIsland, {
          reply: presentation.settledReply, directory: presentation.directory, source: live.source, language, output,
        }));
        return () => { block.entries = block.entries.filter((entry) => entry.host !== host); };
      });
      const sync = () => syncHosts(Boolean(this.state?.presentation.settledReply && live.source.trim()));
      block.refresh.push(sync);
      const syncBody = live.sync;
      live.sync = () => { syncBody(); sync(); };
      sync();
    }
    outer.append(card);
    parent.appendChild(outer);
  }

  private renderCodeBody(card: HTMLElement, outer: HTMLElement, live: LiveCode, block: Block): void {
    const { language } = live;
    const body = el('div', undefined, { 'data-streamdown': 'code-block-body', 'data-language': language });
    const pre = el('pre');
    const code = el('code', '[counter-increment:line_0] [counter-reset:line]');
    pre.append(code);
    body.append(pre);
    card.append(body);
    let displayed: HighlightResult['tokens'] | null = null;
    let revision = 0;
    let navigable = false;
    const paint = (result: HighlightResult) => {
      if (result.tokens === displayed) return false;
      syncCodeLines(code, displayed, result.tokens);
      displayed = result.tokens;
      const next = Boolean(this.state?.presentation.fileReferences && code.querySelector('[data-openchamber-file-link="true"]'));
      if (next === navigable) return false;
      navigable = next;
      block.codeNavigation += next ? 1 : -1;
      return true;
    };
    const apply = () => {
      if (!this.state) return;
      const { streaming, presentation } = this.state;
      const current = ++revision;
      const { shown } = live;
      const isIncomplete = live.incomplete && streaming;
      syncAttribute(card, 'data-incomplete', isIncomplete ? 'true' : undefined);
      const plugin = presentation.code;
      const input = { ...shown, isIncomplete, themes: plugin.getThemes() };
      const ready = plugin.cached(input);
      if (ready) paint(ready);
      else {
        paint({ tokens: plainCodeLines(shown.code, displayed) });
      }
      const highlighted = plugin.highlight(input, (result) => {
        if (block.active && current === revision && paint(result) && this.commitIslands()) this.islands.requestCommit?.();
      });
      if (highlighted) paint(highlighted);
    };
    const activate = (event: MouseEvent | KeyboardEvent) => {
      if (!this.state?.presentation.fileNavigation || !(event.target instanceof Element)) return;
      const target = event.target.closest('[data-openchamber-file-link="true"]');
      const raw = target?.getAttribute('data-openchamber-file-ref');
      if (raw) activateMarkdownFile(event, (external) => {
        void this.actions?.openTapped(raw, () => block.active, 'path', external, target?.getAttribute('data-openchamber-file-path'));
      });
    };
    if (!this.options.user) {
      outer.addEventListener('click', activate);
      outer.addEventListener('keydown', activate);
      block.cleanup.push(() => outer.removeEventListener('click', activate), () => outer.removeEventListener('keydown', activate));
    }
    block.refresh.push(apply);
    live.sync = () => {
      syncAttribute(outer, 'data-oc-code-source', live.source);
      apply();
    };
    apply();
  }
}
