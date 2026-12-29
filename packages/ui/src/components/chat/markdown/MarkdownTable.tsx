import React from 'react';
import { defaultComponents, tableDataToCSV, tableDataToTSV, type ExtraProps } from 'streamdown';
import type { Element } from 'hast';
import { Button } from '@/components/ui/button';
import { PRESSED_CLASS } from '@/components/ui/action-toolbar';
import { Icon } from '@/components/icon/Icon';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { useMarkdownCopyFeedback } from '@/hooks/useMarkdownCopyFeedback';
import { useMarkdownTableMeasurement } from '@/hooks/useMarkdownTableMeasurement';
import { useUIStore } from '@/stores/useUIStore';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { isRightToLeft, useI18n } from '@/lib/i18n';
import { useMarkdownPresentation } from './MarkdownPresentationContext';
import { cn } from '@/lib/utils';
import { ColumnResizeHandle } from '@/components/ui/ColumnResizeHandle';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { loadColumnWidths, saveColumnWidths, type ColumnWidths } from '@/lib/columnWidthMemory';
import { ChatTranscriptContext } from '../column/ChatTranscriptContext';
import { useChatTableOverflow } from '@/hooks/useChatTableOverflow';
import { TableRemeasure, useTableCellContent } from './TableCellContent';

type TableFormat = 'csv' | 'tsv' | 'md';
const copyFormats = ['csv', 'tsv', 'md'] as const;
const downloadFormats = ['csv', 'md'] as const;
const formatLabel = (format: TableFormat) => format === 'md' ? 'Markdown' : format.toUpperCase();
const escapeCell = (text: string) => text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const TableColumns = React.createContext<ReadonlyMap<Element, boolean>>(new Map());

type TableResize = {
  columnOf: ReadonlyMap<Element, number>;
  onResize: (column: number, width: number) => void;
  onResizeEnd: (column: number, width: number) => void;
  onReset: (column: number) => void;
};
const TableResizing = React.createContext<TableResize | null>(null);

type ChatTableGeometry = { available: number; offset: number; viewport: HTMLElement };

function chatTableGeometry(tableWrapper: HTMLElement, view: Window): ChatTableGeometry | null {
  const markdownRoot = tableWrapper.closest('.markdown-content');
  const nested = tableWrapper.parentElement?.closest('blockquote, li, details');
  if (!markdownRoot || (nested && markdownRoot.contains(nested))) return null;
  const viewport = tableWrapper.closest<HTMLElement>('[data-scrollbar="chat"]');
  if (!viewport) return null;
  const message = tableWrapper.closest<HTMLElement>('[data-message-id]');
  const column = message?.querySelector<HTMLElement>('.chat-message-column');
  if (!column) return null;

  const style = view.getComputedStyle(column);
  const paddingStart = parseFloat(style.paddingInlineStart) || 0;
  const paddingEnd = parseFloat(style.paddingInlineEnd) || 0;
  const available = Math.max(0, viewport.clientWidth - paddingStart - paddingEnd - 2);
  const viewportLeft = viewport.getBoundingClientRect().left + viewport.clientLeft;
  const targetLeft = viewportLeft + (isRightToLeft(column) ? paddingEnd : paddingStart);
  const wrapperRect = tableWrapper.getBoundingClientRect();
  const frameLeft = isRightToLeft(tableWrapper) ? wrapperRect.right - available : wrapperRect.left;
  return { available, offset: targetLeft - frameLeft, viewport };
}

const headingText = (node: Element['children'][number]): string => {
  if (node.type === 'text') return node.value;
  return node.type === 'element' ? node.children.map(headingText).join('') : '';
};

const tableHeadings = (table: Element | undefined): string => {
  const head = table?.children.find((child): child is Element => child.type === 'element' && child.tagName === 'thead');
  return head ? headingText(head) : '';
};

