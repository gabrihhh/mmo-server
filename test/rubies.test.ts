import assert from "assert";

import { craft, countInBag } from "../src/items/crafting.js";
import type { Inventory } from "../src/items/inventory.js";
import { BOSS_RUBY_FRAGMENTS, RUBY_FRAGMENT_CHANCE, rubyFragmentsDropped } from "../src/items/loot.js";
import { STONE_IDS, stoneBonus } from "../src/items/stackables.js";

function bagOf(itemId: string, count: number): Inventory {
  return { equipped: { hand: null, head: null, chest: null, feet: null }, bag: [{ uid: "s", itemId, count }], grants: [] };
}

describe("rubis ([JOGO-39])", () => {
  it("bônus: vermelho 10%, azul 25%, amarelo 50%, branco 100%; o resto não é pedra", () => {
    assert.deepStrictEqual(STONE_IDS.map((id) => stoneBonus(id)), [0.1, 0.25, 0.5, 1]);
    assert.strictEqual(stoneBonus("sand"), null);
    assert.strictEqual(stoneBonus("ruby_fragment"), null);
  });

  it("cadeia na bancada: 10 fragmentos → vermelho; 3 → azul; 3 → amarelo; 3 → branco", () => {
    let inventory: Inventory = bagOf("ruby_fragment", 10);
    for (const [recipe, ingredient, output] of [["ruby_red", "ruby_fragment", "ruby_red"], ["ruby_blue", "ruby_red", "ruby_blue"], ["ruby_yellow", "ruby_blue", "ruby_yellow"], ["ruby_white", "ruby_yellow", "ruby_white"]] as const) {
      const need: number = ingredient === "ruby_fragment" ? 10 : 3;
      inventory = { ...inventory, bag: [{ uid: "x", itemId: ingredient, count: need }] };
      const result = craft(inventory, "alchemy", recipe, 1);
      assert.ok(result.ok, recipe);
      assert.strictEqual(countInBag(result.inventory, output), 1);
      assert.strictEqual(countInBag(result.inventory, ingredient), 0);
    }
    const short = craft(bagOf("ruby_fragment", 9), "alchemy", "ruby_red", 1);
    assert.ok(!short.ok && short.reason === "not_enough_materials");
    const wrong = craft(bagOf("ruby_fragment", 10), "furnace", "ruby_red", 1);
    assert.ok(!wrong.ok && wrong.reason === "wrong_station");
  });

  it("drop: chefe sempre 3; comum 1 com 30% de chance", () => {
    assert.strictEqual(rubyFragmentsDropped(true, () => 0.99), BOSS_RUBY_FRAGMENTS);
    assert.strictEqual(rubyFragmentsDropped(false, () => RUBY_FRAGMENT_CHANCE - 0.01), 1);
    assert.strictEqual(rubyFragmentsDropped(false, () => RUBY_FRAGMENT_CHANCE), 0);
  });
});
