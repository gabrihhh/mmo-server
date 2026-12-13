import assert from "assert";

import {
  LEVEL_EQUALIZE,
  arenaInventory,
  arenaLevelsOf,
  arenaProgress,
  buildOf,
  loadoutOf,
  roleOf,
  teamSize,
  type ArenaLoadout,
} from "../src/arena/build.js";
import { ACCEPT_WINDOW_MS, ColosseumQueue, DECLINE_BAN_MS, type AcceptResolution, type PendingMatch } from "../src/arena/queue.js";
import {
  MAX_ROUNDS,
  addRoundPoint,
  averageHpPercent,
  eliminationWinner,
  matchOutcome,
  timeoutWinner,
  type TeamRoundState,
} from "../src/arena/rounds.js";
import {
  DAILY_REWARD_LIMIT,
  NO_DAILY_REWARDS,
  applyRating,
  applyRewardToProgress,
  colosseumReward,
  countReward,
  rewardsToday,
  type RewardInput,
} from "../src/arena/rewards.js";
import { EMPTY_WARDROBE } from "../src/premium/cosmetics.js";
import { EMPTY_COLOSSEUM_RECORD, applyMatchToRecord, readColosseumRecord, withBan } from "../src/arena/record.js";
import { colosseumModeOf, colosseumValue } from "../src/progression/ranking.js";
import { getItem } from "../src/items/catalog.js";
import { parseColosseumQueueData } from "../src/net/protocol.js";
import { attributeEffectsOf, basicAttackOf, equippedAbilities, lookLevelsOf, type Inventory } from "../src/items/inventory.js";
import { loadoutOfSets } from "./helpers.js";
import { xpToNextLevel } from "../src/progression/level.js";

const DPS: ArenaLoadout = loadoutOfSets({ hand: "Mago", head: "Cavaleiro", chest: "Cavaleiro", feet: "Assassino" });
const HEALER: ArenaLoadout = loadoutOfSets({ hand: "Curandeiro", head: "Curandeiro", chest: "Cavaleiro", feet: "Mago" });
const LEVEL = 20;

describe("Coliseu — peças do corpo", () => {
  it("a mão decide o papel (sem arma = DPS) e o tamanho do time vem do modo", () => {
    assert.strictEqual(roleOf(DPS), "dps");
    assert.strictEqual(roleOf(HEALER), "healer");
    assert.strictEqual(roleOf(loadoutOfSets({ hand: null, head: "Curandeiro", chest: null, feet: null })), "dps");
    assert.deepStrictEqual([teamSize("1x1"), teamSize("2x2"), teamSize("3x3")], [1, 2, 3]);
  });

  it("loadoutOf copia só o que está vestido, com melhoria e atributos", () => {
    const inventory: Inventory = {
      equipped: { hand: { uid: "x1", itemId: "arcane_staff", level: 3, attrs: { crit: 2 } }, head: null, chest: null, feet: null },
      bag: [{ uid: "p1", itemId: "knight_sword" }],
      grants: ["g"],
    };
    const loadout: ArenaLoadout = loadoutOf(inventory);
    assert.deepStrictEqual(loadout.hand, inventory.equipped.hand);
    assert.notStrictEqual(loadout.hand, inventory.equipped.hand, "é cópia");
    assert.strictEqual(loadout.head, null);
    assert.deepStrictEqual(buildOf(loadout), { hand: "Mago", head: "", chest: "", feet: "" });
  });

  it("inventário sintético: as peças da conta (+N e atributos), uid de arena, mochila vazia, peça faltando vai sem", () => {
    const worn: ArenaLoadout = { ...DPS, hand: { uid: "real", itemId: "arcane_staff", level: 2, attrs: { crit: 3 } }, feet: null };
    const inventory = arenaInventory(worn);
    assert.strictEqual(inventory.equipped.hand?.itemId, "arcane_staff");
    assert.strictEqual(inventory.equipped.hand?.level, 2);
    assert.strictEqual(inventory.equipped.head?.itemId, "knight_helm");
    assert.strictEqual(inventory.equipped.feet, null);
    assert.ok(inventory.equipped.hand?.uid.startsWith("arena-"));
    assert.deepStrictEqual(inventory.bag, []);
    assert.deepStrictEqual(inventory.grants, []);
    assert.deepStrictEqual(lookLevelsOf(inventory), { hand: 2 });
    assert.ok((attributeEffectsOf(inventory).crit ?? 0) > 0);
    assert.strictEqual(basicAttackOf(inventory).id, getItem("arcane_staff")?.basicAttack?.id);
    assert.ok(equippedAbilities(inventory).size > 0);
    assert.deepStrictEqual(arenaProgress(30), { level: 30, xp: 0, gold: 0 });
  });

  it("equalização: o nível é puxado para a média da partida, sem sair do lugar quando todos são iguais", () => {
    assert.strictEqual(LEVEL_EQUALIZE, 0.5);
    assert.deepStrictEqual(arenaLevelsOf([10, 90]), [30, 70]);
    assert.deepStrictEqual(arenaLevelsOf([20, 20, 20]), [20, 20, 20]);
    assert.deepStrictEqual(arenaLevelsOf([0, 1, 100]), [17, 17, 67], "média 33,7: 0→17, 1→17, 100→67");
    assert.deepStrictEqual(arenaLevelsOf([]), []);
  });
});

