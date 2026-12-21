// Owner: Leader (Ownership.md). Dense, sortable table (TanStack Table, ADR-046) with a horizontal
// scroll wrapper below 768 px (UX-UI.md §6.2.2). Rows can open a link with the keyboard.
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { cx } from "./ui";

export type { ColumnDef };

export function DataTable<T>({
  data,
  columns,
  rowHref,
  rowLabel,
  empty,
  initialSort,
  caption,
  compact,
  rowClassName,
}: {
  data: T[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<T, any>[];
  rowHref?: (row: T) => string | null;
  rowLabel?: (row: T) => string;
  empty?: ReactNode;
  initialSort?: SortingState;
  caption?: string;
  compact?: boolean;
  rowClassName?: (row: T) => string | undefined;
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSort ?? []);
  const navigate = useNavigate();
  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  if (data.length === 0 && empty) return <>{empty}</>;

  return (
    // `relative` keeps the table's screen-reader-only labels (absolutely positioned) inside this scroll box;
    // without it they are placed against the page and widen it on a phone (390 px).
    <div className="card-elevated relative overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="bg-canvas/70">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const sortable = h.column.getCanSort();
                const dir = h.column.getIsSorted();
                return (
                  <th
                    key={h.id}
                    scope="col"
                    aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
                    className="border-b border-line px-3 py-2.5 text-[11px] font-medium tracking-[0.06em] text-muted uppercase first:pl-5 last:pr-5"
                  >
                    {h.isPlaceholder ? null : sortable ? (
                      <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-ink" onClick={h.column.getToggleSortingHandler()}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : dir === "desc" ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUpDown className="size-3 opacity-50" aria-hidden />}
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => {
            const href = rowHref?.(row.original) ?? null;
            return (
              <tr
                key={row.id}
                className={cx("border-b border-line last:border-b-0", href && "cursor-pointer hover:bg-canvas", rowClassName?.(row.original))}
                onClick={(e) => {
                  if (!href) return;
                  if ((e.target as HTMLElement).closest("a,button,input,select,label")) return;
                  void navigate(href);
                }}
              >
                {row.getVisibleCells().map((cell, i) => (
                  <td key={cell.id} className={cx("px-3 align-middle first:pl-5 last:pr-5", compact ? "py-2" : "py-3")}>
                    {i === 0 && href ? (
                      <a
                        href={href}
                        aria-label={rowLabel?.(row.original)}
                        className="text-ink no-underline hover:underline"
                        onClick={(e) => {
                          e.preventDefault();
                          void navigate(href);
                        }}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </a>
                    ) : (
                      flexRender(cell.column.columnDef.cell, cell.getContext())
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
