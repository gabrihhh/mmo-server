import assert from "assert";

import { CASTLE_CHEST, CASTLE_FLAG, castleBoxes, castleWaypoint, castleZoneOf, knightLevels } from "../src/castles/castleLayout.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { Zone, type DummyConfig, type ZoneConfig, type ZoneMember } from "../src/zones/Zone.js";
import { LOBBY_ZONE_ID, ZONE_CONFIGS, knightDummies } from "../src/zones/zones.js";
import { WORLD_MAPS, type WorldMap } from "../src/zones/world.js";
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

const LETHAL: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), damage: 99999, castTime: 0.05, cooldown: 0.05 };
const campina: WorldMap = (() => {
  const found: WorldMap | undefined = WORLD_MAPS.find((map) => map.id === "campina");
  if (found === undefined) throw new Error("mapa campina não existe");
  return found;
})();

/** Zona de teste com o castelo da Campina (cavaleiros reais); `pvp` liga o PvP entre jogadores. */
function castleZone(overrides: Partial<ZoneConfig> = {}, dummies: DummyConfig[] = knightDummies(campina)): Zone {
  return new Zone({
    id: "campina",
    halfSize: 75,
    maxPlayers: 10,
    spawnRadius: 0,
    pvp: true,
    dummies,
    castle: { flag: CASTLE_FLAG, chest: CASTLE_CHEST, knightIds: dummies.map((d) => d.id) },
    ...overrides,
  });
}

const tickSeconds = (zone: Zone, seconds: number): void => {
  for (let i = 0; i < seconds * TICK_RATE_HZ; i++) zone.tick();
};

describe("castelo: cavaleiros nos mapas", () => {
  it("os 8 mapas têm 24 cavaleiros + boss nos níveis da faixa; o lobby não tem castelo", () => {
    for (const map of WORLD_MAPS.filter((m) => m.open)) {
      const config = ZONE_CONFIGS.find((zone) => zone.id === map.id);
      assert.ok(config !== undefined, map.id);
      const knights = config.dummies.filter((dummy) => dummy.kind === "knight" || dummy.kind === "knight_boss");
      assert.strictEqual(knights.length, 25, `${map.id}: 24 + boss`);
      assert.ok(knights.every((k) => k.id.startsWith(`knight_${map.id}_`) && k.respawnSeconds === Number.POSITIVE_INFINITY));
      const levels = knightLevels(map);
      assert.deepStrictEqual(knights.filter((k) => k.kind === "knight").map((k) => k.level).sort((a, b) => (a ?? 0) - (b ?? 0)), [
        ...Array<number>(6).fill(levels.floor1[0]), ...Array<number>(6).fill(levels.floor1[1]), ...Array<number>(4).fill(levels.floor2[0]), ...Array<number>(4).fill(levels.floor2[1]), ...Array<number>(4).fill(levels.floor3),
      ].sort((a, b) => a - b));
      assert.strictEqual(knights.find((k) => k.kind === "knight_boss")?.level, map.maxLevel);
      assert.strictEqual(config.castle?.knightIds.length, 25);
      assert.ok(config.dummies.every((d) => d.body !== "male" || d.kind?.startsWith("knight") === true || d.behavior?.kind !== "zombie"));
    }
    const lobby = ZONE_CONFIGS.find((zone) => zone.id === LOBBY_ZONE_ID);
    assert.strictEqual(lobby?.castle, undefined);
    assert.ok(lobby?.dummies.every((d) => !d.kind?.startsWith("knight")));
  });

  it("cavaleiro morto não renasce sozinho (quem revive é o castelo)", () => {
    const zone = castleZone();
    zone.join(new Member("a"), { x: 14, y: 0, z: 14, rotY: 0 }, LETHAL, new Map(), undefined, 0, { level: 4, xp: 0, gold: 0 });
    const knight = "knight_campina_3"; // térreo, em (15, 15)
    assert.ok(canHit(zone, "a", knight, 20), "jogador sem guilda ataca o cavaleiro");
    tickSeconds(zone, 200);
    assert.strictEqual(hpIn(zone, knight), 0, "continua morto depois de 200 s");
  });
});