describe("Coliseu — fila", () => {
  const NOW = 1_000_000;

  it("1x1 recusa healer, uma fila por vez e bloqueio da conta", () => {
    const queue = new ColosseumQueue();
    assert.deepStrictEqual(queue.join("h", "1x1", HEALER, LEVEL, NOW, 0), { ok: false, reason: "healer_not_allowed" });
    assert.deepStrictEqual(queue.join("a", "1x1", DPS, LEVEL, NOW, 0), { ok: true });
    assert.deepStrictEqual(queue.join("a", "2x2", DPS, LEVEL, NOW, 0), { ok: false, reason: "already_queued" });
    assert.deepStrictEqual(queue.join("b", "1x1", DPS, LEVEL, NOW, NOW + 1), { ok: false, reason: "queue_banned" });
    assert.deepStrictEqual(queue.status("a"), { kind: "queued", mode: "1x1" });
  });

  it("o Guarda-roupa da entrada na fila vai junto para a partida ([JOGO-37])", () => {
    const queue = new ColosseumQueue();
    const wardrobe = { ...EMPTY_WARDROBE, sets: { Cavaleiro: "skin_set_knight" as const }, aura: "aura_arcane" as const };
    queue.join("a", "1x1", DPS, LEVEL, NOW, 0, wardrobe);
    queue.join("b", "1x1", DPS, LEVEL, NOW, 0);
    const [match] = queue.tryMatch(NOW, 0);
    assert.ok(match !== undefined);
    const all = [...match.teams[0], ...match.teams[1]];
    assert.deepStrictEqual(all.find((entry) => entry.playerId === "a")?.wardrobe, wardrobe);
    assert.deepStrictEqual(all.find((entry) => entry.playerId === "b")?.wardrobe, EMPTY_WARDROBE);
  });

  it("monta por ordem de chegada com a composição certa e tira da fila na hora", () => {
    const queue = new ColosseumQueue();
    for (const id of ["d1", "d2", "d3", "d4", "d5"]) queue.join(id, "3x3", DPS, LEVEL, NOW, 0);
    queue.join("h1", "3x3", HEALER, LEVEL, NOW, 0);
    assert.deepStrictEqual(queue.tryMatch(NOW, 0), [], "falta um healer");
    queue.join("h2", "3x3", HEALER, LEVEL, NOW, 0);
    const [match] = queue.tryMatch(NOW, 0);
    assert.ok(match !== undefined);
    const ids = (team: PendingMatch["teams"][0]): string[] => team.map((entry) => entry.playerId);
    assert.deepStrictEqual(ids(match.teams[0]), ["d1", "d3", "h1"]);
    assert.deepStrictEqual(ids(match.teams[1]), ["d2", "d4", "h2"]);
    assert.strictEqual(queue.waiting("3x3"), 1, "d5 continua esperando");
    assert.strictEqual(queue.status("d1").kind, "pending");
    assert.strictEqual(match.deadlineMs, NOW + ACCEPT_WINDOW_MS);
  });

  it("todos aceitam → começa (aceitar de novo não muda nada)", () => {
    const queue = new ColosseumQueue();
    queue.join("a", "1x1", DPS, LEVEL, NOW, 0);
    queue.join("b", "1x1", DPS, LEVEL, NOW, 0);
    queue.tryMatch(NOW, 0);
    assert.strictEqual(queue.accept("a"), "waiting");
    assert.strictEqual(queue.accept("a"), "waiting");
    const result = queue.accept("b");
    assert.ok(typeof result === "object" && result.kind === "start");
    assert.strictEqual(queue.status("a").kind, "none");
    assert.strictEqual(queue.accept("a"), "not_pending");
  });

  it("recusa devolve os outros à frente da fila; quem recusou sai", () => {
    const queue = new ColosseumQueue();
    queue.join("a", "1x1", DPS, LEVEL, NOW, 0);
    queue.join("b", "1x1", DPS, LEVEL, NOW, 0);
    queue.tryMatch(NOW, 0);
    queue.join("c", "1x1", DPS, LEVEL, NOW, 0);
    const result: AcceptResolution | null = queue.decline("b", NOW);
    assert.ok(result?.kind === "cancel");
    assert.deepStrictEqual(result.refused, ["b"]);
    assert.deepStrictEqual(result.returned, ["a"]);
    assert.deepStrictEqual(result.bans, []);
    assert.strictEqual(queue.status("b").kind, "none");
    const [next] = queue.tryMatch(NOW, 0);
    assert.deepStrictEqual(next?.teams.flat().map((entry) => entry.playerId), ["a", "c"], "a volta na frente de c");
  });

  it("deixar o tempo passar conta como recusa; 2 seguidas = bloqueio de 2 min", () => {
    const queue = new ColosseumQueue();
    queue.join("a", "1x1", DPS, LEVEL, NOW, 0);
    queue.join("b", "1x1", DPS, LEVEL, NOW, 0);
    queue.tryMatch(NOW, 0);
    queue.accept("a");
    assert.deepStrictEqual(queue.expire(NOW + ACCEPT_WINDOW_MS - 1), []);
    const [first] = queue.expire(NOW + ACCEPT_WINDOW_MS);
    assert.ok(first?.kind === "cancel");
    assert.deepStrictEqual(first.refused, ["b"]);
    queue.join("b", "1x1", DPS, LEVEL, NOW, 0);
    queue.tryMatch(NOW, 0);
    const second = queue.leave("b", NOW + 10);
    assert.ok(second?.kind === "cancel");
    assert.deepStrictEqual(second.bans, [{ playerId: "b", untilMs: NOW + 10 + DECLINE_BAN_MS }]);
  });

  it("aceitar zera as recusas seguidas", () => {
    const queue = new ColosseumQueue();
    queue.join("a", "1x1", DPS, LEVEL, NOW, 0);
    queue.join("b", "1x1", DPS, LEVEL, NOW, 0);
    queue.tryMatch(NOW, 0);
    queue.decline("b", NOW);
    queue.join("b", "1x1", DPS, LEVEL, NOW, 0);
    queue.tryMatch(NOW, 0);
    queue.accept("b");
    const result = queue.decline("a", NOW);
    assert.ok(result?.kind === "cancel");
    queue.tryMatch(NOW, 0);
    queue.join("c", "1x1", DPS, LEVEL, NOW, 0);
    queue.tryMatch(NOW, 0);
    const again = queue.decline("b", NOW);
    assert.ok(again?.kind === "cancel");
    assert.deepStrictEqual(again.bans, [], "a 1ª recusa foi apagada pelo aceite");
  });

  it("sair da fila esperando não conta recusa; limite de partidas segura a fila", () => {
    const queue = new ColosseumQueue({ maxActiveMatches: 1 });
    queue.join("a", "1x1", DPS, LEVEL, NOW, 0);
    assert.strictEqual(queue.leave("a", NOW), null);
    assert.strictEqual(queue.status("a").kind, "none");
    for (const id of ["a", "b", "c", "d"]) queue.join(id, "1x1", DPS, LEVEL, NOW, 0);
    assert.strictEqual(queue.tryMatch(NOW, 0).length, 1, "a 2ª espera vaga");
    assert.strictEqual(queue.tryMatch(NOW, 1).length, 0);
  });
});