export function MarkdownTableCell({ node, style, ...props }: React.ComponentProps<'td'> & ExtraProps) {
  const columns = React.useContext(TableColumns);
  const capped = node ? columns.get(node) : undefined;
  const resizing = React.useContext(TableResizing);
  const { t } = useI18n();
  const Cell = node?.tagName === 'th' ? defaultComponents.th : defaultComponents.td;
  const cellStyle: React.CSSProperties & { '--oc-table-code-wrap': string } = {
    ...style, '--oc-table-code-wrap': capped ? 'normal' : 'nowrap',
  };
  const column = node?.tagName === 'th' ? resizing?.columnOf.get(node) : undefined;
  const content = useTableCellContent(node, props.children);
  if (!resizing || column === undefined) return <Cell {...props} node={node} style={cellStyle}>{content}</Cell>;
  return (
    <Cell {...props} node={node} style={{ ...cellStyle, position: 'relative' }}>
      {props.children}
      <ColumnResizeHandle
        label={t('filesView.artifact.table.resizeColumn', { column: String(column + 1) })}
        onResize={(width) => resizing.onResize(column, width)}
        onResizeEnd={(width) => resizing.onResizeEnd(column, width)}
        onReset={() => resizing.onReset(column)}
      />
    </Cell>
  );
}

type TableMeasurement = {
  node: Element | undefined;
  natural: number[];
  preferred: number[];
  available: number;
  font: string;
  wrap: boolean;
  dir: string | undefined;
  surface: string;
  typography: string;
  recalled?: boolean;
  chat: ChatTableGeometry | null;
};

type RememberedMeasurement = Omit<TableMeasurement, 'node' | 'chat'> & {
  drawn: ReadonlyMap<string, string>;
  chat: { available: number; offset: number; viewport: WeakRef<HTMLElement> } | null;
};

const rememberedMeasurements = new WeakMap<Element, RememberedMeasurement>();

const rememberMeasurement = (measured: TableMeasurement, drawn: ReadonlyMap<string, string>): TableMeasurement => {
  if (!measured.node || globalThis.document?.fonts?.status === 'loading') return measured;
  const { node, chat, ...rest } = measured;
  rememberedMeasurements.set(node, {
    ...rest,
    drawn: new Map(drawn),
    chat: chat ? { available: chat.available, offset: chat.offset, viewport: new WeakRef(chat.viewport) } : null,
  });
  return measured;
};

const recallMeasurement = (node: Element | undefined, wrap: boolean, dir: string | undefined, surface: string): TableMeasurement | null => {
  const remembered = node ? rememberedMeasurements.get(node) : undefined;
  if (!remembered || remembered.wrap !== wrap || remembered.dir !== dir || remembered.surface !== surface) return null;
  const viewport = remembered.chat?.viewport.deref();
  const { chat, drawn: _drawn, ...rest } = remembered;
  return { ...rest, node, recalled: true, chat: chat && viewport ? { available: chat.available, offset: chat.offset, viewport } : null };
};

const MIN_COLUMN = 120;
const WIDE_COLUMN = 280;

function fitColumns(natural: number[], available: number, wrap: boolean, preferred?: number[]): number[] {
  const widths = natural.map((width) => Math.min(Math.max(MIN_COLUMN, available || 320), width));
  if (wrap && available > 0) {
    let open = widths.map((_, index) => index);
    let remaining = available;
    while (open.length) {
      const share = remaining / open.length;
      const fitting = open.filter((index) => widths[index] <= share);
      if (!fitting.length) {
        const width = share < MIN_COLUMN ? WIDE_COLUMN : Math.floor(share);
        for (const index of open) widths[index] = Math.max(Math.min(MIN_COLUMN, natural[index]), Math.min(natural[index], width));
        break;
      }
      for (const index of fitting) remaining -= widths[index];
      open = open.filter((index) => widths[index] > share);
    }
  }
  if (available <= 0 || !preferred) return widths;
  let spare = available - widths.reduce((sum, width) => sum + width, 0);
  if (spare <= 0) return widths;
  let open = widths
    .map((width, index) => (preferred[index] > width ? index : -1))
    .filter((index) => index >= 0);
  while (open.length && spare > 0) {
    const share = spare / open.length;
    const fitting = open.filter((index) => preferred[index] - widths[index] <= share);
    if (!fitting.length) {
      const grant = Math.floor(share);
      if (grant > 0) {
        for (const index of open) widths[index] += grant;
      }
      break;
    }
    for (const index of fitting) {
      spare -= preferred[index] - widths[index];
      widths[index] = preferred[index];
    }
    open = open.filter((index) => preferred[index] > widths[index]);
  }
  return widths;
}