describe("castelo: aliados e PvP total", () => {
  it("guilda dona e cavaleiros nunca se atacam; os outros sim", () => {
    const knight = "knight_campina_3";
    const attackerZone = (guild: { id: string; tag: string }): Zone => {
      const zone = castleZone();
      zone.join(new Member("a"), { x: 14.4, y: 0, z: 14.4, rotY: 0 }, LETHAL, new Map(), undefined, 0, { level: 4, xp: 0, gold: 0 });
      zone.setGuild("a", guild);
      zone.setCastleOwner("g1");
      return zone;
    };
    assert.ok(!canHit(attackerZone({ id: "g1", tag: "UM" }), "a", knight, 20), "dono não ataca o cavaleiro");
    assert.ok(canHit(attackerZone({ id: "g2", tag: "DOIS" }), "a", knight, 20), "rival ataca o cavaleiro");
  });

  it("cavaleiro não ataca o dono, mas ataca quem não é", () => {
    const owner = castleZone();
    owner.join(new Member("dono"), { x: 14, y: 0, z: 14.2, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 0, { level: 4, xp: 0, gold: 0 });
    owner.setGuild("dono", { id: "g1", tag: "UM" });
    owner.setCastleOwner("g1");
    const full: number = hpIn(owner, "dono");
    tickSeconds(owner, 12);
    assert.strictEqual(hpIn(owner, "dono"), full, "12 s ao lado do cavaleiro: nada");

    const other = castleZone();
    other.join(new Member("rival"), { x: 14, y: 0, z: 14.2, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 0, { level: 4, xp: 0, gold: 0 });
    other.setGuild("rival", { id: "g2", tag: "DOIS" });
    other.setCastleOwner("g1");
    const fullRival: number = hpIn(other, "rival");
    tickSeconds(other, 12);
    assert.ok(hpIn(other, "rival") < fullRival, "quem não é dono apanha");
  });

  it("dentro do castelo o PvP ignora o limite de 10 níveis; fora dele vale", () => {
    const zone = castleZone({}, []);
    zone.join(new Member("a"), { x: 10, y: 0, z: 10, rotY: 0 }, LETHAL, new Map(), undefined, 0, { level: 0, xp: 0, gold: 0 });
    zone.join(new Member("b"), { x: 10.8, y: 0, z: 10, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 0, { level: 30, xp: 0, gold: 0 });
    assert.ok(canHit(zone, "a", "b"), "nível 0 acerta nível 30 dentro do castelo");

    const outside = castleZone({}, []);
    outside.join(new Member("a"), { x: 40, y: 0, z: 40, rotY: 0 }, LETHAL, new Map(), undefined, 0, { level: 0, xp: 0, gold: 0 });
    outside.join(new Member("b"), { x: 40.8, y: 0, z: 40, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 0, { level: 30, xp: 0, gold: 0 });
    assert.ok(!canHit(outside, "a", "b"), "fora do quadrado vale o limite");
  });
});

describe("castelo: caminho pelos vãos", () => {
  it("castleWaypoint leva ao vão e atravessa reto; dá a volta na mesma zona", () => {
    assert.strictEqual(castleZoneOf(0, 0), 3);
    assert.strictEqual(castleZoneOf(15, 15), 1);
    assert.strictEqual(castleZoneOf(30, 0), 0);
    // Térreo → topo: primeiro rumo ao vão do eixo mais perto (aproximação do lado de fora da parede de 11 m).
    const first = castleWaypoint({ x: 14, y: 0, z: 3 } as { x: number; z: number }, { x: 0, z: 0 });
    assert.deepStrictEqual(first, { x: 12.8, z: 0 });
    // Na porta: segue reto para o lado de dentro.
    assert.deepStrictEqual(castleWaypoint({ x: 11, z: 0.5 }, { x: 0, z: 0 }), { x: 9.2, z: 0 });
    // Mesma zona com a parede interna no meio: anda pela linha do meio, não em linha reta.
    const around = castleWaypoint({ x: 15, z: -15 }, { x: -15, z: 15 });
    assert.ok(around !== null && Math.max(Math.abs(around.x), Math.abs(around.z)) > 14.9);
  });

  it("cavaleiro do térreo alcança e bate em quem está no topo (com as paredes de verdade)", () => {
    const base = knightDummies(campina).find((k) => k.id === "knight_campina_3");
    assert.ok(base !== undefined && base.behavior?.kind === "zombie");
    const chaser: DummyConfig = { ...base, behavior: { ...base.behavior, aggroRadius: 40, leashRadius: 80 } };
    const zone = castleZone({ campWalls: { rings: [], posts: [], boxes: castleBoxes() } }, [chaser]);
    zone.join(new Member("a"), { x: 0.5, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 0, { level: 4, xp: 0, gold: 0 });
    const full: number = hpIn(zone, "a");
    tickSeconds(zone, 40);
    assert.ok(hpIn(zone, "a") < full, "subiu os andares pelos vãos e bateu");
  });
});
