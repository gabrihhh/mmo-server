import { randomBytes } from "node:crypto";

import type { Look, LookLevels } from "../net/protocol.js";
import { attributeEffects, readPoints, sumPoints, type AttributeEffects, type AttributePoints } from "./attributes.js";
import { EQUIP_SLOTS, FULL_KIT, GRANTS, STARTER_BAG, UNARMED_ATTACK, getItem, type AbilityDef, type EquipSlot } from "./catalog.js";
import { readRarity, type Rarity } from "./rarity.js";
import { MAX_STACK, getStackable } from "./stackables.js";
import { bagLayout, keepPos, normalizeBag, withPos, withoutPos } from "./bagLayout.js";

/**
 * Inventário de um personagem: 4 slots vestidos + mochila. Regras puras (sem banco nem rede),
 * para testar fácil. Ver mmo-docs [JOGO-04].
 */

/** Capacidade básica da mochila, em itens (sem o +10 da Loja premium, [JOGO-27]). Use {@link bagCapacityOf}. */
export const BAG_CAPACITY = 30;

/** Espaços a mais na mochila comprados na Loja premium (compra única "+10 mochila", [JOGO-27]). */
export const BAG_BONUS_SLOTS = 10;

/**
 * Capacidade da mochila de [inventory], em itens: {@link BAG_CAPACITY} + os espaços comprados (`bagSlots`).
 * Mochila acima da capacidade (não deveria acontecer) não perde nada: só deixa de receber item novo.
 */
export function bagCapacityOf(inventory: Pick<Inventory, "bagSlots">): number {
  return BAG_CAPACITY + (inventory.bagSlots ?? 0);
}

/** Um item que o jogador possui. `uid` diferencia dois itens iguais (cada um tem o seu nível de melhoria). */
export interface ItemStack {
  readonly uid: string;
  readonly itemId: string;
  /** Nível de melhoria no ferreiro ([JOGO-16]): +1, +2… sem teto. Ausente = +0. */
  readonly level?: number;
  /** Pontos de atributo ganhos nas melhorias ([JOGO-16]). Ausente = nenhum. */
  readonly attrs?: AttributePoints;
  /** Raridade ([JOGO-31], `src/items/rarity.ts`): dada quando o item cai do baú. Ausente = comum. */
  readonly rarity?: Rarity;
  /**
   * Experiência juntada rumo ao próximo nível pela fusão ([JOGO-20], `src/items/fusion.ts`): o que sobrou depois de
   * subir. Ausente = 0.
   */
  readonly xp?: number;
  /**
   * Unidades na pilha, só nos empilháveis ([JOGO-34], `src/items/stackables.ts`): 1 a {@link MAX_STACK}.
   * Ausente = 1 (peças de equipamento nunca empilham).
   */
  readonly count?: number;
  /**
   * Vaga que a pilha ocupa na mochila (0 = primeira; só vale na mochila, `src/items/bagLayout.ts`). Ausente = a
   * primeira vaga livre. Vestido, guardado ou na troca: sem posição.
   */
  readonly pos?: number;
}

/** Unidades em [stack] (peça de equipamento = 1). */
export function stackCount(stack: ItemStack): number {
  return stack.count ?? 1;
}

/** [itemId] existe (peça do catálogo ou empilhável)? */
export function isKnownItem(itemId: string): boolean {
  return getItem(itemId) !== undefined || getStackable(itemId) !== undefined;
}

/** Nome exibido de [itemId] (peça ou empilhável); "Item" se não existe mais. */
export function itemNameOf(itemId: string): string {
  return getItem(itemId)?.name ?? getStackable(itemId)?.name ?? "Item";
}

/**
 * Lista [list] com [stacks] acrescentados, numa lista de no máximo [capacity] vagas: empilhável primeiro completa as
 * pilhas iguais que já existem (até {@link MAX_STACK}) e o resto vira pilha nova no fim; peça entra no fim.
 * `null` se não couber tudo (nada muda). Usado ao receber item na mochila (baú, troca, mercado, armazém) e no Armazém.
 */