function headingWidths(cells: HTMLTableCellElement[], host: HTMLElement, font: string, fontSize: string) {
  const holder = host.ownerDocument.createElement('div');
  holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;contain:layout style';
  if (font) holder.style.font = font;
  else if (fontSize) holder.style.fontSize = fontSize;
  const pairs = cells.map((cell) => {
    const make = (width: 'max-content' | 'min-content') => {
      const copy = cell.ownerDocument.createElement(cell.localName);
      for (const { name, value } of Array.from(cell.attributes)) copy.setAttribute(name, value);
      copy.append(...Array.from(cell.childNodes, (node) => node.cloneNode(true)));
      copy.style.cssText = `display:block;width:${width}`;
      holder.append(copy);
      return copy;
    };
    return { full: make('max-content'), min: make('min-content') };
  });
  host.append(holder);
  const compact: number[] = [];
  const full: number[] = [];
  for (const { full: fullCell, min: minCell } of pairs) {
    const fullWidth = fullCell.getBoundingClientRect().width;
    compact.push(Math.ceil(Math.max(Math.min(fullWidth, MIN_COLUMN), minCell.getBoundingClientRect().width)) + 1);
    full.push(Math.ceil(fullWidth) + 1);
  }
  holder.remove();
  return { compact, full };
}

function cellText(node: Node, markdown: boolean): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? '';
    return markdown ? escapeCell(text) : text;
  }
  if (node instanceof HTMLAnchorElement) {
    const href = node.getAttribute('href');
    if (href) {
      const url = href.replace(/ /g, '%20');
      if (!markdown) return url;
      const label = escapeCell(node.textContent ?? '').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
      const destination = url.replace(/\|/g, '%7C');
      const wrapped = /[()]/.test(destination)
        ? `<${destination.replace(/</g, '%3C').replace(/>/g, '%3E')}>`
        : destination;
      return `[${label}](${wrapped})`;
    }
  }
  return Array.from(node.childNodes).map((child) => cellText(child, markdown)).join('');
}

function serializeMarkdownTable(table: HTMLTableElement, format: TableFormat): string {
  const rows = Array.from(table.rows).map((row) => Array.from(row.cells).map((cell) => cellText(cell, format === 'md').trim()));
  const data = { headers: rows[0] ?? [], rows: rows.slice(1) };
  if (format === 'csv') return tableDataToCSV(data);
  if (format === 'tsv') return tableDataToTSV(data);
  return [data.headers, data.headers.map(() => '---'), ...data.rows]
    .map((row) => `| ${row.join(' | ')} |`).join('\n');
}

const expandedTableCounts = new WeakMap<HTMLElement, number>();

const setExpandedMessageText = (host: HTMLElement, delta: 1 | -1): void => {
  const next = Math.max(0, (expandedTableCounts.get(host) ?? 0) + delta);
  if (next > 0) {
    expandedTableCounts.set(host, next);
    host.setAttribute('data-table-expanded', 'true');
  } else {
    expandedTableCounts.delete(host);
    host.removeAttribute('data-table-expanded');
  }
};

