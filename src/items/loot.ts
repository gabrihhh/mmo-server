/**
 * Sorteio dos baús dos acampamentos ([JOGO-19]). Puro (recebe o sorteador), testado em `test/loot.test.ts`.
 *
 * **Lê o catálogo, sem lista fixa:** qualquer item de {@link ITEMS} com `lootable` diferente de `false` entra — peça ou
 * arma nova, ou conjunto (classe) novo, passa a sair nos baús sem mexer aqui. Roupa = slots `head`, `chest`, `feet`;
 * arma = `hand`. Primeiro sorteia a CLASSE (o conjunto, entre os que têm item daquele tipo) e depois o item dela: uma
 * classe com mais peças não sai mais vezes que as outras.
 *
 * Cada item sai com um nível de melhoria de +0 até o nível do acampamento (os altos mais raros) e os pontos de atributo
 * que o ferreiro daria nesse caminho ([JOGO-16]): a cada nível, um atributo do conjunto sorteado (novo +1, de novo +2).
 */
import { attributesForSet, type AttributeId, type AttributePoints } from "./attributes.js";
import { ITEMS, type ItemDef } from "./catalog.js";
import { newItemUid, type ItemStack } from "./inventory.js";
import { NEW_ATTRIBUTE_POINTS, REINFORCE_POINTS, typicalAttributesOf } from "./upgrade.js";
import { goldReward } from "../progression/level.js";
import { RARITIES, rarityRolls, rollRarity, type Rarity } from "./rarity.js";
import type { CampSize } from "../zones/world.js";

/**
 * O baú pelo tamanho do acampamento ([JOGO-19], [MUN-07]; pedido do dono em 2026-12-09: "quanto maior, loot melhor"):
 * - `minLevelFraction`: o nível do item vai de (fração × nível do acampamento) até o nível (o pequeno de 0, o médio da
 *   metade, o grande de 75%), em vez de sempre de 0;
 * - `minPieces`..`maxPieces` peças de roupa e `weaponChance` (0..1) de uma arma;
 * - `rarityBump`: degraus de raridade a mais em cada item (comum → incomum...; o lendário fica lendário);
 * - `gold`: multiplicador das moedas.
 * O pequeno é o baú de antes. Números provisórios ([JOGO-31]).
 */
export const CAMP_LOOT: Readonly<
  Record<CampSize, { readonly minLevelFraction: number; readonly minPieces: number; readonly maxPieces: number; readonly weaponChance: number; readonly rarityBump: number; readonly gold: number }>
> = {
  small: { minLevelFraction: 0, minPieces: 1, maxPieces: 2, weaponChance: 0.1, rarityBump: 0, gold: 1 },
  medium: { minLevelFraction: 0.5, minPieces: 2, maxPieces: 3, weaponChance: 0.2, rarityBump: 1, gold: 1.5 },
  large: { minLevelFraction: 0.75, minPieces: 3, maxPieces: 4, weaponChance: 0.35, rarityBump: 2, gold: 2 },
};
/** Moedas: {@link goldReward} do nível do acampamento × um número de {@link MIN_GOLD_MULTIPLIER} a {@link MAX_GOLD_MULTIPLIER}. */
export const MIN_GOLD_MULTIPLIER = 3;
/** Ver {@link MIN_GOLD_MULTIPLIER}. */
export const MAX_GOLD_MULTIPLIER = 6;
/** Acampamento com chefe: peças a mais, chance de arma e multiplicador das moedas. */
export const BOSS_EXTRA_PIECES = 1;
/** Ver {@link BOSS_EXTRA_PIECES}. */
export const BOSS_WEAPON_CHANCE = 0.25;
/** Ver {@link BOSS_EXTRA_PIECES}. */
export const BOSS_GOLD_MULTIPLIER = 2;
/**
 * Curva do nível: `floor((nível + 1) × sorteio^LEVEL_SKEW)`. 1 = todos os níveis iguais; 2 = os altos mais raros (num
 * acampamento nível 10, +0 sai ~30% das vezes e +10 ~5%).
 */
