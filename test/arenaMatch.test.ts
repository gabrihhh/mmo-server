import assert from "assert";

import type { ArenaLoadout } from "../src/arena/build.js";
import {
  AFK_SECONDS,
  ARENA_RADIUS,
  ArenaMatch,
  RECONNECT_SECONDS,
  type AbandonReason,
  type ArenaMatchHooks,
  type ArenaMatchResult,
  type ArenaParticipant,
} from "../src/arena/match.js";
import { LOADING_SECONDS, PREP_SECONDS, ROUND_PAUSE_SECONDS, ROUND_SECONDS, type TeamIndex } from "../src/arena/rounds.js";
import { TICK_RATE_HZ, constrainArena } from "../src/sim/movement.js";
import { ARENA_BARRIER_GAP, Zone, type DeathInfo, type SpawnPoint, type ZoneMember } from "../src/zones/Zone.js";
import { canHit, loadoutOfSets, strike } from "./helpers.js";

const MAGE: ArenaLoadout = loadoutOfSets({ hand: "Mago", head: "Mago", chest: "Cavaleiro", feet: "Cavaleiro" });
const HEALER: ArenaLoadout = loadoutOfSets({ hand: "Curandeiro", head: "Curandeiro", chest: "Curandeiro", feet: "Curandeiro" });

/** Guarda os avisos da partida. */
class Hooks implements ArenaMatchHooks {
  states: number = 0;
  readonly abandons: Array<{ id: string; reason: AbandonReason }> = [];
  result: ArenaMatchResult | null = null;
  onState(): void {
    this.states++;
  }
  onAbandon(playerId: string, reason: AbandonReason): void {
    this.abandons.push({ id: playerId, reason });
  }
  onFinish(result: ArenaMatchResult): void {
    this.result = result;
  }
}

const participant = (id: string, team: TeamIndex, loadout: ArenaLoadout = MAGE, level: number = 20): ArenaParticipant => ({
  id,
  name: id,
  body: "male",
  team,
  loadout,
  level,
  send: (): void => {},
});

/** Sorteio fixo que anda (o crítico não cai sempre igual). */
function seeded(): () => number {
  let seed: number = 11;
  return (): number => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
}

/** Roda `seconds` segundos da partida; `keepAlive` = ids que "agem" a cada 10 s (não caem por AFK). */
function run(match: ArenaMatch, seconds: number, keepAlive: readonly string[] = []): void {
  const total: number = Math.round(seconds * TICK_RATE_HZ);
  for (let i = 0; i < total; i++) {
    if (i % (10 * TICK_RATE_HZ) === 0) {
      for (const id of keepAlive) {
        const enemy: string | undefined = match.playerIds().find((other) => match.teamOf(other) !== match.teamOf(id));
        if (enemy !== undefined) strike(match.zone, id, enemy);
      }
    }
    match.tick();
    if (match.phase === "over") return;
  }
}

/** Todos que não abandonaram abriram a arena (`colosseum_ready`). */
function readyAll(match: ArenaMatch): void {
  for (const id of match.playerIds()) match.markReady(id);
}

/** Partida 1x1 (a × b) já no round 1. */
function inRound(hooks: Hooks = new Hooks()): ArenaMatch {
  const match = new ArenaMatch("t1", "1x1", [participant("a", 0), participant("b", 1)], hooks, { random: seeded() });
  readyAll(match);
  run(match, PREP_SECONDS + 0.1, ["a", "b"]);
  assert.strictEqual(match.phase, "round");
  return match;
}

