import assert from "assert";

import { adminGive, adminUpgradeEquipped, findItemId, parseAdminAttribute, parseAdminSlot } from "../src/items/adminItems.js";
import { starterInventory, type Inventory } from "../src/items/inventory.js";

/** Inventário vazio com a peça `itemId` vestida no slot dela. */
function wearing(itemId: string, slot: "hand" | "head" | "chest" | "feet"): Inventory {
  const base: Inventory = starterInventory();
  return { ...base, bag: [], equipped: { ...base.equipped, [slot]: { uid: "u1", itemId } } };
}

describe("comandos do admin: /give e /upgrade ([JOGO-41])", () => {
  it("entende slots e atributos em português e inglês, com ou sem acento", () => {
    assert.strictEqual(parseAdminSlot("Head"), "head");
    assert.strictEqual(parseAdminSlot("cabeça"), "head");
    assert.strictEqual(parseAdminSlot("peito"), "chest");
    assert.strictEqual(parseAdminSlot("hand"), "hand");
    assert.strictEqual(parseAdminSlot("nada"), null);
    assert.strictEqual(parseAdminAttribute("dano"), "damage");
    assert.strictEqual(parseAdminAttribute("Defesa"), "defense");
    assert.strictEqual(parseAdminAttribute("crítico"), "crit");
    assert.strictEqual(parseAdminAttribute("attackSpeed"), "attackSpeed");
    assert.strictEqual(parseAdminAttribute("xyz"), null);
  });

  it("acha o item pelo id ou pelo nome exibido", () => {
    assert.strictEqual(findItemId("knight_helm"), "knight_helm");
    assert.strictEqual(findItemId("Elmo do Cavaleiro"), "knight_helm");
    assert.strictEqual(findItemId("não existe"), null);
  });

  it("/give põe o item na mochila; item desconhecido e mochila cheia recusam", () => {
    const base: Inventory = { ...starterInventory(), bag: [] };
    const given = adminGive(base, "knight_helm");
    assert.ok(given.ok);
    assert.strictEqual(given.inventory.bag.length, 1);
    assert.strictEqual(given.inventory.bag[0]?.itemId, "knight_helm");
    const unknown = adminGive(base, "nao_existe");
    assert.ok(!unknown.ok && unknown.reason === "unknown_item");
    const full: Inventory = { ...base, bag: Array.from({ length: 30 }, (_, i) => ({ uid: `x${i}`, itemId: "knight_helm" })) };
    const refused = adminGive(full, "knight_plate");
    assert.ok(!refused.ok && refused.reason === "bag_full");
  });

  it("/give de empilhável usa a quantidade; peça de equipamento vira várias peças", () => {
    const base: Inventory = { ...starterInventory(), bag: [] };
    const stones = adminGive(base, "ruby_red", 5);
    assert.ok(stones.ok);
    assert.strictEqual(stones.count, 5);
    assert.strictEqual(stones.inventory.bag[0]?.count, 5);
    const helm = adminGive(base, "knight_helm", 5);
    assert.ok(helm.ok);
    assert.strictEqual(helm.count, 5);
    assert.strictEqual(helm.inventory.bag.length, 5);
    assert.strictEqual(new Set(helm.inventory.bag.map((s) => s.uid)).size, 5);
    assert.strictEqual(helm.inventory.bag[0]?.count, undefined);
    const tooMany = adminGive({ ...base, bag: Array.from({ length: 28 }, (_, i) => ({ uid: `x${i}`, itemId: "knight_helm" })) }, "knight_helm", 5);
    assert.ok(!tooMany.ok && tooMany.reason === "bag_full");
  });

  it("/upgrade soma os níveis ao item e a mesma quantidade de pontos ao atributo", () => {
    const first = adminUpgradeEquipped(wearing("knight_plate", "chest"), "chest", 10, "damage");
    assert.ok(first.ok);
    assert.strictEqual(first.stack.level, 10);
    assert.strictEqual(first.stack.attrs?.["damage"], 10);
    assert.strictEqual(first.inventory.equipped.chest?.level, 10);
    const second = adminUpgradeEquipped(first.inventory, "chest", 5, "defense");
    assert.ok(second.ok);
    assert.strictEqual(second.stack.level, 15);
    assert.deepStrictEqual(second.stack.attrs, { damage: 10, defense: 5 });
    assert.strictEqual(second.stack.uid, "u1", "é o mesmo item");
  });

  it("/upgrade recusa slot vazio, nível fora de 1 a 1000 e atributo que a peça não aceita", () => {
    const worn: Inventory = wearing("knight_plate", "chest");
    const empty = adminUpgradeEquipped(worn, "head", 3, "damage");
    assert.ok(!empty.ok && empty.reason === "slot_empty");
    for (const levels of [0, -1, 1.5, 1001]) {
      const bad = adminUpgradeEquipped(worn, "chest", levels, "damage");
      assert.ok(!bad.ok && bad.reason === "invalid_levels", String(levels));
    }
    const heal = adminUpgradeEquipped(worn, "chest", 3, "healing");
    assert.ok(!heal.ok && heal.reason === "invalid_attribute", "peça do cavaleiro não cura");
  });
});
