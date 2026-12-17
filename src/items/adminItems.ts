import { ATTRIBUTE_IDS, isAttributeId, type AttributeId } from "./attributes.js";
import { EQUIP_SLOTS, ITEMS, getItem, type EquipSlot } from "./catalog.js";
import { addToBag, isKnownItem, itemNameOf, newItemUid, type Inventory, type InventoryFailure, type ItemStack } from "./inventory.js";
import { MAX_STACK, STACKABLES, getStackable } from "./stackables.js";
import { itemAllowsAttribute } from "./upgrade.js";

/**
 * Regras puras dos comandos do admin `/give` e `/upgrade` (mmo-docs [JOGO-41]): sem rede nem banco, para testar. Quem
 * confere se a conta é admin e manda o resultado é o `GameServer`.
 */

/** Maior quantidade de níveis que o `/upgrade` aceita de uma vez (trava contra erro de digitação). */
export const ADMIN_MAX_UPGRADE_LEVELS = 1000;

/** Nomes (sem acento, minúsculos) que o admin pode digitar para cada slot do `/upgrade`. */
export const SLOT_ALIASES: Readonly<Record<string, EquipSlot>> = {
  head: "head", cabeca: "head", elmo: "head",
  chest: "chest", peito: "chest", torso: "chest", corpo: "chest",
  hand: "hand", mao: "hand", arma: "hand",
  feet: "feet", pes: "feet", pe: "feet", bota: "feet", botas: "feet", boot: "feet",
};

/** Nomes (sem acento, minúsculos) que o admin pode digitar para cada atributo, além do id em inglês. */
export const ATTRIBUTE_ALIASES: Readonly<Record<string, AttributeId>> = {
  dano: "damage",
  cura: "healing",
  escudo: "shield",
  vida: "health",
  defesa: "defense",
  recarga: "cooldown",
  critico: "crit",
  velocidade: "attackSpeed",
  roubo: "lifesteal",
  curarecebida: "healingReceived",
  penetracao: "armorPen",
};

/** Tira acento e põe em minúsculas, para comparar o que o admin digitou. */
export function plain(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** O slot que o texto `text` nomeia (`head`, `cabeça`...), ou `null`. */
export function parseAdminSlot(text: string): EquipSlot | null {
  const slot: EquipSlot | undefined = SLOT_ALIASES[plain(text)];
  return slot !== undefined && EQUIP_SLOTS.includes(slot) ? slot : null;
}

/** O atributo que o texto `text` nomeia (`dano`, `defense`...), ou `null`. */
export function parseAdminAttribute(text: string): AttributeId | null {
  const key: string = plain(text);
  const byName: AttributeId | undefined = ATTRIBUTE_ALIASES[key];
  if (byName !== undefined) return byName;
  const byId: AttributeId | undefined = ATTRIBUTE_IDS.find((id) => id.toLowerCase() === key);
  return byId !== undefined && isAttributeId(byId) ? byId : null;
}

/** O id do item que o texto `text` nomeia: o id do catálogo (`knight_helm`) ou o nome exibido (`Elmo do cavaleiro`); `null` se não existe. */
export function findItemId(text: string): string | null {
  const key: string = plain(text.trim());
  if (key === "") return null;
  const ids: readonly string[] = [...Object.keys(ITEMS), ...Object.keys(STACKABLES)];
  return ids.find((id) => id.toLowerCase() === key) ?? ids.find((id) => plain(itemNameOf(id)) === key) ?? null;
}

/** Resultado do `/give`: o inventário novo e o item que entrou, ou o motivo. */
export type AdminGiveResult =
  | { readonly ok: true; readonly inventory: Inventory; readonly itemId: string; readonly count: number }
  | { readonly ok: false; readonly reason: "unknown_item" | InventoryFailure };

/**
 * `/give`: põe `itemId` (id do catálogo) na mochila, `count` de 1 a {@link MAX_STACK}: empilhável (poção, rubi...) vira uma
 * pilha; peça de equipamento vira `count` peças separadas. Tudo ou nada: se não couber na mochila, recusa e nada entra.
 */
export function adminGive(inventory: Inventory, itemId: string, count: number = 1): AdminGiveResult {
  if (!isKnownItem(itemId)) return { ok: false, reason: "unknown_item" };
  const stackable: boolean = getStackable(itemId) !== undefined;
  const amount: number = Math.min(MAX_STACK, Math.max(1, Math.trunc(count)));
  const stacks: ItemStack[] = stackable
    ? [{ uid: newItemUid(), itemId, ...(amount > 1 ? { count: amount } : {}) }]
    : Array.from({ length: amount }, () => ({ uid: newItemUid(), itemId }));
  let current: Inventory = inventory;
  for (const stack of stacks) {
    const result = addToBag(current, stack);
    if (!result.ok) return { ok: false, reason: result.reason };
    current = result.inventory;
  }
  return { ok: true, inventory: current, itemId, count: amount };
}

/** Resultado do `/upgrade`: o inventário novo e a peça melhorada, ou o motivo. */
export type AdminUpgradeResult =
  | { readonly ok: true; readonly inventory: Inventory; readonly stack: ItemStack }
  | { readonly ok: false; readonly reason: "slot_empty" | "invalid_attribute" | "invalid_levels" };

/**
 * `/upgrade`: melhora o item vestido em `slot` sem sorteio nem moedas: soma `levels` ao nível dele e `levels` pontos
 * ao `attribute` (ex.: `/upgrade chest 10 dano` = +10 níveis e +10 pontos de dano). Respeita o que a peça aceita
 * ({@link itemAllowsAttribute}: Cura e Escudo só em peça que cura/protege).
 */
export function adminUpgradeEquipped(inventory: Inventory, slot: EquipSlot, levels: number, attribute: AttributeId): AdminUpgradeResult {
  if (!Number.isSafeInteger(levels) || levels < 1 || levels > ADMIN_MAX_UPGRADE_LEVELS) return { ok: false, reason: "invalid_levels" };
  const current: ItemStack | null = inventory.equipped[slot];
  if (current === null) return { ok: false, reason: "slot_empty" };
  const def = getItem(current.itemId);
  if (def === undefined || !itemAllowsAttribute(def, attribute)) return { ok: false, reason: "invalid_attribute" };
  const attrs: Partial<Record<AttributeId, number>> = { ...current.attrs };
  attrs[attribute] = (attrs[attribute] ?? 0) + levels;
  const stack: ItemStack = { ...current, level: (current.level ?? 0) + levels, attrs };
  return { ok: true, inventory: { ...inventory, equipped: { ...inventory.equipped, [slot]: stack } }, stack };
}
