import assert from "assert";

import { HordeMatch, type HordeMatchHooks, type HordeMatchResult, type HordeParticipant } from "../src/horde/match.js";
import { HORDE_SIZE } from "../src/horde/waves.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import type { DummyConfig, ZoneMember } from "../src/zones/Zone.js";

/** Partida da Horda (plan-6): carregamento, contagens, hordas, votação, mortos, queda e fim. */

const SWORD: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), id: "sword_attack", range: 2.5, cooldown: 1, castTime: 1, damage: 10 };

/** Tempos curtos dos testes (s). */
const FAST = { loadingSeconds: 2, countdownStartSeconds: 1, countdownNextSeconds: 1, voteSeconds: 2 } as const;

interface Rig {
  readonly match: HordeMatch;
  readonly finished: HordeMatchResult[];
  readonly states: number[];
  /** Mensagens que cada jogador recebeu (texto cru). */
  readonly inbox: Map<string, string[]>;
}

/** Monta uma partida com `ids` e põe cada um na zona (como o GameServer faz). */
function rig(ids: readonly string[], options: Partial<ConstructorParameters<typeof HordeMatch>[3]> = {}): Rig {
  const finished: HordeMatchResult[] = [];
  const states: number[] = [];
  const inbox: Map<string, string[]> = new Map(ids.map((id) => [id, []]));
  const hooks: HordeMatchHooks = {
    onState: (m): void => void states.push(m.zone.tickNumber),
    onFinish: (result): void => void finished.push(result),
  };
  const participants: HordeParticipant[] = ids.map((id) => ({ id, name: id.toUpperCase(), send: (text: string): void => void inbox.get(id)?.push(text) }));
  const match = new HordeMatch("t1", participants, hooks, { ...FAST, random: () => 0.5, ...options });
  ids.forEach((id, index) => {
    const member: ZoneMember = { id, name: id.toUpperCase(), body: "male", send: match.sendFor(id) };
    match.zone.join(member, { x: index * 3 - 3, y: 0, z: 0, rotY: 0 }, SWORD);
  });
  return { match, finished, states, inbox };
}

/** Roda ticks até `done()` ou `max` ticks. */
function until(match: HordeMatch, done: () => boolean, max: number = 3000): void {
  for (let i = 0; i < max && !done(); i++) match.tick();
  assert.ok(done(), `condição não veio em ${max} ticks (fase ${match.phase}, horda ${match.wave})`);
}

const readyAll = (r: Rig, ids: readonly string[]): void => ids.forEach((id) => r.match.markReady(id));

/** Zumbi que mata em um golpe, colado em (x, z). */
function killer(id: string, x: number, z: number): DummyConfig {
  return {
    id,
    name: "Matador",
    x,
    z,
    level: 1,
    maxHp: 100000,
    body: "zombie",
    damageMultiplier: 100000,
    respawnSeconds: Number.POSITIVE_INFINITY,
    behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 100, leashRadius: 100, speed: 3.5 },
  };
}

