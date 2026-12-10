import { getItem } from "../items/catalog.js";
import type { Look } from "../net/protocol.js";

/**
 * Cosméticos da Loja premium ([JOGO-37]): skins de conjunto, skins de arma, auras e rastros. Todos permanentes,
 * guardados na conta (`premium.cosmetics` = o que possui, `premium.wardrobe` = o que está escolhido no Guarda-roupa).
 * Só mudam o visual, nunca atributo. Regras puras: quem guarda a conta e manda as mensagens é o `GameServer`, e quem
 * calcula o visual que todos veem é a `Zone` ({@link effectiveCosmetics}).
 *
 * - **Skin de conjunto**: aparece só com cabeça, peito e pés vestidos do mesmo `ItemDef.set` (a arma não conta).
 * - **Skin de arma**: aparece quando a arma daquele conjunto está na mão (as adagas do Assassino são um par).
 * - **Aura** e **rastro**: só um de cada ativo.
 *
 * ATENÇÃO: ids espelhados em mmo-client/scripts/items/item_models.gd (`_SKIN_FOLDERS`) e
 * mmo-client/scripts/player/cosmetic_effects.gd (auras e rastro).
 */

/** Tipo de cosmético. ATENÇÃO: espelhado em mmo-client/scripts/network/premium_state.gd. */
export type CosmeticKind = "set" | "weapon" | "aura" | "trail";

/** Id de cada cosmético (chave em `premium.cosmetics`, no Guarda-roupa e no `cosmetics` do `look`). */
export type CosmeticId =
  | "skin_set_knight"
  | "skin_set_assassin"
  | "skin_set_ranger"
  | "skin_set_healer"
  | "skin_set_mage"
  | "skin_weapon_knight"
  | "skin_weapon_assassin"
  | "skin_weapon_ranger"
  | "skin_weapon_healer"
  | "skin_weapon_mage"
  | "aura_arcane"
  | "aura_ember"
  | "trail_stardust";

/** Um cosmético do catálogo. */
export interface CosmeticDef {
  readonly id: CosmeticId;
  readonly kind: CosmeticKind;
  /** Conjunto (o `ItemDef.set` do catálogo de itens, ex.: "Cavaleiro") das skins de conjunto e de arma; `null` nas outras. */
  readonly set: string | null;
  /** Nome exibido na Loja e no Guarda-roupa. */
  readonly name: string;
  /** Frase da ficha na Loja. */
  readonly description: string;
  /**
   * `true` = já tem modelo/efeito aprovado no jogo e pode ser vendido. As skins entram uma por vez, conforme o dono
   * aprova cada modelo voxel no `mmo-create` ([CRIA-08]); enquanto `false` não aparece na Loja nem na Vitrine.
   */
  readonly released: boolean;
}

/** Os 5 conjuntos de classe (valores de `ItemDef.set`), na ordem do Guarda-roupa. */
export const COSMETIC_SETS: readonly string[] = ["Cavaleiro", "Assassino", "Atirador", "Curandeiro", "Mago"];

/** Catálogo dos cosméticos, na ordem da Loja (nomes provisórios até o dono aprovar a arte). */
export const COSMETICS: readonly CosmeticDef[] = [
  { id: "skin_set_knight", kind: "set", set: "Cavaleiro", name: "Cavaleiro Real", description: "Skin do conjunto do Cavaleiro (com elmo, peitoral e botas do conjunto vestidos).", released: false },
  { id: "skin_set_assassin", kind: "set", set: "Assassino", name: "Assassino Sombrio", description: "Skin do conjunto do Assassino (com capuz, peito e pés do conjunto vestidos).", released: false },
  { id: "skin_set_ranger", kind: "set", set: "Atirador", name: "Atirador da Mata", description: "Skin do conjunto do Atirador (com capuz, gibão e botas do conjunto vestidos).", released: false },
  { id: "skin_set_healer", kind: "set", set: "Curandeiro", name: "Curandeiro Celeste", description: "Skin do conjunto do Curandeiro (com tiara, manto e sapatilhas do conjunto vestidos).", released: false },
  { id: "skin_set_mage", kind: "set", set: "Mago", name: "Mago Astral", description: "Skin do conjunto do Mago (com chapéu, túnica e sapatilhas do conjunto vestidos).", released: false },
  { id: "skin_weapon_knight", kind: "weapon", set: "Cavaleiro", name: "Espada Real", description: "Skin da espada do Cavaleiro.", released: false },
  { id: "skin_weapon_assassin", kind: "weapon", set: "Assassino", name: "Adagas Sombrias", description: "Skin do par de adagas do Assassino.", released: false },
  { id: "skin_weapon_ranger", kind: "weapon", set: "Atirador", name: "Besta da Mata", description: "Skin da besta do Atirador.", released: false },
  { id: "skin_weapon_healer", kind: "weapon", set: "Curandeiro", name: "Livro Celeste", description: "Skin do livro do Curandeiro.", released: false },
  { id: "skin_weapon_mage", kind: "weapon", set: "Mago", name: "Cajado Astral", description: "Skin do cajado do Mago.", released: false },
  { id: "aura_arcane", kind: "aura", set: null, name: "Aura Arcana", description: "Faíscas azuladas girando em volta do personagem.", released: true },
  { id: "aura_ember", kind: "aura", set: null, name: "Aura de Brasas", description: "Brasas subindo em volta do personagem.", released: true },
  { id: "trail_stardust", kind: "trail", set: null, name: "Rastro Estelar", description: "Pó de estrelas que fica para trás ao andar.", released: true },
];

