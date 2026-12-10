import assert from "assert";

import { attributeEffects, diminishing, monsterDefense, penetrate, readPoints, sumPoints, NO_EFFECTS } from "../src/items/attributes.js";
import { attributeEffectsOf, lookLevelsOf, readInventory, type Inventory } from "../src/items/inventory.js";
import { typicalAttributesOfItem, upgradeAttributesOf, upgradeChance, upgradeCost, upgradeItem } from "../src/items/upgrade.js";
import { inventoryView } from "../src/items/view.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import type { Progress } from "../src/progression/level.js";
import { keepAttacking, attackFor } from "./helpers.js";

/** Membro falso: guarda o progresso salvo e os eventos do último snapshot. */
class Member implements ZoneMember {
  readonly name: string;
  saved: Progress | null = null;
  events: Array<Record<string, unknown>> = [];
  constructor(readonly id: string) {
    this.name = id;
  }
  send(text: string): void {
    const decoded: unknown = JSON.parse(text);
    if (typeof decoded !== "object" || decoded === null || Reflect.get(decoded, "type") !== "snapshot") return;
    const events: unknown = Reflect.get(Reflect.get(decoded, "data") as object, "events");
    if (Array.isArray(events)) this.events.push(...events.filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null));
  }
  onProgress(progress: Progress): void {
    this.saved = progress;
  }
}

/** Uma espada longa (Cavaleiro: defesa, vida, dano, roubo de vida) vestida e um cajado arcano na mochila. */
function inventory(): Inventory {
  return {
    equipped: { hand: { uid: "sword", itemId: "knight_sword" }, head: null, chest: null, feet: null },
    bag: [{ uid: "staff", itemId: "arcane_staff" }],
    grants: ["sets_v1", "sets_v2"],
  };
}

const SWORD: AbilityDef = ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK;

