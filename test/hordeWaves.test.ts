import assert from "assert";

import { HORDE_RADIUS, HORDE_SIZE, HORDE_VOTE_EVERY, hordeMonsters, isVoteWave, monsterLayoutsFor } from "../src/horde/waves.js";
import { HordeVote } from "../src/horde/vote.js";
import { HORDE_BAG_DRAWS, HORDE_REWARD_FACTOR, fragmentsPerDraw, hordeReward, rollHordeBag } from "../src/horde/rewards.js";
import { goldReward, xpReward } from "../src/progression/level.js";
import { WORLD_MAPS } from "../src/zones/world.js";
import { getItem } from "../src/items/catalog.js";
import { getStackable, hordeBagId, hordeBagLevel } from "../src/items/stackables.js";

/** Contas puras da Horda: hordas, votação, prêmio e sacola (plan-6). */

/** Sorteio repetível (mulberry32) para os testes. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("hordas (plan-6)", () => {
  it("20 monstros por horda, nível = horda, ids únicos, na borda, mistura corpo a corpo e à distância", () => {
    const layouts = monsterLayoutsFor(7, HORDE_RADIUS, seeded(1));
    assert.strictEqual(layouts.length, HORDE_SIZE);
    assert.ok(layouts.every((s) => s.layout.level === 7 && !s.layout.boss));
    assert.strictEqual(new Set(layouts.map((s) => s.layout.id)).size, HORDE_SIZE);
    for (const s of layouts) {
      const distance = Math.hypot(s.layout.x, s.layout.z);
      assert.ok(distance > HORDE_RADIUS * 0.85 && distance < HORDE_RADIUS, `na borda (${distance})`);
    }
    const roles = new Set(layouts.map((s) => s.layout.role));
    assert.deepStrictEqual([...roles].sort(), ["melee", "ranged"]);
  });

  it("aparência sorteada entre os mapas (várias hordas usam vários mapas)", () => {
    const maps = new Set<string>();
    for (let wave = 1; wave <= 10; wave++) for (const s of monsterLayoutsFor(wave, HORDE_RADIUS, seeded(wave))) maps.add(s.map.id);
    assert.ok(maps.size > 3, `${maps.size} mapas diferentes`);
    assert.ok([...maps].every((id) => WORLD_MAPS.some((m) => m.id === id)));
  });

  it("monstros prontos para a zona: nunca renascem, enxergam a arena toda e nunca desistem", () => {
    const monsters = hordeMonsters(3, HORDE_RADIUS, seeded(5));
    assert.strictEqual(monsters.length, HORDE_SIZE);
    for (const m of monsters) {
      assert.strictEqual(m.level, 3);
      assert.strictEqual(m.respawnSeconds, Number.POSITIVE_INFINITY);
      assert.ok(m.behavior?.kind === "zombie" && m.behavior.aggroRadius >= HORDE_RADIUS * 2 && m.behavior.leashRadius >= HORDE_RADIUS * 2);
    }
  });

  it("votação só nas hordas 5, 10, 15...", () => {
    assert.strictEqual(HORDE_VOTE_EVERY, 5);
    assert.deepStrictEqual([1, 4, 5, 6, 10, 15, 16].map((wave) => isVoteWave(wave)), [false, false, true, false, true, true, false]);
    assert.strictEqual(isVoteWave(0), false);
  });
});

describe("votação da Horda (plan-6)", () => {
  const four = ["a", "b", "c", "d"];

  it("empate = ficar; maioria sair = sair; sem voto = ficar", () => {
    const tie = new HordeVote(four);
    tie.cast("a", "leave");
    tie.cast("b", "leave");
    tie.cast("c", "stay");
    tie.cast("d", "stay");
    assert.strictEqual(tie.resolve(), "stay");
    const majority = new HordeVote(four);
    for (const id of ["a", "b", "c"]) majority.cast(id, "leave");
    assert.strictEqual(majority.resolve(), "leave");
    assert.strictEqual(new HordeVote(four).resolve(), "stay");
    const solo = new HordeVote(["a"]);
    solo.cast("a", "leave");
    assert.strictEqual(solo.resolve(), "leave");
  });

  it("quem caiu conta como ficar (não votou) e mortos votam; só membro vota", () => {
    const v = new HordeVote(four);
    v.cast("a", "leave");
    v.cast("b", "leave");
    v.cast("c", "leave");
    assert.strictEqual(v.resolve(), "leave");
    assert.strictEqual(v.cast("intruso", "leave"), false);
    const v2 = new HordeVote(four);
    v2.cast("a", "leave");
    v2.cast("b", "leave");
    assert.strictEqual(v2.resolve(), "stay", "2 de 4 e dois sem voto: empate = ficar");
  });

  it("fecha cedo quando todos os online votaram (o offline não precisa)", () => {
    const v = new HordeVote(four);
    const online = new Set(["a", "b", "c"]);
    v.cast("a", "stay");
    v.cast("b", "stay");
    assert.strictEqual(v.isComplete(online), false);
    v.cast("c", "leave");
    assert.strictEqual(v.isComplete(online), true);
  });
});

describe("prêmio da Horda (plan-6)", () => {
  it("XP e moedas = soma de 20 × recompensa de cada nível de 1 a N × fator; cresce com N", () => {
    const one = hordeReward(1);
    assert.strictEqual(one.xp, Math.round(HORDE_SIZE * xpReward(1) * HORDE_REWARD_FACTOR * 10) / 10);
    assert.strictEqual(one.gold, Math.round(HORDE_SIZE * goldReward(1) * HORDE_REWARD_FACTOR));
    let previous = hordeReward(0);
    for (let n = 1; n <= 30; n++) {
      const current = hordeReward(n);
      assert.ok(current.xp > previous.xp && current.gold >= previous.gold, `monotônica em ${n}`);
      previous = current;
    }
    const five = hordeReward(5);
    let xp = 0;
    for (let k = 1; k <= 5; k++) xp += HORDE_SIZE * xpReward(k);
    assert.strictEqual(five.xp, Math.round(xp * HORDE_REWARD_FACTOR * 10) / 10);
  });

  it("VIP e poção multiplicam XP e moedas", () => {
    const base = hordeReward(10);
    const doubled = hordeReward(10, { xp: 2, gold: 2 });
    assert.ok(Math.abs(doubled.xp - base.xp * 2) < 0.2);
    assert.ok(Math.abs(doubled.gold - base.gold * 2) <= 1);
  });

  it("sacola: 5 sorteios; equipamento de nível N ou fragmentos de N/5 + 2", () => {
    assert.strictEqual(fragmentsPerDraw(5), 3);
    assert.strictEqual(fragmentsPerDraw(10), 4);
    assert.strictEqual(fragmentsPerDraw(1), 2);
    let equipment = 0;
    let draws = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const loot = rollHordeBag(10, seeded(seed));
      assert.strictEqual(loot.fragments % fragmentsPerDraw(10), 0);
      const equipmentDraws = loot.items.length;
      const fragmentDraws = loot.fragments / fragmentsPerDraw(10);
      assert.strictEqual(equipmentDraws + fragmentDraws, HORDE_BAG_DRAWS, "cada sorteio vira uma coisa só");
      for (const item of loot.items) {
        assert.ok(getItem(item.itemId) !== undefined);
        assert.strictEqual(item.level ?? 0, 10, "nível N");
      }
      equipment += equipmentDraws;
      draws += HORDE_BAG_DRAWS;
    }
    const share = equipment / draws;
    assert.ok(share > 0.5 && share < 0.7, `~60% equipamento (${share})`);
  });
});

describe("Sacola de horda como item (plan-6)", () => {
  it("id horde_bag_<N> vira empilhável; ids inválidos não", () => {
    assert.strictEqual(hordeBagId(5), "horde_bag_5");
    assert.strictEqual(hordeBagLevel("horde_bag_12"), 12);
    for (const bad of ["horde_bag_0", "horde_bag_", "horde_bag_01", "horde_bag_-1", "horde_bag_1.5", "horde_bag_x", "horde_bag_9999999", "xhorde_bag_1"]) {
      assert.strictEqual(hordeBagLevel(bad), null, bad);
      assert.strictEqual(getStackable(bad), undefined, bad);
    }
    const def = getStackable("horde_bag_5");
    assert.ok(def !== undefined);
    assert.strictEqual(def.name, "Sacola de horda +5");
    assert.strictEqual(def.kind, "bag");
    assert.strictEqual(getStackable("horde_bag_5"), def, "mesma instância");
  });
});
