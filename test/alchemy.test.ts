import assert from "assert";

import { Zone, type ZoneMember } from "../src/zones/Zone.js";
import { GATHER_SECONDS, type GatherConfig } from "../src/zones/gathering.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { RECIPES, countInBag, craft, maxCraftTimes, removeFromBag } from "../src/items/crafting.js";
import { addToBag, consumablesOf, readInventory, setConsumable, starterInventory, type Inventory, type ItemStack } from "../src/items/inventory.js";
import { STACKABLES } from "../src/items/stackables.js";
import { inventoryView, recipeViews } from "../src/items/view.js";
import { parseClientMessage } from "../src/net/protocol.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { strike } from "./helpers.js";

/** Alquimia ([JOGO-34]): receitas, coleta no mapa e poções nas cartas de consumível. */

const stack = (uid: string, itemId: string, count: number): ItemStack => ({ uid, itemId, count });
const withBag = (bag: ItemStack[]): Inventory => ({ ...starterInventory(), bag });
const reason = (result: { ok: boolean; reason?: string }): string => (result.ok ? "ok" : (result.reason ?? ""));

describe("alquimia: receitas ([JOGO-34])", () => {
  it("7 receitas: vidro na Fornalha; poções e rubis na Bancada", () => {
    assert.deepStrictEqual(
      RECIPES.map((r) => [r.id, r.station]),
      [["glass", "furnace"], ["health_potion", "alchemy"], ["mana_potion", "alchemy"], ["ruby_red", "alchemy"], ["ruby_blue", "alchemy"], ["ruby_yellow", "alchemy"], ["ruby_white", "alchemy"]],
    );
    assert.deepStrictEqual(recipeViews()[0]?.ingredients, [{ itemId: "sand", name: "Areia", amount: 2 }]);
  });

  it("Fornalha: 2 areia → 1 vidro, várias vezes de uma vez; sobra de areia fica", () => {
    const result = craft(withBag([stack("a", "sand", 7)]), "furnace", "glass", 3);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.strictEqual(result.made, 3);
    assert.strictEqual(countInBag(result.inventory, "sand"), 1);
    assert.strictEqual(countInBag(result.inventory, "glass"), 3);
  });

  it("Bancada: cogumelo + vidro → poção; gasta das últimas pilhas e completa a pilha de poção", () => {
    const inventory = withBag([stack("g1", "glass", 2), stack("r", "red_mushroom", 5), stack("g2", "glass", 1), stack("p", "health_potion", 98)]);
    const result = craft(inventory, "alchemy", "health_potion", 3);
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.strictEqual(countInBag(result.inventory, "glass"), 0);
    assert.strictEqual(countInBag(result.inventory, "red_mushroom"), 2);
    assert.deepStrictEqual(
      result.inventory.bag.filter((s) => s.itemId === "health_potion").map((s) => s.count),
      [99, 2],
      "completa a de 98 e o resto vira vaga nova",
    );
  });

  it("recusas: estação errada, faltam materiais, quantidade inválida, receita desconhecida", () => {
    const inventory = withBag([stack("a", "sand", 3)]);
    assert.strictEqual(reason(craft(inventory, "alchemy", "glass", 1)), "wrong_station");
    assert.strictEqual(reason(craft(inventory, "furnace", "glass", 2)), "not_enough_materials");
    assert.strictEqual(reason(craft(inventory, "furnace", "glass", 0)), "invalid_amount");
    assert.strictEqual(reason(craft(inventory, "furnace", "nada", 1)), "recipe_not_found");
    assert.strictEqual(maxCraftTimes(inventory, RECIPES[0]!), 1);
  });

  it("removeFromBag: tira das últimas pilhas; sem o bastante → null", () => {
    assert.deepStrictEqual(removeFromBag([stack("a", "sand", 5), stack("b", "sand", 2)], "sand", 3), [stack("a", "sand", 4)]);
    assert.strictEqual(removeFromBag([stack("a", "sand", 2)], "sand", 3), null);
  });
});