describe("Coliseu — rounds", () => {
  const team = (hpFractions: number[], damage: number = 0): TeamRoundState => ({ hpFractions, damage });

  it("eliminação, morte no mesmo tick e round que continua", () => {
    assert.strictEqual(eliminationWinner([team([0.5, 0]), team([0.1])]), undefined);
    assert.strictEqual(eliminationWinner([team([0, 0]), team([0.1])]), 1);
    assert.strictEqual(eliminationWinner([team([0.2]), team([0, 0, 0])]), 0);
    assert.strictEqual(eliminationWinner([team([0]), team([0])]), null);
  });

  it("tempo: média de vida % com 1 casa, depois dano, depois ninguém", () => {
    assert.strictEqual(averageHpPercent(team([1, 0, 0.5])), 50);
    assert.strictEqual(timeoutWinner([team([0.6]), team([0.5])]), 0);
    // 33,33% e 33,34% viram 33,3 os dois: decide o dano.
    assert.strictEqual(timeoutWinner([team([0.3333], 10), team([0.3334], 20)]), 1);
    assert.strictEqual(timeoutWinner([team([0.5], 10), team([0.5], 10)]), null);
  });

  it("melhor de 3: primeiro a 2 vence; no limite de 3 rounds decide pelos pontos ou empata", () => {
    assert.strictEqual(MAX_ROUNDS, 3);
    assert.deepStrictEqual(matchOutcome([2, 0], 2), { over: true, winner: 0 });
    assert.deepStrictEqual(matchOutcome([1, 1], 2), { over: false });
    assert.deepStrictEqual(matchOutcome([0, 2], 2), { over: true, winner: 1 });
    assert.deepStrictEqual(matchOutcome([1, 0], MAX_ROUNDS), { over: true, winner: 0 });
    assert.deepStrictEqual(matchOutcome([0, 0], MAX_ROUNDS), { over: true, winner: null });
    assert.deepStrictEqual(matchOutcome([1, 1], MAX_ROUNDS), { over: true, winner: null });
    assert.deepStrictEqual(addRoundPoint([1, 1], 1), [1, 2]);
    assert.deepStrictEqual(addRoundPoint([1, 1], null), [1, 1]);
  });
});

