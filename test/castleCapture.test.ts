import assert from "assert";

import { CASTLE_CHEST, CASTLE_FLAG } from "../src/castles/castleLayout.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import {
  CASTLE_CAPTURE_RANGE,
  CASTLE_CAPTURE_SECONDS,
  CASTLE_IDLE_RESET_SECONDS,
  CastleCapture,
  type CaptureView,
} from "../src/zones/castleZone.js";
import { hpIn, keepAttacking } from "./helpers.js";

class Member implements ZoneMember {
  readonly name: string;
  constructor(readonly id: string) {
    this.name = id;
  }
  send(): void {}
  onProgress(): void {}
}

const LETHAL: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), damage: 99999, castTime: 0.05, cooldown: 0.05 };
const STATS = { level: 4, xp: 0, gold: 0 };
const seconds = (s: number): number => s * TICK_RATE_HZ;

/** Cavaleiro parado e quase cego (percepção 1 m) para o teste mexer só no que quer. */
const knight = (id: string, x: number, z: number): DummyConfig => ({
  id,
  name: id,
  kind: "knight",
  x,
  z,
  level: 1,
  maxHp: 100,
  damageMultiplier: 1,
  respawnSeconds: Number.POSITIVE_INFINITY,
  body: "male",
  behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 1, leashRadius: 5, speed: 3 },
});

/** Castelo de teste com 2 cavaleiros (nenhum perto da bandeira em (0, 0)). */
function castle(): Zone {
  const dummies: DummyConfig[] = [knight("k1", 15, 15), knight("k2", -15, -15)];
  return new Zone({
    id: "campina",
    halfSize: 75,
    maxPlayers: 10,
    spawnRadius: 0,
    pvp: true,
    dummies,
    castle: { flag: CASTLE_FLAG, chest: CASTLE_CHEST, knightIds: ["k1", "k2"] },
  });
}

/** Mata um cavaleiro com um jogador de passagem (sai da zona depois, sem deixar rastro de captura). */
function kill(zone: Zone, knightId: string, x: number, z: number): void {
  const killer = `killer_${knightId}`;
  zone.join(new Member(killer), { x: x - 0.8, y: 0, z, rotY: 0 }, LETHAL, new Map(), undefined, 0, STATS);
  keepAttacking(zone, killer, knightId);
  for (let i = 0; i < 20 && hpIn(zone, knightId) > 0; i++) zone.tick();
  keepAttacking(zone, killer, null);
  zone.leave(killer);
  assert.strictEqual(hpIn(zone, knightId), 0, `${knightId} morreu`);
}

const killAll = (zone: Zone): void => {
  kill(zone, "k1", 15, 15);
  kill(zone, "k2", -15, -15);
};

/** Entra um jogador da guilda `guild` na bandeira (ou perto dela, `x`). */
function joinGuilded(zone: Zone, id: string, guild: string | null, x: number = 0.3, ability: AbilityDef = UNARMED_ATTACK): void {
  zone.join(new Member(id), { x, y: 0, z: 0, rotY: 0 }, ability, new Map(), undefined, 0, STATS);
  if (guild !== null) zone.setGuild(id, { id: guild, tag: guild.toUpperCase() });
}