describe("Coliseu — arena na Zone", () => {
  it("muro redondo e barreira na simulação compartilhada", () => {
    const out = constrainArena({ x: 30, y: 0, z: 40, rotY: 1 }, { radius: 20, side: 0, barrierGap: 0.5 });
    assert.ok(Math.abs(Math.hypot(out.x, out.z) - 20) < 0.002);
    assert.strictEqual(out.rotY, 1);
    assert.strictEqual(constrainArena({ x: 3, y: 0, z: 1, rotY: 0 }, { radius: 20, side: -1, barrierGap: 0.5 }).x, -0.5);
    assert.strictEqual(constrainArena({ x: -3, y: 0, z: 1, rotY: 0 }, { radius: 20, side: 1, barrierGap: 0.5 }).x, 0.5);
    const inside = { x: 1, y: 0, z: 1, rotY: 0 };
    assert.strictEqual(constrainArena(inside, { radius: 20, side: 0, barrierGap: 0.5 }), inside);
  });

  it("na preparação ninguém cruza a barreira nem usa carta", () => {
    const match = new ArenaMatch("t2", "1x1", [participant("a", 0), participant("b", 1)], new Hooks());
    for (let seq = 1; seq <= 200; seq++) {
      match.zone.queueInput("a", { seq, x: 1, z: 0 });
      match.tick();
    }
    const a = match.zone.getSnapshot("a");
    assert.ok(a !== undefined && a.x <= -ARENA_BARRIER_GAP + 1e-9, `x = ${a?.x}`);
    const cast = match.zone.castAbility("a", { abilityId: "ice_lance", targetId: null, x: 1, z: 0, seq: null });
    assert.ok(!cast.ok && cast.reason === "busy", "carta travada na preparação");
  });

  it("aliado/inimigo só pelo time: o mesmo time não é alvo, o outro é", () => {
    const match = new ArenaMatch("t3", "2x2", [participant("a", 0), participant("h", 0, HEALER), participant("b", 1), participant("k", 1, HEALER)], new Hooks());
    // Todos juntos no meio, sem barreira, round valendo (sem ninguém na linha de outro golpe).
    const spawns: Map<string, SpawnPoint> = new Map([
      ["a", { x: 0, y: 0, z: 0, rotY: 0 }],
      ["h", { x: 0, y: 0, z: -2, rotY: 0 }],
      ["b", { x: 2, y: 0, z: 0, rotY: 0 }],
      ["k", { x: -2, y: 0, z: 3, rotY: 0 }],
    ]);
    match.zone.resetArenaRound(spawns);
    match.zone.setArenaPhase(false, false);
    assert.ok(!canHit(match.zone, "a", "h"), "mesmo time não é atingido");
    assert.ok(canHit(match.zone, "a", "b"), "o outro time é");
    // Raio de luz do healer: fere o outro time; no próprio time, cura (não tira vida).
    assert.ok(canHit(match.zone, "h", "b"), "fere o inimigo");
    assert.ok(!canHit(match.zone, "h", "a"), "não fere o aliado");
  });

  it("morrer na arena não tira nada nem chama a tela de morte, e não renasce sozinho", () => {
    const deaths: DeathInfo[] = [];
    const zone = new Zone({ id: "arena_x", halfSize: 21, maxPlayers: 2, spawnRadius: 0, pvp: true, dummies: [], arena: { radius: 20 } });
    const member = (id: string): ZoneMember => ({ id, name: id, send: (): void => {}, onDeath: (info): void => void deaths.push(info) });
    zone.join(member("a"), { x: -1, y: 0, z: 0, rotY: 0 });
    zone.join(member("b"), { x: 1, y: 0, z: 0, rotY: 0 });
    zone.setArenaTeam("a", 0);
    zone.setArenaTeam("b", 1);
    zone.killInArena("b");
    zone.requestRespawn("b");
    for (let i = 0; i < 30 * TICK_RATE_HZ; i++) zone.tick();
    assert.strictEqual(zone.isAlive("b"), false);
    assert.deepStrictEqual(deaths, []);
  });
});

