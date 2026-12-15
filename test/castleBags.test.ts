import assert from "assert";

import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { BAG_CIRCLE_RADIUS, BAG_PICKUP_RANGE, BAG_PICKUP_SECONDS, inBagCircle, type BagInfo } from "../src/castles/bags.js";
import { CASTLE_CHEST, CASTLE_FLAG } from "../src/castles/castleLayout.js";
import { GameServer } from "../src/GameServer.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import type { GuildRecord } from "../src/social/guilds.js";
import { Zone, type DummyConfig, type ZoneConfig, type ZoneMember } from "../src/zones/Zone.js";
import { LOBBY_ZONE_ID, ZONE_CONFIGS } from "../src/zones/zones.js";
import { canHit, hpIn, keepAttacking, TestClient } from "./helpers.js";

class Member implements ZoneMember {
  readonly name: string;
  constructor(readonly id: string) {
    this.name = id;
  }
  send(): void {}
  onProgress(): void {}
}

const LETHAL: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), damage: 99999, castTime: 0.05, cooldown: 0.05 };
const BLINK: AbilityDef | undefined = ITEMS["mage_shoes"]?.abilities.find((a) => a.id === "blink");
const stats = (level: number) => ({ level, xp: 0, gold: 0 });
const BAG: BagInfo = { id: "bag_1", mapId: "campina", gold: 500 };
const seconds = (s: number): number => s * TICK_RATE_HZ;

/** Mapa de teste (fora do castelo: tudo em volta de (40, 40)) com PvP e `dummies`. */
function mapZone(dummies: DummyConfig[] = []): Zone {
  return new Zone({
    id: "campina",
    halfSize: 75,
    maxPlayers: 10,
    spawnRadius: 0,
    pvp: true,
    respawnZone: "lobby",
    dummies,
    castle: { flag: CASTLE_FLAG, chest: CASTLE_CHEST, knightIds: [] },
  });
}

const join = (zone: Zone, id: string, x: number, z: number, level = 4, ability: AbilityDef = UNARMED_ATTACK, abilities: ReadonlyMap<string, AbilityDef> = new Map()): void => {
  zone.join(new Member(id), { x, y: 0, z, rotY: 0 }, ability, abilities, undefined, 0, stats(level));
};

describe("bolsa do castelo: carregar e bloqueios", () => {
  it("círculo: conta pura", () => {
    assert.ok(inBagCircle(BAG_CIRCLE_RADIUS, 0, [{ x: 0, z: 0 }]));
    assert.ok(!inBagCircle(BAG_CIRCLE_RADIUS + 0.1, 0, [{ x: 0, z: 0 }]));
    assert.ok(inBagCircle(100, 0, [{ x: 0, z: 0 }, { x: 80, z: 0 }]), "basta UM círculo");
  });

  it("com a bolsa: B recusado; sem ela, aceito; Teleporte recusado", () => {
    assert.ok(BLINK !== undefined);
    const zone = mapZone();
    join(zone, "a", 40, 40, 4, UNARMED_ATTACK, new Map([["blink", BLINK]]));
    assert.strictEqual(zone.giveBag("a", BAG), true);
    assert.strictEqual(zone.giveBag("a", { ...BAG, id: "bag_2" }), false, "uma por vez");
    assert.strictEqual(zone.startRecall("a"), "bag");
    const refused = zone.castAbility("a", { abilityId: "blink", targetId: null, x: 3, z: 4, seq: null });
    assert.strictEqual(refused.ok, false);
    assert.strictEqual(zone.carriedBag("a")?.gold, 500);
    assert.deepStrictEqual(zone.takeCarriedBag("a"), BAG);
    assert.strictEqual(zone.carriedBag("a"), null);
    assert.strictEqual(zone.startRecall("a"), null, "sem a bolsa o B funciona");
  });
});

describe("bolsa do castelo: círculo de PvP livre", () => {
  const gap = (zone: Zone): boolean => canHit(zone, "a", "b");

  it("sem bolsa, 20 níveis de diferença: não acerta; com um carregador perto: acerta; fora dos 40 m: não", () => {
    const base = (): Zone => {
      const zone = mapZone();
      join(zone, "a", -30, 40, 0, LETHAL);
      join(zone, "b", -29.2, 40, 20);
      return zone;
    };
    assert.ok(!gap(base()), "limite de 10 níveis");
    const near = base();
    join(near, "c", -10, 40); // a 20 m dos dois
    near.giveBag("c", BAG);
    assert.ok(gap(near), "dentro do círculo da bolsa");
    const far = base();
    join(far, "c", -30 + BAG_CIRCLE_RADIUS + 10, 40);
    far.giveBag("c", BAG);
    assert.ok(!gap(far), "carregador fora do alcance dos dois");
  });

  it("o círculo também vale em volta da bolsa no chão; grupo/guilda iguais continuam sem se bater", () => {
    const zone = mapZone();
    join(zone, "a", 40, 40, 0, LETHAL);
    join(zone, "b", 40.8, 40, 20);
    join(zone, "c", 55, 40);
    zone.giveBag("c", BAG);
    zone.leave("c"); // desconectou: cai no ponto
    assert.strictEqual(zone.groundBagViews().length, 1);
    assert.ok(gap(zone), "bolsa no chão a 15 m: PvP livre");
    const guild = mapZone();
    join(guild, "a", 40, 40, 0, LETHAL);
    join(guild, "b", 40.8, 40, 20);
    guild.setGuild("a", { id: "g", tag: "UMA" });
    guild.setGuild("b", { id: "g", tag: "UMA" });
    join(guild, "c", 50, 40);
    guild.giveBag("c", BAG);
    assert.ok(!gap(guild), "mesma guilda não se bate nem no círculo");
  });
});

