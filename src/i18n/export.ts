import { ITEMS, MONSTER_ABILITIES, SET_PROFILES, UNARMED_ATTACK, type AbilityDef } from "../items/catalog.js";
import { STACKABLES } from "../items/stackables.js";
import { PREMIUM_PACKS, PREMIUM_PRODUCTS } from "../premium/premium.js";
import { WORLD_MAPS } from "../zones/world.js";
import { TEST_NPCS } from "../zones/zones.js";
import { MESSAGES, type MessageKey } from "./messages.js";
import { placeholdersOf } from "./text.js";

/**
 * O que o cliente precisa do servidor para traduzir ([INFRA-15], [CLI-16]): as frases (chave → marcadores e
 * português) e o catálogo (chave → português) dos nomes que chegam por id. Gerado por `npm run i18n:export`
 * (`scripts/exportI18nKeys.ts`) em `mmo-client/i18n/server_keys.json`.
 *
 * Chaves do catálogo: `item.<id>.name|desc` (vestíveis, materiais e poções), `ability.<id>.name|desc`,
 * `set.<Conjunto>`, `map.<id>.name`, `npc.<kind>.name`, `product.<id>.name|desc`, `pack.<id>.name`.
 * ATENÇÃO: o cliente monta as mesmas chaves em mmo-client/scripts/i18n/i18n.gd (`item_name`, `ability_name`…).
 */
export interface ServerKeys {
  readonly messages: Readonly<Record<string, { readonly params: readonly string[]; readonly pt: string }>>;
  readonly catalog: Readonly<Record<string, string>>;
}

/** Monta o {@link ServerKeys} atual (ordenado, para o arquivo não mudar à toa). */
export function buildServerKeys(): ServerKeys {
  const messages: Record<string, { readonly params: readonly string[]; readonly pt: string }> = {};
  for (const key of Object.keys(MESSAGES).sort() as MessageKey[]) {
    const pt: string = MESSAGES[key];
    messages[key] = { params: placeholdersOf(pt), pt };
  }
  const catalog: Record<string, string> = {};
  const put = (key: string, text: string): void => {
    if (text !== "" && catalog[key] === undefined) catalog[key] = text;
  };
  const putAbility = (ability: AbilityDef | null): void => {
    if (ability === null) return;
    put(`ability.${ability.id}.name`, ability.title);
    put(`ability.${ability.id}.desc`, ability.description);
  };
  for (const item of Object.values(ITEMS)) {
    put(`item.${item.id}.name`, item.name);
    put(`item.${item.id}.desc`, item.description);
    put(`set.${item.set}`, item.set);
    putAbility(item.basicAttack);
    for (const ability of item.abilities) putAbility(ability);
  }
  for (const set of Object.keys(SET_PROFILES)) put(`set.${set}`, set);
  for (const stack of Object.values(STACKABLES)) {
    put(`item.${stack.id}.name`, stack.name);
    put(`item.${stack.id}.desc`, stack.description);
  }
  putAbility(UNARMED_ATTACK);
  for (const ability of Object.values(MONSTER_ABILITIES)) putAbility(ability);
  for (const map of WORLD_MAPS) {
    put(`map.${map.id}.name`, map.name);
    put(`npc.${map.id}_melee.name`, map.monster.meleeName);
    put(`npc.${map.id}_ranged.name`, map.monster.rangedName);
    put(`npc.${map.id}_boss.name`, map.bossName);
  }
  for (const npc of TEST_NPCS) put(`npc.${npc.kind ?? npc.id.replace(/_\d+$/, "")}.name`, npc.name);
  for (const product of PREMIUM_PRODUCTS) {
    put(`product.${product.id}.name`, product.name);
    put(`product.${product.id}.desc`, product.description);
  }
  for (const pack of PREMIUM_PACKS) put(`pack.${pack.id}.name`, `${pack.diamonds} Diamantes`);
  const sorted: Record<string, string> = Object.fromEntries(Object.entries(catalog).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { messages, catalog: sorted };
}
