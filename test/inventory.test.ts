import assert from "assert";

import { BAG_CAPACITY, destroyItem, equip, fullKitInventory, moveInBag, readInventory, starterInventory, unequip, type Inventory, type ItemStack } from "../src/items/inventory.js";
import {
  ABILITIES_PER_SLOT,
  ASSASSIN_SET,
  EQUIP_SLOTS,
  HEALER_SET,
  ITEMS,
  KNIGHT_SET,
  MAGE_SET,
  RANGER_SET,
  SET_BONUS_HP,
  SET_PROFILES,
  STARTER_BAG,
} from "../src/items/catalog.js";
import { inventoryView } from "../src/items/view.js";

describe("catálogo e inventário", () => {
  it("cada item tem o número certo de habilidades do slot; só armas têm ataque simples", () => {
    for (const item of Object.values(ITEMS)) {
      assert.strictEqual(item.abilities.length, ABILITIES_PER_SLOT[item.slot], item.id);
      assert.strictEqual(item.basicAttack !== null, item.slot === "hand", item.id);
    }
  });

  it("ids de habilidade são únicos no jogo inteiro (a recarga é guardada por id)", () => {
    const ids: string[] = Object.values(ITEMS).flatMap((item) => [
      ...(item.basicAttack === null ? [] : [item.basicAttack.id]),
      ...item.abilities.map((a) => a.id),
    ]);
    assert.strictEqual(new Set(ids).size, ids.length);
  });

  it("conjuntos ([JOGO-09]): 4 peças cada, perfil baixo/médio/alto, vida extra do nível, carta defensiva", () => {
    for (const set of [MAGE_SET, KNIGHT_SET, RANGER_SET, ASSASSIN_SET, HEALER_SET]) {
      const items = set.map((id) => ITEMS[id]);
      assert.deepStrictEqual(items.map((item) => item?.slot), ["hand", "head", "chest", "feet"], set.join());
      const name: string = items[0]?.set ?? "";
      const profile = SET_PROFILES[name];
      assert.ok(profile, name);
      const bonus: number = items.reduce((sum, item) => sum + (item?.bonusHp ?? 0), 0);
      assert.strictEqual(bonus, SET_BONUS_HP[profile.health], `${name}: vida extra do conjunto`);
      const abilities = items.flatMap((item) => item?.abilities ?? []);
      const defensive = abilities.filter((a) => a.shield > 0 || a.heal > 0 || a.damageReduction > 0);
      assert.ok(defensive.length >= 1, `${name}: carta defensiva`);
      const dealsDamage: boolean = items.some((item) => (item?.basicAttack?.damage ?? 0) > 0) || abilities.some((a) => a.damage > 0);
      assert.strictEqual(dealsDamage, profile.damage !== "zero", `${name}: dano zero = nenhuma carta de dano`);
    }
  });

  it("conta nova nasce sem nenhum item (nada vestido, mochila vazia) e sem presentes pendentes", () => {
    const inv: Inventory = starterInventory();
    for (const slot of EQUIP_SLOTS) assert.strictEqual(inv.equipped[slot], null, slot);
    assert.deepStrictEqual(STARTER_BAG, []);
    assert.deepStrictEqual(inv.bag, [], "mochila vazia");
    assert.deepStrictEqual(readInventory(JSON.parse(JSON.stringify(inv))).bag, [], "os presentes (contas antigas) não entram");
    assert.ok(fullKitInventory().bag.length <= BAG_CAPACITY, "o kit dos testes cabe na mochila");
    assert.ok(MAGE_SET.every((id) => ITEMS[id] !== undefined) && KNIGHT_SET.every((id) => ITEMS[id] !== undefined));
  });

  /** Inventário com a espada vestida e o cajado na mochila. */
  function swordAndStaff(): Inventory {
    return {
      equipped: { hand: { uid: "s", itemId: "knight_sword" }, head: { uid: "h", itemId: "mage_hat" }, chest: null, feet: { uid: "f", itemId: "mage_shoes" } },
      bag: [{ uid: "st", itemId: "arcane_staff" }],
      grants: ["sets_v1", "sets_v2"],
    };
  }

  it("equip troca direto: o item vestido volta para a mochila no lugar", () => {
    const inv: Inventory = swordAndStaff();
    const result = equip(inv, "st");
    assert.ok(result.ok);
    assert.strictEqual(result.inventory.equipped.hand?.uid, "st");
    assert.deepStrictEqual(result.inventory.bag.map((s) => s.itemId), ["knight_sword"]);
    assert.strictEqual(inv.equipped.hand?.itemId, "knight_sword", "o original não muda");
  });

  it("equip em slot vazio tira o item da mochila", () => {
    const inv: Inventory = fullKitInventory();
    const plate: ItemStack | undefined = inv.bag.find((s) => s.itemId === "knight_plate");
    assert.ok(plate);
    const result = equip(inv, plate.uid);
    assert.ok(result.ok);
    assert.strictEqual(result.inventory.equipped.chest?.uid, plate.uid);
    assert.strictEqual(result.inventory.bag.length, inv.bag.length - 1);
  });

  it("recusas: item fora da mochila, slot vazio, mochila cheia", () => {
    const inv: Inventory = swordAndStaff();
    assert.deepStrictEqual(equip(inv, "nao-existe"), { ok: false, reason: "item_not_found" });
    assert.deepStrictEqual(equip(inv, "h"), { ok: false, reason: "item_not_found" }, "vestido não está na mochila");

    const off = unequip(inv, "head");
    assert.ok(off.ok);
    assert.strictEqual(off.inventory.equipped.head, null);
    assert.deepStrictEqual(unequip(off.inventory, "head"), { ok: false, reason: "slot_empty" });

    const full: Inventory = { ...inv, bag: Array.from({ length: BAG_CAPACITY }, (_, i) => ({ uid: `u${i}`, itemId: "arcane_staff" })) };
    assert.deepStrictEqual(unequip(full, "feet"), { ok: false, reason: "bag_full" });
  });

  it("arrastar: unequip na vaga solta e bag_move troca de lugar ([CLI-10])", () => {
    const inv: Inventory = { ...swordAndStaff(), bag: [{ uid: "a", itemId: "arcane_staff" }, { uid: "b", itemId: "arcane_staff" }] };
    const off = unequip(inv, "head", 1);
    assert.ok(off.ok);
    const posOf = (inventory: Inventory, uid: string): number | undefined => inventory.bag.find((s) => s.uid === uid)?.pos;
    assert.strictEqual(posOf(off.inventory, "h"), 2, "vaga 1 ocupada: vai para a primeira livre");
    const free = unequip(inv, "head", 7);
    assert.ok(free.ok);
    assert.strictEqual(posOf(free.inventory, "h"), 7, "vaga livre escolhida (com buraco no meio)");
    const far = unequip(inv, "head", 99);
    assert.ok(far.ok);
    assert.strictEqual(posOf(far.inventory, "h"), 2, "além da mochila = primeira livre");

    const swapped = moveInBag(inv, 0, 1);
    assert.ok(swapped.ok);
    assert.deepStrictEqual(swapped.inventory.bag.map((s) => s.uid), ["b", "a"]);
    const toEmpty = moveInBag({ ...inv, bag: [...inv.bag, { uid: "c", itemId: "mage_hat" }] }, 0, 20);
    assert.ok(toEmpty.ok);
    assert.deepStrictEqual(toEmpty.inventory.bag.map((s) => s.uid), ["b", "c", "a"]);
    assert.strictEqual(toEmpty.inventory.bag.find((s) => s.uid === "a")?.pos, 20, "vaga livre = fica exatamente lá");
    assert.deepStrictEqual(moveInBag(inv, 5, 0), { ok: false, reason: "item_not_found" });
    assert.deepStrictEqual(moveInBag(inv, 0, -1), { ok: false, reason: "item_not_found" });
  });

  it("readInventory: sem dado → inicial; item desconhecido some; slot errado vai para a mochila", () => {
    assert.strictEqual(readInventory(undefined).equipped.hand, null);
    const inv: Inventory = readInventory({
      equipped: { hand: { uid: "a", itemId: "mage_shoes" }, head: { uid: "b", itemId: "item_apagado" }, chest: null },
      bag: [{ uid: "c", itemId: "arcane_staff" }, { lixo: true }],
      grants: ["sets_v1", "sets_v2"],
    });
    assert.strictEqual(inv.equipped.hand, null);
    assert.strictEqual(inv.equipped.head, null);
    assert.deepStrictEqual(inv.bag.map((s) => s.uid), ["a", "c"]);
  });

  it("conta antiga (sem grants) recebe uma vez os conjuntos novos que ainda não tem, com uid fixo", () => {
    const old = { equipped: { hand: { uid: "a", itemId: "knight_sword" } }, bag: [{ uid: "c", itemId: "item_apagado" }] };
    const inv: Inventory = readInventory(old);
    assert.deepStrictEqual(inv.grants, ["sets_v1", "sets_v2"]);
    const given: string[] = inv.bag.map((s) => s.itemId); // item_apagado some (não existe mais)
    const expected: string[] = [...MAGE_SET, ...KNIGHT_SET, ...RANGER_SET, ...ASSASSIN_SET, ...HEALER_SET];
    assert.deepStrictEqual(given, expected.filter((id) => id !== "knight_sword"), "não duplica o que já tem");
    assert.deepStrictEqual(readInventory(old).bag, inv.bag, "ler de novo antes de salvar dá os mesmos uids");
    assert.deepStrictEqual(readInventory(inv).bag, inv.bag, "depois de salvo não dá de novo");

    const nearlyFull = { equipped: {}, bag: Array.from({ length: BAG_CAPACITY - 2 }, (_, i) => ({ uid: `u${i}`, itemId: "arcane_staff" })) };
    assert.strictEqual(readInventory(nearlyFull).bag.length, BAG_CAPACITY, "só o que couber");
  });

  it("view: cartas da arma, ataque simples e o soco sem arma", () => {
    const view = inventoryView(swordAndStaff());
    assert.deepStrictEqual(view.equipped.hand?.abilities.map((a) => a.title), ["Corte em linha", "Avanço heroico", "Desafio"]);
    assert.strictEqual(view.equipped.hand?.basicAttack?.range, 2.8);
    assert.strictEqual(view.equipped.feet?.abilities[0]?.id, "blink");
    assert.strictEqual(view.unarmedAttack.id, "punch");
    assert.strictEqual(view.equipped.feet?.abilities[0]?.cooldown, 30, "recarga vai para o cliente");
    assert.strictEqual(view.equipped.hand?.basicAttack?.castTime, 0.65, "tempo de execução vai para o cliente");
    assert.ok(Math.abs((view.equipped.hand?.basicAttack?.arc ?? 0) - Math.PI / 2) < 1e-9, "leque de 90° vai para a prévia");
    assert.strictEqual(view.equipped.hand?.abilities[0]?.damage, 14, "dano vai para a ficha do item");
    assert.strictEqual(view.equipped.hand?.set, "Cavaleiro");
    assert.ok(view.equipped.head?.description);
  });

  it("destrói item da mochila ou vestido e recusa o que não existe ([JOGO-24])", () => {
    const inv: Inventory = {
      ...starterInventory(),
      equipped: { hand: { uid: "w", itemId: "knight_sword" }, head: null, chest: null, feet: null },
      bag: [{ uid: "a", itemId: "arcane_staff" }, { uid: "b", itemId: "mage_hat" }],
    };
    const fromBag = destroyItem(inv, "a");
    assert.ok(fromBag.ok);
    assert.deepStrictEqual(fromBag.inventory.bag.map((stack) => stack.uid), ["b"]);
    const worn = destroyItem(inv, "w");
    assert.ok(worn.ok);
    assert.strictEqual(worn.inventory.equipped.hand, null);
    assert.strictEqual(worn.inventory.bag.length, 2);
    const missing = destroyItem(inv, "zzz");
    assert.ok(!missing.ok);
    assert.strictEqual(missing.reason, "item_not_found");
  });
});
