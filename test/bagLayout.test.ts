import assert from "assert";

import { bagLayout, normalizeBag, sortBag } from "../src/items/bagLayout.js";
import { BAG_CAPACITY, equip, moveInBag, starterInventory, type Inventory, type ItemStack } from "../src/items/inventory.js";
import { inventoryView } from "../src/items/view.js";
import { buyItem } from "../src/items/shop.js";

/** Mochila livre ([CLI-10], 2026-12-10): vagas com buracos, "Organizar" e o que o cliente vê. */

const staff = (uid: string, pos?: number): ItemStack => ({ uid, itemId: "arcane_staff", ...(pos !== undefined ? { pos } : {}) });
const sand = (uid: string, count: number, pos?: number): ItemStack => ({ uid, itemId: "sand", count, ...(pos !== undefined ? { pos } : {}) });
const bagOf = (bag: ItemStack[]): Inventory => ({ ...starterInventory(), bag });

describe("mochila livre: vagas ([CLI-10])", () => {
  it("quem tem vaga fica nela; os sem vaga ocupam as primeiras livres, na ordem", () => {
    const cells = bagLayout([staff("a", 5), staff("b"), staff("c", 0), staff("d")], BAG_CAPACITY);
    assert.deepStrictEqual(cells.slice(0, 6).map((c) => c?.uid ?? null), ["c", "b", "d", null, null, "a"]);
    assert.strictEqual(cells.length, BAG_CAPACITY);
  });

  it("vaga repetida ou fora da mochila: o primeiro da lista fica, o outro vai para a primeira livre", () => {
    const cells = bagLayout([staff("a", 3), staff("b", 3), staff("c", 999)], 10);
    assert.deepStrictEqual(cells.map((c) => c?.uid ?? null), ["b", "c", null, "a", null, null, null, null, null, null]);
  });

  it("normalizar fixa a vaga de todos sem mudar a ordem da lista", () => {
    const bag = normalizeBag([staff("a", 4), staff("b")], 10);
    assert.deepStrictEqual(bag.map((s) => [s.uid, s.pos]), [["a", 4], ["b", 0]]);
  });

  it("arrastar para vaga livre deixa buraco; ocupada troca; vaga fora da mochila recusa", () => {
    const inv = bagOf([staff("a"), staff("b")]);
    const moved = moveInBag(inv, 0, 10);
    assert.ok(moved.ok);
    assert.deepStrictEqual(moved.inventory.bag.map((s) => [s.uid, s.pos]), [["b", 1], ["a", 10]]);
    const swapped = moveInBag(moved.inventory, 10, 1);
    assert.ok(swapped.ok);
    assert.deepStrictEqual(swapped.inventory.bag.map((s) => [s.uid, s.pos]), [["a", 1], ["b", 10]]);
    assert.deepStrictEqual(moveInBag(inv, 5, 6), { ok: false, reason: "item_not_found" }, "vaga de origem vazia");
    assert.deepStrictEqual(moveInBag(inv, 0, BAG_CAPACITY), { ok: false, reason: "item_not_found" }, "destino fora da mochila");
  });

  it("vestir: o que estava vestido fica na vaga do item que entrou", () => {
    const inv: Inventory = { ...bagOf([staff("a", 0), { uid: "w", itemId: "knight_sword", pos: 12 }]), equipped: { hand: { uid: "old", itemId: "arcane_staff" }, head: null, chest: null, feet: null } };
    const result = equip(inv, "w");
    assert.ok(result.ok);
    assert.strictEqual(result.inventory.bag.find((s) => s.uid === "old")?.pos, 12);
    assert.strictEqual(result.inventory.equipped.hand?.pos, undefined, "vestido não guarda vaga");
  });

  it("item novo (compra) vai para a primeira vaga livre e não anda quando outro sai", () => {
    const bought = buyItem(bagOf([staff("a", 3)]), "knight_sword", 100000);
    assert.ok(bought.ok);
    assert.deepStrictEqual(bought.inventory.bag.map((s) => s.pos), [3, 0]);
  });

  it("Organizar: junta pilhas, ordena (peças, materiais, poções) e tira os buracos", () => {
    const inv = bagOf([
      { uid: "p", itemId: "health_potion", count: 2, pos: 3 },
      sand("s1", 60, 9),
      staff("a", 20),
      sand("s2", 50, 30),
      { uid: "k", itemId: "knight_sword", pos: 1 },
    ]);
    const sorted = sortBag(inv).bag;
    assert.deepStrictEqual(sorted.map((s) => [s.itemId, s.count ?? 1, s.pos]), [
      ["knight_sword", 1, 0], ["arcane_staff", 1, 1], ["sand", 99, 2], ["sand", 11, 3], ["health_potion", 2, 4],
    ].map(([id, n, pos]) => [id, n, pos]));
    assert.strictEqual(sorted.length, 5);
  });

  it("o cliente vê cada item da mochila com a vaga (pos), na ordem das vagas", () => {
    const view = inventoryView(bagOf([staff("a", 7), staff("b", 2)]));
    assert.deepStrictEqual(view.bag.map((item) => [item.uid, item.pos]), [["b", 2], ["a", 7]]);
  });
});
