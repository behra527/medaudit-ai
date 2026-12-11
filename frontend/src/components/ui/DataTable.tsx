import {
  isValidElement,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileText,
} from "lucide-react";
import {
  pageWindow,
  tableOrder,
  type SortDirection,
} from "../../lib/tableState";
function cellText(value: ReactNode): string {
  if (typeof value === "string" || typeof value === "number")
    return String(value);
  if (Array.isArray(value)) return value.map(cellText).join(" ");
  if (isValidElement<{ children?: ReactNode }>(value))
    return cellText(value.props.children);
  return "";
}
const statusTone = (header: string, cell: ReactNode): string => {
  if (
    typeof cell !== "string" ||
    !/^(state|status|result|availability)$/i.test(header)
  )
    return "";
  const text = cell.toLowerCase().trim();
  if (/^(failed|fail|unavailable|error)(?:$|[: ·])/.test(text))
    return "negative";
  if (
    /^(indexed|completed|passed|pass|healthy|active|available)(?:$|[: ·])/.test(
      text,
    )
  )
    return "positive";
  if (
    /^(queued|running|pending|unreviewed|requires clarification|requires_clarification|interrupted)(?:$|[: ·])/.test(
      text,
    )
  )
    return "pending";
  if (
    /^(superseded|rejected|withdrawn|cancelled|inactive|archived)(?:$|[: ·])/.test(
      text,
    )
  )
    return "neutral";
  return "";
};
export function DataTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: ReactNode[][];
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [sort, setSort] = useState<{
    column: number | null;
    direction: SortDirection;
  }>({ column: null, direction: "asc" });
  const actionable = (h: string) => /^(actions?|download|integrity)$/i.test(h);
  const texts = useMemo(
    () =>
      rows.map((r) =>
        r.map((c, i) => (actionable(headers[i] ?? "") ? "" : cellText(c))),
      ),
    [rows, headers],
  );
  const order = tableOrder(texts, query, sort.column, sort.direction);
  const w = pageWindow(order.length, page, size);
  return (
    <section className="surface-panel data-table" aria-label="Records table">
      <div className="table-tools">
        <label className="search-control">
          <Search size={17} />
          <input
            aria-label="Filter table rows"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Filter table…"
          />
        </label>
        <span className="table-count">
          {order.length} of {rows.length} records
        </span>
        {query && (
          <button
            className="text-action"
            onClick={() => {
              setQuery("");
              setPage(0);
            }}
          >
            Clear filter
          </button>
        )}
      </div>
      <div
        className="table-scroll"
        tabIndex={0}
        aria-label="Scrollable records"
      >
        <table className="sky-table">
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th
                  key={i}
                  scope="col"
                  aria-sort={
                    sort.column === i
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {actionable(h) ? (
                    h
                  ) : (
                    <button
                      className="sort-button"
                      onClick={() => {
                        setSort((s) => ({
                          column: i,
                          direction:
                            s.column === i && s.direction === "asc"
                              ? "desc"
                              : "asc",
                        }));
                        setPage(0);
                      }}
                    >
                      {h}
                      {sort.column === i ? (
                        sort.direction === "asc" ? (
                          <ArrowUp size={13} />
                        ) : (
                          <ArrowDown size={13} />
                        )
                      ) : (
                        <ArrowUpDown size={13} />
                      )}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.slice(w.start, w.end).map((i) => (
              <tr key={i}>
                {rows[i].map((cell, j) => {
                  const tone = statusTone(headers[j] ?? "", cell);
                  return (
                    <td key={j}>
                      {tone ? (
                        <span className={"table-status " + tone}>{cell}</span>
                      ) : (
                        cell
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {order.length === 0 && (
        <div className="empty-panel table-empty">
          <FileText size={27} />
          <h3>{query ? "No matching records" : "No records yet"}</h3>
          <p>
            {query
              ? "Try another filter."
              : "Records will appear here when available."}
          </p>
        </div>
      )}
      <div className="table-footer">
        <label htmlFor={id}>Rows per page</label>
        <select
          id={id}
          value={size}
          onChange={(e) => {
            setSize(Number(e.target.value));
            setPage(0);
          }}
        >
          {[10, 25, 50].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span aria-live="polite">
          {order.length ? w.start + 1 : 0}–{w.end} of {order.length}
        </span>
        <button
          className="df-button icon-only"
          aria-label="Previous page"
          disabled={w.page === 0}
          onClick={() => setPage(w.page - 1)}
        >
          <ChevronLeft size={17} />
        </button>
        <button
          className="df-button icon-only"
          aria-label="Next page"
          disabled={w.page === w.last}
          onClick={() => setPage(w.page + 1)}
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </section>
  );
}