export function mergeStacks(list: readonly ItemStack[], stacks: readonly ItemStack[], capacity: number): ItemStack[] | null {
  const result: ItemStack[] = [...list];
  for (let incoming of stacks) {
    if (getStackable(incoming.itemId) === undefined) {
      result.push(withoutPos(incoming));
      continue;
    }
    // Chegando de fora (troca, mercado, armazém): a vaga antiga não vale mais.
    incoming = withoutPos(incoming);
    let left: number = stackCount(incoming);
    for (let i: number = 0; i < result.length && left > 0; i++) {
      const current: ItemStack | undefined = result[i];
      if (current === undefined || current.itemId !== incoming.itemId) continue;
      const moved: number = Math.min(left, MAX_STACK - stackCount(current));
      if (moved <= 0) continue;
      result[i] = { ...current, count: stackCount(current) + moved };
      left -= moved;
    }
    // A sobra vai como pilha nova; a 1ª mantém o uid de quem chegou (o cliente acha o item que acabou de receber).
    let first: boolean = true;
    while (left > 0) {
      const amount: number = Math.min(left, MAX_STACK);
      result.push({ uid: first ? incoming.uid : newItemUid(), itemId: incoming.itemId, count: amount });
      first = false;
      left -= amount;
    }
  }
  // Cada pilha fixa a sua vaga: o item novo não anda quando outro sai (mochila livre, 2026-12-10).
  return result.length > capacity ? null : normalizeBag(result, capacity);
}

/** {@link mergeStacks} na mochila, com a capacidade dela ([capacity] = {@link bagCapacityOf} do inventário). */
export function mergeIntoBag(bag: readonly ItemStack[], stacks: readonly ItemStack[], capacity: number): ItemStack[] | null {
  return mergeStacks(bag, stacks, capacity);
}

/** Inventário completo. */
export interface Inventory {
  /** O que está vestido em cada slot (`null` = vazio). */
  readonly equipped: Readonly<Record<EquipSlot, ItemStack | null>>;
  /** Itens guardados, na ordem em que aparecem. */
  readonly bag: readonly ItemStack[];
  /** Presentes únicos já recebidos (ids de `GRANTS` do catálogo): não são dados de novo. */
  readonly grants: readonly string[];
  /** Itens guardados no Armazém ([JOGO-26], `src/items/storage.ts`). Ausente = vazio. */
  readonly storage?: readonly ItemStack[];
  /** Abas do Armazém compradas além da 1ª (grátis). Ausente = 0. */
  readonly storageTabs?: number;
  /** Espaços a mais na mochila comprados na Loja premium: 0 ou {@link BAG_BONUS_SLOTS} ([JOGO-27]). Ausente = 0. */
  readonly bagSlots?: number;
  /**
   * As {@link CONSUMABLE_CARDS} cartas de consumível da HUD ([JOGO-34]): o `itemId` da poção posta em cada uma
   * (`null` = vazia). Guarda o tipo, não a pilha: beber gasta de qualquer pilha igual da mochila. Ausente = vazias.
   */
  readonly consumables?: readonly (string | null)[];
}

/** Quantas cartas de consumível a HUD tem ([JOGO-34]). */
export const CONSUMABLE_CARDS = 2;

/** As cartas de consumível de [inventory], sempre com {@link CONSUMABLE_CARDS} posições (`null` = vazia). */
export function consumablesOf(inventory: Inventory): (string | null)[] {
  return Array.from({ length: CONSUMABLE_CARDS }, (_, i) => inventory.consumables?.[i] ?? null);
}

/**
 * Põe a poção [itemId] na carta de consumível [card] (0 ou 1), ou esvazia a carta com `null` ([JOGO-34]). Só poção
 * que o jogador tem na mochila; o mesmo tipo pode ir nas duas cartas. `item_not_found` se não for poção ou não tiver.
 */
export function setConsumable(inventory: Inventory, card: number, itemId: string | null): InventoryResult {
  if (!Number.isInteger(card) || card < 0 || card >= CONSUMABLE_CARDS) return { ok: false, reason: "invalid_amount" };
  if (itemId !== null) {
    const isPotion: boolean = getStackable(itemId)?.potion != null;
    if (!isPotion || !inventory.bag.some((stack) => stack.itemId === itemId)) return { ok: false, reason: "item_not_found" };
  }
  const consumables: (string | null)[] = consumablesOf(inventory);
  consumables[card] = itemId;
  return { ok: true, inventory: { ...inventory, consumables } };
}

/** Motivo de recusa de uma troca. */
export type InventoryFailure = "item_not_found" | "bag_full" | "slot_empty" | "invalid_amount";

