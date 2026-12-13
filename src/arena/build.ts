import { EQUIP_SLOTS, getItem, type EquipSlot } from "../items/catalog.js";
import type { Inventory, ItemStack } from "../items/inventory.js";
import type { Progress } from "../progression/level.js";

/**
 * Montagem do Coliseu (mmo-docs [JOGO-28]). Regras puras (sem rede nem zona).
 *
 * Desde 2026-12-13 a arena usa o **corpo de verdade** de cada jogador: as 4 peças que ele está vestindo ao entrar na
 * fila ({@link ArenaLoadout}, com melhoria +N e atributos como estão), sem poção, sem mochila e sem escolher pontos
 * na preparação. Para a diferença de nível não decidir a luta, o nível de arena é puxado para a média da partida
 * ({@link arenaLevelsOf}). Nada disso vai para a conta.
 */

/**
 * Modos do Coliseu. ATENÇÃO: espelho em mmo-client (tela do Coliseu); o texto vai no protocolo.
 */
export const COLOSSEUM_MODES = ["1x1", "2x2", "3x3"] as const;
/** Um modo do Coliseu. */
export type ColosseumMode = (typeof COLOSSEUM_MODES)[number];

/** `true` se `value` é um modo do Coliseu (dado da rede). */
export function isColosseumMode(value: unknown): value is ColosseumMode {
  return typeof value === "string" && (COLOSSEUM_MODES as readonly string[]).includes(value);
}

/** Papel no time, decidido pela mão: Curandeiro = `healer`, o resto (inclusive sem arma) = `dps`. */
export type ArenaRole = "dps" | "healer";

/** Quantos de cada papel cada time precisa, por modo: 1x1 = 1 DPS; 2x2 = 1 DPS + 1 healer; 3x3 = 2 DPS + 1 healer. */
export const TEAM_COMPOSITION: Readonly<Record<ColosseumMode, Readonly<Record<ArenaRole, number>>>> = {
  "1x1": { dps: 1, healer: 0 },
  "2x2": { dps: 1, healer: 1 },
  "3x3": { dps: 2, healer: 1 },
};

/** Jogadores por time no modo `mode`. */
export function teamSize(mode: ColosseumMode): number {
  const composition: Readonly<Record<ArenaRole, number>> = TEAM_COMPOSITION[mode];
  return composition.dps + composition.healer;
}

/** Conjunto cuja arma faz o jogador ser o healer do time. */
export const HEALER_SET: string = "Curandeiro";

/**
 * As peças que o jogador vestia ao entrar na fila (cópia, uma por slot; `null` = sem peça, vai sem). Guarda a
 * melhoria e os atributos como estavam: valem a partida toda, mesmo que ele mude de roupa depois.
 */
export type ArenaLoadout = Readonly<Record<EquipSlot, ItemStack | null>>;

/** Como a peça aparece no placar: o conjunto dela ("" = sem peça). ATENÇÃO: espelho em `colosseum_data.gd`. */
export type ArenaBuild = Readonly<Record<EquipSlot, string>>;

/** Copia as peças vestidas de `inventory` (só o que vale na arena: nada de mochila, estoque ou doação). */
export function loadoutOf(inventory: Inventory): ArenaLoadout {
  const piece = (slot: EquipSlot): ItemStack | null => {
    const stack: ItemStack | null = inventory.equipped[slot];
    return stack === null ? null : { ...stack };
  };
  return { hand: piece("hand"), head: piece("head"), chest: piece("chest"), feet: piece("feet") };
}

/** O conjunto de cada peça de `loadout` (para o placar). */
export function buildOf(loadout: ArenaLoadout): ArenaBuild {
  const set = (slot: EquipSlot): string => {
    const stack: ItemStack | null = loadout[slot];
    return stack === null ? "" : (getItem(stack.itemId)?.set ?? "");
  };
  return { hand: set("hand"), head: set("head"), chest: set("chest"), feet: set("feet") };
}

/** Papel de quem veste `loadout` (a mão decide; sem arma = DPS desarmado). */
export function roleOf(loadout: ArenaLoadout): ArenaRole {
  const weapon: ItemStack | null = loadout.hand;
  const set: string | undefined = weapon === null ? undefined : getItem(weapon.itemId)?.set;
  return set === HEALER_SET ? "healer" : "dps";
}

/** `true` se o modo aceita esse papel (healer fora do 1x1). */
export function roleAllowed(mode: ColosseumMode, role: ArenaRole): boolean {
  return TEAM_COMPOSITION[mode][role] > 0;
}

/** Vestiu alguma coisa? (Quem entra pelado luta desarmado: permitido, só não faz sentido avisar.) */
export function hasAnyPiece(loadout: ArenaLoadout): boolean {
  return EQUIP_SLOTS.some((slot) => loadout[slot] !== null);
}

/**
 * Quanto o nível de cada um é puxado para a média da partida (0 = cada um com o seu; 1 = todos iguais). 0,5: a
 * diferença de nível cai pela metade (nível 10 contra 90 luta como 30 contra 70). Como o jogador ganha só 1% por nível
 * ({@link PLAYER_GROWTH_PER_LEVEL}), o resto da diferença é o equipamento — que é o ponto do Coliseu.
 */
export const LEVEL_EQUALIZE: number = 0.5;

/**
 * Nível de arena de cada jogador: o real puxado {@link LEVEL_EQUALIZE} para a média de todos os `realLevels` da
 * partida (arredondado; nunca negativo). Mesma ordem da entrada.
 */
export function arenaLevelsOf(realLevels: readonly number[]): number[] {
  if (realLevels.length === 0) return [];
  const average: number = realLevels.reduce((sum, level) => sum + level, 0) / realLevels.length;
  return realLevels.map((level) => Math.max(0, Math.round(level + (average - level) * LEVEL_EQUALIZE)));
}

/** Prefixo dos uids dos itens de arena: nunca colidem com itens de verdade (que são hex aleatórios). */
export const ARENA_UID_PREFIX = "arena-";

/**
 * Inventário sintético da arena: as peças de `loadout` (uid trocado, para não confundir com o inventário da conta) e
 * mochila vazia — sem poção nem item para usar. Os helpers de sempre (`basicAttackOf`, `equippedAbilities`,
 * `attributeEffectsOf`, `bonusHpOf`, `lookOf`, `lookLevelsOf`) funcionam nele.
 */
export function arenaInventory(loadout: ArenaLoadout): Inventory {
  const piece = (slot: EquipSlot): ItemStack | null => {
    const stack: ItemStack | null = loadout[slot];
    return stack === null ? null : { ...stack, uid: `${ARENA_UID_PREFIX}${slot}` };
  };
  return { equipped: { hand: piece("hand"), head: piece("head"), chest: piece("chest"), feet: piece("feet") }, bag: [], grants: [] };
}

/** Progresso sintético da arena: o nível de arena, sem XP nem moedas (a verdade fica na conta). */
export function arenaProgress(level: number): Progress {
  return { level, xp: 0, gold: 0 };
}
