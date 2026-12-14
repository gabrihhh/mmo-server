import assert from "assert";

import { Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { ZONE_CONFIGS } from "../src/zones/zones.js";
import { freeSpot } from "../src/zones/wallNav.js";
import { canHit, hpIn } from "./helpers.js";

/** Membro falso: ignora tudo o que a zona manda. */
class Member implements ZoneMember {
  readonly name: string;
  constructor(readonly id: string) {
    this.name = id;
  }
  send(): void {}
  onProgress(): void {}
}

const monster = (x: number, z: number, ability: string = "none"): DummyConfig => ({
  id: "m1",
  name: "m1",
  x,
  z,
  level: 5,
  maxHp: 1000,
  damageMultiplier: 1,
  respawnSeconds: 60,
  boss: false,
  body: "zombie",
  behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability, aggroRadius: 30, leashRadius: 80, speed: 3 },
});

/** Zumbi (só ataque simples) dentro do acampamento, jogador colado na paliçada por fora ([JOGO-18]). */
describe("monstros e a paliçada (zona)", () => {
  it("não bate através da parede, dá a volta pela abertura e então ataca", () => {
    const zone = new Zone({
      id: "t",
      halfSize: 150,
      maxPlayers: 10,
      spawnRadius: 0,
      pvp: false,
      dummies: [monster(-9.2, 0)],
      campWalls: { rings: [{ x: 0, z: 0, radius: 10, gapX: 0, gapZ: 1, gapHalf: 1.4 }], posts: [] },
    });
    zone.join(new Member("a"), { x: -10.9, y: 0, z: 0, rotY: 0 });
    const full: number = hpIn(zone, "a");
    for (let i = 0; i < 2 * TICK_RATE_HZ; i++) zone.tick();
    assert.strictEqual(hpIn(zone, "a"), full, "2 s colado na parede: nada de dano");
    for (let i = 0; i < 40 * TICK_RATE_HZ; i++) zone.tick();
    assert.ok(hpIn(zone, "a") < full, "deu a volta pela abertura e bateu");
  });

  it("monstro nem lança a habilidade com a parede no meio (2026-12-14); depois de contornar, lança", () => {
    const zone = new Zone({
      id: "t",
      halfSize: 150,
      maxPlayers: 10,
      spawnRadius: 0,
      pvp: false,
      dummies: [monster(-9.2, 0, "zombie_bash")],
      campWalls: { rings: [{ x: 0, z: 0, radius: 10, gapX: 0, gapZ: 1, gapHalf: 1.4 }], posts: [] },
    });
    zone.join(new Member("a"), { x: -10.9, y: 0, z: 0, rotY: 0 });
    const full: number = hpIn(zone, "a");
    for (let i = 0; i < 2 * TICK_RATE_HZ; i++) zone.tick();
    assert.strictEqual(hpIn(zone, "a"), full, "o Pancadão não sai com a parede na frente");
    for (let i = 0; i < 40 * TICK_RATE_HZ; i++) zone.tick();
    assert.ok(hpIn(zone, "a") < full, "deu a volta pela abertura e acertou");
  });

  it("o ataque simples do jogador não passa pela paliçada (sem parede, acerta)", () => {
    const build = (walls: boolean): Zone => {
      const zone = new Zone({
        id: "t",
        halfSize: 150,
        maxPlayers: 10,
        spawnRadius: 0,
        pvp: false,
        dummies: [{ ...monster(-9.4, 0), damageMultiplier: 0, behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 0.1, leashRadius: 80, speed: 0 } }],
        ...(walls ? { campWalls: { rings: [{ x: 0, z: 0, radius: 10, gapX: 0, gapZ: 1, gapHalf: 1.4 }], posts: [] } } : {}),
      });
      zone.join(new Member("a"), { x: -10.6, y: 0, z: 0, rotY: 0 });
      return zone;
    };
    assert.strictEqual(canHit(build(false), "a", "m1"), true, "sem parede acerta");
    assert.strictEqual(canHit(build(true), "a", "m1"), false, "com parede não acerta");
  });

  it("casa de monstro dentro de barraca/torre/paliçada vai para o lugar livre (senão nasce preso e fica parado)", () => {
    const walls = { rings: [{ x: 0, z: 0, radius: 10, gapX: 0, gapZ: 1, gapHalf: 1.4 }], posts: [{ x: 3, z: 0, radius: 1.6 }] };
    const spot = freeSpot(walls, { x: 3.2, z: 0.1 });
    assert.ok(Math.hypot(spot.x - 3, spot.z) >= 1.6, "saiu da barraca");
    assert.ok(Math.hypot(spot.x - 3, spot.z) < 2.2, "e foi para o lugar livre mais perto");
    assert.deepStrictEqual(freeSpot(walls, { x: -3, z: 0 }), { x: -3, z: 0 }, "já livre: não mexe");
    const onWall = freeSpot(walls, { x: -10.1, z: 0 });
    assert.ok(Math.abs(Math.hypot(onWall.x, onWall.z) - 10) >= 0.59, "em cima da paliçada sai da faixa dela");
  });

  it("zumbi com a casa dentro da barraca nasce com a casa já fora dela", () => {
    const walls = { rings: [], posts: [{ x: 0, z: 0, radius: 1.6 }] };
    const zone = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false, dummies: [monster(0.3, 0.2)], campWalls: walls });
    const dm = (zone as unknown as { dummies: Map<string, { home: { x: number; z: number }; state: { x: number; z: number } }> }).dummies;
    const npc = dm.get("m1");
    assert.ok(npc !== undefined && Math.hypot(npc.home.x, npc.home.z) >= 1.6, "a casa já nasce fora da barraca");
  });

  it("mapas reais: nenhuma casa de monstro dentro de barraca, torre ou da faixa da paliçada", () => {
    for (const cfg of ZONE_CONFIGS) {
      const walls = cfg.campWalls;
      if (walls === undefined) continue;
      const zone = new Zone(cfg);
      const dm = (zone as unknown as { dummies: Map<string, { home: { x: number; z: number }; behavior: { kind: string } }> }).dummies;
      for (const npc of dm.values()) {
        if (npc.behavior.kind !== "zombie") continue;
        for (const post of walls.posts) assert.ok(Math.hypot(npc.home.x - post.x, npc.home.z - post.z) >= post.radius, cfg.id + ": casa dentro de objeto");
        for (const ring of walls.rings) assert.ok(Math.abs(Math.hypot(npc.home.x - ring.x, npc.home.z - ring.z) - ring.radius) >= 0.59, cfg.id + ": casa na paliçada");
      }
    }
  });
});