export const LEVEL_SKEW = 2;

/** Slots de roupa (o resto é arma). */
const ARMOR_SLOTS: ReadonlySet<string> = new Set(["head", "chest", "feet"]);

/** O que há num baú para um jogador: um item (já com uid, nível e atributos) ou moedas. `lootId` = id dentro do baú. */
export type LootEntry =
  | { readonly lootId: string; readonly kind: "item"; readonly stack: ItemStack }
  | { readonly lootId: string; readonly kind: "gold"; readonly amount: number };

/** O acampamento de onde sai o baú: nível (o maior dos monstros comuns dele), se tem chefe e o tamanho. */
export interface ChestSource {
  readonly level: number;
  readonly boss: boolean;
  /** Tamanho ({@link CAMP_LOOT}); ausente = pequeno. */
  readonly size?: CampSize;
}

/** Itens sorteáveis por conjunto (classe) → lista, só roupa ou só arma. Lido do catálogo a cada chamada (barato). */
export function lootPool(kind: "armor" | "weapon", items: Readonly<Record<string, ItemDef>> = ITEMS): Map<string, ItemDef[]> {
  const pool: Map<string, ItemDef[]> = new Map();
  for (const item of Object.values(items)) {
    if (item.lootable === false) continue;
    if ((kind === "armor") !== ARMOR_SLOTS.has(item.slot)) continue;
    const list: ItemDef[] = pool.get(item.set) ?? [];
    list.push(item);
    pool.set(item.set, list);
  }
  return pool;
}

/** Nível de um item sorteado: de [minLevel] a [maxLevel], os altos mais raros ({@link LEVEL_SKEW}). */
export function rollLootLevel(maxLevel: number, random: () => number, minLevel: number = 0): number {
  const top: number = Math.max(0, Math.floor(maxLevel));
  const bottom: number = Math.min(top, Math.max(0, Math.floor(minLevel)));
  return Math.min(top, bottom + Math.floor((top - bottom + 1) * random() ** LEVEL_SKEW));
}

/** [rarity] subida [steps] degraus (até lendário). */
export function bumpRarity(rarity: Rarity, steps: number): Rarity {
  const index: number = Math.min(RARITIES.length - 1, RARITIES.indexOf(rarity) + Math.max(0, steps));
  return RARITIES[index] ?? rarity;
}

/**
 * Pontos de atributo de um item do conjunto [set] que chegou a [level] pelo caminho do ferreiro: a cada nível, um
 * atributo sorteado entre `allowed` (padrão: os do conjunto; o baú passa os que a peça aceita, {@link typicalAttributesOf})
 * ganha +1 (primeira vez) ou +2 (de novo).
 */
export function rollAttributes(
  set: string,
  level: number,
  random: () => number,
  allowed: readonly AttributeId[] = attributesForSet(set),
): AttributePoints {
  const points: Partial<Record<AttributeId, number>> = {};
  for (let i = 0; i < level && allowed.length > 0; i++) {
    const attribute: AttributeId | undefined = allowed[Math.floor(random() * allowed.length)];
    if (attribute === undefined) continue;
    const current: number = points[attribute] ?? 0;
    points[attribute] = current + (current > 0 ? REINFORCE_POINTS : NEW_ATTRIBUTE_POINTS);
  }
  return points;
}

/**
 * Um item de [pool]: classe sorteada, depois o item dela; nível de [minLevel] a [maxLevel], raridade ([JOGO-31]; chefe
 * sorteia duas vezes e fica com a melhor; sobe [rarityBump] degraus) e atributos (sorteios = {@link rarityRolls}).
 * `null` se o pool está vazio.
 */