describe("captura do castelo (zona)", () => {
  it("bandeira só com todos os cavaleiros mortos", () => {
    const zone = castle();
    joinGuilded(zone, "a", "g1");
    assert.strictEqual(zone.castleCaptureStart("a"), "no_flag");
    kill(zone, "k1", 15, 15);
    assert.strictEqual(zone.castleStatus()?.flagActive, false, "falta um");
    assert.strictEqual(zone.castleCaptureStart("a"), "no_flag");
    kill(zone, "k2", -15, -15);
    assert.strictEqual(zone.castleStatus()?.flagActive, true);
    assert.strictEqual(zone.castleCaptureStart("a"), "ok");
  });

  it("sem guilda não captura; longe da bandeira não captura; dono não recaptura", () => {
    const zone = castle();
    killAll(zone);
    joinGuilded(zone, "solo", null);
    joinGuilded(zone, "longe", "g1", CASTLE_CAPTURE_RANGE + 1);
    joinGuilded(zone, "dono", "g2");
    zone.setCastleOwner("g2");
    assert.strictEqual(zone.castleCaptureStart("solo"), "no_guild");
    assert.strictEqual(zone.castleCaptureStart("longe"), "far");
    assert.strictEqual(zone.castleCaptureStart("dono"), "owner");
    assert.deepStrictEqual(zone.castleStatus()?.capturers, []);
  });

  it("30 s sem dano capturam: vira dona, os cavaleiros renascem na hora e o aviso sai", () => {
    const zone = castle();
    killAll(zone);
    joinGuilded(zone, "a", "g1");
    let captured: string | null = null;
    zone.onCastleCaptured = (guild): void => {
      captured = guild.id;
    };
    assert.strictEqual(zone.castleCaptureStart("a"), "ok");
    assert.strictEqual(zone.castleCaptureStart("a"), "busy");
    for (let i = 0; i < seconds(CASTLE_CAPTURE_SECONDS) - 2; i++) zone.tick();
    assert.strictEqual(zone.castleStatus()?.ownerGuildId, null, "ainda não");
    for (let i = 0; i < 4; i++) zone.tick();
    assert.strictEqual(captured, "g1");
    const status = zone.castleStatus();
    assert.strictEqual(status?.ownerGuildId, "g1");
    assert.strictEqual(status?.knightsAlive, 2, "todos renasceram");
    assert.deepStrictEqual(status?.capturers, []);
    assert.ok(hpIn(zone, "k1") > 0, "vivo e inteiro");
  });

  it("dano dado ou recebido pelo capturador reseta a captura", () => {
    const zone = castle();
    killAll(zone);
    joinGuilded(zone, "a", "g1", 0.3, LETHAL);
    joinGuilded(zone, "b", "g2", 0.9);
    // Dado: o capturador bate em outro jogador (PvP total no castelo).
    assert.strictEqual(zone.castleCaptureStart("a"), "ok");
    keepAttacking(zone, "a", "b");
    for (let i = 0; i < 10; i++) zone.tick();
    keepAttacking(zone, "a", null);
    assert.ok(!zone.castleStatus()?.capturers.includes("a"), "bater em alguém cancela");
    // Recebido: outro jogador bate nele enquanto captura.
    const zone2 = castle();
    killAll(zone2);
    joinGuilded(zone2, "a", "g1", 0.3);
    joinGuilded(zone2, "b", "g2", 0.9, LETHAL);
    assert.strictEqual(zone2.castleCaptureStart("a"), "ok");
    keepAttacking(zone2, "b", "a");
    for (let i = 0; i < 10; i++) zone2.tick();
    keepAttacking(zone2, "b", null);
    assert.ok(!zone2.castleStatus()?.capturers.includes("a"), "apanhar cancela");
  });

  it("sair da zona cancela; 5 min sem morte revivem os cavaleiros e a bandeira some", () => {
    const zone = castle();
    killAll(zone);
    joinGuilded(zone, "a", "g1");
    zone.castleCaptureStart("a");
    zone.leave("a");
    assert.deepStrictEqual(zone.castleStatus()?.capturers, []);
    // Já com a bandeira ativa: o relógio dos 5 min corre desde a última morte.
    for (let i = 0; i < seconds(CASTLE_IDLE_RESET_SECONDS) - 40; i++) zone.tick();
    assert.strictEqual(zone.castleStatus()?.flagActive, true, "ainda falta");
    for (let i = 0; i < 80; i++) zone.tick();
    assert.strictEqual(zone.castleStatus()?.flagActive, false, "bandeira sumiu");
    assert.strictEqual(zone.castleStatus()?.knightsAlive, 2);
  });

  it("um cavaleiro morto renasce 5 min depois da última morte, não antes", () => {
    const zone = castle();
    kill(zone, "k1", 15, 15);
    for (let i = 0; i < seconds(CASTLE_IDLE_RESET_SECONDS) - 40; i++) zone.tick();
    assert.strictEqual(zone.castleStatus()?.knightsAlive, 1);
    kill(zone, "k2", -15, -15); // nova morte: o relógio recomeça
    for (let i = 0; i < seconds(CASTLE_IDLE_RESET_SECONDS) - 40; i++) zone.tick();
    assert.strictEqual(zone.castleStatus()?.knightsAlive, 0, "o relógio recomeçou com a nova morte");
    for (let i = 0; i < 100; i++) zone.tick();
    assert.strictEqual(zone.castleStatus()?.knightsAlive, 2);
  });
});

