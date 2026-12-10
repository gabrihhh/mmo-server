import { getStackable } from "./stackables.js";
import { bagCapacityOf, mergeIntoBag, newItemUid, stackCount, type Inventory, type ItemStack } from "./inventory.js";

/**
 * Receitas de craft ([JOGO-34]): a Fornalha (aba do Ferreiro) faz vidro e a Bancada de alquimia (estação do lobby) faz
 * poções. Regras puras (sem banco nem rede); quem confere a distância da estação é a `Zone`. Sem custo em moedas: o
 * jogador escolhe quantas vezes e tudo sai na hora.
 *
 * ATENÇÃO: ids, estações e ingredientes vão ao cliente na mensagem `recipes` (lida em
 * `mmo-client/scripts/ui/craft_view.gd`).
 */

/** Onde a receita é feita: aba Fornalha do Ferreiro ou Bancada de alquimia. */
export type CraftStation = "furnace" | "alchemy";

/** Um ingrediente: item empilhável e quantas unidades por vez. */
export interface Ingredient {
  readonly itemId: string;
  readonly amount: number;
}

/** Uma receita: ingredientes → [amount] unidades de [output], por vez. */
export interface Recipe {
  readonly id: string;
  readonly station: CraftStation;
  readonly ingredients: readonly Ingredient[];
  readonly output: string;
  readonly amount: number;
}

/** Todas as receitas, na ordem das telas. Glass, 2 poções (2026-12-08) e a cadeia dos rubis (2026-12-10). */
export const RECIPES: readonly Recipe[] = [
  { id: "glass", station: "furnace", ingredients: [{ itemId: "sand", amount: 2 }], output: "glass", amount: 1 },
  {
    id: "health_potion",
    station: "alchemy",
    ingredients: [{ itemId: "red_mushroom", amount: 1 }, { itemId: "glass", amount: 1 }],
    output: "health_potion",
    amount: 1,
  },
  {
    id: "mana_potion",
    station: "alchemy",
    ingredients: [{ itemId: "blue_mushroom", amount: 1 }, { itemId: "glass", amount: 1 }],
    output: "mana_potion",
    amount: 1,
  },
  // Rubis (pedras de melhoria, 2026-12-10): 10 fragmentos → vermelho; 3 de cada cor → a próxima.
  { id: "ruby_red", station: "alchemy", ingredients: [{ itemId: "ruby_fragment", amount: 10 }], output: "ruby_red", amount: 1 },
  { id: "ruby_blue", station: "alchemy", ingredients: [{ itemId: "ruby_red", amount: 3 }], output: "ruby_blue", amount: 1 },
  { id: "ruby_yellow", station: "alchemy", ingredients: [{ itemId: "ruby_blue", amount: 3 }], output: "ruby_yellow", amount: 1 },
  { id: "ruby_white", station: "alchemy", ingredients: [{ itemId: "ruby_yellow", amount: 3 }], output: "ruby_white", amount: 1 },
];

/** Vezes máximas num pedido de craft (o cliente manda "Máx" já limitado pelo que tem). */
export const MAX_CRAFT_TIMES = 999;

/** A receita [id], ou `undefined`. */
export function getRecipe(id: string): Recipe | undefined {
  return RECIPES.find((recipe) => recipe.id === id);
}

/** Unidades de [itemId] somando todas as pilhas da mochila. */
export function countInBag(inventory: Inventory, itemId: string): number {
  let total: number = 0;
  for (const stack of inventory.bag) if (stack.itemId === itemId) total += stackCount(stack);
  return total;
}

/**
 * Mochila sem [amount] unidades de [itemId], tiradas das últimas pilhas primeiro (a primeira, a "principal", fica);
 * pilha que zera some. `null` se não tem tudo isso.
 */
export function removeFromBag(bag: readonly ItemStack[], itemId: string, amount: number): ItemStack[] | null {
  const result: ItemStack[] = [...bag];
  let left: number = amount;
  for (let i: number = result.length - 1; i >= 0 && left > 0; i--) {
    const stack: ItemStack | undefined = result[i];
    if (stack === undefined || stack.itemId !== itemId) continue;
    const taken: number = Math.min(left, stackCount(stack));
    left -= taken;
    if (taken === stackCount(stack)) result.splice(i, 1);
    else result[i] = { ...stack, count: stackCount(stack) - taken };
  }
  return left > 0 ? null : result;
}

/** Quantas vezes dá para fazer [recipe] com o que está na mochila (só ingredientes; o espaço é conferido no craft). */
export function maxCraftTimes(inventory: Inventory, recipe: Recipe): number {
  let times: number = MAX_CRAFT_TIMES;
  for (const ingredient of recipe.ingredients) times = Math.min(times, Math.floor(countInBag(inventory, ingredient.itemId) / ingredient.amount));
  return times;
}

/** Motivo de recusa de um craft (além dos da mochila). */
export type CraftFailure = "recipe_not_found" | "wrong_station" | "invalid_amount" | "not_enough_materials" | "bag_full";

/** Resultado de um craft: inventário novo e quanto saiu, ou o motivo (nada muda). */
export type CraftResult =
  | { readonly ok: true; readonly inventory: Inventory; readonly recipe: Recipe; readonly made: number }
  | { readonly ok: false; readonly reason: CraftFailure };

/**
 * Faz [recipeId] [times] vezes na estação [station]: gasta os ingredientes e põe o resultado na mochila (completando
 * pilhas iguais). Recusa sem mexer em nada se a receita é de outra estação, faltam ingredientes ou não cabe.
 */
export function craft(inventory: Inventory, station: CraftStation, recipeId: string, times: number): CraftResult {
  const recipe: Recipe | undefined = getRecipe(recipeId);
  if (recipe === undefined || getStackable(recipe.output) === undefined) return { ok: false, reason: "recipe_not_found" };
  if (recipe.station !== station) return { ok: false, reason: "wrong_station" };
  if (!Number.isSafeInteger(times) || times < 1 || times > MAX_CRAFT_TIMES) return { ok: false, reason: "invalid_amount" };
  let bag: ItemStack[] | null = [...inventory.bag];
  for (const ingredient of recipe.ingredients) {
    bag = removeFromBag(bag, ingredient.itemId, ingredient.amount * times);
    if (bag === null) return { ok: false, reason: "not_enough_materials" };
  }
  const made: number = recipe.amount * times;
  const after: ItemStack[] | null = mergeIntoBag(bag, [{ uid: newItemUid(), itemId: recipe.output, count: made }], bagCapacityOf(inventory));
  if (after === null) return { ok: false, reason: "bag_full" };
  return { ok: true, inventory: { ...inventory, bag: after }, recipe, made };
}