export function MarkdownTable({ node, className, children, ...props }: React.ComponentProps<'table'> & ExtraProps) {
  const { purpose, settled, tableWidthScope, chatTableExpansion } = useMarkdownPresentation();
  const inMainChat = React.useContext(ChatTranscriptContext);
  const wrap = useUIStore((state) => state.tableCellWrap);
  const ref = React.useRef<HTMLTableElement>(null);
  const wrapper = React.useRef<HTMLDivElement>(null);
  const scrollArea = React.useRef<HTMLElement>(null);
  const surface = `${purpose ?? ''}|${inMainChat}|${chatTableExpansion}|${tableWidthScope ?? ''}`;
  const [measurement, setMeasurement] = React.useState<TableMeasurement | null>(
    () => (settled ? recallMeasurement(node, wrap, props.dir, surface) : null),
  );
  const measured = measurement?.node === node ? measurement : null;
  const remeasure = React.useMemo(() => ({
    drawn: new Map(node && rememberedMeasurements.get(node)?.drawn), remeasure: () => setMeasurement(null),
  }), [node]);
  const [expandedTable, setExpandedTable] = React.useState<{ node: typeof node; expanded: boolean } | null>(null);
  const expanded = expandedTable !== null && expandedTable.node === node && expandedTable.expanded;
  const measure = React.useCallback((table: HTMLTableElement, container: HTMLElement, view: Window) => {
    const style = view.getComputedStyle(container);
    const available = Math.max(0, container.clientWidth - (parseFloat(style.paddingInlineStart) || 0) - (parseFloat(style.paddingInlineEnd) || 0) - 2);
    const tableStyle = view.getComputedStyle(table);
    const font = tableStyle.font;
    const typography = `${tableStyle.getPropertyValue('--font-mono')}|${tableStyle.getPropertyValue('--text-code')}`;
    const chat = chatTableExpansion && inMainChat && wrapper.current
      ? chatTableGeometry(wrapper.current, view)
      : null;
    if (measured && (measured.font !== font || (measured.recalled && measured.typography !== typography))) {
      setMeasurement(null);
      return;
    }
    if (measured) {
      const sameChat = measured.chat === chat
        || (measured.chat !== null && chat !== null
          && measured.chat.available === chat.available
          && Math.abs(measured.chat.offset - chat.offset) < 0.5
          && measured.chat.viewport === chat.viewport);
      if (measured.available !== available || !sameChat) setMeasurement(rememberMeasurement({ ...measured, available, chat }, remeasure.drawn));
      return;
    }
    if (available <= 0) return;
    const natural: number[] = [];
    const rows = Array.from(table.rows);
    const bodyRows = rows.filter((row) => row.parentElement?.tagName === 'TBODY');
    for (const row of bodyRows.length ? bodyRows : rows) {
      Array.from(row.cells).forEach((cell, index) => {
        natural[index] = Math.max(natural[index] ?? 0, Math.ceil(cell.getBoundingClientRect().width));
      });
    }
    const headRow = rows.find((row) => row.parentElement?.tagName === 'THEAD');
    const headings = headRow ? Array.from(headRow.cells) : [];
    let preferred = natural;
    if (bodyRows.length && headings.length && table.parentElement) {
      const measuredHeadings = headingWidths(headings, table.parentElement, font, tableStyle.fontSize);
      measuredHeadings.compact.forEach((width, index) => {
        natural[index] = Math.max(natural[index] ?? 0, width);
      });
      preferred = natural.map((width, index) => Math.max(width, measuredHeadings.full[index] ?? 0));
    }
    setMeasurement(rememberMeasurement({ node, natural, preferred, available, font, wrap, dir: props.dir, surface, typography, chat }, remeasure.drawn));
  }, [node, measured, chatTableExpansion, inMainChat, props.dir, wrap, surface, remeasure]);
  useMarkdownTableMeasurement(ref, wrapper, settled, chatTableExpansion && inMainChat, measured !== null, measure);
  const tableId = tableWidthScope && !purpose ? `${tableWidthScope}#${tableHeadings(node)}` : null;
  const [userWidths, setUserWidths] = React.useState<ColumnWidths>(() => (tableId ? loadColumnWidths(tableId) : {}));
  const [dragged, setDragged] = React.useState<{ column: number; width: number } | null>(null);
  const canExpand = Boolean(
    chatTableExpansion
    && inMainChat
    && settled
    && measured?.chat
    && measured.chat.available > measured.available + 48
    && measured.natural.reduce((sum, width) => sum + width, 0) > measured.available + 1,
  );
  const isExpanded = expanded && canExpand;
  const expandedGeometry = isExpanded ? measured?.chat ?? null : null;
  const fitted = React.useMemo(() => (
    measured ? fitColumns(measured.natural, expandedGeometry?.available ?? measured.available, wrap, measured.preferred) : null
  ), [measured, expandedGeometry, wrap]);
  const widths = React.useMemo(() => {
    const shown = dragged ? { ...userWidths, [dragged.column]: dragged.width } : userWidths;
    return fitted?.map((width, column) => shown[column] ?? width) ?? null;
  }, [fitted, userWidths, dragged]);
  const resizing = React.useMemo<TableResize | null>(() => {
    if (!tableId || !fitted) return null;
    const store = (next: ColumnWidths) => {
      setUserWidths(next);
      setDragged(null);
      saveColumnWidths(tableId, next);
    };
    const head = node?.children.find((child): child is Element => child.type === 'element' && child.tagName === 'thead');
    const row = head?.children.find((child): child is Element => child.type === 'element' && child.tagName === 'tr');
    const cells = row?.children.filter((child): child is Element => child.type === 'element') ?? [];
    return {
      columnOf: new Map(cells.map((cell, column) => [cell, column])),
      onResize: (column, width) => setDragged({ column, width }),
      onResizeEnd: (column, width) => store({ ...userWidths, [column]: width }),
      onReset: (column) => {
        const { [column]: _removed, ...rest } = userWidths;
        store(rest);
      },
    };
  }, [tableId, fitted, node, userWidths]);
  const collapsedLayout = React.useMemo(() => {
    if (!expandedGeometry || !measured) return null;
    const collapsed = fitColumns(measured.natural, measured.available, wrap, measured.preferred).map((width, column) => userWidths[column] ?? width);
    return {
      widths: collapsed.join(','),
      capped: collapsed.map((width, index) => (measured.natural[index] > width ? '1' : '0')).join(''),
    };
  }, [expandedGeometry, measured, wrap, userWidths]);
  const columns = widths?.map((width, index) => (
    <col key={index} style={{ width }} />
  ));
  const cappedColumns = widths && measured
    ? widths.map((width, index) => (measured.natural[index] > width ? '1' : '0')).join('')
    : '';
  const cellWrap = React.useMemo(() => {
    const result = new Map<Element, boolean>();
    for (const section of node?.children ?? []) {
      if (section.type !== 'element') continue;
      for (const row of section.children) {
        if (row.type !== 'element' || row.tagName !== 'tr') continue;
        const cells = row.children.filter((cell): cell is Element => cell.type === 'element');
        cells.forEach((cell, index) => result.set(cell, cappedColumns[index] === '1'));
      }
    }
    return result;
  }, [node, cappedColumns]);
  const { copied, copy: copyText } = useMarkdownCopyFeedback();
  const { t } = useI18n();

  useChatTableOverflow(wrapper, scrollArea, ref, chatTableExpansion && inMainChat && settled);

  const copy = async (format: TableFormat) => {
    if (!ref.current) return;
    await copyText(serializeMarkdownTable(ref.current, format));
  };

  const download = (format: 'csv' | 'md') => {
    const table = ref.current;
    if (!table) return;
    const url = URL.createObjectURL(new Blob([serializeMarkdownTable(table, format)], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'text/markdown;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `table.${format}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const wrapperStyle = canExpand && measured ? { width: `${measured.available}px` } : undefined;
  const expandedScrollStyle = expandedGeometry
    ? {
      width: `${expandedGeometry.available}px`,
      transform: `translateX(${expandedGeometry.offset}px)`,
    }
    : undefined;

  const wrapperRef = React.useCallback((node: HTMLDivElement | null) => {
    wrapper.current = node;
    if (!node || !isExpanded) return undefined;
    const messageText = node.closest<HTMLElement>('.message-content-text');
    if (!messageText) return undefined;
    setExpandedMessageText(messageText, 1);
    return () => {
      setExpandedMessageText(messageText, -1);
    };
  }, [isExpanded]);

  return (
    <div
      ref={wrapperRef}
      dir={props.dir ?? 'ltr'}
      data-streamdown="table-wrapper"
      data-table-wrap={wrap ? 'true' : 'false'}
      data-table-expanded={isExpanded ? 'true' : undefined}
      className="group flex flex-col"
      style={wrapperStyle}
    >
      {!purpose && (
        <div data-streamdown="table-controls" data-export-ignore className="flex items-center justify-end gap-1">
          {canExpand && (
            <HoverTooltip label={t(expanded ? 'markdownRenderer.table.actions.fitMessageWidthTitle' : 'markdownRenderer.table.actions.expandTitle')}>
              <Button
                variant="ghost"
                size="xs"
                data-table-width-toggle=""
                className={isExpanded ? PRESSED_CLASS : undefined}
                aria-label={t(isExpanded ? 'markdownRenderer.table.actions.fitMessageWidthTitle' : 'markdownRenderer.table.actions.expandTitle')}
                aria-pressed={isExpanded}
                onClick={() => setExpandedTable({ node, expanded: !isExpanded })}
              >
                <Icon name="expand-horizontal" className="size-3.5" />
              </Button>
            </HoverTooltip>
          )}
          <HoverTooltip label={t(wrap ? 'markdownRenderer.table.actions.disableWrapTitle' : 'markdownRenderer.table.actions.enableWrapTitle')}>
            <Button
              variant="ghost"
              size="xs"
              className={wrap ? PRESSED_CLASS : undefined}
              aria-label={t(wrap ? 'markdownRenderer.table.actions.disableWrapTitle' : 'markdownRenderer.table.actions.enableWrapTitle')}
              aria-pressed={wrap}
              onClick={() => useUIStore.getState().setTableCellWrap(!wrap)}
            >
              <Icon name="text-wrap" className="size-3.5" />
            </Button>
          </HoverTooltip>
          <DropdownMenu>
            <HoverTooltip label={t(copied ? 'markdownRenderer.code.actions.copiedTitle' : 'markdownRenderer.table.actions.copyTitle')}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="xs" aria-label={t(copied ? 'markdownRenderer.code.actions.copiedTitle' : 'markdownRenderer.table.actions.copyTitle')}>
                  <Icon name={copied ? 'check' : 'file-copy'} className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </HoverTooltip>
            <DropdownMenuContent align="end">
              {copyFormats.map((format) => (
                <DropdownMenuItem key={format} onSelect={() => { void copy(format); }}>
                  {formatLabel(format)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <HoverTooltip label={t('markdownRenderer.table.actions.downloadTitle')}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="xs" aria-label={t('markdownRenderer.table.actions.downloadTitle')}>
                  <Icon name="download" className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </HoverTooltip>
            <DropdownMenuContent align="end">
              {downloadFormats.map((format) => (
                <DropdownMenuItem key={format} onSelect={() => download(format)}>
                  {formatLabel(format)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <ScrollableOverlay
        ref={scrollArea}
        outerClassName="overlay-scrollbar-wrapper--no-gutter min-w-0"
        outerStyle={expandedScrollStyle}
        fillContainer={false}
      >
        <table {...props} ref={ref} data-streamdown="table"
          data-oc-table-layout={widths ? 'fixed' : settled ? 'natural' : 'pending'}
          data-collapsed-widths={collapsedLayout?.widths}
          data-collapsed-capped={collapsedLayout?.capped}
          style={widths ? { ...props.style, width: widths.reduce((sum, width) => sum + width, 0), tableLayout: 'fixed' } : props.style}
          className={cn('border-collapse', className)}>
          {columns && <colgroup>{columns}</colgroup>}
          <TableResizing.Provider value={resizing}>
            <TableColumns.Provider value={cellWrap}>
              <TableRemeasure.Provider value={remeasure}>{children}</TableRemeasure.Provider>
            </TableColumns.Provider>
          </TableResizing.Provider>
        </table>
      </ScrollableOverlay>
    </div>
  );
}
