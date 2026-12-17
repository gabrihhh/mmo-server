import assert from "assert";

import { giveHordeBag, hasRoomForHordeBag, openHordeBag } from "../src/horde/bag.js";
import { BAG_CAPACITY, bagCapacityOf, starterInventory, type Inventory, type ItemStack } from "../src/items/inventory.js";
import { sellItem } from "../src/items/shop.js";
import { HORDE_BAG_SELL_PER_LEVEL, hordeBagId } from "../src/items/stackables.js";
import { itemView } from "../src/items/view.js";

/** Sacola de horda na mochila (plan-6): dar, abrir (5 sorteios, sem espaço = nada gasto), vender e a ficha. */

/** Sorteio fixo que só dá fragmentos (0,9 ≥ 60% de equipamento). */
const FRAGMENTS_ONLY = (): number => 0.9;
/** Sorteio fixo que só dá equipamento. */
const EQUIPMENT_ONLY = (): number => 0.1;

function withBag(count: number, level: number = 5): Inventory {
  const base: Inventory = starterInventory();
  return { ...base, bag: [{ uid: "sacola", itemId: hordeBagId(level), count }] };
}

function filler(n: number): ItemStack[] {
  return Array.from({ length: n }, (_, i) => ({ uid: `f${i}`, itemId: "knight_sword" }));
}

describe("Sacola de horda na mochila (plan-6)", () => {
  it("dar: 1 vaga; completa a pilha da mesma sacola; sem vaga = null", () => {
    const empty: Inventory = starterInventory();
    const one: Inventory | null = giveHordeBag(empty, 5);
    assert.ok(one !== null);
    assert.strictEqual(one.bag.length, 1);
    assert.strictEqual(one.bag[0]?.itemId, "horde_bag_5");
    const two: Inventory | null = giveHordeBag(one, 5);
    assert.ok(two !== null);
    assert.strictEqual(two.bag.length, 1, "mesma sacola empilha");
    assert.strictEqual(two.bag[0]?.count, 2);
    const other: Inventory | null = giveHordeBag(two, 10);
    assert.strictEqual(other?.bag.length, 2, "outro nível = outra pilha");
    const full: Inventory = { ...empty, bag: filler(bagCapacityOf(empty)) };
    assert.strictEqual(hasRoomForHordeBag(full), false);
    assert.strictEqual(giveHordeBag(full, 5), null);
    assert.strictEqual(hasRoomForHordeBag(empty), true);
  });

  it("abrir: gasta 1 e põe o resultado; só fragmentos somam numa pilha e 5 sorteios de equipamento viram 5 peças de nível N", () => {
    const frag = openHordeBag(withBag(2), "sacola", FRAGMENTS_ONLY);
    assert.ok(frag.ok);
    assert.strictEqual(frag.wave, 5);
    assert.strictEqual(frag.loot.fragments, 5 * 3, "5 sorteios × (5/5 + 2) = 3 fragmentos cada");
    const sacola = frag.inventory.bag.find((s) => s.uid === "sacola");
    assert.strictEqual(sacola?.count, 1, "gastou 1 de 2");
    assert.strictEqual(frag.inventory.bag.find((s) => s.itemId === "ruby_fragment")?.count, 15);

    const gear = openHordeBag(withBag(1), "sacola", EQUIPMENT_ONLY);
    assert.ok(gear.ok);
    assert.strictEqual(gear.loot.items.length, 5);
    assert.ok(gear.inventory.bag.every((s) => s.itemId !== "horde_bag_5"), "a sacola acabou");
    assert.strictEqual(gear.inventory.bag.length, 5);
    for (const item of gear.loot.items) assert.strictEqual(item.level ?? 0, 5);
  });

  it("sem espaço para o resultado: não abre e nada é gasto; sacola inexistente/outro item: não é sacola", () => {
    const capacity: number = BAG_CAPACITY;
    // 1 vaga da sacola + (capacity − 1) cheias: o resultado de 5 peças não cabe nem com a vaga da sacola livre.
    const full: Inventory = { ...starterInventory(), bag: [{ uid: "sacola", itemId: hordeBagId(5), count: 1 }, ...filler(capacity - 1)] };
    const result = openHordeBag(full, "sacola", EQUIPMENT_ONLY);
    assert.deepStrictEqual(result, { ok: false, reason: "bag_full" });
    assert.deepStrictEqual(openHordeBag(withBag(1), "nao-existe", EQUIPMENT_ONLY), { ok: false, reason: "not_a_bag" });
    const sword: Inventory = { ...starterInventory(), bag: [{ uid: "espada", itemId: "knight_sword" }] };
    assert.deepStrictEqual(openHordeBag(sword, "espada", EQUIPMENT_ONLY), { ok: false, reason: "not_a_bag" });
  });

  it("loja compra a sacola (a pilha inteira); o resto dos empilháveis continua não vendável", () => {
    const sold = sellItem(withBag(3, 10), "sacola");
    assert.ok(sold.ok);
    assert.strictEqual(sold.goldDelta, 3 * 10 * HORDE_BAG_SELL_PER_LEVEL);
    assert.strictEqual(sold.inventory.bag.length, 0);
    const sand: Inventory = { ...starterInventory(), bag: [{ uid: "areia", itemId: "sand", count: 4 }] };
    assert.deepStrictEqual(sellItem(sand, "areia"), { ok: false, reason: "not_sellable" });
  });

  it("ficha: nome, tipo 'bag', empilha até 99 e preço de venda", () => {
    const view = itemView({ uid: "s", itemId: hordeBagId(7), count: 4 });
    assert.ok(view !== null);
    assert.strictEqual(view.name, "Sacola de horda +7");
    assert.strictEqual(view.kind, "bag");
    assert.strictEqual(view.count, 4);
    assert.strictEqual(view.maxStack, 99);
    assert.strictEqual(view.sellPrice, 7 * HORDE_BAG_SELL_PER_LEVEL);
  });
});
