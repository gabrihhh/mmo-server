import assert from "assert";

import {
  BAG_CAPACITY,
  addToBag,
  equip,
  mergeIntoBag,
  moveInBag,
  readInventory,
  splitStack,
  starterInventory,
  type Inventory,
  type ItemStack,
} from "../src/items/inventory.js";
import { MAX_STACK, STACKABLES } from "../src/items/stackables.js";
import { ITEMS } from "../src/items/catalog.js";
import { putInStorage, takeFromStorage, STORAGE_TAB_SIZE } from "../src/items/storage.js";
import { sellItem } from "../src/items/shop.js";
import { fuseItems } from "../src/items/fusion.js";
import { readListing } from "../src/items/market.js";
import { inventoryView, itemView } from "../src/items/view.js";
import { parseClientMessage } from "../src/net/protocol.js";

/** Itens empilháveis ([JOGO-34]): pilhas na mochila, Armazém, Mercado, loja e fusão. */

const sand = (uid: string, count: number): ItemStack => ({ uid, itemId: "sand", count });
const sword = (uid: string): ItemStack => ({ uid, itemId: "knight_sword" });
const withBag = (bag: ItemStack[]): Inventory => ({ ...starterInventory(), bag });
const ok = (result: { ok: true; inventory: Inventory } | { ok: false; reason: string }): Inventory => {
  if (!result.ok) throw new Error(`recusado: ${result.reason}`);
  return result.inventory;
};
/** A lista sem a vaga (`pos`) de cada pilha: estes testes olham só o conteúdo. */
const strip = (stacks: readonly ItemStack[]): ItemStack[] => stacks.map(({ pos: _pos, ...rest }) => rest);
const reason = (result: { ok: boolean; reason?: string }): string => (result.ok ? "ok" : (result.reason ?? ""));

