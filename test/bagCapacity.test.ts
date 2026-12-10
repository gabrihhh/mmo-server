import assert from "assert";

import {
  BAG_BONUS_SLOTS,
  BAG_CAPACITY,
  bagCapacityOf,
  mergeIntoBag,
  readInventory,
  splitStack,
  starterInventory,
  unequip,
  type Inventory,
  type ItemStack,
} from "../src/items/inventory.js";
import { inventoryView } from "../src/items/view.js";

/** Mochila de [n] cajados. */
const staffs = (n: number, prefix: string = "u"): ItemStack[] => Array.from({ length: n }, (_, i) => ({ uid: `${prefix}${i}`, itemId: "arcane_staff" }));

describe("Mochila de tamanho variável (+10 mochila, [JOGO-27])", () => {
  it("bagCapacityOf: 30 sem compra, 40 com os espaços comprados; a view manda a capacidade certa", () => {
    assert.strictEqual(bagCapacityOf(starterInventory()), BAG_CAPACITY);
    const bought: Inventory = { ...starterInventory(), bagSlots: BAG_BONUS_SLOTS };
    assert.strictEqual(bagCapacityOf(bought), BAG_CAPACITY + BAG_BONUS_SLOTS);
    assert.strictEqual(inventoryView(bought).bagCapacity, 40);
  });

  it("readInventory não corta a mochila acima da capacidade e lê bagSlots limitado a 0..10", () => {
    const raw = { equipped: {}, bag: staffs(35), grants: [] };
    assert.strictEqual(readInventory(raw).bag.length, 35, "nenhum item some");
    assert.strictEqual(readInventory({ ...raw, bagSlots: 10 }).bagSlots, 10);
    assert.strictEqual(readInventory({ ...raw, bagSlots: 99 }).bagSlots, 10);
    assert.strictEqual(readInventory({ ...raw, bagSlots: -3 }).bagSlots, undefined);
    assert.strictEqual(readInventory({ ...raw, bagSlots: "10" }).bagSlots, undefined);
  });

  it("com 40 de capacidade, desequipar e dividir pilha aceitam até 40", () => {
    const base: Inventory = { ...starterInventory(), bagSlots: BAG_BONUS_SLOTS };
    const withHat: Inventory = { ...base, equipped: { ...base.equipped, head: { uid: "hat", itemId: "mage_hat" } }, bag: staffs(BAG_CAPACITY) };
    const after = unequip(withHat, "head");
    assert.ok(after.ok, "31º item cabe com o +10");
    assert.strictEqual(after.ok && after.inventory.bag.length, 31);
    const full: Inventory = { ...withHat, bag: staffs(40) };
    const refused = unequip(full, "head");
    assert.ok(!refused.ok && refused.reason === "bag_full");
    const sand: ItemStack = { uid: "s", itemId: "sand", count: 10 };
    const split = splitStack({ ...base, bag: [sand, ...staffs(BAG_CAPACITY)] }, "s", 3);
    assert.ok(split.ok, "dividir com 31 itens e capacidade 40");
  });

  it("mergeIntoBag respeita a capacidade passada", () => {
    assert.strictEqual(mergeIntoBag(staffs(30), staffs(1, "n"), 30), null);
    assert.strictEqual(mergeIntoBag(staffs(30), staffs(1, "n"), 40)?.length, 31);
  });
});
