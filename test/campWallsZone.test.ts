import assert from "assert";

import { Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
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

  it("habilidade do monstro passa pela parede (só o ataque simples não)", () => {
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
    assert.ok(hpIn(zone, "a") < full, "o Pancadão acerta através da parede");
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
});
