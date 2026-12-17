import type { ItemStack } from "../items/inventory.js";
import { lootPool, rollItem } from "../items/loot.js";
import { goldReward, xpReward } from "../progression/level.js";
import { HORDE_SIZE } from "./waves.js";

/**
 * Prêmio da Horda (mmo-docs [JOGO-42], plans/plan-6/spec.md): só vem se o grupo **sai pela votação**. Regras puras;
 * todos os números abaixo são **provisórios** (o dono ajusta).
 *
 * - **XP e moedas**: o que seria matar os {@link HORDE_SIZE} monstros de cada horda de 1 até N, × {@link HORDE_REWARD_FACTOR}
 *   (VIP e poção multiplicam, como no resto do jogo; sem bônus de grupo).
 * - **Sacola de horda +N** (1 por jogador): ao abrir ({@link rollHordeBag}) faz {@link HORDE_BAG_DRAWS} sorteios; cada um
 *   é, com {@link HORDE_BAG_EQUIPMENT_CHANCE}, um equipamento de nível N (tabela de loot dos baús) e, senão, fragmentos
 *   de rubi ({@link fragmentsPerDraw}).
 */

/** Fração do que valeria matar todas as hordas até a N (provisório). */
export const HORDE_REWARD_FACTOR = 0.5;
/** Sorteios por sacola aberta. */
export const HORDE_BAG_DRAWS = 5;
/** Chance (0 a 1) de um sorteio ser equipamento (o resto são fragmentos). */
export const HORDE_BAG_EQUIPMENT_CHANCE = 0.6;
/** Dos equipamentos sorteados, a chance de ser arma (o resto é roupa). */
export const HORDE_BAG_WEAPON_CHANCE = 0.2;

/** Prêmio de XP e moedas de uma saída na horda `wave`. */
export interface HordeReward {
  readonly xp: number;
  readonly gold: number;
}

/**
 * XP e moedas por sair com a horda `wave` limpa: soma, de 1 a `wave`, de {@link HORDE_SIZE} × recompensa de um monstro
 * daquele nível × {@link HORDE_REWARD_FACTOR}, multiplicada por `multipliers` (VIP/poção). XP com 1 casa; moedas inteiras.
 */
export function hordeReward(wave: number, multipliers: { readonly xp: number; readonly gold: number } = { xp: 1, gold: 1 }): HordeReward {
  let xp = 0;
  let gold = 0;
  for (let level = 1; level <= wave; level++) {
    xp += HORDE_SIZE * xpReward(level);
    gold += HORDE_SIZE * goldReward(level);
  }
  return {
    xp: Math.round(xp * HORDE_REWARD_FACTOR * multipliers.xp * 10) / 10,
    gold: Math.round(gold * HORDE_REWARD_FACTOR * multipliers.gold),
  };
}

/** Fragmentos de rubi de um sorteio de fragmentos numa sacola +`wave`: `N/5 + 2` (N/5 arredondado para baixo). */
export function fragmentsPerDraw(wave: number): number {
  return Math.floor(wave / 5) + 2;
}

/** O que uma sacola aberta deu: equipamentos (já com uid) e o total de fragmentos de rubi. */
export interface HordeBagLoot {
  readonly items: readonly ItemStack[];
  readonly fragments: number;
}

/**
 * Abre uma Sacola de horda +`wave`: {@link HORDE_BAG_DRAWS} sorteios. Equipamento = peça de nível exatamente `wave`
 * (sorteio de classe/raridade/atributos como nos baús, {@link rollItem}); fragmentos = {@link fragmentsPerDraw}.
 */
export function rollHordeBag(wave: number, random: () => number): HordeBagLoot {
  const items: ItemStack[] = [];
  let fragments = 0;
  for (let draw = 0; draw < HORDE_BAG_DRAWS; draw++) {
    if (random() < HORDE_BAG_EQUIPMENT_CHANCE) {
      const kind: "armor" | "weapon" = random() < HORDE_BAG_WEAPON_CHANCE ? "weapon" : "armor";
      const stack: ItemStack | null = rollItem(lootPool(kind), wave, random, false, wave, 0);
      if (stack !== null) {
        items.push(stack);
        continue;
      }
    }
    fragments += fragmentsPerDraw(wave);
  }
  return { items, fragments };
}
