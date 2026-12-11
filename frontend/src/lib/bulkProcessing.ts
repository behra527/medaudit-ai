export type BulkState = "pending" | "sending" | "accepted" | "failed";
export type BulkItem = { id: string; state: BulkState };
/** Each successful request is durable on the server; do not replay accepted or failed requests. */
export async function runBulk<T extends BulkItem>(
  rows: T[],
  send: (row: T) => Promise<void>,
  update: (id: string, state: BulkState, error?: string) => void,
  stopped: () => boolean,
) {
  for (const row of rows) {
    if (stopped()) break;
    if (row.state !== "pending") continue;
    update(row.id, "sending");
    try {
      await send(row);
      update(row.id, "accepted");
    } catch (e) {
      update(row.id, "failed", e instanceof Error ? e.message : String(e));
    }
  }
}