describe("Coliseu — prêmio e ranking", () => {
  const base: RewardInput = { outcome: "win", level: 10, teamSize: 3, teammateAbandoned: false, multipliers: { xp: 1, gold: 1 }, rewardedToday: 0 };

  it("vitória, derrota e empate seguem a tabela", () => {
    const xpNext: number = xpToNextLevel(10);
    assert.deepStrictEqual(colosseumReward(base), { gold: 100, xp: Math.round(xpNext * 0.4 * 10) / 10, points: 10, ratingDelta: 20, rewarded: true });
    const loss = colosseumReward({ ...base, outcome: "loss" });
    assert.deepStrictEqual([loss.gold, loss.points, loss.ratingDelta], [30, 3, -20]);
    assert.strictEqual(loss.xp, Math.round(xpNext * 0.12 * 10) / 10);
    assert.strictEqual(colosseumReward({ ...base, outcome: "draw" }).ratingDelta, 0);
  });

  it("VIP/poção multiplicam só moedas e XP", () => {
    const boosted = colosseumReward({ ...base, multipliers: { xp: 2, gold: 1.2 } });
    const plain = colosseumReward(base);
    assert.strictEqual(boosted.gold, 120);
    assert.strictEqual(boosted.xp, Math.round(xpToNextLevel(10) * 0.4 * 2 * 10) / 10);
    assert.strictEqual(boosted.points, plain.points);
    assert.strictEqual(boosted.ratingDelta, plain.ratingDelta);
  });

  it("abandono: nada e −20 × tamanho do time; colega que perdeu não perde ranking", () => {
    assert.deepStrictEqual(colosseumReward({ ...base, outcome: "abandon" }), { gold: 0, xp: 0, points: 0, ratingDelta: -60, rewarded: false });
    assert.strictEqual(colosseumReward({ ...base, outcome: "abandon", teamSize: 1 }).ratingDelta, -20);
    const mate = colosseumReward({ ...base, outcome: "loss", teammateAbandoned: true });
    assert.deepStrictEqual([mate.gold, mate.ratingDelta], [30, 0]);
  });

  it("teto diário: depois de 10 partidas, só o ranking conta", () => {
    const capped = colosseumReward({ ...base, rewardedToday: DAILY_REWARD_LIMIT });
    assert.deepStrictEqual(capped, { gold: 0, xp: 0, points: 0, ratingDelta: 20, rewarded: false });
    const now: number = Date.UTC(2026, 10, 19, 15);
    const daily = countReward(countReward(NO_DAILY_REWARDS, now), now);
    assert.strictEqual(rewardsToday(daily, now), 2);
    // Meia-noite de Brasília = 03:00 UTC: o contador zera.
    assert.strictEqual(rewardsToday(daily, Date.UTC(2026, 10, 20, 3)), 0);
  });

  it("ranking nunca abaixo de 0 e a XP pode subir de nível", () => {
    assert.strictEqual(applyRating(10, -60), 0);
    assert.strictEqual(applyRating(10, 20), 30);
    const progress = applyRewardToProgress({ level: 0, xp: 150, gold: 5 }, { gold: 100, xp: 20, points: 10, ratingDelta: 20, rewarded: true });
    assert.deepStrictEqual(progress, { level: 1, xp: 10, gold: 105 });
  });
});

