import { getItem, EQUIP_SLOTS } from "./catalog.js";
import type { Inventory, ItemStack } from "./inventory.js";
import { MAX_STACK, getStackable } from "./stackables.js";

/**
 * Posição dos itens na mochila (2026-12-10, pedido do dono: "colocar o item onde eu quiser"). Cada pilha pode guardar a
 * **vaga** que ocupa (`ItemStack.pos`, 0 = primeira vaga): a mochila é uma grade com vagas livres no meio. A lista
 * `Inventory.bag` continua sendo só "os itens que existem" (a capacidade conta itens, não vagas). Pilha sem `pos` (item
 * recém-chegado, dado antigo) vai para a primeira vaga livre, na ordem da lista ({@link bagLayout}). Puro, testado em
 * `test/bagLayout.test.ts`.
 *
 * ATENÇÃO: o cliente só mostra: lê `pos` no `inventory` (`ItemView.pos`, `mmo-client/scripts/ui/inventory_view.gd`).
 */

/** A pilha [stack] sem a posição (ao vestir, trocar de dono ou guardar). */
export function withoutPos(stack: ItemStack): ItemStack {
  const { pos: _ignored, ...rest } = stack;
  return rest;
}

/** A pilha [stack] na vaga [pos]. */
export function withPos(stack: ItemStack, pos: number): ItemStack {
  return { ...stack, pos };
}

/** [next] (pilha alterada, ex.: melhorada) na mesma vaga que [previous] ocupava. */
export function keepPos(next: ItemStack, previous: ItemStack): ItemStack {
  return previous.pos === undefined ? next : { ...next, pos: previous.pos };
}

/**
 * As vagas da mochila: `cells[i]` = a pilha da vaga `i` ou `null`. Tamanho = o maior entre [capacity] e a quantidade de
 * itens (mochila acima da capacidade não perde nada). Quem tem `pos` válido e livre fica nele (a lista decide empates);
 * os demais ocupam as primeiras vagas livres, na ordem da lista.
 */
export function bagLayout(bag: readonly ItemStack[], capacity: number): (ItemStack | null)[] {
  const cells: (ItemStack | null)[] = Array.from({ length: Math.max(capacity, bag.length) }, () => null);
  const loose: ItemStack[] = [];
  for (const stack of bag) {
    const pos: number | undefined = stack.pos;
    if (pos !== undefined && Number.isSafeInteger(pos) && pos >= 0 && pos < cells.length && cells[pos] === null) cells[pos] = stack;
    else loose.push(stack);
  }
  let next: number = 0;
  for (const stack of loose) {
    while (cells[next] !== null) next++;
    cells[next] = stack;
  }
  return cells;
}

/** [bag] com todas as pilhas já com a vaga em que {@link bagLayout} as põe (mesma ordem da lista). */
export function normalizeBag(bag: readonly ItemStack[], capacity: number): ItemStack[] {
  const cells: (ItemStack | null)[] = bagLayout(bag, capacity);
  const posOf: Map<ItemStack, number> = new Map();
  cells.forEach((stack, index) => {
    if (stack !== null) posOf.set(stack, index);
  });
  return bag.map((stack) => withPos(stack, posOf.get(stack) ?? 0));
}

/** Ordem dos slots de equipamento na hora de organizar. */
const SLOT_ORDER: readonly string[] = EQUIP_SLOTS;

/** Chave de ordenação ao organizar: peças (slot, conjunto, id, nível maior primeiro), depois materiais, depois poções. */
function sortKey(stack: ItemStack): [number, number, string, string, number] {
  const def = getItem(stack.itemId);
  if (def !== undefined) return [0, SLOT_ORDER.indexOf(def.slot), def.set, def.id, -(stack.level ?? 0)];
  const stackable = getStackable(stack.itemId);
  return [stackable?.kind === "potion" ? 2 : 1, 0, "", stack.itemId, 0];
}

/** Compara duas chaves de {@link sortKey}. */
function compareKeys(a: ItemStack, b: ItemStack): number {
  const [a0, a1, a2, a3, a4] = sortKey(a);
  const [b0, b1, b2, b3, b4] = sortKey(b);
  if (a0 !== b0) return a0 - b0;
  if (a1 !== b1) return a1 - b1;
  if (a2 !== b2) return a2 < b2 ? -1 : 1;
  if (a3 !== b3) return a3 < b3 ? -1 : 1;
  return a4 - b4;
}

/**
 * "Organizar": junta as pilhas iguais de empilháveis (até {@link MAX_STACK}), ordena (peças por slot/conjunto/nível,
 * depois materiais, depois poções) e põe tudo nas primeiras vagas, sem buracos.
 */
export function sortBag(inventory: Inventory): Inventory {
  const merged: ItemStack[] = [];
  for (const stack of inventory.bag) {
    if (getStackable(stack.itemId) === undefined) {
      merged.push(withoutPos(stack));
      continue;
    }
    let left: number = stack.count ?? 1;
    for (let i = 0; i < merged.length && left > 0; i++) {
      const current: ItemStack | undefined = merged[i];
      if (current === undefined || current.itemId !== stack.itemId) continue;
      const room: number = MAX_STACK - (current.count ?? 1);
      if (room <= 0) continue;
      const moved: number = Math.min(room, left);
      merged[i] = { ...current, count: (current.count ?? 1) + moved };
      left -= moved;
    }
    if (left > 0) merged.push(withoutPos({ ...stack, count: left }));
  }
  const sorted: ItemStack[] = [...merged].sort(compareKeys);
  return { ...inventory, bag: sorted.map((stack, index) => withPos(stack, index)) };
}
