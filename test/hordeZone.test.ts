import assert from "assert";

import { Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import type { Progress } from "../src/progression/level.js";
import { keepAttacking } from "./helpers.js";

/** Zona da Horda (plan-6): monstro sem recompensa, morte sem perda, monstros dinâmicos, reviver e muro redondo. */

/** Raio do muro dos testes (m). */
const RADIUS = 20;

/** Membro que guarda só o que o teste confere: progresso, drops e mortes avisadas. */
class Member implements ZoneMember {
  readonly name: string;
  saved: Progress | null = null;
  drops: string[] = [];
  deaths: number = 0;
  /** `npc_sync` recebidos: ids que entraram e ids que saíram. */
  added: string[] = [];
  removed: string[] = [];
  constructor(readonly id: string) {
    this.name = id.toUpperCase();
  }
  send(text: string): void {
    const message: unknown = JSON.parse(text);
    if (typeof message !== "object" || message === null || Reflect.get(message, "type") !== "npc_sync") return;
    const data: unknown = Reflect.get(message, "data");
    const add: unknown = Reflect.get(data as object, "add");
    const remove: unknown = Reflect.get(data as object, "remove");
    if (Array.isArray(add)) for (const npc of add) this.added.push(String(Reflect.get(npc, "id")));
    if (Array.isArray(remove)) for (const id of remove) this.removed.push(String(id));
  }
  onProgress(progress: Progress): void {
    this.saved = progress;
  }
  onDrop(itemId: string): void {
    this.drops.push(itemId);
  }
  onDeath(): void {
    this.deaths++;
  }
}

const SWORD: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), id: "sword_attack", range: 2.5, cooldown: 1, castTime: 1, damage: 10 };

function monster(id: string, x: number, z: number, extra: Partial<DummyConfig> = {}): DummyConfig {
  return {
    id,
    name: "Zumbi",
    x,
    z,
    level: 1,
    maxHp: 40,
    body: "zombie",
    respawnSeconds: Number.POSITIVE_INFINITY,
    behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 50, leashRadius: 50, speed: 3.5 },
    ...extra,
  };
}

function hordeZone(): Zone {
  return new Zone({ id: "h", halfSize: 40, maxPlayers: 20, spawnRadius: 0, pvp: false, dummies: [], horde: { radius: RADIUS } });
}

function join(z: Zone, id: string, x: number = 0): Member {
  const member = new Member(id);
  z.join(member, { x, y: 0, z: 0, rotY: 0 }, SWORD);
  return member;
}

describe("zona da Horda (plan-6)", () => {
  it("addDummy/removeDummy/clearMonsters só valem na zona da Horda; aliveMonsterIds conta os vivos", () => {
    const z = hordeZone();
    assert.strictEqual(z.addDummy(monster("m1", 10, 0)), true);
    assert.strictEqual(z.addDummy(monster("m1", 10, 0)), false, "id repetido");
    assert.strictEqual(z.addDummy(monster("m2", 11, 0)), true);
    assert.deepStrictEqual(z.aliveMonsterIds().sort(), ["m1", "m2"]);
    assert.strictEqual(z.removeDummy("m1"), true);
    assert.strictEqual(z.removeDummy("m1"), false);
    assert.deepStrictEqual(z.aliveMonsterIds(), ["m2"]);
    z.clearMonsters();
    assert.deepStrictEqual(z.aliveMonsterIds(), []);
    const common = new Zone({ id: "c", halfSize: 40, maxPlayers: 20, spawnRadius: 0, pvp: false, dummies: [] });
    assert.strictEqual(common.addDummy(monster("x", 1, 1)), false, "zona comum não aceita");
  });

  it("avisa os jogadores (npc_sync) dos monstros que entram e saem: o cliente só conhece os do welcome", () => {
    const z = hordeZone();
    const a = join(z, "a");
    assert.strictEqual(z.addDummies([monster("m1", 10, 0), monster("m2", 11, 0), monster("m1", 12, 0)]), 2, "id repetido ignorado");
    assert.deepStrictEqual(a.added, ["m1", "m2"]);
    z.removeDummy("m1");
    z.clearMonsters();
    assert.deepStrictEqual(a.removed, ["m1", "m2"]);
    assert.strictEqual(z.npcSnapshots().length, 0);
  });

  it("monstro morto não dá XP, moedas nem fragmento", () => {
    const z = hordeZone();
    const a = join(z, "a");
    z.addDummy(monster("m1", 0, -2));
    keepAttacking(z, "a", "m1");
    for (let i = 0; i < 600 && z.aliveMonsterIds().length > 0; i++) z.tick();
    assert.deepStrictEqual(z.aliveMonsterIds(), [], "o monstro morreu");
    assert.strictEqual(a.saved, null, "sem XP/moedas");
    assert.deepStrictEqual(a.drops, [], "sem fragmento");
  });

  it("jogador morto fica morto (não renasce sozinho, sem aviso de perda) e reviveDead o devolve cheio", () => {
    const z = hordeZone();
    const a = join(z, "a");
    z.addDummy(monster("m1", 0, -1, { damageMultiplier: 1000 }));
    z.addDummy(monster("m2", 1, -1, { damageMultiplier: 1000 }));
    for (let i = 0; i < 1200 && z.isAlive("a"); i++) z.tick();
    assert.strictEqual(z.isAlive("a"), false, "morreu");
    z.clearMonsters();
    for (let i = 0; i < 30 * 60; i++) z.tick();
    assert.strictEqual(z.isAlive("a"), false, "um minuto depois continua morto");
    z.requestRespawn("a");
    z.tick();
    assert.strictEqual(z.isAlive("a"), false, "o botão de renascer não vale");
    assert.strictEqual(a.deaths, 0, "sem perda de moedas/XP");
    assert.strictEqual(a.saved, null);
    z.reviveDead(["a"]);
    assert.strictEqual(z.isAlive("a"), true);
  });

  it("muro redondo: não passa do raio", () => {
    const z = hordeZone();
    join(z, "a");
    for (let i = 1; i <= 600; i++) {
      z.queueInput("a", { seq: i, x: 1, z: 0 });
      z.tick();
    }
    const p = z.positionOf("a");
    assert.ok(p !== undefined && Math.hypot(p.x, p.z) <= RADIUS + 0.01, `x=${String(p?.x)}`);
    assert.ok(p !== undefined && p.x > RADIUS - 2, "chegou perto da borda");
  });
});