/** Preço em Diamantes de cada tipo de cosmético (decisão do dono, 2026-12-09). */
export const COSMETIC_PRICES: Readonly<Record<CosmeticKind, number>> = { set: 800, weapon: 400, aura: 600, trail: 400 };

/** Cosmético pelo id; `undefined` = não existe. */
export function getCosmetic(id: string): CosmeticDef | undefined {
  return COSMETICS.find((cosmetic) => cosmetic.id === id);
}

/**
 * O que está escolhido no Guarda-roupa: por conjunto, a skin do conjunto e a da arma (ausente = "Padrão"); e a aura e
 * o rastro ativos (`null` = "Nenhum"). Guardado na conta; a lista do que o jogador **possui** nunca vai para os outros.
 */
export interface Wardrobe {
  /** Conjunto (`ItemDef.set`) → skin de conjunto escolhida. */
  readonly sets: Readonly<Partial<Record<string, CosmeticId>>>;
  /** Conjunto (`ItemDef.set`) → skin de arma escolhida. */
  readonly weapons: Readonly<Partial<Record<string, CosmeticId>>>;
  readonly aura: CosmeticId | null;
  readonly trail: CosmeticId | null;
}

/** Guarda-roupa vazio: tudo "Padrão"/"Nenhum". */
export const EMPTY_WARDROBE: Wardrobe = { sets: {}, weapons: {}, aura: null, trail: null };

/**
 * Visual cosmético que todos veem, já com a regra do conjunto completo aplicada. Só os campos ativos.
 * ATENÇÃO: vai no `PlayerInfo` e no evento `look` (`src/net/protocol.ts`); lido por
 * mmo-client/scripts/network/player_state.gd (`cosmetics`).
 */
export interface EffectiveCosmetics {
  readonly set?: CosmeticId;
  readonly weapon?: CosmeticId;
  readonly aura?: CosmeticId;
  readonly trail?: CosmeticId;
}

/** Conjunto (`ItemDef.set`) do item [itemId]; `null` = nada vestido ou item que não existe. */
function setOf(itemId: string | null): string | null {
  return itemId === null ? null : (getItem(itemId)?.set ?? null);
}

/**
 * Visual efetivo de quem veste [look] com o Guarda-roupa [wardrobe]: a skin de conjunto só quando cabeça, peito e pés
 * são do mesmo conjunto (e há skin escolhida para ele); a de arma pelo conjunto da arma na mão; aura e rastro direto.
 */
export function effectiveCosmetics(look: Look, wardrobe: Wardrobe): EffectiveCosmetics {
  const result: { set?: CosmeticId; weapon?: CosmeticId; aura?: CosmeticId; trail?: CosmeticId } = {};
  const head: string | null = setOf(look.head);
  if (head !== null && head === setOf(look.chest) && head === setOf(look.feet)) {
    const skin: CosmeticId | undefined = wardrobe.sets[head];
    if (skin !== undefined) result.set = skin;
  }
  const hand: string | null = setOf(look.hand);
  if (hand !== null) {
    const skin: CosmeticId | undefined = wardrobe.weapons[hand];
    if (skin !== undefined) result.weapon = skin;
  }
  if (wardrobe.aura !== null) result.aura = wardrobe.aura;
  if (wardrobe.trail !== null) result.trail = wardrobe.trail;
  return result;
}

