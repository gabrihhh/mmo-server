import assert from "assert";

import { Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import {
  CHASE_STOP_FRACTION,
  KITE_STEP_DISTANCE,
  REACTION_SECONDS,
  SEPARATION_GAP,
  WANDER_RADIUS,
  chaseStep,
  kitePoint,
  separationPush,
  shouldEnrage,
  wanderPoint,
  type MonsterRole,
} from "../src/zones/monsterAi.js";

/** Membro falso: guarda todos os eventos recebidos. */
class Member implements ZoneMember {
  readonly name: string;
  readonly events: Array<Record<string, unknown>> = [];
  constructor(readonly id: string) {
    this.name = id;
  }
  send(text: string): void {
    const decoded: unknown = JSON.parse(text);
    if (typeof decoded !== "object" || decoded === null || !("type" in decoded) || decoded.type !== "snapshot") return;
    if (!("data" in decoded) || typeof decoded.data !== "object" || decoded.data === null) return;
    const events: unknown = Reflect.get(decoded.data, "events");
    if (Array.isArray(events)) for (const e of events) if (typeof e === "object" && e !== null) this.events.push(Object.fromEntries(Object.entries(e)));
  }
}

/** Gerador previsível (LCG). */
function seeded(seed: number): () => number {
  let state: number = seed;
  return (): number => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const ALL: ReadonlyMap<string, AbilityDef> = new Map(
  Object.values(ITEMS).flatMap((item) => item.abilities.map((a): [string, AbilityDef] => [a.id, a])),
);

/** Monstro de teste: sem dano por padrão (o jogador não morre no meio). */
function monster(id: string, x: number, z: number, role: MonsterRole, extra: Partial<DummyConfig> = {}): DummyConfig {
  const [attack, ability] = role === "ranged" ? ["zombie_spit", "acid_glob"] : role === "boss" ? ["boss_smash", "king_wrath"] : ["zombie_punch", "zombie_bash"];
  return {
    id,
    name: "Zumbi",
    x,
    z,
    level: 0,
    maxHp: 2000,
    respawnSeconds: 60,
    damageMultiplier: 0,
    body: "zombie",
    behavior: { kind: "zombie", role, attack: attack ?? "zombie_punch", ability: ability ?? "zombie_bash", aggroRadius: 6, leashRadius: 40, speed: 4.5 },
    ...extra,
  };
}

function join(zone: Zone, id: string, x: number, z: number): Member {
  const member = new Member(id);
  zone.join(member, { x, y: 0, z, rotY: 0 }, UNARMED_ATTACK, ALL);
  return member;
}

function position(zone: Zone, id: string): { x: number; z: number } {
  const npc = zone.npcSnapshots().find((n) => n.id === id);
  assert.ok(npc, id);
  return { x: npc.x, z: npc.z };
}

function ticks(zone: Zone, count: number): void {
  for (let i = 0; i < count; i++) zone.tick();
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

describe("IA dos monstros — contas ([JOGO-32])", () => {
  it("perseguição com folga: não fica trocando entre andar e parar na borda do alcance", () => {
    const range: number = 1.7;
    let chasing: boolean = false;
    let transitions: number = 0;
    // Alvo oscilando em volta do alcance (± 10 cm) por 3 s: no máximo 2 trocas por segundo.
    for (let i = 0; i < 3 * TICK_RATE_HZ; i++) {
      const distance: number = range + 0.1 * Math.sin(i * 0.9);
      const next: boolean = chaseStep(chasing, distance, range);
      if (next !== chasing) transitions++;
      chasing = next;
    }
    assert.ok(transitions <= 6, `${transitions} trocas em 3 s`);
    assert.strictEqual(chaseStep(false, range * 0.95, range), false, "parado dentro do alcance: fica");
    assert.strictEqual(chaseStep(true, range * 0.95, range), true, "andando: vai até 80%");
    assert.strictEqual(chaseStep(true, range * CHASE_STOP_FRACTION * 0.99, range), false);
  });

  it("afastamento: separa quem encosta, não mexe em quem está longe e respeita o passo máximo", () => {
    const self = { x: 0, z: 0, radius: 0.4 };
    assert.deepStrictEqual(separationPush(self, [{ x: 3, z: 0, radius: 0.4 }], 1), { x: 0, z: 0 });
    const push = separationPush(self, [{ x: 0.3, z: 0, radius: 0.4 }], 1);
    assert.ok(push.x < 0 && Math.abs(push.z) < 1e-9, "empurra para o lado contrário");
    const same = separationPush(self, [{ x: 0, z: 0, radius: 0.4 }], 1);
    assert.ok(Math.hypot(same.x, same.z) > 0, "no mesmo ponto também separa");
    const capped = separationPush(self, [{ x: 0.01, z: 0, radius: 0.4 }], 0.05);
    assert.ok(Math.hypot(capped.x, capped.z) <= 0.05 + 1e-9);
  });

  it("passeio perto de casa, recuo sem passar da desistência e raiva só do chefe abaixo da metade", () => {
    const random: () => number = seeded(3);
    for (let i = 0; i < 200; i++) assert.ok(dist(wanderPoint({ x: 5, z: 5 }, random), { x: 5, z: 5 }) <= WANDER_RADIUS + 1e-9);
    const away = kitePoint({ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 0, z: 0 }, 40);
    assert.ok(Math.abs(away.x + KITE_STEP_DISTANCE) < 1e-9, "recua para longe do alvo");
    const leashed = kitePoint({ x: 9, z: 0 }, { x: 8, z: 0 }, { x: 0, z: 0 }, 10);
    assert.ok(dist(leashed, { x: 0, z: 0 }) <= 9 + 1e-9, "nunca passa de desistência − 1 m");
    assert.strictEqual(shouldEnrage("boss", false, 50, 100), true);
    assert.strictEqual(shouldEnrage("boss", false, 51, 100), false);
    assert.strictEqual(shouldEnrage("boss", true, 10, 100), false, "uma vez só");
    assert.strictEqual(shouldEnrage("melee", false, 10, 100), false);
  });
});

describe("IA dos monstros — na zona ([JOGO-32])", () => {
  it("notou: manda o \"!\" e espera a reação antes de andar", () => {
    const zone = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false, dummies: [monster("z", 0, -5, "melee")] });
    zone.random = seeded(1);
    const a = join(zone, "a", 0, 0);
    ticks(zone, 2);
    assert.ok(a.events.some((e) => e["type"] === "monster_alert" && e["id"] === "z"));
    ticks(zone, Math.ceil(REACTION_SECONDS * TICK_RATE_HZ) - 3);
    assert.strictEqual(position(zone, "z").z, -5, "parado durante a reação");
    ticks(zone, 15);
    assert.ok(position(zone, "z").z > -4.5, "depois vem");
  });

  it("acampamento ajuda: puxar um traz os outros do mesmo acampamento (de fora do raio deles)", () => {
    const zone = new Zone({
      id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false,
      dummies: [monster("perto", 0, -5, "melee"), monster("longe", 0, -20, "melee"), monster("outro", 20, -20, "melee")],
      camps: [{ id: "c", x: 0, z: -12, monsterIds: ["perto", "longe"] }],
    });
    zone.random = seeded(2);
    join(zone, "a", 0, 0); // 5 m do "perto"; 20 m do "longe" (fora do raio de 6 m dele)
    ticks(zone, 30);
    assert.ok((zone.threatOf("longe")?.size ?? 0) > 0, "o do mesmo acampamento entrou na luta");
    assert.strictEqual(zone.threatOf("outro")?.size ?? 0, 0, "quem não é do acampamento, não");
  });

  it("acampamento ajuda só quando o jogador está dentro da desistência do colega (sem vai e volta)", () => {
    const leash: Partial<DummyConfig> = {
      behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 6, leashRadius: 10, speed: 4.5 },
    };
    const zone = new Zone({
      id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false,
      dummies: [monster("perto", 0, -5, "melee", leash), monster("longe", 0, -20, "melee", leash), monster("meio", 0, 4, "melee", leash)],
      camps: [{ id: "c", x: 0, z: -12, monsterIds: ["perto", "longe", "meio"] }],
    });
    zone.random = seeded(2);
    join(zone, "a", 0, 0); // 5 m do "perto"; 20 m da casa do "longe" (desistência de 10 m); 4 m da casa do "meio"
    ticks(zone, 30);
    assert.ok((zone.threatOf("perto")?.size ?? 0) > 0, "o que viu o jogador luta");
    assert.ok((zone.threatOf("meio")?.size ?? 0) > 0, "o colega que alcança o jogador entra na luta");
    assert.strictEqual(zone.threatOf("longe")?.size ?? 0, 0, "o colega para quem o jogador está além da desistência não é chamado");
  });

  it("três monstros em volta de um jogador parado não ficam um dentro do outro", () => {
    const zone = new Zone({
      id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false,
      dummies: [monster("a1", 0, -5, "melee"), monster("a2", 0.2, -5.5, "melee"), monster("a3", -0.2, -5.2, "melee")],
    });
    zone.random = seeded(4);
    join(zone, "p", 0, 0);
    ticks(zone, 5 * TICK_RATE_HZ);
    const ids: string[] = ["a1", "a2", "a3"];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const d: number = dist(position(zone, ids[i] ?? ""), position(zone, ids[j] ?? ""));
        assert.ok(d >= 0.8 - 0.05, `${ids[i]}–${ids[j]}: ${d.toFixed(2)} m (mínimo ${0.8 + SEPARATION_GAP})`);
      }
    }
  });

  it("à distância: quem encosta faz o cuspidor recuar", () => {
    const zone = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false, dummies: [monster("c", 0, -1.5, "ranged")] });
    zone.random = seeded(5);
    join(zone, "p", 0, 0);
    ticks(zone, Math.ceil(REACTION_SECONDS * TICK_RATE_HZ) + TICK_RATE_HZ);
    assert.ok(dist(position(zone, "c"), { x: 0, z: 0 }) > 3, `recuou (${dist(position(zone, "c"), { x: 0, z: 0 }).toFixed(2)} m)`);
  });

  it("chefe fica com raiva abaixo da metade da vida (uma vez)", () => {
    const zone = new Zone({
      id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true,
      dummies: [monster("boss", 0, -4, "boss", { maxHp: 20, boss: true })],
    });
    zone.random = seeded(6);
    const a = join(zone, "a", 0, 0);
    ticks(zone, Math.ceil(REACTION_SECONDS * TICK_RATE_HZ) + 2);
    assert.deepStrictEqual(zone.castAbility("a", { abilityId: "quick_shot", targetId: "boss", x: null, z: null, seq: null }), { ok: true });
    ticks(zone, TICK_RATE_HZ);
    const rage = a.events.filter((e) => e["type"] === "monster_enrage" && e["id"] === "boss");
    assert.strictEqual(rage.length, 1);
  });

  it("golpe especial do chefe ([JOGO-36]): Chuva de ossos cai onde o jogador está, longe do chefe, e fere", () => {
    const zone = new Zone({
      id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false,
      dummies: [monster("boss", 0, -9, "boss", { boss: true, scale: 2, damageMultiplier: 1, behavior: { kind: "zombie", role: "boss", attack: "boss_smash", ability: "bone_rain", aggroRadius: 12, leashRadius: 40, speed: 0 } })],
    });
    zone.random = seeded(7);
    const a = join(zone, "a", 0, 0);
    ticks(zone, 3 * TICK_RATE_HZ);
    const start = a.events.find((e) => e["type"] === "cast_start" && e["ability"] === "bone_rain");
    assert.ok(start, "lançou a Chuva de ossos");
    assert.strictEqual(start["aim"], "area");
    assert.ok(Math.hypot(Number(start["x"]), Number(start["z"])) < 0.5, "o círculo é onde o jogador estava");
    assert.ok(a.events.some((e) => e["type"] === "damage" && e["source"] === "boss" && e["ability"] === "bone_rain"), "parado no círculo: apanha");
  });
});