describe("alquimia: cartas de consumível ([JOGO-34])", () => {
  it("só poção que está na mochila; esvaziar com null; salva e lê do banco", () => {
    const inventory = withBag([stack("p", "health_potion", 3), stack("s", "sand", 2)]);
    assert.strictEqual(reason(setConsumable(inventory, 0, "sand")), "item_not_found");
    assert.strictEqual(reason(setConsumable(inventory, 0, "mana_potion")), "item_not_found");
    assert.strictEqual(reason(setConsumable(inventory, 2, "health_potion")), "invalid_amount");
    const set = setConsumable(inventory, 1, "health_potion");
    assert.ok(set.ok);
    if (!set.ok) return;
    assert.deepStrictEqual(consumablesOf(set.inventory), [null, "health_potion"]);
    assert.deepStrictEqual(inventoryView(set.inventory).consumables, [null, { itemId: "health_potion", name: "Poção de vida", count: 3 }]);
    assert.deepStrictEqual(consumablesOf(readInventory(JSON.parse(JSON.stringify(set.inventory)))), [null, "health_potion"]);
    assert.deepStrictEqual(consumablesOf(readInventory({ bag: [], grants: [], consumables: ["sand", "mana_potion"] })), [null, "mana_potion"]);
  });

  it("protocolo: consumable_set/use, craft e gather_start validados", () => {
    const parse = (type: string, data: unknown): unknown => parseClientMessage(JSON.stringify({ type, data }));
    assert.deepStrictEqual(parse("consumable_set", { card: 1, itemId: null }), { type: "consumable_set", data: { card: 1, itemId: null } });
    assert.strictEqual(parse("consumable_set", { card: 2, itemId: "x" }), null);
    assert.deepStrictEqual(parse("consumable_use", { card: 0 }), { type: "consumable_use", data: { card: 0 } });
    assert.deepStrictEqual(parse("craft", { recipe: "glass", times: 5 }), { type: "craft", data: { recipe: "glass", times: 5 } });
    assert.strictEqual(parse("craft", { recipe: "glass", times: 0 }), null);
    assert.deepStrictEqual(parse("gather_start", { nodeId: "sand_1" }), { type: "gather_start", data: { nodeId: "sand_1" } });
  });
});

/** Membro que guarda os eventos `gather` e a mochila (coleta de verdade). */
class Gatherer implements ZoneMember {
  readonly name: string;
  readonly gathers: Array<Record<string, unknown>> = [];
  inventory: Inventory = starterInventory();
  constructor(readonly id: string) {
    this.name = id;
  }
  send(text: string): void {
    const decoded: unknown = JSON.parse(text);
    if (typeof decoded !== "object" || decoded === null || !("type" in decoded) || !("data" in decoded)) return;
    if (decoded.type === "gather" && typeof decoded.data === "object" && decoded.data !== null) this.gathers.push(Object.fromEntries(Object.entries(decoded.data)));
  }
  onGather(itemId: string): boolean {
    const result = addToBag(this.inventory, { uid: `g${this.gathers.length}`, itemId, count: 1 });
    if (!result.ok) return false;
    this.inventory = result.inventory;
    return true;
  }
  states(): string[] {
    return this.gathers.map((g) => String(g["state"]));
  }
}

const SWORD: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), id: "sword_attack", range: 2.5, cooldown: 1, castTime: 0.1, damage: 10 };
/** Um ponto de areia sorteado bem perto da origem (até 1 m), que volta em 60 s. */
const GATHER: GatherConfig = { items: ["sand"], perItem: 1, respawnSeconds: 60, half: 1, clearSquareHalf: 0, blockers: [] };
const GATHER_TICKS: number = GATHER_SECONDS * TICK_RATE_HZ;

function zone(): Zone {
  return new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, dummies: [], gather: GATHER });
}

/** Id do (único) ponto no chão agora. */
function nodeId(z: Zone): string {
  const node = z.gatherNodeViews()[0];
  assert.ok(node !== undefined, "tem ponto no chão");
  return node.id;
}

function join(z: Zone, id: string, x: number): Gatherer {
  const member = new Gatherer(id);
  z.join(member, { x, y: 0, z: 0, rotY: 0 }, SWORD);
  return member;
}

const ticks = (z: Zone, count: number): void => {
  for (let i = 0; i < count; i++) z.tick();
};