describe("bolsa do castelo: soltar e pegar", () => {
  const monster = (x: number, z: number): DummyConfig => ({
    id: "m1",
    name: "m1",
    x,
    z,
    level: 1,
    maxHp: 100000,
    damageMultiplier: 1,
    respawnSeconds: 60,
    body: "zombie",
    behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "none", aggroRadius: 30, leashRadius: 80, speed: 3 },
  });

  it("cai ao dar dano num monstro, ao apanhar, ao morrer e ao desconectar", () => {
    const dropped: string[] = [];
    // Dar dano.
    const hit = mapZone([monster(40, 38.6)]);
    hit.onBagDropped = (id): void => void dropped.push(id);
    join(hit, "a", 40, 40, 4, LETHAL);
    hit.giveBag("a", BAG);
    canHit(hit, "a", "m1", 5);
    assert.strictEqual(hit.carriedBag("a"), null);
    assert.deepStrictEqual(hit.groundBagViews().map((b) => [b.gold, b.mapId]), [[500, "campina"]]);
    assert.deepStrictEqual(dropped, ["a"]);
    // Apanhar do monstro.
    const beaten = mapZone([monster(40, 39)]);
    join(beaten, "a", 40, 40);
    beaten.giveBag("a", BAG);
    for (let i = 0; i < seconds(8) && beaten.carriedBag("a") !== null; i++) beaten.tick();
    assert.strictEqual(beaten.carriedBag("a"), null, "apanhou: soltou");
    assert.strictEqual(beaten.groundBagViews().length, 1);
    // Morrer (jogador letal acerta): solta antes e a bolsa fica no chão.
    const dead = mapZone();
    join(dead, "a", 40, 40, 4, LETHAL);
    join(dead, "b", 40.8, 40, 4);
    dead.giveBag("b", BAG);
    keepAttacking(dead, "a", "b");
    for (let i = 0; i < 10; i++) dead.tick();
    assert.strictEqual(dead.groundBagViews().length, 1);
    assert.ok(Math.abs((dead.groundBagViews()[0]?.x ?? 0) - 40.8) < 1);
    // Desconectar.
    const gone = mapZone();
    join(gone, "a", 12, 7);
    gone.giveBag("a", BAG);
    gone.leave("a");
    assert.deepStrictEqual(gone.groundBagViews().map((b) => [b.x, b.z]), [[12, 7]]);
  });

  it("qualquer um pega em 10 s parado; hit ou andar reseta; longe não dá", () => {
    const zone = mapZone();
    join(zone, "dono", 40, 40);
    zone.giveBag("dono", BAG);
    zone.leave("dono");
    join(zone, "p", 40, 40 + BAG_PICKUP_RANGE + 1);
    assert.strictEqual(zone.bagPickupStart("p"), "far");
    join(zone, "p2", 41, 40.5);
    assert.strictEqual(zone.bagPickupStart("p2"), "ok");
    assert.strictEqual(zone.bagPickupStart("p2"), "busy");
    for (let i = 0; i < seconds(BAG_PICKUP_SECONDS) - 5; i++) zone.tick();
    assert.strictEqual(zone.carriedBag("p2"), null, "ainda não");
    for (let i = 0; i < 10; i++) zone.tick();
    assert.strictEqual(zone.carriedBag("p2")?.gold, 500, "pegou: sem guilda, sem problema");
    assert.strictEqual(zone.groundBagViews().length, 0);

    // Andar reseta.
    const walk = mapZone();
    join(walk, "dono", 40, 40);
    walk.giveBag("dono", BAG);
    walk.leave("dono");
    join(walk, "p", 40.5, 40);
    walk.bagPickupStart("p");
    for (let i = 0; i < seconds(3); i++) walk.tick();
    walk.queueInput("p", { seq: 1, x: 0.1, z: 0 });
    for (let i = 0; i < seconds(BAG_PICKUP_SECONDS); i++) walk.tick();
    assert.strictEqual(walk.carriedBag("p"), null, "andou: perdeu o progresso");
    assert.strictEqual(walk.groundBagViews().length, 1);

    // Hit reseta.
    const hit = mapZone();
    join(hit, "dono", 40, 40);
    hit.giveBag("dono", BAG);
    hit.leave("dono");
    join(hit, "p", 40.5, 40);
    join(hit, "x", 41.5, 40, 4, ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK);
    hit.bagPickupStart("p");
    for (let i = 0; i < seconds(2); i++) hit.tick();
    assert.ok(canHit(hit, "x", "p", 20), "o golpe de x acerta p");
    assert.ok(hpIn(hit, "p") > 0, "p continua vivo");
    for (let i = 0; i < seconds(BAG_PICKUP_SECONDS); i++) hit.tick();
    assert.strictEqual(hit.carriedBag("p"), null, "levou um golpe: resetou");
    assert.strictEqual(hit.groundBagViews().length, 1, "a bolsa continua no chão");
  });
});

