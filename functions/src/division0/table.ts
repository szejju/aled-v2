// Tabela Dywizji 0. Ten sam bilans punktów i legów co liga, bez kar i bez DPI.

import { StatsEngine, type Player, type PlayerStats } from "../stats_engine/calculator.js";
import { DIVISION_ZERO_LABEL, isDivisionZero } from "../league/divisionZero.js";
import { collectOfficialLeagueMatches, sortLeagueTable } from "../league/table.js";

export interface DivisionZeroTablePlayer {
  id: string;
  firstName: string;
  lastName: string;
  nick: string;
  div: string;
  isDisqualified: boolean;
  minusPts: number;
  st: PlayerStats;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function buildDivisionZeroTable(playersRaw: unknown, scheduleRaw: unknown): DivisionZeroTablePlayer[] {
  const playersNode = asRecord(playersRaw) ?? {};
  const roster: Player[] = [];
  const rows = new Map<string, Omit<DivisionZeroTablePlayer, "st">>();

  for (const [id, value] of Object.entries(playersNode)) {
    const raw = asRecord(value);
    if (!raw || !isDivisionZero(raw.div)) continue;
    roster.push({
      id,
      firstName: text(raw.firstName),
      lastName: text(raw.lastName),
      nick: text(raw.nick),
      div: DIVISION_ZERO_LABEL,
    });
    rows.set(id, {
      id,
      firstName: text(raw.firstName),
      lastName: text(raw.lastName),
      nick: text(raw.nick),
      div: DIVISION_ZERO_LABEL,
      isDisqualified: raw.isDisqualified === true,
      minusPts: 0,
    });
  }

  const matches = collectOfficialLeagueMatches(scheduleRaw, "division0");
  const stats = StatsEngine.calculateAllStats(roster, matches, "division0");
  const table = [...rows.values()].map((row) => {
    const base = stats[row.id];
    return {
      ...row,
      st: base ?? {
        id: row.id,
        name: `${row.lastName} ${row.firstName}`.trim(),
        div: DIVISION_ZERO_LABEL,
        m: 0, w: 0, d: 0, l: 0, lw: 0, ll: 0, pts: 0, form: [],
        avgSum: 0, avgCount: 0, realAvg: 0, bestAvg: 0, bestAvgOpp: "",
        max: 0, hf: 0, sl: 0, dpi: 0,
        doublesHit: 0, doublesAttempts: 0, doublesPct: 0,
      },
    };
  });

  return sortLeagueTable(table, matches);
}