export function rollItem(
  pool: ReadonlyMap<string, readonly ItemDef[]>,
  maxLevel: number,
  random: () => number,
  boss: boolean = false,
  minLevel: number = 0,
  rarityBump: number = 0,
): ItemStack | null {
  const sets: string[] = Array.from(pool.keys()).filter((set) => (pool.get(set)?.length ?? 0) > 0);
  const set: string | undefined = sets[Math.floor(random() * sets.length)];
  const items: readonly ItemDef[] = set === undefined ? [] : (pool.get(set) ?? []);
  const def: ItemDef | undefined = items[Math.floor(random() * items.length)];
  if (def === undefined) return null;
  const level: number = rollLootLevel(maxLevel, random, minLevel);
  const rarity: Rarity = bumpRarity(rollRarity(random, boss), rarityBump);
  const rolls: number = rarityRolls(level, rarity);
  const extra: { rarity?: Rarity } = rarity === "common" ? {} : { rarity };
  if (rolls === 0) return { uid: newItemUid(), itemId: def.id, ...extra };
  return { uid: newItemUid(), itemId: def.id, level, attrs: rollAttributes(def.set, rolls, random, typicalAttributesOf(def)), ...extra };
}

/**
 * O baú de um jogador pelo tamanho do acampamento ({@link CAMP_LOOT}): peças de roupa, chance de uma arma, nível mínimo
 * e raridade dos itens, e moedas (com chefe: +1 peça, pelo menos {@link BOSS_WEAPON_CHANCE} de arma e o dobro de
 * moedas). Moedas sempre por último.
 */
export function rollChestLoot(source: ChestSource, random: () => number): LootEntry[] {
  const entries: LootEntry[] = [];
  const add = (stack: ItemStack | null): void => {
    if (stack !== null) entries.push({ lootId: `i${entries.length + 1}`, kind: "item", stack });
  };
  const rules = CAMP_LOOT[source.size ?? "small"];
  const minLevel: number = Math.floor(source.level * rules.minLevelFraction);
  const armor: Map<string, ItemDef[]> = lootPool("armor");
  const pieces: number =
    rules.minPieces + Math.floor(random() * (rules.maxPieces - rules.minPieces + 1)) + (source.boss ? BOSS_EXTRA_PIECES : 0);
  for (let i = 0; i < pieces; i++) add(rollItem(armor, source.level, random, source.boss, minLevel, rules.rarityBump));
  const weaponChance: number = source.boss ? Math.max(BOSS_WEAPON_CHANCE, rules.weaponChance) : rules.weaponChance;
  if (random() < weaponChance) add(rollItem(lootPool("weapon"), source.level, random, source.boss, minLevel, rules.rarityBump));
  const multiplier: number = MIN_GOLD_MULTIPLIER + Math.floor(random() * (MAX_GOLD_MULTIPLIER - MIN_GOLD_MULTIPLIER + 1));
  const gold: number = Math.round(goldReward(source.level) * multiplier * rules.gold * (source.boss ? BOSS_GOLD_MULTIPLIER : 1));
  entries.push({ lootId: "gold", kind: "gold", amount: gold });
  return entries;
}

/** Chance (0 a 1) de um monstro comum soltar 1 fragmento de rubi ao morrer ([JOGO-39], decisão do dono 2026-12-10). */
export const RUBY_FRAGMENT_CHANCE = 0.3;
/** Fragmentos que um chefe sempre solta. */
export const BOSS_RUBY_FRAGMENTS = 3;

/**
 * Fragmentos de rubi que um monstro morto solta **para um jogador** ([JOGO-39]): chefe sempre
 * {@link BOSS_RUBY_FRAGMENTS}; monstro comum 1 com chance {@link RUBY_FRAGMENT_CHANCE}, senão 0. Cada jogador
 * que lutou sorteia o seu.
 */
export function rubyFragmentsDropped(boss: boolean, random: () => number): number {
  if (boss) return BOSS_RUBY_FRAGMENTS;
  return random() < RUBY_FRAGMENT_CHANCE ? 1 : 0;
}