describe("partida da Horda (plan-6)", () => {
  it("carregamento: sem todos prontos em 2 s a partida é cancelada (sem prêmio)", () => {
    const r = rig(["a", "b"]);
    r.match.markReady("a");
    until(r.match, () => r.finished.length > 0);
    assert.strictEqual(r.finished[0]?.outcome, "cancelled");
    assert.strictEqual(r.match.phase, "over");
  });

  it("todos prontos → contagem → horda 1 com 20 monstros de nível 1 → limpou → contagem da horda 2", () => {
    const r = rig(["a", "b"]);
    readyAll(r, ["a", "b"]);
    assert.strictEqual(r.match.phase, "countdown");
    assert.strictEqual(r.match.wave, 1);
    until(r.match, () => r.match.phase === "wave");
    assert.strictEqual(r.match.monstersAlive, HORDE_SIZE);
    assert.strictEqual(r.match.monstersTotal, HORDE_SIZE);
    r.match.zone.clearMonsters();
    until(r.match, () => r.match.phase !== "wave");
    assert.strictEqual(r.match.phase, "countdown");
    assert.strictEqual(r.match.wave, 2, "a contagem já mostra a horda 2");
    until(r.match, () => r.match.phase === "wave");
    assert.strictEqual(r.match.monstersAlive, HORDE_SIZE);
    assert.ok(r.states.length >= 4, "avisou as mudanças de estado");
  });

  /** Joga até a votação da horda 5 (limpando cada horda na hora). */
  function toVote(r: Rig): void {
    for (let wave = 1; wave <= 5; wave++) {
      until(r.match, () => r.match.phase === "wave");
      assert.strictEqual(r.match.wave, wave);
      r.match.zone.clearMonsters();
      until(r.match, () => r.match.phase !== "wave");
    }
    until(r.match, () => r.match.phase === "vote");
  }

  it("votação na horda 5: maioria sair → fim 'left' com a horda 5; todos os votos fecham antes do prazo", () => {
    const r = rig(["a", "b", "c"]);
    readyAll(r, ["a", "b", "c"]);
    toVote(r);
    assert.ok(r.match.secondsLeft > 0);
    assert.strictEqual(r.match.castVote("a", "leave"), true);
    assert.strictEqual(r.match.castVote("b", "leave"), true);
    assert.strictEqual(r.match.phase, "vote", "falta o c");
    assert.strictEqual(r.match.castVote("c", "stay"), true);
    assert.strictEqual(r.match.phase, "over");
    assert.strictEqual(r.finished[0]?.outcome, "left");
    assert.strictEqual(r.finished[0]?.wave, 5);
    assert.deepStrictEqual(r.finished[0]?.members.map((m) => m.id), ["a", "b", "c"]);
  });

  it("votação: empate = ficar (segue a horda 6); sem votar até o prazo também fica", () => {
    const tie = rig(["a", "b"]);
    readyAll(tie, ["a", "b"]);
    toVote(tie);
    tie.match.castVote("a", "leave");
    tie.match.castVote("b", "stay");
    assert.strictEqual(tie.match.phase, "countdown");
    assert.strictEqual(tie.match.wave, 6);

    const silent = rig(["a", "b"]);
    readyAll(silent, ["a", "b"]);
    toVote(silent);
    until(silent.match, () => silent.match.phase === "countdown");
    assert.strictEqual(silent.match.wave, 6);
    assert.strictEqual(silent.finished.length, 0);
  });

  it("quem caiu na votação não trava (conta como ficar) e pode voltar", () => {
    const r = rig(["a", "b", "c"]);
    readyAll(r, ["a", "b", "c"]);
    toVote(r);
    r.match.disconnect("c");
    r.match.castVote("a", "leave");
    assert.strictEqual(r.match.phase, "vote");
    r.match.castVote("b", "leave");
    assert.strictEqual(r.match.phase, "over", "a e b votaram e c está offline");
    assert.strictEqual(r.finished[0]?.outcome, "left", "2 de 3 é maioria; o offline ainda recebe o prêmio (está em members)");
    assert.ok(r.finished[0]?.members.some((m) => m.id === "c"));
  });

  it("todos mortos → 'wiped' na horda alcançada, sem prêmio (o fim carrega a horda para o ranking)", () => {
    const r = rig(["a", "b"]);
    readyAll(r, ["a", "b"]);
    until(r.match, () => r.match.phase === "wave");
    r.match.zone.addDummy(killer("k1", 0, -1));
    r.match.zone.addDummy(killer("k2", 3, -1));
    until(r.match, () => r.finished.length > 0, 6000);
    assert.strictEqual(r.finished[0]?.outcome, "wiped");
    assert.strictEqual(r.finished[0]?.wave, 1);
    assert.strictEqual(r.match.zone.aliveMonsterIds().length, 0, "monstros tirados no fim");
  });

  it("morto volta cheio na contagem seguinte; vivo mantém a vida", () => {
    const r = rig(["a", "b"]);
    readyAll(r, ["a", "b"]);
    until(r.match, () => r.match.phase === "wave");
    // Só o `a` está perto do matador no começo: os 20 monstros ficam fora da briga (tirados já).
    r.match.zone.clearMonsters();
    r.match.zone.addDummy({ ...killer("k1", -3, -1) });
    r.match.zone.addDummy({ ...killer("m1", 40, 0), damageMultiplier: 1, maxHp: 10 });
    until(r.match, () => !r.match.zone.isAlive("a"), 3000);
    assert.strictEqual(r.match.zone.isAlive("b"), true, "o b longe continua vivo");
    assert.strictEqual(r.match.members().find((m) => m.id === "a")?.dead, true);
    r.match.zone.removeDummy("k1");
    r.match.zone.removeDummy("m1");
    until(r.match, () => r.match.phase === "countdown");
    assert.strictEqual(r.match.wave, 2);
    assert.strictEqual(r.match.zone.isAlive("a"), true, "voltou na contagem");
    assert.strictEqual(r.match.members().find((m) => m.id === "a")?.dead, false);
  });

  it("queda de conexão não cancela nada e a volta troca o envio", () => {
    const r = rig(["a", "b"]);
    readyAll(r, ["a", "b"]);
    until(r.match, () => r.match.phase === "wave");
    r.match.zone.clearMonsters();
    r.match.zone.addDummy({ ...killer("m1", 40, 0), damageMultiplier: 0, maxHp: 1000 });
    r.match.disconnect("b");
    assert.strictEqual(r.match.members().find((m) => m.id === "b")?.offline, true);
    for (let i = 0; i < 100; i++) r.match.tick();
    assert.strictEqual(r.match.phase, "wave", "continua");
    const before = r.inbox.get("b")?.length ?? 0;
    for (let i = 0; i < 20; i++) r.match.tick();
    assert.strictEqual(r.inbox.get("b")?.length, before, "offline não recebe");
    const received: string[] = [];
    assert.strictEqual(r.match.reconnect("b", (t) => void received.push(t)), true);
    for (let i = 0; i < 20; i++) r.match.tick();
    assert.ok(received.length > 0, "voltou a receber");
    assert.strictEqual(r.match.reconnect("intruso", () => {}), false);
  });
});