describe("ferreiro: melhoria de itens ([JOGO-16])", () => {
  it("preço: 50 no +0 e 10% a mais por nível; chance: 100% até o +5, depois × 0,9 por nível, piso de 1%", () => {
    assert.strictEqual(upgradeCost(0), 50);
    assert.strictEqual(upgradeCost(1), 55);
    assert.strictEqual(upgradeCost(10), 130);
    assert.strictEqual(upgradeChance(0), 1);
    assert.strictEqual(upgradeChance(4), 1, "4 → 5 ainda é seguro");
    assert.ok(Math.abs(upgradeChance(5) - 0.9) < 1e-12, "5 → 6 = 90%");
    assert.ok(Math.abs(upgradeChance(9) - 0.9 ** 5) < 1e-12, "+10 ≈ 59%");
    assert.strictEqual(upgradeChance(500), 0.01, "nunca menos que 1%");
  });

  it("atributo novo dá +1, reforçar dá +2; sobe o nível; vale vestido e na mochila", () => {
    const first = upgradeItem(inventory(), "sword", "damage", 1000, 0);
    assert.ok(first.ok && first.success);
    assert.deepStrictEqual(first.inventory.equipped.hand, { uid: "sword", itemId: "knight_sword", level: 1, attrs: { damage: 1 } });
    const second = upgradeItem(first.inventory, "sword", "damage", 1000, 0);
    assert.ok(second.ok && second.success);
    assert.deepStrictEqual(second.stack.attrs, { damage: 3 });
    assert.strictEqual(second.stack.level, 2);
    assert.strictEqual(second.cost, upgradeCost(1));
    const third = upgradeItem(second.inventory, "sword", "defense", 1000, 0);
    assert.ok(third.ok);
    assert.deepStrictEqual(third.stack.attrs, { damage: 3, defense: 1 }, "sem limite de atributos");
    const bag = upgradeItem(inventory(), "staff", "crit", 1000, 0);
    assert.ok(bag.ok && bag.success);
    assert.strictEqual(bag.inventory.bag[0]?.level, 1);
  });

  it("falha: cobra, mas item e nível ficam iguais; recusas não cobram", () => {
    const high: Inventory = { ...inventory(), equipped: { ...inventory().equipped, hand: { uid: "sword", itemId: "knight_sword", level: 9, attrs: { damage: 5 } } } };
    const failed = upgradeItem(high, "sword", "damage", 1000, 0.99);
    assert.ok(failed.ok && !failed.success);
    assert.strictEqual(failed.cost, upgradeCost(9));
    assert.strictEqual(failed.inventory, high, "nada mudou");
    assert.deepStrictEqual(upgradeItem(inventory(), "nada", "damage", 1000, 0), { ok: false, reason: "item_not_found" });
    assert.deepStrictEqual(upgradeItem(inventory(), "sword", "healing", 1000, 0), { ok: false, reason: "invalid_attribute" }, "a espada não cura: Cura só em peça que cura");
    const life = upgradeItem(inventory(), "sword", "health", 1000, 0);
    assert.ok(life.ok && life.success, "fora Cura/Escudo, qualquer atributo vale em qualquer peça (vida na espada)");
    assert.deepStrictEqual(upgradeItem(inventory(), "sword", "damage", 49, 0), { ok: false, reason: "not_enough_gold" });
  });

  it("ferreiro: todos os atributos em qualquer peça (Cura só se cura, Escudo só se protege), típicos primeiro", () => {
    const list = upgradeAttributesOf({ uid: "d", itemId: "assassin_daggers" });
    assert.strictEqual(list.length, 10, "12 menos Cura e Escudo (as adagas não curam nem protegem)");
    assert.ok(!list.includes("healing") && !list.includes("shield"));
    assert.ok(list.includes("healingReceived") && list.includes("armorPen"));
    const tome = upgradeAttributesOf({ uid: "t", itemId: "healer_tome" });
    assert.ok(tome.includes("healing") && tome.includes("shield"), "o Livro cura e dá escudo");
    const plate = upgradeAttributesOf({ uid: "p", itemId: "knight_plate" });
    assert.ok(plate.includes("shield") && !plate.includes("healing"), "armadura do Cavaleiro: escudo sim, cura não");
    assert.deepStrictEqual(typicalAttributesOfItem("healer_circlet"), ["mana", "cooldown"], "sorteio da tiara sem Cura/Escudo");
    assert.deepStrictEqual(list.slice(0, 4), ["damage", "crit", "attackSpeed", "lifesteal"]);
    assert.strictEqual(new Set(list).size, 10, "sem repetir");
    assert.deepStrictEqual(upgradeAttributesOf({ uid: "x", itemId: "nao_existe" }), []);
  });

  it("penetração tira pontos da Defesa (nunca passa dela); monstro tem Defesa pelo nível", () => {
    assert.strictEqual(penetrate(0, 0.5), 0, "sem defesa continua sem");
    assert.strictEqual(penetrate(0.3, 0), 0.3, "sem penetração continua igual");
    const d: number = diminishing(100);
    assert.ok(Math.abs(penetrate(d, 0.5) - diminishing(50)) < 1e-9, "50% de penetração = metade dos pontos");
    assert.strictEqual(monsterDefense(0), 0);
    assert.ok(Math.abs(monsterDefense(10) - diminishing(10)) < 1e-9);
    const e = attributeEffects(sumPoints([{ healingReceived: 10, armorPen: 100 }]));
    assert.ok(Math.abs(e.healingReceived - 0.1) < 1e-9, "cura recebida +1% por ponto");
    assert.ok(Math.abs(e.armorPen - diminishing(100)) < 1e-9, "penetração com retorno decrescente");
  });

  it("atributos: +1% sem teto; defesa/recarga/crítico/roubo com retorno decrescente; soma do vestido", () => {
    assert.strictEqual(diminishing(0), 0);
    assert.ok(Math.abs(diminishing(200) - 0.5) < 1e-12);
    assert.ok(diminishing(100000) < 1);
    const effects = attributeEffects(sumPoints([{ damage: 3, crit: 200 }, { damage: 2 }]));
    assert.ok(Math.abs(effects.damage - 0.05) < 1e-12);
    assert.ok(Math.abs(effects.crit - 0.5) < 1e-12);
    assert.deepStrictEqual(readPoints({ damage: 2, crit: -1, foo: 3, mana: 1.5 }), { damage: 2 });
    const upgraded: Inventory = { ...inventory(), equipped: { ...inventory().equipped, hand: { uid: "sword", itemId: "knight_sword", level: 2, attrs: { health: 3 } } } };
    assert.ok(Math.abs(attributeEffectsOf(upgraded).health - 0.03) < 1e-12);
    assert.deepStrictEqual(attributeEffectsOf(inventory()), NO_EFFECTS);
  });

  it("banco e cliente: item +0 continua { uid, itemId }; melhorado guarda nível/atributos; a ficha leva preço e chance", () => {
    const read = readInventory({ equipped: { hand: { uid: "s", itemId: "knight_sword", level: 3, attrs: { damage: 5, foo: 1 } } }, bag: [{ uid: "b", itemId: "arcane_staff" }], grants: ["sets_v1", "sets_v2"] });
    assert.deepStrictEqual(read.equipped.hand, { uid: "s", itemId: "knight_sword", level: 3, attrs: { damage: 5 } });
    assert.deepStrictEqual(read.bag[0], { uid: "b", itemId: "arcane_staff" });
    const view = inventoryView(read).equipped.hand;
    assert.ok(view !== null);
    assert.strictEqual(view.level, 3);
    assert.deepStrictEqual(view.upgradeAttributes.slice(0, 4), ["defense", "health", "damage", "lifesteal"], "típicos do Cavaleiro primeiro");
    assert.strictEqual(view.upgradeAttributes.length, 10, "e depois todos os outros");
    assert.strictEqual(view.upgradeCost, upgradeCost(3));
    assert.strictEqual(view.upgradeChance, 1);
  });
});