describe("bolsa do castelo: entrega no lobby (pela rede)", () => {
  const PASSWORD = "senha-1234";

  /** Campina de verdade, mas nascendo ao lado do baú e com um arco curto para o lobby (o teste anda 1 m). */
  function testZones(): readonly ZoneConfig[] {
    const campina: ZoneConfig | undefined = ZONE_CONFIGS.find((z) => z.id === "campina");
    assert.ok(campina !== undefined);
    const exit = {
      to: LOBBY_ZONE_ID,
      name: "Lobby",
      minLevel: 0,
      maxLevel: 0,
      x: CASTLE_CHEST.x,
      z: -2,
      facing: 180 as const,
      trigger: { minX: CASTLE_CHEST.x - 1, maxX: CASTLE_CHEST.x + 1, minZ: -3, maxZ: -2 },
      arrival: { x: 0, z: 0, rotY: 0 },
      closed: false,
    };
    const spawn = { spawnCenter: { x: CASTLE_CHEST.x, z: CASTLE_CHEST.z + 0.5 }, spawnRadius: 0, exits: [exit] };
    const lobby: ZoneConfig | undefined = ZONE_CONFIGS.find((z) => z.id === LOBBY_ZONE_ID);
    assert.ok(lobby !== undefined);
    return [lobby, { ...campina, ...spawn }];
  }

  it("a guilda dona leva a bolsa do baú, anda até o lobby e recebe o gold; o trânsito esvazia; o lobby não tem baú", async () => {
    const accounts = new InMemoryAccountStore();
    const reg = await accounts.register("Portador", "portador@teste.com", PASSWORD);
    assert.ok(reg.ok);
    const playerId: string = reg.account.playerId;
    const guild: GuildRecord = { id: "g1", name: "Guilda Um", tag: "UMA", description: "", createdAt: 1, members: [{ id: playerId, name: "Portador", role: "leader", joinedAt: 1 }], requests: [] };
    await accounts.saveGuild(guild);
    await accounts.saveCastle({ mapId: "campina", ownerGuildId: "g1", treasury: 0, bags: [700], inTransit: [] });
    const server = new GameServer({ accounts, heartbeatIntervalMs: 100, log: false, zones: testZones() });
    const port: number = await server.listen(0);
    let client: TestClient | null = null;
    try {
      client = await TestClient.connect(port);
      client.send("login", { version: PROTOCOL_VERSION, login: "Portador", password: PASSWORD });
      await client.next("auth_ok");
      client.send("choose_body", { body: "female" });
      await client.next("body_chosen");
      client.send("join", { zone: "campina" });
      assert.strictEqual((await client.next("welcome")).data["zone"], "campina");
      const campina: Zone | undefined = server.getZone("campina");
      const lobby: Zone | undefined = server.getZone(LOBBY_ZONE_ID);
      assert.ok(campina !== undefined && lobby !== undefined);
      assert.strictEqual(campina.castleOwner, "g1");

      assert.deepStrictEqual(server.takeCastleBag(playerId), { ok: true, gold: 700 });
      assert.strictEqual(campina.carriedBag(playerId)?.gold, 700);
      assert.deepStrictEqual(server.takeCastleBag(playerId), { ok: false, reason: "busy" });
      assert.deepStrictEqual(server.castleRecord("campina")?.inTransit, [700], "gravada em trânsito");
      assert.deepStrictEqual(server.castleRecord("campina")?.bags, []);

      // Anda 1,3 m para o arco curto: entra no lobby e a bolsa é entregue.
      for (let seq = 1; seq <= 10; seq++) client.send("input", { seq, x: 0, z: 1 });
      assert.strictEqual((await client.next("welcome")).data["zone"], LOBBY_ZONE_ID);
      assert.ok(lobby.goldOf(playerId) >= 700, "recebeu as 700 moedas");
      assert.strictEqual(lobby.carriedBag(playerId), null, "a bolsa sumiu");
      assert.deepStrictEqual(server.castleRecord("campina")?.inTransit, [], "saiu do trânsito");
      assert.deepStrictEqual(server.takeCastleBag(playerId), { ok: false, reason: "no_castle" }, "lobby não tem baú");
    } finally {
      client?.socket.terminate();
      await server.close();
    }
  });
});
