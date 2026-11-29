import assert from "assert";

import { balanceRow, hoursToReach, type BalanceRow } from "../src/progression/balance.js";
import { RARITIES, RARITY_WEIGHTS, pickRarity, rarityRolls, readRarity, rollRarity } from "../src/items/rarity.js";
import { rollItem, lootPool } from "../src/items/loot.js";
import { attributeEffectsOf, equip, readInventory, starterInventory } from "../src/items/inventory.js";

/** Classes de dano (as outras — Cavaleiro e Curandeiro — matam mais devagar de propósito). */
const DAMAGE_CLASSES: readonly string[] = ["Mago", "Atirador", "Assassino"];

/** Gerador previsível (LCG) para os sorteios do teste. */
function seeded(seed: number): () => number {
  let state: number = seed;
  return (): number => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe("balanceamento ([JOGO-31])", () => {
  it("imprime a tabela por nível", () => {
    const lines: string[] = ["nível | vida jog | vida zumbi | s p/ matar (Mag/Cav/Ati/Ass/Cur) | s aguentando | min/nível"];
    for (const level of [0, 5, 10, 20, 30, 50, 75, 100]) {
      const row: BalanceRow = balanceRow(level);
      const kills: string = Object.values(row.killSeconds).map((s) => s.toFixed(1)).join("/");
      lines.push(`${level} | ${row.playerHp.toFixed(0)} | ${row.zombieHp.toFixed(0)} | ${kills} | ${row.surviveSeconds.toFixed(1)} | ${row.minutesToLevel.toFixed(1)}`);
    }
    lines.push(`horas até o 20: ${hoursToReach(20).toFixed(1)} · até o 50: ${hoursToReach(50).toFixed(1)} · até o 100: ${hoursToReach(100).toFixed(1)}`);
    console.log(lines.join("\n"));
  });

  it("classes de dano matam um zumbi do seu nível em 8–13 s até o nível 30 (e no máximo 25 s no 100)", () => {
    for (let level = 0; level <= 30; level++) {
      const row: BalanceRow = balanceRow(level);
      for (const name of DAMAGE_CLASSES) {
        const seconds: number = row.killSeconds[name] ?? Infinity;
        assert.ok(seconds >= 8 && seconds <= 13, `${name} nível ${level}: ${seconds.toFixed(1)} s`);
      }
    }
    for (const name of DAMAGE_CLASSES) assert.ok((balanceRow(100).killSeconds[name] ?? Infinity) <= 25, name);
  });

  it("tanque e curandeiro matam sozinhos, mais devagar (até 25 s no começo)", () => {
    for (const name of ["Cavaleiro", "Curandeiro"]) {
      const seconds: number = balanceRow(0).killSeconds[name] ?? Infinity;
      assert.ok(seconds <= 25, `${name}: ${seconds.toFixed(1)} s`);
    }
  });

  it("um zumbi do seu nível mata em 9–16 s até o nível 10 (exige atenção; 3 juntos é perigoso)", () => {
    for (let level = 0; level <= 10; level++) {
      const row: BalanceRow = balanceRow(level);
      assert.ok(row.surviveSeconds >= 9 && row.surviveSeconds <= 16, `lutador nível ${level}: ${row.surviveSeconds.toFixed(1)} s`);
      assert.ok(row.surviveShooterSeconds >= 9 && row.surviveShooterSeconds <= 16, `cuspidor nível ${level}`);
    }
  });

  it("minutos por nível sobem aos poucos: ~3 no 0, ~10 no 20, ~30 no 50, ~60 no 100", () => {
    const bands: ReadonlyArray<readonly [number, number, number]> = [
      [0, 2, 4],
      [20, 7, 13],
      [50, 18, 40],
      [100, 45, 75],
    ];
    for (const [level, min, max] of bands) {
      const minutes: number = balanceRow(level).minutesToLevel;
      assert.ok(minutes >= min && minutes <= max, `nível ${level}: ${minutes.toFixed(1)} min`);
    }
    for (let level = 1; level <= 150; level++) {
      assert.ok(balanceRow(level).minutesToLevel > balanceRow(level - 1).minutesToLevel, `nível ${level} não pode ser mais rápido que o anterior`);
    }
    const hours: number = hoursToReach(100);
    assert.ok(hours >= 30 && hours <= 70, `até o 100: ${hours.toFixed(1)} h`);
  });
});

describe("raridade dos itens ([JOGO-31])", () => {
  it("pesos 60/25/10/4/1 e sorteio pelos pesos", () => {
    assert.deepStrictEqual(RARITIES.map((id) => RARITY_WEIGHTS[id]), [60, 25, 10, 4, 1]);
    assert.strictEqual(pickRarity(0), "common");
    assert.strictEqual(pickRarity(0.59), "common");
    assert.strictEqual(pickRarity(0.6), "uncommon");
    assert.strictEqual(pickRarity(0.86), "rare");
    assert.strictEqual(pickRarity(0.96), "epic");
    assert.strictEqual(pickRarity(0.995), "legendary");
    assert.strictEqual(pickRarity(1), "legendary");
  });

  it("chefe sorteia duas vezes e fica com a melhor", () => {
    const rolls: number[] = [0.1, 0.97];
    assert.strictEqual(rollRarity(() => rolls.shift() ?? 0, true), "epic");
    const again: number[] = [0.97, 0.1];
    assert.strictEqual(rollRarity(() => again.shift() ?? 0, true), "epic");
    const normal: number[] = [0.1, 0.97];
    assert.strictEqual(rollRarity(() => normal.shift() ?? 0, false), "common");
  });

  it("mais sorteios de atributo quanto mais rara (item de nível 0 raro também ganha)", () => {
    assert.strictEqual(rarityRolls(10, "common"), 10);
    assert.strictEqual(rarityRolls(10, "uncommon"), 14);
    assert.strictEqual(rarityRolls(10, "rare"), 17);
    assert.strictEqual(rarityRolls(10, "epic"), 23);
    assert.strictEqual(rarityRolls(10, "legendary"), 35);
    assert.strictEqual(rarityRolls(0, "common"), 0);
    assert.strictEqual(rarityRolls(0, "rare"), 2);
  });

  it("item que cai guarda a raridade (comum fica sem o campo) e ela sobrevive a salvar/ler", () => {
    const random: () => number = seeded(7);
    const seen: Set<string> = new Set();
    for (let i = 0; i < 400; i++) {
      const stack = rollItem(lootPool("armor"), 20, random);
      assert.ok(stack !== null);
      seen.add(stack.rarity ?? "common");
      assert.notStrictEqual(stack.rarity, "common");
      const saved = readInventory({ equipped: {}, bag: [JSON.parse(JSON.stringify(stack))] });
      assert.strictEqual(saved.bag[0]?.rarity, stack.rarity);
    }
    assert.ok(seen.has("common") && seen.has("uncommon") && seen.has("rare"), [...seen].join(","));
    assert.strictEqual(readRarity("lixo"), undefined);
    assert.strictEqual(readRarity("common"), undefined);
    assert.strictEqual(readRarity("epic"), "epic");
  });

  it("vestir e tirar um item devolve os atributos exatamente ao que eram", () => {
    const random: () => number = seeded(11);
    const base = starterInventory();
    const before = attributeEffectsOf(base);
    for (let i = 0; i < 50; i++) {
      const stack = rollItem(lootPool("armor"), 30, random);
      assert.ok(stack !== null);
      const withItem = { ...base, bag: [...base.bag, stack] };
      const worn = equip(withItem, stack.uid);
      assert.ok(worn.ok);
      const original = base.equipped;
      const restored = { ...worn.inventory, equipped: original };
      assert.deepStrictEqual(attributeEffectsOf(restored), before);
    }
  });
});
