import type { AbilityView, ConsumableCardView, InventoryView, ItemView, LootView, RecipeView } from "../net/protocol.js";
import { RECIPES, countInBag } from "./crafting.js";
import { sellPrice } from "./shop.js";
import { storageCapacity, storageOf, storageTabCost } from "./storage.js";
import type { LootEntry } from "./loot.js";
import { bagLayout } from "./bagLayout.js";
import { bagCapacityOf, consumablesOf, itemNameOf, type Inventory, type ItemStack } from "./inventory.js";
import { upgradeAttributesOf, upgradeChance, upgradeCost } from "./upgrade.js";
import { itemXp, levelXp } from "./fusion.js";
import { SET_PROFILES, UNARMED_ATTACK, getItem, type AbilityDef } from "./catalog.js";
import { MAX_STACK, getStackable, hordeBagSellPrice, type StackableDef } from "./stackables.js";

/**
 * Monta o que vai para o cliente na mensagem `inventory` (nome, slot, descrição e habilidades de cada item, com os
 * números para a ficha do item).
 * Ver mmo-docs [JOGO-04].
 */

function abilityView(def: AbilityDef): AbilityView {
  return {
    id: def.id,
    title: def.title,
    description: def.description,
    aim: def.aim,
    range: def.range,
    radius: def.radius,
    cooldown: def.cooldown,
    castTime: def.castTime,
    manaCost: def.manaCost,
    dashDistance: def.dashDistance,
    dashSeconds: def.dashSeconds,
    speedMultiplier: def.speedMultiplier,
    speedSeconds: def.speedSeconds,
    damage: def.damage,
    heal: def.heal,
    shield: def.shield,
    shieldSeconds: def.shieldSeconds,
    projectileSpeed: def.projectileSpeed,
    arc: def.arc,
    maxTargets: def.maxTargets,
    damageReduction: def.damageReduction,
    reductionSeconds: def.reductionSeconds,
    tauntSeconds: def.tauntSeconds,
  };
}

/**
 * Material ou poção visto pelo cliente ([JOGO-34]): sem slot, habilidades, melhoria nem preço de venda; com `count`.
 */
function stackableView(stack: ItemStack, def: StackableDef): ItemView {
  return {
    uid: stack.uid,
    itemId: def.id,
    name: def.name,
    description: def.description,
    set: "",
    slot: null,
    kind: def.kind,
    count: stack.count ?? 1,
    maxStack: MAX_STACK,
    bonusHp: 0,
    profile: null,
    basicAttack: null,
    abilities: [],
    level: 0,
    rarity: "common",
    attrs: {},
    upgradeAttributes: [],
    upgradeCost: 0,
    upgradeChance: 0,
    xp: 0,
    xpNext: 0,
    fusionXp: 0,
    // Só a Sacola de horda a loja compra (plan-6); o resto dos empilháveis 0.
    sellPrice: hordeBagSellPrice(def.id),
  };
}

/** Item visto pelo cliente; `null` se o item não existe no catálogo (não deveria acontecer após readInventory). */
export function itemView(stack: ItemStack): ItemView | null {
  const stackable: StackableDef | undefined = getStackable(stack.itemId);
  if (stackable !== undefined) return stackableView(stack, stackable);
  const def = getItem(stack.itemId);
  if (def === undefined) return null;
  return {
    uid: stack.uid,
    itemId: def.id,
    name: def.name,
    description: def.description,
    set: def.set,
    slot: def.slot,
    kind: "equipment",
    count: 1,
    maxStack: 1,
    bonusHp: def.bonusHp,
    profile: SET_PROFILES[def.set] ?? null,
    basicAttack: def.basicAttack === null ? null : abilityView(def.basicAttack),
    abilities: def.abilities.map(abilityView),
    // Melhoria no ferreiro ([JOGO-16]): nível, pontos, o que aceita e a próxima tentativa (preço e chance prontos).
    level: stack.level ?? 0,
    rarity: stack.rarity ?? "common",
    attrs: stack.attrs ?? {},
    upgradeAttributes: upgradeAttributesOf(stack),
    upgradeCost: upgradeCost(stack.level ?? 0),
    upgradeChance: upgradeChance(stack.level ?? 0),
    // Fusão ([JOGO-20]): barrinha rumo ao próximo nível e quanto vale se for fundido.
    xp: stack.xp ?? 0,
    xpNext: levelXp(stack.level ?? 0),
    fusionXp: itemXp(stack),
    sellPrice: sellPrice(stack),
  };
}

/** O que sobrou num baú visto pelo cliente ([JOGO-19]): item com a ficha completa, ou moedas. */
export function lootViews(entries: readonly LootEntry[]): LootView[] {
  const views: LootView[] = [];
  for (const entry of entries) {
    if (entry.kind === "gold") {
      views.push({ lootId: entry.lootId, kind: "gold", amount: entry.amount });
      continue;
    }
    const item: ItemView | null = itemView(entry.stack);
    if (item !== null) views.push({ lootId: entry.lootId, kind: "item", item });
  }
  return views;
}

/** A mochila vista pelo cliente: cada item com a vaga (`pos`) em que {@link bagLayout} o põe, na ordem das vagas. */
function bagViews(inventory: Inventory): ItemView[] {
  const views: ItemView[] = [];
  bagLayout(inventory.bag, bagCapacityOf(inventory)).forEach((stack, index) => {
    const view: ItemView | null = stack === null ? null : itemView(stack);
    if (view !== null) views.push({ ...view, pos: index });
  });
  return views;
}

/** Inventário completo visto pelo cliente. [extraStorageTabs] = abas do VIP no Armazém ([JOGO-27]). */
export function inventoryView(inventory: Inventory, extraStorageTabs: number = 0): InventoryView {
  const slot = (stack: ItemStack | null): ItemView | null => (stack === null ? null : itemView(stack));
  return {
    equipped: {
      hand: slot(inventory.equipped.hand),
      head: slot(inventory.equipped.head),
      chest: slot(inventory.equipped.chest),
      feet: slot(inventory.equipped.feet),
    },
    bag: bagViews(inventory),
    bagCapacity: bagCapacityOf(inventory),
    unarmedAttack: abilityView(UNARMED_ATTACK),
    storage: storageOf(inventory).map(itemView).filter((view): view is ItemView => view !== null),
    storageCapacity: storageCapacity(inventory, extraStorageTabs),
    storageTabCost: storageTabCost(inventory.storageTabs ?? 0),
    consumables: consumablesOf(inventory).map((itemId): ConsumableCardView | null =>
      itemId === null ? null : { itemId, name: itemNameOf(itemId), count: countInBag(inventory, itemId) },
    ),
  };
}

/** Receitas da Fornalha e da Bancada para o `welcome` ([JOGO-34]), com os nomes prontos. */
export function recipeViews(): RecipeView[] {
  return RECIPES.map((recipe) => ({
    id: recipe.id,
    station: recipe.station,
    ingredients: recipe.ingredients.map((ingredient) => ({ itemId: ingredient.itemId, name: itemNameOf(ingredient.itemId), amount: ingredient.amount })),
    output: recipe.output,
    outputName: itemNameOf(recipe.output),
    amount: recipe.amount,
  }));
}
