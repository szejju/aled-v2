// Dywizja 0: zaplecze sezonu. Mecze żyją w division0/schedule, nie w schedule.

export const DIVISION_ZERO_LABEL = "DYWIZJA 0";
export const DIVISION_ZERO_SCHEDULE = "division0/schedule";
export const DIVISION_ZERO_PAIRS = "division0/openPairs";

/** „DYWIZJA 0” i „D0”. Dywizja 10 zostaje dywizją ligową. */
export function isDivisionZero(div: unknown): boolean {
  if (typeof div !== "string") return false;
  const text = div.trim().toUpperCase().replace(/_/g, " ").replace(/\s+/g, " ");
  if (text === "D0" || text === "DYWIZJA 0") return true;
  return text.startsWith("DYWIZJA 0 ");
}

/** Klucz pary bez znaków, których RTDB nie przyjmuje w ścieżce. */
export function divisionZeroPairKey(left: string, right: string): string {
  return [left, right].sort().join("__");
}

interface PairWriter {
  ref(path: string): { set(value: null): Promise<unknown> };
}

/** Zdejmuje blokadę „jedno otwarte spotkanie z tym rywalem” po zamknięciu meczu. */
export async function clearDivisionZeroPair(
  database: PairWriter,
  match: { p1Id?: unknown; p2Id?: unknown } | null | undefined,
): Promise<void> {
  const left = typeof match?.p1Id === "string" ? match.p1Id : "";
  const right = typeof match?.p2Id === "string" ? match.p2Id : "";
  if (!left || !right) return;
  await database.ref(`${DIVISION_ZERO_PAIRS}/${divisionZeroPairKey(left, right)}`).set(null);
}
