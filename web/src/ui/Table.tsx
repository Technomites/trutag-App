'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, type MouseEvent, type ReactNode } from 'react';
import { ApiError, isApiError } from '@/lib/api';
import { fmtNumber } from '@/lib/format';
import { Button } from './Button';
import { EmptyState, ErrorState, NoResults, Skeleton } from './Feedback';
import { SearchInput } from './Field';
import { Icon } from './Icon';
import { InfoTip } from './Tooltip';
import s from './ui.module.css';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');
export type RowKey = string | number;
export type SortDir = 'asc' | 'desc';

/* ---------------------------------------------------------------- Toolbar */

export interface ToolbarProps {
  /** Search box. placeholder says what it searches ("Name or email"). */
  search?: { value: string; onChange: (v: string) => void; placeholder: string; label?: string };
  /** Filter controls (Select, DateInput, TextInput type=number...). Rendered in the Filters panel. */
  filters?: ReactNode;
  /** Number of active filters (badge on the Filters button). */
  activeCount?: number;
  onClearAll?: () => void;
  /** Count line: "3 of 10 rows". Use countLine() helper or any text. */
  count?: ReactNode;
  /** Right-side actions (Export CSV...). */
  actions?: ReactNode;
  /** Open the filters panel initially. */
  defaultOpen?: boolean;
}

