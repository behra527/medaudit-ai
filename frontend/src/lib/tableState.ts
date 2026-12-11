/** Pure table operations shared by the visible data-table component and its tests. */
export type SortDirection = "asc" | "desc";
export function tableOrder(
  rows: readonly (readonly string[])[],
  query: string,
  column: number | null,
  direction: SortDirection,
) {
  const term = query.trim().toLocaleLowerCase();
  const indices = rows
    .map((_, i) => i)
    .filter(
      (i) =>
        !term ||
        rows[i].some((value) => value.toLocaleLowerCase().includes(term)),
    );
  if (column !== null)
    indices.sort((a, b) => {
      const av = rows[a][column] ?? "",
        bv = rows[b][column] ?? "";
      return (
        (direction === "asc" ? 1 : -1) *
          av.localeCompare(bv, undefined, {
            numeric: true,
            sensitivity: "base",
          }) || a - b
      );
    });
  return indices;
}
export function pageWindow(total: number, requested: number, size: number) {
  const last = Math.max(0, Math.ceil(total / size) - 1),
    page = Math.max(0, Math.min(requested, last));
  return {
    page,
    last,
    start: page * size,
    end: Math.min(total, (page + 1) * size),
  };
}