describe("ferreiro na zona e atributos no combate ([JOGO-16])", () => {
  const blacksmith: DummyConfig = { id: "blacksmith", name: "Ferreiro", x: 0, z: 0, behavior: { kind: "blacksmith" } };
  const bag: DummyConfig = { id: "bag", name: "Saco", x: 0, z: -1.5, behavior: { kind: "dummy" }, maxHp: 100000 };

  function zone(dummies: DummyConfig[]): Zone {
    return new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false, dummies });
  }

  it("só melhora perto do ferreiro; cobra as moedas do progresso e salva", () => {
    const z = zone([blacksmith]);
    const near = new Member("near");
    const far = new Member("far");
    z.join(near, { x: 2, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, { level: 0, xp: 0, gold: 120 });
    z.join(far, { x: 20, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, { level: 0, xp: 0, gold: 120 });
    z.random = (): number => 0;
    assert.deepStrictEqual(z.upgradeItem("far", inventory(), "sword", "damage"), { ok: false, reason: "too_far" });
    const result = z.upgradeItem("near", inventory(), "sword", "damage");
    assert.ok(result.ok && result.success);
    assert.strictEqual(near.saved?.gold, 70, "120 − 50");
    const again = z.upgradeItem("near", result.inventory, "sword", "damage");
    assert.ok(again.ok);
    assert.strictEqual(near.saved?.gold, 15, "70 − 55");
    assert.deepStrictEqual(z.upgradeItem("near", again.inventory, "sword", "damage"), { ok: false, reason: "not_enough_gold" });
  });

  it("loja do ferreiro ([JOGO-23]): só perto; compra cobra e venda paga no progresso", () => {
    const z = zone([blacksmith]);
    const near = new Member("near");
    const far = new Member("far");
    z.join(near, { x: 2, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, { level: 0, xp: 0, gold: 600 });
    z.join(far, { x: 20, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, { level: 0, xp: 0, gold: 600 });
    assert.deepStrictEqual(z.shopTrade("far", inventory(), "buy", "knight_sword"), { ok: false, reason: "too_far" });
    const bought = z.shopTrade("near", inventory(), "buy", "knight_sword");
    assert.ok(bought.ok);
    assert.strictEqual(near.saved?.gold, 540, "600 − 60");
    const uid: string = bought.inventory.bag.at(-1)?.uid ?? "";
    const sold = z.shopTrade("near", bought.inventory, "sell", uid);
    assert.ok(sold.ok);
    assert.strictEqual(near.saved?.gold, 552, "540 + 20% de 60");
  });

  it("armazém ([JOGO-26]): só perto do baú; aba comprada desconta as moedas", () => {
    const storage: DummyConfig = { id: "storage", name: "Armazém", x: 0, z: 10, behavior: { kind: "storage" } };
    const z = zone([blacksmith, storage]);
    const near = new Member("near");
    z.join(near, { x: 0, y: 0, z: 8, rotY: 0 }, SWORD, new Map(), undefined, 0, { level: 0, xp: 0, gold: 6000 });
    const put = z.storageAction("near", inventory(), "put", "staff");
    assert.ok(put.ok);
    const tab = z.storageAction("near", put.inventory, "buyTab", "");
    assert.ok(tab.ok);
    assert.strictEqual(near.saved?.gold, 1000, "6000 − 5000");
    const far = new Member("far");
    z.join(far, { x: 2, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, { level: 0, xp: 0, gold: 0 });
    assert.deepStrictEqual(z.storageAction("far", inventory(), "put", "staff"), { ok: false, reason: "too_far" }, "perto do ferreiro não vale");
  });

  it("ferreiro não é alvo nem leva dano", () => {
    const z = zone([blacksmith]);
    const a = new Member("a");
    z.join(a, { x: 0, y: 0, z: 1.5, rotY: 0 }, SWORD);
    attackFor(z, "a", "blacksmith", 40);
    assert.ok(!a.events.some((e) => e["type"] === "damage" && e["target"] === "blacksmith"));
  });

  it("dano e crítico aumentam o golpe (crit no evento)", () => {
    const plain = zone([bag]);
    const a = new Member("a");
    plain.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    keepAttacking(plain, "a", "bag");
    for (let i = 0; i < 40 && !a.events.some((e) => e["type"] === "damage"); i++) plain.tick();
    const base: unknown = a.events.find((e) => e["type"] === "damage")?.["amount"];
    assert.ok(typeof base === "number" && base > 0);

    const strong = zone([bag]);
    const b = new Member("b");
    strong.random = (): number => 0; // sempre crítico
    strong.join(b, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, undefined, {
      ...NO_EFFECTS,
      damage: 0.1,
      crit: 0.5,
      lifesteal: 0.5,
    });
    keepAttacking(strong, "b", "bag");
    for (let i = 0; i < 40 && !b.events.some((e) => e["type"] === "damage"); i++) strong.tick();
    const hit = b.events.find((e) => e["type"] === "damage");
    assert.ok(hit !== undefined);
    assert.strictEqual(hit["crit"], true);
    assert.ok(Math.abs(Number(hit["amount"]) - Math.round(base * 1.1 * 1.5 * 10) / 10) < 0.11, `crítico × 1,5 e +10% (${String(hit["amount"])})`);
  });

  it("o nível das peças vestidas vai junto da aparência para todos (brilho, [JOGO-17])", () => {
    const upgraded: Inventory = { ...inventory(), equipped: { ...inventory().equipped, hand: { uid: "sword", itemId: "knight_sword", level: 7, attrs: { damage: 9 } } } };
    assert.deepStrictEqual(lookLevelsOf(upgraded), { hand: 7 });
    assert.deepStrictEqual(lookLevelsOf(inventory()), {});
    const z = zone([bag]);
    const a = new Member("a");
    const b = new Member("b");
    z.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    z.join(b, { x: 1, y: 0, z: 0, rotY: 0 }, SWORD);
    const look = { hand: "knight_sword", head: null, chest: null, feet: null };
    z.setLoadout("a", SWORD, new Map(), look, 0, NO_EFFECTS, { hand: 7 });
    z.tick();
    const event = b.events.find((e) => e["type"] === "look" && e["id"] === "a");
    assert.ok(event !== undefined);
    assert.deepStrictEqual(event["levels"], { hand: 7 });
    // Mesmo item, nível novo (melhorou no ferreiro): também avisa.
    b.events = [];
    z.setLoadout("a", SWORD, new Map(), look, 0, NO_EFFECTS, { hand: 8 });
    z.tick();
    assert.deepStrictEqual(b.events.find((e) => e["type"] === "look")?.["levels"], { hand: 8 });
  });
});

describe("pedras de melhoria: rubis no encaixe ([JOGO-39])", () => {
  /** Espada +9 (chance ~59%, antes do sorteio) na mão e [ruby] na mochila. */
  function leveled(ruby: string, count: number = 2): Inventory {
    return {
      equipped: { hand: { uid: "sword", itemId: "knight_sword", level: 9, attrs: { damage: 9 } }, head: null, chest: null, feet: null },
      bag: [{ uid: "r1", itemId: ruby, count }],
      grants: [],
    };
  }

  it("o bônus soma à chance: +10% (vermelho) faz o sorteio 0,65 passar; sem pedra falha", () => {
    assert.ok(upgradeChance(9) < 0.6 && upgradeChance(9) + 0.1 > 0.65);
    const without = upgradeItem(leveled("ruby_red"), "sword", "damage", 1000, 0.65);
    assert.ok(without.ok && !without.success);
    const withRed = upgradeItem(leveled("ruby_red"), "sword", "damage", 1000, 0.65, "ruby_red");
    assert.ok(withRed.ok && withRed.success);
  });

  it("gasta 1 rubi sempre, até na falha; o último rubi some da mochila", () => {
    const failed = upgradeItem(leveled("ruby_red"), "sword", "damage", 1000, 0.99, "ruby_red");
    assert.ok(failed.ok && !failed.success);
    assert.deepStrictEqual(failed.inventory.bag, [{ uid: "r1", itemId: "ruby_red", count: 1 }]);
    const last = upgradeItem(leveled("ruby_red", 1), "sword", "damage", 1000, 0.99, "ruby_red");
    assert.ok(last.ok);
    assert.deepStrictEqual(last.inventory.bag, []);
  });

  it("rubi branco (+100%) garante; subir de nível mantém a mochila já sem o rubi", () => {
    const result = upgradeItem(leveled("ruby_white"), "sword", "damage", 1000, 0.999, "ruby_white");
    assert.ok(result.ok && result.success);
    assert.strictEqual(result.stack.level, 10);
    assert.deepStrictEqual(result.inventory.bag, [{ uid: "r1", itemId: "ruby_white", count: 1 }]);
  });

  it("chance já é 100%: a pedra não é gasta", () => {
    const result = upgradeItem({ ...inventory(), bag: [{ uid: "r1", itemId: "ruby_red", count: 1 }] }, "sword", "damage", 1000, 0, "ruby_red");
    assert.ok(result.ok && result.success);
    assert.deepStrictEqual(result.inventory.bag, [{ uid: "r1", itemId: "ruby_red", count: 1 }]);
  });

  it("recusa sem cobrar: pedra que não é rubi ou que não está na mochila", () => {
    const notStone = upgradeItem(leveled("ruby_red"), "sword", "damage", 1000, 0, "sand");
    assert.ok(!notStone.ok && notStone.reason === "invalid_stone");
    const missing = upgradeItem(leveled("ruby_red"), "sword", "damage", 1000, 0, "ruby_blue");
    assert.ok(!missing.ok && missing.reason === "no_stone");
  });
});
