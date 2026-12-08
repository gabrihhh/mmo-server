/**
 * Itens empilháveis ([JOGO-34]): materiais (areia, vidro, cogumelos) e poções. Diferente das peças de `catalog.ts`,
 * não se vestem, não têm nível nem atributos e várias unidades iguais ocupam **uma vaga** (`ItemStack.count`, até
 * {@link MAX_STACK}). Fonte da verdade dos empilháveis.
 *
 * ATENÇÃO: ids e nomes aparecem no cliente pelo `ItemView` (`kind`, `count`, `maxStack`), lido em
 * `mmo-client/scripts/items/inventory_state.gd`.
 */

/** Unidades máximas numa vaga (mochila, Armazém, anúncio do Mercado). */
export const MAX_STACK = 99;

/** Tipo de empilhável: material de craft ou poção (bebe pela carta de consumível). */
export type StackableKind = "material" | "potion";

/** O que a poção recupera ao ser bebida. */
export type PotionResource = "hp" | "mana";

/** Efeito de uma poção: recupera uma fração do máximo na hora, com recarga própria do tipo. */
export interface PotionEffect {
  readonly resource: PotionResource;
  /** Fração do máximo recuperada na hora (0,3 = 30% da vida ou mana máxima). */
  readonly fraction: number;
  /** Recarga (segundos) depois de beber; vida e mana têm recargas separadas. */
  readonly cooldown: number;
}

/** Definição de um item empilhável. */
export interface StackableDef {
  readonly id: string;
  /** Nome exibido. */
  readonly name: string;
  /** Frase curta (português) na ficha do item. */
  readonly description: string;
  readonly kind: StackableKind;
  /** Só poções. */
  readonly potion: PotionEffect | null;
}

/** Todos os empilháveis, por id. */
export const STACKABLES: Readonly<Record<string, StackableDef>> = {
  sand: { id: "sand", name: "Areia", description: "Areia fina da praia. Na Fornalha do Ferreiro, 2 viram 1 vidro.", kind: "material", potion: null },
  glass: { id: "glass", name: "Vidro", description: "Frasco de vidro. Na Bancada de alquimia, vira poção com um cogumelo.", kind: "material", potion: null },
  red_mushroom: { id: "red_mushroom", name: "Cogumelo vermelho", description: "Cresce perto das árvores. Vira poção de vida na Bancada de alquimia.", kind: "material", potion: null },
  blue_mushroom: { id: "blue_mushroom", name: "Cogumelo azul", description: "Cresce perto das árvores. Vira poção de mana na Bancada de alquimia.", kind: "material", potion: null },
  health_potion: {
    id: "health_potion",
    name: "Poção de vida",
    description: "Recupera 30% da vida máxima na hora.",
    kind: "potion",
    potion: { resource: "hp", fraction: 0.3, cooldown: 20 },
  },
  mana_potion: {
    id: "mana_potion",
    name: "Poção de mana",
    description: "Recupera 30% da mana máxima na hora.",
    kind: "potion",
    potion: { resource: "mana", fraction: 0.3, cooldown: 20 },
  },
};

/** O empilhável [itemId], ou `undefined` se não for empilhável (peça de equipamento ou id desconhecido). */
export function getStackable(itemId: string): StackableDef | undefined {
  return Object.hasOwn(STACKABLES, itemId) ? STACKABLES[itemId] : undefined;
}
