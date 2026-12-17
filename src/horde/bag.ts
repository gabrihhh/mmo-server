import { bagCapacityOf, mergeIntoBag, newItemUid, stackCount, type Inventory, type ItemStack } from "../items/inventory.js";
import { MAX_STACK, hordeBagId, hordeBagLevel } from "../items/stackables.js";
import { rollHordeBag, type HordeBagLoot } from "./rewards.js";

/**
 * A Sacola de horda na mochila (mmo-docs [JOGO-42], plans/plan-6/spec.md "Prêmio"). Regras puras sobre o
 * {@link Inventory}; quem confere "fora da arena" e salva é o `GameServer`.
 */

/** Por que a sacola não abriu. */
export type HordeBagFailure = "not_a_bag" | "bag_full";

/** Resultado de abrir uma sacola. */
export type HordeBagOpenResult =
  | { readonly ok: true; readonly inventory: Inventory; readonly wave: number; readonly loot: HordeBagLoot }
  | { readonly ok: false; readonly reason: HordeBagFailure };

/**
 * Põe 1 Sacola de horda +`wave` na mochila (completa uma pilha da mesma sacola, ou ocupa 1 vaga). `null` = sem vaga
 * (quem chama deixa o jogador sem a sacola e avisa; a fila exige 1 vaga livre justamente para isto não acontecer).
 */
export function giveHordeBag(inventory: Inventory, wave: number): Inventory | null {
  const bag: ItemStack[] | null = mergeIntoBag(inventory.bag, [{ uid: newItemUid(), itemId: hordeBagId(wave), count: 1 }], bagCapacityOf(inventory));
  return bag === null ? null : { ...inventory, bag };
}

/** `true` se cabe mais 1 Sacola de horda qualquer na mochila (vaga livre) — a condição para entrar na fila. */
export function hasRoomForHordeBag(inventory: Inventory): boolean {
  return inventory.bag.length < bagCapacityOf(inventory);
}

/**
 * Abre a sacola `uid` da mochila: gasta 1 unidade, sorteia ({@link rollHordeBag}) e põe o resultado na mochila (os
 * equipamentos cada um numa vaga; os fragmentos de rubi completam pilhas de {@link MAX_STACK}). Sem espaço para tudo
 * (a vaga da sacola gasta já conta como livre) → `bag_full` e **nada é gasto**.
 */
export function openHordeBag(inventory: Inventory, uid: string, random: () => number): HordeBagOpenResult {
  const index: number = inventory.bag.findIndex((stack) => stack.uid === uid);
  const stack: ItemStack | undefined = inventory.bag[index];
  const wave: number | null = stack === undefined ? null : hordeBagLevel(stack.itemId);
  if (stack === undefined || wave === null) return { ok: false, reason: "not_a_bag" };
  const loot: HordeBagLoot = rollHordeBag(wave, random);
  const remaining: number = stackCount(stack) - 1;
  const without: ItemStack[] = inventory.bag.flatMap((other, i) => (i !== index ? [other] : remaining > 0 ? [{ ...other, count: remaining }] : []));
  const additions: ItemStack[] = [...loot.items];
  for (let left = loot.fragments; left > 0; left -= MAX_STACK) additions.push({ uid: newItemUid(), itemId: "ruby_fragment", count: Math.min(MAX_STACK, left) });
  const bag: ItemStack[] | null = mergeIntoBag(without, additions, bagCapacityOf(inventory));
  if (bag === null) return { ok: false, reason: "bag_full" };
  return { ok: true, inventory: { ...inventory, bag }, wave, loot };
}