/** List toolbar: search + Filters button (active count) → panel with Clear all; count line. */
export function Toolbar({ search, filters, activeCount = 0, onClearAll, count, actions, defaultOpen }: ToolbarProps) {
  const [open, setOpen] = useState(!!defaultOpen);
  // Also open once filters arrive later (e.g. read from the address bar after mount).
  useEffect(() => { if (defaultOpen) setOpen(true); }, [defaultOpen]);
  const panelId = useId().replace(/:/g, '');
  return (
    <div className={s.toolbar}>
      <div className={s.toolbarRow}>
        {search ? <SearchInput value={search.value} onValueChange={search.onChange} placeholder={search.placeholder} label={search.label || 'Search'} /> : null}
        {filters ? (
          <button type="button" className={cx(s.btn, s.secondary)} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
            <Icon name="filter" size={16} strokeWidth={2} />
            <span>Filters</span>
            {activeCount > 0 ? <span className={s.filterBadge}><span className="visually-hidden">, </span>{activeCount}<span className="visually-hidden"> active</span></span> : null}
          </button>
        ) : null}
        {actions ? <div className={s.toolbarEnd}>{actions}</div> : null}
      </div>
      {filters && open ? (
        <div id={panelId} className={s.filtersPanel} role="group" aria-label="Filters">
          {filters}
          {onClearAll ? (
            <div className={s.filtersFoot}>
              <Button variant="text" onClick={onClearAll} disabled={activeCount === 0}>Clear all</Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {count !== undefined && count !== null ? <p className={s.countLine} aria-live="polite">{count}</p> : null}
    </div>
  );
}

/** "3 of 10 rows" when filtered, "10 rows" otherwise. */
export function countLine(shown: number, all: number | null | undefined, filtered: boolean, noun: [string, string] = ['row', 'rows']): string {
  const word = (n: number) => (n === 1 ? noun[0] : noun[1]);
  if (filtered && all !== null && all !== undefined) return `${fmtNumber(shown)} of ${fmtNumber(all)} ${word(all)}`;
  return `${fmtNumber(shown)} ${word(shown)}`;
}

/* ---------------------------------------------------------------- BulkBar */

export function BulkBar({ count, children, onClear }: { count: number; children?: ReactNode; onClear?: () => void }) {
  if (count <= 0) return null;
  return (
    <div className={s.bulkBar} role="region" aria-label="Bulk actions">
      <span aria-live="polite">{fmtNumber(count)} selected</span>
      {children}
      {onClear ? <Button variant="text" className={s.bulkClear} onClick={onClear}>Clear</Button> : null}
    </div>
  );
}

/* ------------------------------------------------------------- Pagination */

export interface PaginationProps { page: number; pageSize: number; total: number; onPageChange: (p: number) => void; noun?: string }

/** Previous / Next with "Showing 1–25 of 123". Hidden when there is nothing to page. */
export function Pagination({ page, pageSize, total, onPageChange, noun = 'rows' }: PaginationProps) {
  if (total <= 0) return null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className={s.pagination} aria-label="Pagination">
      <p className={s.countLine}>Showing {fmtNumber(from)}–{fmtNumber(to)} of {fmtNumber(total)} {noun}</p>
      {pages > 1 ? (
        <div className={s.pageBtns}>
          <Button icon="chevron-left" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</Button>
          <Button iconEnd="chevron-right" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</Button>
        </div>
      ) : null}
    </nav>
  );
}

/* -------------------------------------------------------------- DataTable */

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** Cell content (default: row[key]). */
  render?: (row: T) => ReactNode;
  /** Header becomes a sort button; `key` is sent as `sort` (or use sortKey). */
  sortable?: boolean;
  sortKey?: string;
  align?: 'left' | 'right' | 'center';
  /** What the column means (tooltip on a small ⓘ in the header). */
  help?: string;
  width?: string;
  nowrap?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => RowKey;
  /** Accessible table name (visually hidden caption), e.g. "Users". */
  caption: string;
  /** Top of the card (usually <Toolbar/>). */
  toolbar?: ReactNode;
  /** Bottom of the card (usually <Pagination/>). */
  footer?: ReactNode;
  loading?: boolean;
  error?: ApiError | Error | string | null;
  onRetry?: () => void;
  /** What failed, e.g. "We couldn’t load users." */
  errorTitle?: string;
  /** First-run empty state (EmptyState element). Shown when there are no rows and not filtered. */
  empty?: ReactNode;
  /** True when a search/filter is active: empty rows then show "Nothing matches these filters." */
  filtered?: boolean;
  onClearFilters?: () => void;
  sort?: { key: string; dir: SortDir } | null;
  onSortChange?: (key: string, dir: SortDir) => void;
  /** Checkbox column + BulkBar. */
  selectable?: boolean;
  selected?: RowKey[];
  onSelectedChange?: (keys: RowKey[]) => void;
  /** Buttons for the BulkBar ("Suspend", "Export selected"). */
  bulkActions?: ReactNode;
  /** Label for a row's checkbox (default "Select row"). */
  rowLabel?: (row: T) => string;
  /** Last column (usually <RowMenu/>). */
  rowMenu?: (row: T) => ReactNode;
  /** Mouse click on a row navigates here. Also put a <Link> in the first cell for keyboard users. */
  rowHref?: (row: T) => string | null | undefined;
  onRowClick?: (row: T) => void;
  /** Max height of the scroll area (sticky header scrolls inside). Default "calc(100dvh - 220px)". */
  maxHeight?: string;
  skeletonRows?: number;
  className?: string;
}

/**
 * Table inside a card: sticky header, sortable headers (aria-sort), optional checkbox column + BulkBar,
 * row menu column, sideways scroll inside the card only, skeleton loading (aria-busy),
 * empty / no-results / error-with-retry states built in.
 */
export function DataTable<T>(props: DataTableProps<T>) {
  const {
    columns, rows, rowKey, caption, toolbar, footer, loading, error, onRetry, errorTitle, empty, filtered, onClearFilters,
    sort, onSortChange, selectable, selected = [], onSelectedChange, bulkActions, rowLabel, rowMenu, rowHref, onRowClick,
    maxHeight = 'calc(100dvh - 220px)', skeletonRows = 6, className,
  } = props;
  const router = useRouter();
  const colCount = columns.length + (selectable ? 1 : 0) + (rowMenu ? 1 : 0);
  const sel = new Set(selected);
  const pageKeys = rows.map(rowKey);
  const allOn = pageKeys.length > 0 && pageKeys.every((k) => sel.has(k));
  const someOn = pageKeys.some((k) => sel.has(k));
  const firstLoad = loading && rows.length === 0;
  const errMsg = error ? (typeof error === 'string' ? error : isApiError(error) ? error.message : 'Check your connection, then try again. Your filters are kept.') : null;

  const toggleAll = () => {
    if (!onSelectedChange) return;
    if (allOn) onSelectedChange(selected.filter((k) => !pageKeys.includes(k)));
    else onSelectedChange([...selected, ...pageKeys.filter((k) => !sel.has(k))]);
  };
  const toggle = (k: RowKey) => {
    if (!onSelectedChange) return;
    onSelectedChange(sel.has(k) ? selected.filter((x) => x !== k) : [...selected, k]);
  };
  const onRow = (e: MouseEvent<HTMLTableRowElement>, row: T) => {
    const t = e.target as HTMLElement;
    // Clicks inside a portal (a dialog opened from a cell) bubble through React to the row: ignore them.
    if (!e.currentTarget.contains(t)) return;
    // Controls, and the whole row-actions cell (buttons plus the space around them), never open the row.
    if (t.closest(`a,button,input,select,label,textarea,[role="menu"],.${s.colMenu}`)) return;
    if (window.getSelection()?.toString()) return;
    const href = rowHref?.(row);
    if (href) { if (e.metaKey || e.ctrlKey) window.open(href, '_blank'); else router.push(href); }
    else onRowClick?.(row);
  };

  let body: ReactNode;
  if (errMsg && !loading) {
    body = <tr><td colSpan={colCount} className={s.stateCell}><ErrorState title={errorTitle} onRetry={onRetry}>{errMsg}</ErrorState></td></tr>;
  } else if (firstLoad) {
    body = Array.from({ length: skeletonRows }, (_, i) => (
      <tr key={i} className={s.skelRow} aria-hidden="true">
        {/* Same cells as a loaded row (checkbox, data columns with their alignment, a short actions bar) so the placeholder lines up with the headers. */}
        {selectable ? <td className={s.colCheck} /> : null}
        {columns.map((c, j) => (
          <td key={c.key} className={cx(c.align === 'right' && s.alignRight, c.align === 'center' && s.alignCenter, c.className)}>
            <Skeleton width={`${50 + ((i * 7 + j * 13) % 40)}%`} />
          </td>
        ))}
        {rowMenu ? <td className={s.colMenu}><Skeleton width="72px" /></td> : null}
      </tr>
    ));
  } else if (rows.length === 0) {
    body = (
      <tr><td colSpan={colCount} className={s.stateCell}>
        {filtered ? <NoResults onClear={onClearFilters} /> : empty || <EmptyState title="Nothing here yet" icon="info" />}
      </td></tr>
    );
  } else {
    body = rows.map((row) => {
      const k = rowKey(row);
      const clickable = !!(rowHref || onRowClick);
      return (
        <tr key={k} aria-selected={selectable ? sel.has(k) : undefined} className={clickable ? s.rowClickable : undefined} onClick={clickable ? (e) => onRow(e, row) : undefined}>
          {selectable ? (
            <td className={s.colCheck}>
              <input type="checkbox" className={s.box} checked={sel.has(k)} onChange={() => toggle(k)} aria-label={rowLabel ? rowLabel(row) : 'Select row'} />
            </td>
          ) : null}
          {columns.map((c) => (
            <td key={c.key} className={cx(c.align === 'right' && s.alignRight, c.align === 'center' && s.alignCenter, c.nowrap && 'nowrap', c.className)}>
              {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '—')}
            </td>
          ))}
          {rowMenu ? <td className={s.colMenu}>{rowMenu(row)}</td> : null}
        </tr>
      );
    });
  }

  return (
    // data-error hides the toolbar's count line ("0 products") while the list shows its error message.
    <div className={cx(s.tableCard, className)} data-error={errMsg && !loading ? 'true' : undefined}>
      {toolbar}
      {selectable ? <BulkBar count={selected.length} onClear={onSelectedChange ? () => onSelectedChange([]) : undefined}>{bulkActions}</BulkBar> : null}
      <div className={s.tableScroll} style={{ maxHeight }} aria-busy={loading || undefined}>
        <table className={s.table}>
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>
              {selectable ? (
                <th scope="col" className={s.colCheck}>
                  <input
                    type="checkbox"
                    className={s.box}
                    checked={allOn}
                    ref={(el) => { if (el) el.indeterminate = !allOn && someOn; }}
                    onChange={toggleAll}
                    aria-label="Select all rows on this page"
                    disabled={rows.length === 0}
                  />
                </th>
              ) : null}
              {columns.map((c) => {
                const sk = c.sortKey || c.key;
                const active = sort?.key === sk;
                const ariaSort = c.sortable ? (active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined;
                return (
                  <th key={c.key} scope="col" aria-sort={ariaSort} style={c.width ? { width: c.width } : undefined} className={cx(c.align === 'right' && s.alignRight, c.align === 'center' && s.alignCenter)}>
                    {c.sortable && onSortChange ? (
                      <button type="button" className={s.sortBtn} onClick={() => onSortChange(sk, active && sort!.dir === 'asc' ? 'desc' : 'asc')}>
                        {c.header}
                        <Icon className={s.sortIcon} name={active ? (sort!.dir === 'asc' ? 'chevron-up' : 'chevron-down') : 'sort'} size={12} strokeWidth={2.2} />
                      </button>
                    ) : c.header}
                    {c.help ? <InfoTip tip={c.help} label={typeof c.header === 'string' ? c.header : undefined} /> : null}
                  </th>
                );
              })}
              {rowMenu ? <th scope="col" className={s.colMenu}><span className="visually-hidden">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      {!errMsg && rows.length > 0 ? footer : null}
    </div>
  );
}
