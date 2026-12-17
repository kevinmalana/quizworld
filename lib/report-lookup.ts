/**
 * PINs are only unique among live games; finished results keep their PIN
 * forever, so one PIN can map to several games over time. A host's report is
 * their own newest result for the PIN. Another host's row is "forbidden" only
 * when the caller has no row of their own.
 */
export type ReportRow = { host_id?: string | null; finished_at?: string | null };

export type ReportPick<T> =
  | { kind: "found"; row: T }
  | { kind: "forbidden" }
  | { kind: "missing" };

export function pickHostReport<T extends ReportRow>(rows: readonly T[] | null | undefined, userId: string): ReportPick<T> {
  if (!rows || rows.length === 0) return { kind: "missing" };
  const own = rows
    .filter((row) => row.host_id === userId)
    .sort((a, b) => Date.parse(b.finished_at ?? "") - Date.parse(a.finished_at ?? "") || 0);
  if (own.length > 0) return { kind: "found", row: own[0] };
  return { kind: "forbidden" };
}
