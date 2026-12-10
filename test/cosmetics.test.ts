import assert from "assert";

import { EMPTY_WARDROBE, changeWardrobe, effectiveCosmetics, type CosmeticId, type Wardrobe } from "../src/premium/cosmetics.js";
import { UNARMED_ATTACK } from "../src/items/catalog.js";
import { NO_LOOK, Zone, type ZoneMember } from "../src/zones/Zone.js";
import type { Look } from "../src/net/protocol.js";

/** Cosméticos e Guarda-roupa ([JOGO-37]): regra do conjunto completo e escolha só do que possui. */

const KNIGHT: Look = { hand: "knight_sword", head: "knight_helm", chest: "knight_plate", feet: "knight_greaves" };
const KNIGHT_SKINS: Wardrobe = { ...EMPTY_WARDROBE, sets: { Cavaleiro: "skin_set_knight" }, weapons: { Cavaleiro: "skin_weapon_knight" } };

describe("Cosméticos (regras)", () => {
  it("cabeça + peito + pés do mesmo conjunto = skin do conjunto", () => {
    assert.deepStrictEqual(effectiveCosmetics(KNIGHT, KNIGHT_SKINS), { set: "skin_set_knight", weapon: "skin_weapon_knight" });
  });

  it("faltou uma peça ou é de outro conjunto = sem skin de conjunto; a arma não conta", () => {
    assert.strictEqual(effectiveCosmetics({ ...KNIGHT, feet: null }, KNIGHT_SKINS).set, undefined);
    assert.strictEqual(effectiveCosmetics({ ...KNIGHT, head: "mage_hat" }, KNIGHT_SKINS).set, undefined);
    assert.strictEqual(effectiveCosmetics({ ...KNIGHT, hand: null }, KNIGHT_SKINS).set, "skin_set_knight", "sem arma ainda vale");
    assert.deepStrictEqual(effectiveCosmetics(KNIGHT, EMPTY_WARDROBE), {}, "sem skin escolhida");
  });

  it("skin de arma vai pelo conjunto da arma na mão (adagas do Assassino em par)", () => {
    const wardrobe: Wardrobe = { ...EMPTY_WARDROBE, weapons: { Assassino: "skin_weapon_assassin" } };
    assert.strictEqual(effectiveCosmetics({ ...NO_LOOK, hand: "assassin_daggers" }, wardrobe).weapon, "skin_weapon_assassin");
    assert.strictEqual(effectiveCosmetics({ ...NO_LOOK, hand: "knight_sword" }, wardrobe).weapon, undefined);
  });

  it("Guarda-roupa: só o que possui, do conjunto certo; null = Padrão", () => {
    const owned: CosmeticId[] = ["skin_set_knight", "aura_arcane"];
    assert.strictEqual(changeWardrobe(EMPTY_WARDROBE, owned, { kind: "set", set: "Cavaleiro", cosmeticId: "skin_set_mage" }), "cosmetic_not_owned");
    assert.strictEqual(changeWardrobe(EMPTY_WARDROBE, owned, { kind: "set", set: "Mago", cosmeticId: "skin_set_knight" }), "cosmetic_wrong_set");
    assert.strictEqual(changeWardrobe(EMPTY_WARDROBE, owned, { kind: "weapon", set: "Cavaleiro", cosmeticId: "skin_set_knight" }), "cosmetic_wrong_set");
    assert.strictEqual(changeWardrobe(EMPTY_WARDROBE, owned, { kind: "set", set: "Inexistente", cosmeticId: null }), "cosmetic_wrong_set");
    const chosen = changeWardrobe(EMPTY_WARDROBE, owned, { kind: "set", set: "Cavaleiro", cosmeticId: "skin_set_knight" });
    assert.ok(typeof chosen !== "string");
    assert.deepStrictEqual(chosen.sets, { Cavaleiro: "skin_set_knight" });
    const back = changeWardrobe(chosen, owned, { kind: "set", set: "Cavaleiro", cosmeticId: null });
    assert.ok(typeof back !== "string");
    assert.deepStrictEqual(back.sets, {});
  });

  it("aura e rastro: um de cada, trocar substitui", () => {
    const owned: CosmeticId[] = ["aura_arcane", "aura_ember", "trail_stardust"];
    const one = changeWardrobe(EMPTY_WARDROBE, owned, { kind: "aura", set: null, cosmeticId: "aura_arcane" });
    assert.ok(typeof one !== "string");
    const two = changeWardrobe(one, owned, { kind: "aura", set: null, cosmeticId: "aura_ember" });
    assert.ok(typeof two !== "string");
    assert.strictEqual(two.aura, "aura_ember");
    assert.strictEqual(changeWardrobe(two, owned, { kind: "trail", set: null, cosmeticId: "aura_arcane" }), "cosmetic_wrong_set");
  });

  it("Zone: look com cosmetics só quando o visual efetivo muda", () => {
    const zone = new Zone({ id: "test", halfSize: 50, maxPlayers: 10, spawnRadius: 2, pvp: false, moveBuffer: 1, dummies: [] });
    const events: unknown[][] = [];
    const watcher: ZoneMember = {
      id: "b",
      name: "B",
      send: (text: string): void => {
        const message: unknown = JSON.parse(text);
        if (typeof message !== "object" || message === null || Reflect.get(message, "type") !== "snapshot") return;
        const list: unknown = Reflect.get(Reflect.get(message, "data") ?? {}, "events");
        if (Array.isArray(list)) events.push(list.filter((e: unknown) => typeof e === "object" && e !== null && Reflect.get(e, "type") === "look"));
      },
    };
    const a: ZoneMember = { id: "a", name: "A", wardrobe: KNIGHT_SKINS, send: (): void => {} };
    const joined = zone.join(watcher);
    assert.ok(joined.status === "joined");
    const ra = zone.join(a, undefined, UNARMED_ATTACK, new Map(), KNIGHT);
    assert.ok(ra.status === "joined");
    assert.deepStrictEqual(ra.players.find((p) => p.id === "a")?.cosmetics, { set: "skin_set_knight", weapon: "skin_weapon_knight" });
    // Tirou o elmo: a skin do conjunto some para todos.
    zone.setLoadout("a", UNARMED_ATTACK, new Map(), { ...KNIGHT, head: null });
    zone.tick();
    assert.deepStrictEqual(events.at(-1), [{ type: "look", id: "a", look: { ...KNIGHT, head: null }, cosmetics: { weapon: "skin_weapon_knight" } }]);
    // Escolher a skin de outro conjunto (não vestido) não muda o que os outros veem.
    zone.setWardrobe("a", { ...KNIGHT_SKINS, sets: { Cavaleiro: "skin_set_knight", Mago: "skin_set_mage" } });
    zone.tick();
    assert.deepStrictEqual(events.at(-1), []);
    // Aura nova: muda.
    zone.setWardrobe("a", { ...KNIGHT_SKINS, aura: "aura_arcane" });
    zone.tick();
    const last: unknown[] | undefined = events.at(-1);
    assert.strictEqual(last?.length, 1);
    assert.deepStrictEqual(Reflect.get(last?.[0] ?? {}, "cosmetics"), { weapon: "skin_weapon_knight", aura: "aura_arcane" });
  });
});