/** Resultado de uma troca: inventário novo, ou o motivo da recusa (o antigo não muda). */
export type InventoryResult =
  | { readonly ok: true; readonly inventory: Inventory }
  | { readonly ok: false; readonly reason: InventoryFailure };

/**
 * Põe [stack] na mochila (baú dos acampamentos, [JOGO-19]): no fim, ou completando as pilhas iguais se for empilhável
 * ({@link mergeIntoBag}). Recusa se não couber.
 */
export function addToBag(inventory: Inventory, stack: ItemStack): InventoryResult {
  const bag: ItemStack[] | null = mergeIntoBag(inventory.bag, [stack], bagCapacityOf(inventory));
  if (bag === null) return { ok: false, reason: "bag_full" };
  return { ok: true, inventory: { ...inventory, bag } };
}

/**
 * Divide a pilha [uid] da mochila ([JOGO-34]): tira [amount] unidades para uma pilha nova no fim (para vender, trocar
 * ou guardar só uma parte). `invalid_amount` se não for de 1 a (unidades − 1); `bag_full` sem vaga livre.
 */
export function splitStack(inventory: Inventory, uid: string, amount: number): InventoryResult {
  const index: number = inventory.bag.findIndex((stack) => stack.uid === uid);
  const stack: ItemStack | undefined = inventory.bag[index];
  if (stack === undefined || getStackable(stack.itemId) === undefined) return { ok: false, reason: "item_not_found" };
  if (!Number.isSafeInteger(amount) || amount < 1 || amount >= stackCount(stack)) return { ok: false, reason: "invalid_amount" };
  if (inventory.bag.length >= bagCapacityOf(inventory)) return { ok: false, reason: "bag_full" };
  const bag: ItemStack[] = [...inventory.bag];
  bag[index] = { ...stack, count: stackCount(stack) - amount };
  bag.push({ uid: newItemUid(), itemId: stack.itemId, count: amount });
  return { ok: true, inventory: { ...inventory, bag } };
}

/** Inventário com o kit completo na mochila ({@link FULL_KIT}): o que a conta nova ganhava antes; só para testes. */
export function fullKitInventory(): Inventory {
  return { ...starterInventory(), bag: FULL_KIT.map((itemId) => ({ uid: newItemUid(), itemId })) };
}

/** Id novo de item (12 caracteres). */
export function newItemUid(): string {
  return randomBytes(9).toString("base64url");
}

/** Nada vestido. */
const NOTHING_EQUIPPED: Readonly<Record<EquipSlot, ItemStack | null>> = { hand: null, head: null, chest: null, feet: null };

/**
 * Inventário inicial de uma conta nova ([JOGO-04]): **sem nenhum item** (nada vestido, mochila {@link STARTER_BAG}
 * vazia). Os presentes de `GRANTS` contam como recebidos (são para contas antigas, não para quem nasce agora).
 */
export function starterInventory(): Inventory {
  return {
    equipped: { ...NOTHING_EQUIPPED },
    bag: STARTER_BAG.map((itemId) => ({ uid: newItemUid(), itemId })),
    grants: Object.keys(GRANTS),
  };
}

/**
 * Dá os presentes de `GRANTS` que o inventário ainda não recebeu: põe no fim da mochila cada item que a conta ainda
 * não tem (vestido ou guardado), até a mochila encher, e marca o presente como recebido.
 * O `uid` do item dado é fixo (`grant-<presente>-<itemId>`): ler a mesma conta duas vezes antes de salvar dá o mesmo
 * inventário (o `equip` de quem ainda não salvou continua achando o item).
 */
export function applyGrants(inventory: Inventory): Inventory {
  const missing: string[] = Object.keys(GRANTS).filter((grant) => !inventory.grants.includes(grant));
  if (missing.length === 0) return inventory;
  const bag: ItemStack[] = [...inventory.bag];
  const owned: Set<string> = new Set([...bag, ...EQUIP_SLOTS.map((slot) => inventory.equipped[slot])].flatMap((stack) => (stack === null ? [] : [stack.itemId])));
  for (const grant of missing) {
    for (const itemId of GRANTS[grant] ?? []) {
      if (owned.has(itemId) || bag.length >= bagCapacityOf(inventory) || getItem(itemId) === undefined) continue;
      bag.push({ uid: `grant-${grant}-${itemId}`, itemId });
      owned.add(itemId);
    }
  }
  return { ...inventory, bag, grants: [...inventory.grants, ...missing] };
}