describe("alquimia: coleta no mapa ([JOGO-34])", () => {
  it("segura 2 s e ganha 1; o ponto some para todos e volta (com id novo) depois do tempo", () => {
    const z = zone();
    const a = join(z, "a", 0);
    const b = join(z, "b", 0);
    const id: string = nodeId(z);
    assert.strictEqual(z.startGather("a", id), "ok");
    assert.strictEqual(z.startGather("b", id), "ok", "dois coletando o mesmo");
    ticks(z, GATHER_TICKS - 1);
    assert.strictEqual(countInBag(a.inventory, "sand"), 0, "ainda coletando");
    ticks(z, 1);
    assert.strictEqual(countInBag(a.inventory, "sand") + countInBag(b.inventory, "sand"), 1, "só um leva");
    assert.strictEqual(z.gatherNodeViews().length, 0, "sumiu para todos");
    assert.strictEqual(z.startGather("a", id), "node_not_found");
    ticks(z, GATHER.respawnSeconds * TICK_RATE_HZ);
    assert.strictEqual(z.gatherNodeViews().length, 1, "voltou");
    assert.notStrictEqual(nodeId(z), id, "outro lugar = outro id");
  });

  it("recusa longe e ponto que não existe", () => {
    const z = zone();
    join(z, "a", 30);
    assert.strictEqual(z.startGather("a", nodeId(z)), "too_far");
    assert.strictEqual(z.startGather("a", "nada"), "node_not_found");
  });

  it("andar ou levar dano cancela", () => {
    const z = zone();
    const a = join(z, "a", 0);
    join(z, "b", 1.5);
    z.startGather("a", nodeId(z));
    z.queueInput("a", { seq: 1, x: 1, z: 0 });
    ticks(z, 2);
    assert.deepStrictEqual(a.states(), ["started", "cancelled"]);
    z.startGather("a", nodeId(z));
    assert.deepStrictEqual(strike(z, "b", "a"), { ok: true });
    ticks(z, GATHER_TICKS);
    assert.deepStrictEqual(a.states(), ["started", "cancelled", "started", "cancelled"]);
    assert.strictEqual(countInBag(a.inventory, "sand"), 0);
  });

  it("mochila cheia: avisa 'full' e o ponto não some", () => {
    const z = zone();
    const a = join(z, "a", 0);
    a.inventory = withBag(Array.from({ length: 30 }, (_, i) => ({ uid: `s${i}`, itemId: "knight_sword" })));
    z.startGather("a", nodeId(z));
    ticks(z, GATHER_TICKS);
    assert.deepStrictEqual(a.states(), ["started", "full"]);
    assert.strictEqual(z.startGather("a", nodeId(z)), "ok");
  });
});

describe("alquimia: beber poção ([JOGO-34])", () => {
  const HEALTH = STACKABLES["health_potion"]!.potion!;
  const MANA = STACKABLES["mana_potion"]!.potion!;

  it("vida cheia não gasta; machucado cura, recarga de 20 s só da vida", () => {
    const z = zone();
    join(z, "a", 0);
    join(z, "b", 1.5);
    assert.deepStrictEqual(z.drinkPotion("a", "health_potion", HEALTH), { ok: false, reason: "already_full" });
    assert.deepStrictEqual(strike(z, "b", "a"), { ok: true });
    ticks(z, 5);
    assert.deepStrictEqual(z.drinkPotion("a", "health_potion", HEALTH), { ok: true, cooldown: 20 });
    assert.strictEqual(strike(z, "b", "a").ok, true);
    ticks(z, 5);
    assert.deepStrictEqual(z.drinkPotion("a", "health_potion", HEALTH), { ok: false, reason: "on_cooldown" });
    assert.deepStrictEqual(z.drinkPotion("a", "mana_potion", MANA), { ok: false, reason: "already_full" }, "mana tem a recarga dela");
    ticks(z, 20 * TICK_RATE_HZ);
    assert.strictEqual(strike(z, "b", "a").ok, true);
    ticks(z, 5);
    assert.deepStrictEqual(z.drinkPotion("a", "health_potion", HEALTH), { ok: true, cooldown: 20 });
  });
});
