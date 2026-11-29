/**
 * Raridade dos itens que caem ([JOGO-31], passo 5 do [ROAD-07], skill `rpg`). Sorteada quando o item cai do baú de
 * acampamento ([JOGO-19], `src/items/loot.ts`); dá mais pontos de atributo. Itens da loja, do início e de presentes
 * são comuns. Guardada no item (`ItemStack.rarity`; ausente = comum) e vai para o cliente no `ItemView.rarity`
 * (cor do nome e da moldura).
 *
 * ATENÇÃO: os ids são espelhados no cliente em `mmo-client/scripts/items/item_rarity.gd`.
 */

/** Raridades, da mais comum para a mais rara. */
export const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"] as const;

export type Rarity = (typeof RARITIES)[number];

/** Peso de cada raridade no sorteio (somam 100: 60% comum, 25% incomum, 10% raro, 4% épico, 1% lendário). */
export const RARITY_WEIGHTS: Readonly<Record<Rarity, number>> = { common: 60, uncommon: 25, rare: 10, epic: 4, legendary: 1 };

/**
 * Sorteios de atributo por nível do item (o comum faz 1 por nível, como antes da raridade): o incomum 25% a mais, o
 * raro 50%, o épico o dobro e o lendário o triplo.
 */
export const RARITY_ROLL_FACTOR: Readonly<Record<Rarity, number>> = { common: 1, uncommon: 1.25, rare: 1.5, epic: 2, legendary: 3 };

/** Sorteios extras fixos (item de nível 0 também fica melhor que um comum). */
export const RARITY_BONUS_ROLLS: Readonly<Record<Rarity, number>> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 5 };

/** Nome em português (só para logs e testes; o cliente tem os próprios textos). */
export const RARITY_NAMES: Readonly<Record<Rarity, string>> = {
  common: "Comum",
  uncommon: "Incomum",
  rare: "Raro",
  epic: "Épico",
  legendary: "Lendário",
};

export function isRarity(value: unknown): value is Rarity {
  return typeof value === "string" && (RARITIES as readonly string[]).includes(value);
}

/** Sorteia uma raridade pelos {@link RARITY_WEIGHTS} com um número de 0 a 1 (exclusivo). */
export function pickRarity(roll: number): Rarity {
  const total: number = RARITIES.reduce((sum, id) => sum + RARITY_WEIGHTS[id], 0);
  let left: number = Math.min(Math.max(roll, 0), 0.999999) * total;
  for (const id of RARITIES) {
    left -= RARITY_WEIGHTS[id];
    if (left < 0) return id;
  }
  return "common";
}

/** Sorteio do baú: chefe sorteia duas vezes e fica com a melhor. */
export function rollRarity(random: () => number, boss: boolean): Rarity {
  const first: Rarity = pickRarity(random());
  if (!boss) return first;
  const second: Rarity = pickRarity(random());
  return RARITIES.indexOf(second) > RARITIES.indexOf(first) ? second : first;
}

/** Quantos sorteios de atributo um item de `level` e `rarity` recebe ao cair. */
export function rarityRolls(level: number, rarity: Rarity): number {
  return Math.round(Math.max(0, level) * RARITY_ROLL_FACTOR[rarity]) + RARITY_BONUS_ROLLS[rarity];
}

/** Lê do banco (não confiável): raridade conhecida e diferente de comum, senão `undefined` (= comum). */
export function readRarity(raw: unknown): Rarity | undefined {
  return isRarity(raw) && raw !== "common" ? raw : undefined;
}
