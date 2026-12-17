import { dayKey, weekKey, type RankRow, type RankingPeriod } from "../progression/ranking.js";

/**
 * Corridas da Horda para o ranking (mmo-docs [JOGO-42], [SOC-07], plans/plan-6/spec.md). Uma corrida = uma partida
 * terminada (saindo ou com todos mortos): o grupo e a maior horda que alcançou. Regras puras.
 *
 * - **Por grupo**: o `groupKey` são os ids dos membros em ordem; mudou um membro = outro grupo (outra linha). Solo
 *   também conta.
 * - Num período entra **só a melhor corrida de cada grupo**: maior `wave`; empate de horda = quem chegou primeiro
 *   (`reachedAtMs` menor).
 * - A tabela vai de `wave` maior para menor e, no empate, quem chegou primeiro fica à frente.
 */

/** Uma corrida terminada, como guardada no banco (coleção `horde_runs`). */
export interface HordeRun {
  /** Ids dos membros em ordem alfabética, separados por `|`. */
  readonly groupKey: string;
  /** Nomes exibidos dos membros (mesma ordem de `groupKey`). */
  readonly names: readonly string[];
  /** Maior horda alcançada na partida. */
  readonly wave: number;
  /** Quando chegou nessa horda (ms desde 1970). */
  readonly reachedAtMs: number;
  /** Dia de Brasília ("2026-12-15") e segunda-feira da semana, para filtrar por período. */
  readonly dayKey: string;
  readonly weekKey: string;
}

/** Chave do grupo: ids ordenados e unidos por `|`. */
export function groupKeyOf(ids: readonly string[]): string {
  return [...ids].sort().join("|");
}

/** A corrida de um grupo que chegou na horda `wave` em `reachedAtMs`, já com as chaves de dia e semana. */
export function makeRun(members: ReadonlyArray<{ readonly id: string; readonly name: string }>, wave: number, reachedAtMs: number): HordeRun {
  const sorted = [...members].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    groupKey: sorted.map((member) => member.id).join("|"),
    names: sorted.map((member) => member.name),
    wave,
    reachedAtMs,
    dayKey: dayKey(reachedAtMs),
    weekKey: weekKey(reachedAtMs),
  };
}

/** `true` se `a` é melhor que `b`: horda maior, ou a mesma horda alcançada antes. */
export function isBetterRun(a: HordeRun, b: HordeRun): boolean {
  return a.wave > b.wave || (a.wave === b.wave && a.reachedAtMs < b.reachedAtMs);
}

/** `true` se a corrida vale no período `period` visto de `nowMs` (global = sempre). */
export function inPeriod(run: HordeRun, period: RankingPeriod, nowMs: number): boolean {
  if (period === "global") return true;
  return period === "daily" ? run.dayKey === dayKey(nowMs) : run.weekKey === weekKey(nowMs);
}

/** Uma linha da tabela da Horda. */
export interface HordeRankRow {
  readonly rank: number;
  /** Chave do grupo ({@link groupKeyOf}). */
  readonly groupKey: string;
  readonly names: readonly string[];
  readonly wave: number;
}

/**
 * A tabela do período: só as corridas dele, a melhor de cada grupo, da maior horda para a menor (empate: chegou
 * primeiro), no máximo `limit` linhas.
 */
export function hordeRanking(runs: readonly HordeRun[], period: RankingPeriod, nowMs: number, limit: number): HordeRankRow[] {
  const best: Map<string, HordeRun> = new Map();
  for (const run of runs) {
    if (!inPeriod(run, period, nowMs)) continue;
    const current: HordeRun | undefined = best.get(run.groupKey);
    if (current === undefined || isBetterRun(run, current)) best.set(run.groupKey, run);
  }
  return [...best.values()]
    .sort((a, b) => b.wave - a.wave || a.reachedAtMs - b.reachedAtMs)
    .slice(0, limit)
    .map((run, index) => ({ rank: index + 1, groupKey: run.groupKey, names: run.names, wave: run.wave }));
}

/**
 * A tabela da Horda do período no formato do ranking geral ({@link RankRow}): `id` = chave do grupo, `name` = os nomes
 * separados por vírgula, `value` = a horda. Inteira (o servidor corta no top 100 ao mandar).
 */
export function hordeRankRows(runs: readonly HordeRun[], period: RankingPeriod, nowMs: number): RankRow[] {
  return hordeRanking(runs, period, nowMs, Number.MAX_SAFE_INTEGER).map((row) => ({ rank: row.rank, id: row.groupKey, name: row.names.join(", "), value: row.wave }));
}

/** Lê uma corrida guardada (banco); `null` se estiver estragada. */
export function readHordeRun(value: unknown): HordeRun | null {
  if (typeof value !== "object" || value === null) return null;
  const { groupKey, names, wave, reachedAtMs, dayKey: day, weekKey: week } = value as Record<string, unknown>;
  if (typeof groupKey !== "string" || groupKey === "" || !Array.isArray(names) || !names.every((name: unknown) => typeof name === "string")) return null;
  if (typeof wave !== "number" || !Number.isSafeInteger(wave) || wave < 1) return null;
  if (typeof reachedAtMs !== "number" || !Number.isFinite(reachedAtMs)) return null;
  if (typeof day !== "string" || typeof week !== "string") return null;
  return { groupKey, names: names.map(String), wave, reachedAtMs, dayKey: day, weekKey: week };
}