/**
 * Veste o item `uid` da mochila no slot dele. O que estava vestido ali volta para a mochila, no
 * lugar do item vestido (troca direta). `item_not_found` se o uid não está na mochila.
 */
export function equip(inventory: Inventory, uid: string): InventoryResult {
  const index: number = inventory.bag.findIndex((stack) => stack.uid === uid);
  const stack: ItemStack | undefined = inventory.bag[index];
  const def = stack === undefined ? undefined : getItem(stack.itemId);
  if (stack === undefined || def === undefined) return { ok: false, reason: "item_not_found" };

  const previous: ItemStack | null = inventory.equipped[def.slot];
  const bag: ItemStack[] = [...inventory.bag];
  // O que estava vestido ocupa a vaga de onde o novo saiu (troca direta).
  if (previous === null) bag.splice(index, 1);
  else bag.splice(index, 1, keepPos(withoutPos(previous), stack));
  return { ok: true, inventory: { ...inventory, equipped: { ...inventory.equipped, [def.slot]: withoutPos(stack) }, bag } };
}

/**
 * Tira o item do slot e põe na mochila: na vaga `index` (arrastado para uma vaga, [CLI-10]) se estiver livre; senão
 * (ou sem `index`) na primeira vaga livre. `slot_empty` se não há nada; `bag_full` se não cabe.
 */
export function unequip(inventory: Inventory, slot: EquipSlot, index: number | null = null): InventoryResult {
  const current: ItemStack | null = inventory.equipped[slot];
  if (current === null) return { ok: false, reason: "slot_empty" };
  if (inventory.bag.length >= bagCapacityOf(inventory)) return { ok: false, reason: "bag_full" };
  const capacity: number = bagCapacityOf(inventory);
  const cells: (ItemStack | null)[] = bagLayout(inventory.bag, capacity);
  const wanted: number = index === null || !Number.isSafeInteger(index) ? -1 : index;
  const target: number = wanted >= 0 && wanted < capacity && cells[wanted] === null ? wanted : cells.findIndex((cell) => cell === null);
  const bag: ItemStack[] = normalizeBag([...inventory.bag, withPos(withoutPos(current), target)], capacity);
  return { ok: true, inventory: { ...inventory, equipped: { ...inventory.equipped, [slot]: null }, bag } };
}

/**
 * Arrastar um item para outra vaga ([CLI-10]): `from` e `to` são **vagas** da grade (0 = primeira). Vaga livre = o item vai
 * para lá (pode deixar buracos); vaga ocupada = os dois trocam de lugar. `item_not_found` se `from` está vazia ou `to`
 * não é uma vaga da mochila. Mesma vaga = nada muda (aceito). Empilhável solto sobre uma pilha igual **junta**
 * ([JOGO-34]): completa a de `to` até {@link MAX_STACK} e o que sobrar fica em `from` (se não sobrar, a vaga some).
 */
export function moveInBag(inventory: Inventory, from: number, to: number): InventoryResult {
  const cells: (ItemStack | null)[] = bagLayout(inventory.bag, bagCapacityOf(inventory));
  const stack: ItemStack | null | undefined = Number.isInteger(from) ? cells[from] : undefined;
  if (stack === null || stack === undefined || !Number.isInteger(to) || to < 0 || to >= cells.length) return { ok: false, reason: "item_not_found" };
  const other: ItemStack | null | undefined = cells[to];
  if (other !== null && other !== undefined && from !== to && other.itemId === stack.itemId && getStackable(stack.itemId) !== undefined) {
    const moved: number = Math.min(stackCount(stack), MAX_STACK - stackCount(other));
    cells[to] = { ...other, count: stackCount(other) + moved };
    const left: number = stackCount(stack) - moved;
    cells[from] = left > 0 ? { ...stack, count: left } : null;
  } else {
    cells[from] = other ?? null;
    cells[to] = stack;
  }
  // A lista guarda quem existe, cada um com a vaga em que ficou.
  const bag: ItemStack[] = [];
  cells.forEach((cell, index) => {
    if (cell !== null) bag.push(withPos(cell, index));
  });
  return { ok: true, inventory: { ...inventory, bag } };
}

/**
 * Destrói o item `uid` para sempre ([JOGO-24]): procura na mochila e, se não estiver lá, nos slots vestidos (o slot
 * fica vazio). Não devolve nada. `item_not_found` se o jogador não tem o item.
 */