describe("Coliseu — partida", () => {
  it("peças do corpo: a arena usa o que o jogador veste (+N e atributos), sem peça vai sem; só a preparação curta antes do round 1", () => {
    const worn: ArenaLoadout = { ...MAGE, hand: { uid: "r1", itemId: "arcane_staff", level: 2, attrs: { crit: 3 } }, feet: null };
    const match = new ArenaMatch("t4", "1x1", [participant("a", 0, worn), participant("b", 1)], new Hooks(), { random: seeded() });
    const inventory = match.inventoryOf("a");
    assert.strictEqual(inventory?.equipped.hand?.level, 2);
    assert.deepStrictEqual(inventory?.equipped.hand?.attrs, { crit: 3 });
    assert.strictEqual(inventory?.equipped.feet, null);
    assert.deepStrictEqual(inventory?.bag, [], "sem mochila: nada de poção");
    assert.deepStrictEqual(match.members().find((m) => m.id === "a")?.build, { hand: "Mago", head: "Mago", chest: "Cavaleiro", feet: "" });
    assert.strictEqual(match.phase, "loading");
    readyAll(match);
    assert.strictEqual(match.phase, "prep");
    run(match, PREP_SECONDS + 0.1, ["a", "b"]);
    assert.strictEqual(match.phase, "round");
    assert.strictEqual(match.round, 1);
  });

  it("carregamento: a contagem 3-2-1 só começa quando todos abriram a arena", () => {
    const hooks = new Hooks();
    const match = new ArenaMatch("t4d", "1x1", [participant("a", 0), participant("b", 1)], hooks);
    assert.strictEqual(match.phase, "loading");
    assert.strictEqual(match.secondsLeft, LOADING_SECONDS);
    match.markReady("a");
    match.markReady("a");
    run(match, 10, ["a", "b"]);
    assert.strictEqual(match.phase, "loading", "falta o b: segue esperando");
    match.markReady("b");
    assert.strictEqual(match.phase, "prep");
    assert.strictEqual(match.secondsLeft, PREP_SECONDS);
    run(match, PREP_SECONDS + 0.1, ["a", "b"]);
    assert.strictEqual(match.phase, "round");
    match.markReady("a");
    assert.strictEqual(match.phase, "round", "ready fora do carregamento não faz nada");
  });

  it("carregamento: se alguém passa de 30 s sem carregar, a partida é cancelada (anulada, sem punição)", () => {
    const hooks = new Hooks();
    const match = new ArenaMatch("t4e", "1x1", [participant("a", 0), participant("b", 1)], hooks);
    match.markReady("a");
    run(match, LOADING_SECONDS + 0.5, ["a"]);
    assert.strictEqual(match.phase, "over");
    assert.strictEqual(hooks.result?.annulled, true);
    assert.deepStrictEqual(hooks.abandons, []);
    assert.deepStrictEqual(hooks.result?.players.map((p) => p.outcome), ["draw", "draw"]);
  });

  it("equalização: nível 10 contra 90 luta como 30 contra 70 (vida pelo nível de arena)", () => {
    const match = new ArenaMatch("t4b", "1x1", [participant("a", 0, MAGE, 10), participant("b", 1, MAGE, 90)], new Hooks(), { random: seeded() });
    const low: number = match.zone.getSnapshot("a")?.maxHp ?? 0;
    const high: number = match.zone.getSnapshot("b")?.maxHp ?? 0;
    const even = new ArenaMatch("t4c", "1x1", [participant("a", 0, MAGE, 50), participant("b", 1, MAGE, 50)], new Hooks(), { random: seeded() });
    const base: number = even.zone.getSnapshot("a")?.maxHp ?? 0;
    assert.ok(low < base && base < high, `${low} < ${base} < ${high}`);
    // Sem equalizar seria 10 contra 90: a conta do jogador é 1% por nível sobre a base, então 30/70 fica mais perto do 50.
    assert.ok(high / low < 1.9 / 1.1, `razão ${high / low}`);
  });

  it("eliminação dá o ponto; melhor de 3 (primeiro a 2) vence; ninguém renasce no meio do round", () => {
    const hooks = new Hooks();
    const match = inRound(hooks);
    for (let round = 1; round <= 2; round++) {
      match.zone.killInArena("b");
      run(match, 1 / TICK_RATE_HZ, ["a"]);
      assert.deepStrictEqual(match.score, [round, 0]);
      if (round < 2) {
        assert.strictEqual(match.phase, "pause");
        assert.strictEqual(match.zone.isAlive("b"), false, "morto não renasce na pausa");
        run(match, ROUND_PAUSE_SECONDS + 0.1, ["a", "b"]);
        assert.strictEqual(match.phase, "round");
        assert.strictEqual(match.zone.isAlive("b"), true, "volta no começo do round");
      }
    }
    assert.strictEqual(match.phase, "over");
    assert.strictEqual(hooks.result?.winner, 0);
    assert.strictEqual(hooks.result?.annulled, false);
    assert.deepStrictEqual(hooks.result?.players.map((p) => [p.id, p.outcome]), [["a", "win"], ["b", "loss"]]);
  });

  it("os dois caindo no mesmo tick: ninguém pontua", () => {
    const match = inRound();
    match.zone.killInArena("a");
    match.zone.killInArena("b");
    run(match, 1 / TICK_RATE_HZ);
    assert.deepStrictEqual(match.score, [0, 0]);
    assert.strictEqual(match.phase, "pause");
  });

  it("fim do tempo com vida e dano iguais: ninguém pontua e vem o round 2", () => {
    const match = inRound();
    run(match, ROUND_SECONDS + 0.1, ["a", "b"]);
    assert.deepStrictEqual(match.score, [0, 0]);
    assert.strictEqual(match.phase, "pause");
    run(match, ROUND_PAUSE_SECONDS + 0.1, ["a", "b"]);
    assert.strictEqual(match.round, 2);
  });

  it("abandono antes do fim do round 1 anula a partida (quem saiu leva a punição)", () => {
    const hooks = new Hooks();
    const match = new ArenaMatch("t5", "1x1", [participant("a", 0), participant("b", 1)], hooks);
    match.abandon("b", "left");
    assert.deepStrictEqual(hooks.abandons, [{ id: "b", reason: "left" }]);
    assert.strictEqual(hooks.result?.annulled, true);
    assert.strictEqual(hooks.result?.players.find((p) => p.id === "b")?.outcome, "abandon");
  });

  it("time inteiro abandona depois do round 1: o outro vence na hora; colega de quem saiu fica marcado", () => {
    const hooks = new Hooks();
    const match = new ArenaMatch("t6", "2x2", [participant("a", 0), participant("h", 0, HEALER), participant("b", 1), participant("k", 1, HEALER)], hooks, { random: seeded() });
    readyAll(match);
    run(match, PREP_SECONDS + 0.1, ["a", "h", "b", "k"]);
    match.zone.killInArena("b");
    match.zone.killInArena("k");
    run(match, 1 / TICK_RATE_HZ);
    assert.strictEqual(match.phase, "pause");
    match.abandon("a", "left");
    assert.strictEqual(hooks.result === null, true, "ainda tem o h no time 0");
    match.abandon("h", "logout");
    assert.strictEqual(hooks.result?.winner, 1);
    assert.strictEqual(hooks.result?.annulled, false);
    const outcomes = Object.fromEntries(hooks.result?.players.map((p) => [p.id, [p.outcome, p.teammateAbandoned]]) ?? []);
    assert.deepStrictEqual(outcomes, { a: ["abandon", true], h: ["abandon", true], b: ["win", false], k: ["win", false] });
  });

  it("AFK por 30 s num round = abandono", () => {
    const hooks = new Hooks();
    const match = inRound(hooks);
    run(match, AFK_SECONDS + 0.5, ["a"]);
    assert.deepStrictEqual(hooks.abandons, [{ id: "b", reason: "afk" }]);
  });

  it("queda: volta em 60 s continua na partida; não voltou = abandono", () => {
    const hooks = new Hooks();
    const match = inRound(hooks);
    match.disconnect("b");
    run(match, 20, ["a", "b"]);
    assert.strictEqual(match.reconnect("b", (): void => {}), true);
    run(match, 1, ["a", "b"]);
    assert.deepStrictEqual(hooks.abandons, []);
    // Voltar depois de muito tempo parado não cai em AFK na hora (o AFK recomeça na volta).
    match.disconnect("b");
    run(match, AFK_SECONDS + 5, ["a"]);
    assert.strictEqual(match.reconnect("b", (): void => {}), true);
    run(match, 1, ["a"]);
    assert.deepStrictEqual(hooks.abandons, [], "voltou e não foi expulso por AFK");
    match.disconnect("b");
    run(match, RECONNECT_SECONDS + 0.5, ["a", "b"]);
    assert.deepStrictEqual(hooks.abandons, [{ id: "b", reason: "timeout" }]);
    assert.strictEqual(match.reconnect("b", (): void => {}), false);
  });

  it("os pontos de nascer ficam dentro da arena, cada time de um lado", () => {
    const match = new ArenaMatch("t7", "3x3", [participant("a", 0), participant("c", 0), participant("h", 0, HEALER), participant("b", 1), participant("d", 1), participant("k", 1, HEALER)], new Hooks());
    for (const id of match.playerIds()) {
      const snapshot = match.zone.getSnapshot(id);
      assert.ok(snapshot !== undefined && Math.hypot(snapshot.x, snapshot.z) < ARENA_RADIUS);
      assert.ok(match.teamOf(id) === 0 ? snapshot.x < 0 : snapshot.x > 0);
    }
  });
});