describe("itens empilháveis ([JOGO-34])", () => {
  it("catálogo: 9 materiais (4 rubis) e 2 poções, ids sem colidir com as peças", () => {
    const ids: string[] = Object.keys(STACKABLES);
    assert.deepStrictEqual(ids.sort(), ["blue_mushroom", "glass", "health_potion", "mana_potion", "red_mushroom", "ruby_blue", "ruby_fragment", "ruby_red", "ruby_white", "ruby_yellow", "sand"]);
    for (const id of ids) assert.strictEqual(ITEMS[id], undefined, id);
    assert.deepStrictEqual(STACKABLES["health_potion"]?.potion, { resource: "hp", fraction: 0.3, cooldown: 20 });
    assert.deepStrictEqual(STACKABLES["mana_potion"]?.potion, { resource: "mana", fraction: 0.3, cooldown: 20 });
  });

  it("receber completa a pilha igual até 99 e a sobra vira pilha nova; peças não empilham", () => {
    const bag = mergeIntoBag([sand("a", 90), sword("s")], [sand("b", 15), sword("t")], BAG_CAPACITY);
    assert.deepStrictEqual(strip(bag ?? []), [sand("a", 99), sword("s"), sand("b", 6), sword("t")]);
  });

  it("mochila cheia: entra se só completar pilha, recusa se precisar de vaga nova", () => {
    const full: ItemStack[] = [sand("a", 50), ...Array.from({ length: BAG_CAPACITY - 1 }, (_, i) => sword(`s${i}`))];
    assert.strictEqual(ok(addToBag(withBag(full), sand("b", 49))).bag[0]?.count, 99);
    assert.strictEqual(reason(addToBag(withBag(full), sand("b", 50))), "bag_full");
    assert.strictEqual(reason(addToBag(withBag(full), sword("x"))), "bag_full");
  });

  it("dividir pilha: parte vai para uma vaga nova; quantidade inválida e mochila cheia recusam", () => {
    const after = ok(splitStack(withBag([sand("a", 10)]), "a", 4));
    assert.strictEqual(after.bag.length, 2);
    assert.strictEqual(after.bag[0]?.count, 6);
    assert.strictEqual(after.bag[1]?.count, 4);
    assert.notStrictEqual(after.bag[1]?.uid, "a");
    assert.strictEqual(reason(splitStack(withBag([sand("a", 10)]), "a", 10)), "invalid_amount");
    assert.strictEqual(reason(splitStack(withBag([sand("a", 10)]), "a", 0)), "invalid_amount");
    assert.strictEqual(reason(splitStack(withBag([sword("s")]), "s", 1)), "item_not_found");
    const full: ItemStack[] = [sand("a", 10), ...Array.from({ length: BAG_CAPACITY - 1 }, (_, i) => sword(`s${i}`))];
    assert.strictEqual(reason(splitStack(withBag(full), "a", 1)), "bag_full");
  });

  it("arrastar pilha sobre outra igual junta; o que passa de 99 fica na origem", () => {
    const joined = ok(moveInBag(withBag([sand("a", 30), sword("s"), sand("b", 20)]), 2, 0));
    assert.deepStrictEqual(strip(joined.bag), [sand("a", 50), sword("s")]);
    const partial = ok(moveInBag(withBag([sand("a", 90), sand("b", 20)]), 1, 0));
    assert.deepStrictEqual(strip(partial.bag), [sand("a", 99), sand("b", 11)]);
    const swapped = ok(moveInBag(withBag([sand("a", 5), sword("s")]), 0, 1));
    assert.deepStrictEqual(strip(swapped.bag), [sword("s"), sand("a", 5)], "tipos diferentes só trocam de lugar");
  });

  it("material e poção não se vestem nem se vendem ao Ferreiro nem se fundem", () => {
    assert.strictEqual(reason(equip(withBag([sand("a", 3)]), "a")), "item_not_found");
    assert.strictEqual(reason(sellItem(withBag([sand("a", 3)]), "a")), "not_sellable");
    assert.strictEqual(reason(fuseItems(withBag([sand("a", 3), sand("b", 3)]), "a", "b", () => 0)), "item_not_found");
  });

  it("banco: pilha volta com a quantidade (limitada a 1..99); id desconhecido some", () => {
    const inventory = readInventory({
      equipped: { hand: { uid: "x", itemId: "sand", count: 5 } },
      bag: [sand("a", 7), { uid: "b", itemId: "glass", count: 500 }, { uid: "c", itemId: "red_mushroom" }, { uid: "d", itemId: "nada", count: 3 }],
      grants: [],
    });
    assert.strictEqual(inventory.equipped.hand, null, "empilhável no slot volta para a mochila");
    assert.deepStrictEqual(
      inventory.bag.slice(0, 4).map((s) => [s.itemId, s.count]),
      [["sand", 5], ["sand", 7], ["glass", MAX_STACK], ["red_mushroom", 1]],
    );
  });

  it("Armazém: guardar completa a pilha igual (mesmo cheio); tirar completa a da mochila", () => {
    const storage: ItemStack[] = [sand("st", 40), ...Array.from({ length: STORAGE_TAB_SIZE - 1 }, (_, i) => sword(`w${i}`))];
    const put = putInStorage({ ...withBag([sand("a", 9)]), storage }, "a");
    assert.ok(put.ok);
    if (put.ok) {
      assert.strictEqual(put.inventory.storage?.[0]?.count, 49);
      assert.strictEqual(put.inventory.bag.length, 0);
    }
    const take = takeFromStorage({ ...withBag([sand("a", 9)]), storage: [sand("st", 40)] }, "st");
    assert.ok(take.ok);
    if (take.ok) assert.deepStrictEqual(strip(take.inventory.bag), [sand("a", 49)]);
  });

  it("Mercado: anúncio de pilha lido do banco com a quantidade", () => {
    const listing = readListing({
      id: "l1", sellerId: "p", sellerName: "P", item: { uid: "a", itemId: "health_potion", count: 20 },
      price: 100, fee: 5, createdAt: 0, expiresAt: 1, soldAt: null, buyerName: null, notified: false,
    });
    assert.deepStrictEqual(listing?.item, { uid: "a", itemId: "health_potion", count: 20 });
  });

  it("cliente vê kind, count e maxStack; peça continua com slot", () => {
    const potion = itemView({ uid: "a", itemId: "mana_potion", count: 12 });
    assert.strictEqual(potion?.kind, "potion");
    assert.strictEqual(potion?.count, 12);
    assert.strictEqual(potion?.maxStack, MAX_STACK);
    assert.strictEqual(potion?.slot, null);
    assert.strictEqual(potion?.sellPrice, 0);
    assert.strictEqual(itemView(sand("s", 1))?.kind, "material");
    const piece = itemView(sword("w"));
    assert.strictEqual(piece?.kind, "equipment");
    assert.strictEqual(piece?.count, 1);
    assert.strictEqual(piece?.slot, "hand");
    assert.strictEqual(inventoryView(withBag([sand("a", 3)])).bag[0]?.count, 3);
  });

  it("protocolo: bag_split valida uid e quantidade", () => {
    assert.deepStrictEqual(parseClientMessage(JSON.stringify({ type: "bag_split", data: { uid: "a", amount: 3 } })), {
      type: "bag_split",
      data: { uid: "a", amount: 3 },
    });
    assert.strictEqual(parseClientMessage(JSON.stringify({ type: "bag_split", data: { uid: "a", amount: 0 } })), null);
    assert.strictEqual(parseClientMessage(JSON.stringify({ type: "bag_split", data: { uid: "", amount: 2 } })), null);
    assert.strictEqual(parseClientMessage(JSON.stringify({ type: "bag_split", data: { uid: "a", amount: 1.5 } })), null);
  });
});