export function destroyItem(inventory: Inventory, uid: string): InventoryResult {
  const index: number = inventory.bag.findIndex((stack) => stack.uid === uid);
  if (index >= 0) return { ok: true, inventory: { ...inventory, bag: inventory.bag.filter((_, i) => i !== index) } };
  const slot: EquipSlot | undefined = EQUIP_SLOTS.find((candidate) => inventory.equipped[candidate]?.uid === uid);
  if (slot === undefined) return { ok: false, reason: "item_not_found" };
  return { ok: true, inventory: { ...inventory, equipped: { ...inventory.equipped, [slot]: null } } };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Lê um ItemStack guardado (banco, anúncio do Mercado); `null` se inválido ou de item que não existe mais.
 * Empilhável ([JOGO-34]) vira `{ uid, itemId, count }` com `count` de 1 a {@link MAX_STACK} (sem nível nem atributos).
 */
export function readStack(value: unknown): ItemStack | null {
  if (!isRecord(value)) return null;
  const { uid, itemId, level, attrs, xp, rarity, count, pos } = value;
  if (typeof uid !== "string" || typeof itemId !== "string") return null;
  // Vaga na mochila (só guarda se for um inteiro ≥ 0).
  const place: { pos?: number } = typeof pos === "number" && Number.isSafeInteger(pos) && pos >= 0 ? { pos } : {};
  if (getStackable(itemId) !== undefined) {
    const amount: number = typeof count === "number" && Number.isFinite(count) ? Math.floor(count) : 1;
    return { uid, itemId, count: Math.min(MAX_STACK, Math.max(1, amount)), ...place };
  }
  if (getItem(itemId) === undefined) return null;
  // Melhoria ([JOGO-16]): só guarda os campos se o item foi melhorado (item +0 continua { uid, itemId }).
  const safeLevel: number = typeof level === "number" && Number.isSafeInteger(level) && level > 0 ? level : 0;
  const points: AttributePoints = readPoints(attrs);
  // Experiência da fusão ([JOGO-20]): só guarda se tiver.
  const safeXp: number = typeof xp === "number" && Number.isFinite(xp) && xp > 0 ? Math.round(xp * 10) / 10 : 0;
  // Raridade ([JOGO-31]): só guarda se não for comum.
  const safeRarity: Rarity | undefined = readRarity(rarity);
  const extra: { rarity?: Rarity } = safeRarity === undefined ? {} : { rarity: safeRarity };
  if (safeLevel === 0 && Object.keys(points).length === 0 && safeXp === 0) return { uid, itemId, ...extra, ...place };
  return { uid, itemId, level: safeLevel, attrs: points, ...(safeXp > 0 ? { xp: safeXp } : {}), ...extra, ...place };
}

/**
 * Lê o inventário vindo do banco (não confiável: pode ser antigo ou ter item removido do catálogo).
 * Sem inventário salvo → inicial. Item no slot errado volta para a mochila; itens desconhecidos somem.
 * A mochila é lida **inteira**, mesmo acima da capacidade (nada é cortado: antes cortava em 30 e apagava itens).
 * Presentes ainda não recebidos ({@link applyGrants}) entram no fim da mochila.
 */
export function readInventory(raw: unknown): Inventory {
  if (!isRecord(raw)) return starterInventory();
  const equipped: Record<EquipSlot, ItemStack | null> = { hand: null, head: null, chest: null, feet: null };
  const bag: ItemStack[] = [];
  const rawEquipped: unknown = raw["equipped"];
  for (const slot of EQUIP_SLOTS) {
    const stack: ItemStack | null = isRecord(rawEquipped) ? readStack(rawEquipped[slot]) : null;
    if (stack === null) continue;
    if (getItem(stack.itemId)?.slot === slot) equipped[slot] = withoutPos(stack);
    else bag.push(stack);
  }
  const rawBag: unknown = raw["bag"];
  if (Array.isArray(rawBag)) {
    for (const value of rawBag) {
      const stack: ItemStack | null = readStack(value);
      if (stack !== null) bag.push(stack);
    }
  }
  const rawGrants: unknown = raw["grants"];
  const grants: string[] = Array.isArray(rawGrants) ? rawGrants.filter((grant): grant is string => typeof grant === "string") : [];
  // Armazém ([JOGO-26]): itens desconhecidos somem; abas compradas = inteiro ≥ 0.
  const rawTabs: unknown = raw["storageTabs"];
  const storageTabs: number = typeof rawTabs === "number" && Number.isSafeInteger(rawTabs) && rawTabs > 0 ? rawTabs : 0;
  // +10 mochila ([JOGO-27]): 0 ou BAG_BONUS_SLOTS.
  const rawBagSlots: unknown = raw["bagSlots"];
  const bagSlots: number =
    typeof rawBagSlots === "number" && Number.isSafeInteger(rawBagSlots) ? Math.min(BAG_BONUS_SLOTS, Math.max(0, rawBagSlots)) : 0;
  const rawStorage: unknown = raw["storage"];
  const storage: ItemStack[] = [];
  if (Array.isArray(rawStorage)) {
    for (const value of rawStorage) {
      const stack: ItemStack | null = readStack(value);
      if (stack !== null) storage.push(stack);
    }
  }
  // Cartas de consumível ([JOGO-34]): só ids de poção que ainda existem; o resto vira carta vazia.
  const rawCards: unknown = raw["consumables"];
  const consumables: (string | null)[] = Array.from({ length: CONSUMABLE_CARDS }, (_, i) => {
    const value: unknown = Array.isArray(rawCards) ? rawCards[i] : null;
    return typeof value === "string" && getStackable(value)?.potion != null ? value : null;
  });
  const hasCards: boolean = consumables.some((id) => id !== null);
  return applyGrants({
    equipped,
    bag,
    grants,
    ...(storage.length > 0 ? { storage } : {}),
    ...(storageTabs > 0 ? { storageTabs } : {}),
    ...(bagSlots > 0 ? { bagSlots } : {}),
    ...(hasCards ? { consumables } : {}),
  });
}


/** Ataque simples atual: o da arma vestida, ou o soco sem arma. */
export function basicAttackOf(inventory: Inventory): AbilityDef {
  const weapon: ItemStack | null = inventory.equipped.hand;
  const def = weapon === null ? undefined : getItem(weapon.itemId);
  return def?.basicAttack ?? UNARMED_ATTACK;
}

/** Habilidades (cartas) de tudo que está vestido, por id. Só elas podem ser lançadas ([JOGO-06]). */
export function equippedAbilities(inventory: Inventory): Map<string, AbilityDef> {
  const result: Map<string, AbilityDef> = new Map();
  for (const slot of EQUIP_SLOTS) {
    const stack: ItemStack | null = inventory.equipped[slot];
    const def = stack === null ? undefined : getItem(stack.itemId);
    for (const ability of def?.abilities ?? []) result.set(ability.id, ability);
  }
  return result;
}

/** Vida máxima extra de tudo que está vestido ([JOGO-09]); soma com `PLAYER_MAX_HP`. */
export function bonusHpOf(inventory: Inventory): number {
  let total: number = 0;
  for (const slot of EQUIP_SLOTS) {
    const stack: ItemStack | null = inventory.equipped[slot];
    total += (stack === null ? undefined : getItem(stack.itemId))?.bonusHp ?? 0;
  }
  return total;
}

/** Efeito somado dos atributos de melhoria de tudo que está vestido ([JOGO-16]). */
export function attributeEffectsOf(inventory: Inventory): AttributeEffects {
  const lists: AttributePoints[] = [];
  for (const slot of EQUIP_SLOTS) {
    const attrs: AttributePoints | undefined = inventory.equipped[slot]?.attrs;
    if (attrs !== undefined) lists.push(attrs);
  }
  return attributeEffects(sumPoints(lists));
}

/** Nível de melhoria de cada peça vestida (só as com nível > 0): o brilho que todos veem ([JOGO-17]). */
export function lookLevelsOf(inventory: Inventory): LookLevels {
  const levels: Partial<Record<EquipSlot, number>> = {};
  for (const slot of EQUIP_SLOTS) {
    const level: number = inventory.equipped[slot]?.level ?? 0;
    if (level > 0) levels[slot] = level;
  }
  return levels;
}

/** Aparência: o `itemId` vestido em cada slot (o que os outros jogadores veem). */
export function lookOf(inventory: Inventory): Look {
  return {
    hand: inventory.equipped.hand?.itemId ?? null,
    head: inventory.equipped.head?.itemId ?? null,
    chest: inventory.equipped.chest?.itemId ?? null,
    feet: inventory.equipped.feet?.itemId ?? null,
  };
}