describe("Coliseu — dados na conta e ranking", () => {
  const NOW: number = Date.UTC(2026, 10, 19, 15);
  const win = { gold: 100, xp: 10, points: 10, ratingDelta: 20, rewarded: true };
  const loss = { gold: 30, xp: 3, points: 3, ratingDelta: -20, rewarded: true };

  it("aplica ranking (piso 0), Pontos, teto diário e o saldo do dia/semana", () => {
    let record = applyMatchToRecord(EMPTY_COLOSSEUM_RECORD, "2x2", win, NOW);
    record = applyMatchToRecord(record, "2x2", loss, NOW);
    record = applyMatchToRecord(record, "2x2", loss, NOW);
    assert.strictEqual(record.rating["2x2"], 0, "20 − 20 − 20 para no 0");
    assert.strictEqual(record.dayNet["2x2"], 0, "o saldo é o que o ranking realmente mudou");
    assert.strictEqual(record.points, 16);
    assert.strictEqual(record.daily.count, 3);
    assert.strictEqual(record.rating["1x1"], 0);
    const unpaid = applyMatchToRecord(record, "1x1", { ...win, points: 0, rewarded: false }, NOW);
    assert.strictEqual(unpaid.daily.count, 3, "partida sem prêmio não conta no teto");
  });

  it("ranking do Coliseu: global = atual, diário/semanal = saldo positivo do período", () => {
    const record = applyMatchToRecord(applyMatchToRecord(EMPTY_COLOSSEUM_RECORD, "1x1", win, NOW), "1x1", win, NOW);
    assert.strictEqual(colosseumValue(record, "1x1", "global", NOW), 40);
    assert.strictEqual(colosseumValue(record, "1x1", "daily", NOW), 40);
    assert.strictEqual(colosseumValue(record, "1x1", "weekly", NOW), 40);
    assert.strictEqual(colosseumValue(record, "1x1", "daily", NOW + 24 * 3_600_000), 0, "outro dia");
    assert.strictEqual(colosseumModeOf("colosseum_3x3"), "3x3");
    assert.strictEqual(colosseumModeOf("pvp"), null);
  });

  it("bloqueio fica o maior e o dado estragado do banco vira vazio", () => {
    assert.strictEqual(withBan(withBan(EMPTY_COLOSSEUM_RECORD, 500), 100).banUntil, 500);
    assert.deepStrictEqual(readColosseumRecord("lixo"), EMPTY_COLOSSEUM_RECORD);
    const read = readColosseumRecord({ rating: { "1x1": 40, "2x2": -5 }, points: 7, dayNet: { "1x1": -20 }, daily: { day: "2026-11-19", count: 2 } });
    assert.deepStrictEqual(read.rating, { "1x1": 40, "2x2": 0, "3x3": 0 });
    assert.strictEqual(read.dayNet["1x1"], -20);
    assert.strictEqual(read.points, 7);
    assert.deepStrictEqual(read.daily, { day: "2026-11-19", count: 2 });
  });
});

describe("Coliseu — protocolo", () => {
  it("colosseum_queue leva só o modo (o corpo vem da conta)", () => {
    assert.deepStrictEqual(parseColosseumQueueData({ mode: "2x2" }), { mode: "2x2" });
    assert.strictEqual(parseColosseumQueueData({ mode: "4x4" }), null);
    assert.strictEqual(parseColosseumQueueData("1x1"), null);
  });
});