describe("CastleCapture (regras puras)", () => {
  const flag = { x: 0, z: 0 };
  const view = (over: Partial<CaptureView> = {}): CaptureView => ({ x: 0, z: 0, dead: false, guildId: "g1", guildTag: "UM", ...over });

  it("sair do alcance, morrer, perder a guilda ou a bandeira sumir cancelam", () => {
    const cases: ReadonlyArray<readonly [string, CaptureView, number]> = [
      ["sai do alcance", view({ x: CASTLE_CAPTURE_RANGE + 0.1 }), 0],
      ["morre", view({ dead: true }), 0],
      ["perde a guilda", view({ guildId: null, guildTag: null }), 0],
      ["muda de guilda", view({ guildId: "g9" }), 0],
      ["bandeira some (cavaleiro vivo)", view(), 1],
    ];
    for (const [note, current, alive] of cases) {
      const capture = new CastleCapture(flag, 30, 300);
      assert.strictEqual(capture.start("a", view(), null, 0, 0), "ok", note);
      const result = capture.tick(1, alive, 2, () => current);
      assert.deepStrictEqual(result.cancelled, ["a"], note);
      assert.strictEqual(capture.isCapturing("a"), false, note);
    }
  });

  it("duas guildas capturando: o hit de uma na outra reseta as duas; a primeira a terminar leva e zera a outra", () => {
    const capture = new CastleCapture(flag, 30, 300);
    assert.strictEqual(capture.start("a", view(), null, 0, 0), "ok");
    assert.strictEqual(capture.start("b", view({ guildId: "g2", guildTag: "DOIS" }), null, 0, 10), "ok");
    assert.deepStrictEqual([...capture.onDamage("a", "b")].sort(), ["a", "b"]);
    assert.deepStrictEqual(capture.capturers(), []);

    assert.strictEqual(capture.start("a", view(), null, 0, 100), "ok");
    assert.strictEqual(capture.start("b", view({ guildId: "g2", guildTag: "DOIS" }), null, 0, 120), "ok");
    const players: Record<string, CaptureView> = { a: view(), b: view({ guildId: "g2", guildTag: "DOIS" }) };
    const result = capture.tick(100 + 30 * TICK_RATE_HZ, 0, 2, (id) => players[id]);
    assert.deepStrictEqual(result.captured, { guildId: "g1", guildTag: "UM" });
    assert.deepStrictEqual(capture.capturers(), [], "a outra captura também zerou");
    assert.deepStrictEqual(result.cancelled, ["b"]);
  });

  it("5 min sem morte cancelam capturas em andamento", () => {
    const capture = new CastleCapture(flag, 600, 300);
    capture.tick(0, 1, 2, () => undefined); // um morto: relógio corre
    capture.tick(1, 0, 2, () => undefined);
    assert.strictEqual(capture.start("a", view(), null, 0, 1), "ok");
    const result = capture.tick(1 + 300 * TICK_RATE_HZ, 0, 2, () => view());
    assert.ok(result.idleReset);
    assert.deepStrictEqual(result.cancelled, ["a"]);
  });
});