/** `true` se os dois visuais efetivos são iguais (para só mandar `look` quando muda). */
export function sameCosmetics(a: EffectiveCosmetics, b: EffectiveCosmetics): boolean {
  return a.set === b.set && a.weapon === b.weapon && a.aura === b.aura && a.trail === b.trail;
}

/**
 * Pedido de mudança no Guarda-roupa: [kind] e, nas skins, o [set] (conjunto); [cosmeticId] `null` = "Padrão"/"Nenhum".
 */
export interface WardrobeRequest {
  readonly kind: CosmeticKind;
  readonly set: string | null;
  readonly cosmeticId: string | null;
}

/** Motivo de recusa de uma mudança no Guarda-roupa. */
export type WardrobeFailure = "cosmetic_not_owned" | "cosmetic_wrong_set";

/**
 * Aplica [request] ao Guarda-roupa [wardrobe], conferindo com o que o jogador possui ([owned]): só o que possui, do
 * tipo e do conjunto certos. `null` volta ao "Padrão" (skins) ou "Nenhum" (aura/rastro).
 */
export function changeWardrobe(wardrobe: Wardrobe, owned: readonly CosmeticId[], request: WardrobeRequest): Wardrobe | WardrobeFailure {
  const isSkin: boolean = request.kind === "set" || request.kind === "weapon";
  if (isSkin && (request.set === null || !COSMETIC_SETS.includes(request.set))) return "cosmetic_wrong_set";
  let chosen: CosmeticId | null = null;
  if (request.cosmeticId !== null) {
    const def: CosmeticDef | undefined = getCosmetic(request.cosmeticId);
    if (def === undefined || !owned.includes(def.id)) return "cosmetic_not_owned";
    if (def.kind !== request.kind || (isSkin && def.set !== request.set)) return "cosmetic_wrong_set";
    chosen = def.id;
  }
  switch (request.kind) {
    case "aura":
      return { ...wardrobe, aura: chosen };
    case "trail":
      return { ...wardrobe, trail: chosen };
    case "set":
    case "weapon": {
      const key: "sets" | "weapons" = request.kind === "set" ? "sets" : "weapons";
      const next: Partial<Record<string, CosmeticId>> = { ...wardrobe[key] };
      const set: string = request.set ?? "";
      if (chosen === null) delete next[set];
      else next[set] = chosen;
      return { ...wardrobe, [key]: next };
    }
  }
}

/** Lê o Guarda-roupa guardado; só mantém o que o jogador possui ([owned]) e no lugar certo. Estragado = vazio. */
export function readWardrobe(raw: unknown, owned: readonly CosmeticId[]): Wardrobe {
  if (typeof raw !== "object" || raw === null) return EMPTY_WARDROBE;
  const pick = (kind: CosmeticKind, value: unknown, set: string | null): CosmeticId | null => {
    const def: CosmeticDef | undefined = typeof value === "string" ? getCosmetic(value) : undefined;
    return def !== undefined && def.kind === kind && def.set === set && owned.includes(def.id) ? def.id : null;
  };
  const readMap = (kind: "set" | "weapon", value: unknown): Partial<Record<string, CosmeticId>> => {
    const result: Partial<Record<string, CosmeticId>> = {};
    if (typeof value !== "object" || value === null) return result;
    for (const set of COSMETIC_SETS) {
      const id: CosmeticId | null = pick(kind, Reflect.get(value, set), set);
      if (id !== null) result[set] = id;
    }
    return result;
  };
  return {
    sets: readMap("set", Reflect.get(raw, "sets")),
    weapons: readMap("weapon", Reflect.get(raw, "weapons")),
    aura: pick("aura", Reflect.get(raw, "aura"), null),
    trail: pick("trail", Reflect.get(raw, "trail"), null),
  };
}

/** Lê a lista de cosméticos possuídos; ids que não existem mais somem, sem repetição. */
export function readOwnedCosmetics(raw: unknown): CosmeticId[] {
  if (!Array.isArray(raw)) return [];
  const result: CosmeticId[] = [];
  for (const value of raw) {
    const def: CosmeticDef | undefined = typeof value === "string" ? getCosmetic(value) : undefined;
    if (def !== undefined && !result.includes(def.id)) result.push(def.id);
  }
  return result;
}
