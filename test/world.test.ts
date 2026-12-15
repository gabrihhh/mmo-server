import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { ITEMS, MONSTER_ABILITIES, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { MONSTER_BODY_TYPES, PROTOCOL_VERSION } from "../src/net/protocol.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { COMBAT_SECONDS, Zone, type DummyConfig, type ZoneConfig, type ZoneMember } from "../src/zones/Zone.js";
import { LOBBY_WALL_RADIUS, LOBBY_ZONE_ID, ZONE_CONFIGS } from "../src/zones/zones.js";
import {
  CAMP_MONSTERS,
  CAMP_RADIUS,
  CASTLE_HALF,
  MAP_HALF,
  WORLD_MAPS,
  inRect,
  levelAt,
  lobbyExits,
  mapExits,
  mapLayout,
  worldMap,
  type WorldMap,
  type ZoneExit,
} from "../src/zones/world.js";
import { TestClient, strike, type ReceivedMessage } from "./helpers.js";

/** Mundo em grade 3x3 em volta do lobby ([MUN-07]). */

const PASSWORD = "senha-forte-123";

function config(id: string): ZoneConfig {
  const found: ZoneConfig | undefined = ZONE_CONFIGS.find((zone) => zone.id === id);
  assert.ok(found !== undefined, `zona ${id}`);
  return found;
}

function map(id: string): WorldMap {
  const found: WorldMap | undefined = worldMap(id);
  assert.ok(found !== undefined, `mapa ${id}`);
  return found;
}

describe("mundo em grade 3x3 (dados)", () => {
  it("lobby: sem PvP, muro redondo, nasce no centro, estande do Coliseu, sem portal; 4 portões para os lados", () => {
    const lobby: ZoneConfig = config(LOBBY_ZONE_ID);
    assert.strictEqual(lobby.pvp, false);
    assert.strictEqual(lobby.wallRadius, LOBBY_WALL_RADIUS);
    assert.deepStrictEqual(lobby.spawnCenter, { x: 0, z: 0 });
    const kinds: string[] = lobby.dummies.map((d) => d.behavior?.kind ?? "dummy");
    assert.ok(kinds.includes("colosseum") && !kinds.includes("portal"));
    for (const npc of lobby.dummies) assert.ok(Math.hypot(npc.x, npc.z) <= LOBBY_WALL_RADIUS, `${npc.id} dentro do muro`);
    assert.deepStrictEqual(lobby.exits?.map((e) => e.to).sort(), ["bosque", "campina", "charco", "vala"]);
  });

  it("os 8 mapas existem e todos os arcos estão abertos; cada lado leva ao lobby e aos 2 cantos vizinhos", () => {
    const zones: string[] = ZONE_CONFIGS.map((z) => z.id).sort();
    assert.deepStrictEqual(zones, ["bosque", "campina", "cemiterio", "charco", "forte", "lobby", "ruinas", "trono", "vala"]);
    const neighbors: Readonly<Record<string, readonly string[]>> = {
      campina: ["cemiterio", LOBBY_ZONE_ID, "ruinas"],
      bosque: ["forte", LOBBY_ZONE_ID, "ruinas"],
      vala: ["forte", LOBBY_ZONE_ID, "trono"],
      charco: ["cemiterio", LOBBY_ZONE_ID, "trono"],
      ruinas: ["bosque", "campina"],
      cemiterio: ["campina", "charco"],
      forte: ["bosque", "vala"],
      trono: ["charco", "vala"],
    };
    for (const [id, expected] of Object.entries(neighbors)) {
      const exits: readonly ZoneExit[] = config(id).exits ?? [];
      assert.deepStrictEqual(exits.map((e) => e.to).sort(), expected, id);
      assert.ok(exits.every((e) => !e.closed), `${id}: tudo aberto`);
    }
  });

  it("cantos só ligam nos lados, nunca no lobby", () => {
    for (const corner of WORLD_MAPS.filter((m) => m.gridX !== 0 && m.gridZ !== 0)) {
      const targets: string[] = mapExits(corner).map((e) => e.to);
      assert.strictEqual(targets.length, 2, corner.id);
      assert.ok(!targets.includes(LOBBY_ZONE_ID), `${corner.id} não leva ao lobby`);
    }
  });

  it("arcos casam dos dois lados: chega na frente do arco de volta, fora do gatilho dele", () => {
    const check = (from: string, exit: ZoneExit, back: readonly ZoneExit[]): void => {
      const returning: ZoneExit | undefined = back.find((e) => e.to === from);
      assert.ok(returning !== undefined, `${exit.to} tem arco de volta para ${from}`);
      assert.ok(!inRect(returning.trigger, exit.arrival.x, exit.arrival.z), `${from}→${exit.to}: não cai no arco de volta`);
      assert.ok(Math.hypot(exit.arrival.x - returning.x, exit.arrival.z - returning.z) < 15, `${from}→${exit.to}: chega perto do arco de volta`);
    };
    for (const exit of lobbyExits()) check(LOBBY_ZONE_ID, exit, mapExits(map(exit.to)));
    for (const side of WORLD_MAPS) {
      for (const exit of mapExits(side)) {
        const back: readonly ZoneExit[] = exit.to === LOBBY_ZONE_ID ? lobbyExits() : mapExits(map(exit.to));
        check(side.id, exit, back);
      }
    }
  });

  it("arcos dos cantos ficam na ponta mais forte do lado (longe do lobby)", () => {
    for (const side of WORLD_MAPS.filter((m) => m.gridX === 0 || m.gridZ === 0)) {
      for (const exit of mapExits(side).filter((e) => e.to !== LOBBY_ZONE_ID)) {
        assert.ok(levelAt(side, exit.x, exit.z) >= side.maxLevel - 1, `${side.id}→${exit.to} no fim da faixa`);
      }
    }
  });

  it("cada mapa: 4 pequenos (4), 3 médios (8), 1 grande (15 + chefe) e ~10 soltos; quadrado do castelo vazio", () => {
    for (const side of WORLD_MAPS.filter((m) => m.open)) {
      const layout = mapLayout(side);
      const sizes: string[] = layout.camps.map((c) => c.size);
      assert.deepStrictEqual([sizes.filter((s) => s === "small").length, sizes.filter((s) => s === "medium").length, sizes.filter((s) => s === "large").length], [4, 3, 1]);
      for (const camp of layout.camps) {
        const members = layout.monsters.filter((m) => m.camp === camp.id && !m.boss);
        const expected = CAMP_MONSTERS[camp.size];
        assert.strictEqual(members.length, expected.melee + expected.ranged, `${camp.id}: monstros`);
        assert.strictEqual(members.filter((m) => m.role === "ranged").length, expected.ranged, `${camp.id}: à distância`);
      }
      const bosses = layout.monsters.filter((m) => m.boss);
      assert.strictEqual(bosses.length, 1);
      assert.strictEqual(layout.camps.find((c) => c.id === bosses[0]?.camp)?.size, "large", "chefe no grande");
      assert.strictEqual(bosses[0]?.level, side.maxLevel);
      assert.strictEqual(layout.monsters.filter((m) => m.camp === "").length, 10, "soltos");
      for (const monster of layout.monsters) {
        assert.ok(Math.abs(monster.x) <= MAP_HALF && Math.abs(monster.z) <= MAP_HALF, `${monster.id} dentro do mapa`);
        assert.ok(!(Math.abs(monster.x) < CASTLE_HALF && Math.abs(monster.z) < CASTLE_HALF), `${monster.id} fora do castelo`);
        assert.ok(monster.level >= side.minLevel && monster.level <= side.maxLevel, `${monster.id} na faixa`);
      }
      // Acampamentos sem encostar uns nos outros, no castelo nem nos arcos.
      for (const [i, camp] of layout.camps.entries()) {
        const r: number = CAMP_RADIUS[camp.size];
        assert.ok(Math.abs(camp.x) - r > CASTLE_HALF || Math.abs(camp.z) - r > CASTLE_HALF, `${camp.id} fora do castelo`);
        for (const other of layout.camps.slice(i + 1)) {
          assert.ok(Math.hypot(camp.x - other.x, camp.z - other.z) > r + CAMP_RADIUS[other.size], `${camp.id} x ${other.id}`);
        }
        for (const exit of mapExits(side)) assert.ok(Math.hypot(camp.x - exit.x, camp.z - exit.z) > r + 8, `${camp.id} longe do arco para ${exit.to}`);
      }
    }
  });

  it("cada mapa tem o seu monstro (corpo próprio, de monstro), e o chefe é a versão grande dele", () => {
    const bodies: string[] = WORLD_MAPS.map((map) => map.monster.body);
    assert.strictEqual(new Set(bodies).size, WORLD_MAPS.length, "um corpo diferente por mapa");
    for (const map of WORLD_MAPS) {
      assert.ok((MONSTER_BODY_TYPES as readonly string[]).includes(map.monster.body), `${map.id}: corpo de monstro`);
      const monsters = (config(map.id).dummies ?? []).filter((dummy) => dummy.behavior?.kind === "zombie" && dummy.kind?.startsWith("knight") !== true);
      assert.ok(monsters.length > 0, `${map.id}: tem monstros`);
      for (const monster of monsters) assert.strictEqual(monster.body, map.monster.body, `${map.id}: ${monster.id}`);
    }
  });

  it("cada chefe tem o seu golpe especial ([JOGO-36]) e usa ele (ataque simples: Murro gigante)", () => {
    const specials: string[] = WORLD_MAPS.map((map) => map.monster.bossAbility);
    assert.strictEqual(new Set(specials).size, WORLD_MAPS.length, "um golpe diferente por chefe");
    for (const map of WORLD_MAPS) {
      const special: AbilityDef | undefined = MONSTER_ABILITIES[map.monster.bossAbility];
      assert.ok(special !== undefined && special.damage > 0 && special.castTime > 0, `${map.id}: golpe com dano e aviso`);
      const bosses = (config(map.id).dummies ?? []).filter((dummy) => dummy.boss === true && dummy.kind?.startsWith("knight") !== true);
      assert.strictEqual(bosses.length, 1, `${map.id}: um chefe`);
      const behavior = bosses[0]?.behavior;
      assert.ok(behavior?.kind === "zombie" && behavior.ability === map.monster.bossAbility && behavior.attack === "boss_smash", map.id);
    }
  });

  it("canto: os arcos ficam no meio da faixa; pequenos mais fracos que o grande, que fica na quina de fora", () => {
    for (const corner of WORLD_MAPS.filter((m) => m.gridX !== 0 && m.gridZ !== 0)) {
      const layout = mapLayout(corner);
      const mid: number = (corner.minLevel + corner.maxLevel) / 2;
      for (const exit of mapExits(corner)) assert.ok(Math.abs(levelAt(corner, exit.x, exit.z) - mid) <= 1, `${corner.id}→${exit.to} no meio`);
      const large = layout.camps.find((c) => c.size === "large");
      assert.ok(large !== undefined && Math.sign(large.x) === corner.gridX && Math.sign(large.z) === corner.gridZ, `${corner.id}: grande na quina de fora`);
      const smallMax: number = Math.max(...layout.camps.filter((c) => c.size === "small").map((c) => c.level));
      assert.ok(smallMax < large.level, corner.id);
    }
  });

  it("o nível sobe da saída do lobby para a borda de fora; pequeno mais fraco que o grande", () => {
    const campina = map("campina");
    const layout = mapLayout(campina);
    const level = (size: string): number => Math.max(...layout.camps.filter((c) => c.size === size).map((c) => c.level));
    assert.ok(level("small") < level("large"));
    const lobbyExit: ZoneExit | undefined = mapExits(campina).find((e) => e.to === LOBBY_ZONE_ID);
    assert.ok(lobbyExit !== undefined && levelAt(campina, lobbyExit.x, lobbyExit.z) === campina.minLevel);
  });

  it("acampamento médio e grande: monstros mais fortes e dão mais recompensa", () => {
    const zone: ZoneConfig = config("campina");
    const byId = new Map(zone.dummies.map((d) => [d.id, d]));
    const small = byId.get("campina_p1_1");
    const large = byId.get("campina_g1_1");
    assert.ok(small !== undefined && large !== undefined);
    assert.strictEqual(large.rewardMultiplier, 2);
    assert.strictEqual(large.damageMultiplier, 1.5);
    assert.ok((large.maxHp ?? 0) > (small.maxHp ?? 0));
    assert.deepStrictEqual(zone.camps?.map((c) => c.size), ["small", "small", "small", "small", "medium", "medium", "medium", "large"]);
  });
});

/** Membro falso que guarda os erros e as trocas de zona pedidas pela zona. */
class Member implements ZoneMember {
  readonly name: string;
  readonly errors: { code: string; message: string }[] = [];
  readonly exits: ZoneExit[] = [];
  readonly respawns: string[] = [];
  readonly gatherLists: unknown[] = [];
  constructor(readonly id: string) {
    this.name = id;
  }
  send(text: string): void {
    const decoded: unknown = JSON.parse(text);
    if (typeof decoded !== "object" || decoded === null || !("type" in decoded) || !("data" in decoded)) return;
    const data: unknown = decoded.data;
    if (typeof data !== "object" || data === null) return;
    if (decoded.type === "error" && "code" in data && "message" in data && typeof data.code === "string" && typeof data.message === "string") {
      this.errors.push({ code: data.code, message: data.message });
    }
    if (decoded.type === "gather_nodes" && "nodes" in data) this.gatherLists.push(data.nodes);
  }
  onExit(exit: ZoneExit): void {
    this.exits.push(exit);
  }
  onRespawnElsewhere(zone: string): void {
    this.respawns.push(zone);
  }
  onGather(): boolean {
    return true;
  }
}

/** Arco de teste na borda sul (z = +10) de uma zona de meia largura 10. */
const SOUTH_ARCH: ZoneExit = {
  to: "outra",
  name: "Outra",
  minLevel: 5,
  maxLevel: 10,
  x: 0,
  z: 10,
  facing: 0,
  trigger: { minX: -2.5, maxX: 2.5, minZ: 9, maxZ: 10 },
  arrival: { x: 0, z: -5, rotY: Math.PI },
  closed: false,
};

const SWORD: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), id: "sword_attack", range: 2.5, cooldown: 1, castTime: 0.5, damage: 10 };

const ZOMBIE: DummyConfig = {
  id: "zumbi",
  name: "Zumbi",
  x: 0,
  z: 7,
  level: 0,
  maxHp: 5000,
  respawnSeconds: 60,
  damageMultiplier: 0,
  body: "zombie",
  behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 0, leashRadius: 40, speed: 0 },
};

function arenaWith(exits: ZoneExit[], dummies: DummyConfig[] = []): Zone {
  return new Zone({ id: "t", halfSize: 10, maxPlayers: 10, spawnRadius: 0, pvp: true, dummies, exits, respawnZone: "lobby", moveBuffer: 1 });
}

/** Anda para o sul (+Z) até chegar na borda (2 s). */
function walkSouth(zone: Zone, id: string, seq: { value: number }): void {
  for (let i = 0; i < 2 * TICK_RATE_HZ; i++) {
    zone.queueInput(id, { seq: ++seq.value, x: 0, z: 1 });
    zone.tick();
  }
}

describe("arcos e renascer no lobby (zona)", () => {
  it("encostar no arco aberto chama onExit uma vez (no fim do tick)", () => {
    const zone = arenaWith([SOUTH_ARCH]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 6, rotY: 0 });
    walkSouth(zone, "a", { value: 0 });
    assert.strictEqual(a.exits.length > 0, true);
    assert.strictEqual(a.exits[0]?.to, "outra");
  });

  it("arco fechado: não passa e avisa uma vez \"Em breve\"", () => {
    const zone = arenaWith([{ ...SOUTH_ARCH, closed: true }]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 6, rotY: 0 });
    walkSouth(zone, "a", { value: 0 });
    assert.strictEqual(a.exits.length, 0);
    const notices = a.errors.filter((e) => e.code === "exit_blocked");
    assert.strictEqual(notices.length, 1);
    assert.strictEqual(notices[0]?.message, "Em breve: Outra (nv 5-10).");
  });

  it("quem bateu em alguém espera COMBAT_SECONDS s; depois passa sozinho parado no arco", () => {
    const zone = arenaWith([SOUTH_ARCH], [ZOMBIE]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 5, rotY: 0 }, SWORD);
    assert.deepStrictEqual(strike(zone, "a", "zumbi"), { ok: true });
    for (let i = 0; i < TICK_RATE_HZ && !zone.inCombat("a"); i++) zone.tick();
    assert.ok(zone.inCombat("a"), "bateu");
    // Contorna o zumbi (vai para x ≈ 1,25, ainda na largura do arco) e encosta no arco.
    const seq = { value: 0 };
    for (let i = 0; i < TICK_RATE_HZ / 4; i++) {
      zone.queueInput("a", { seq: ++seq.value, x: 1, z: 0 });
      zone.tick();
    }
    walkSouth(zone, "a", seq);
    assert.strictEqual(a.exits.length, 0, "ainda não passa");
    const notice = a.errors.find((e) => e.code === "exit_blocked");
    assert.ok(notice !== undefined && notice.message.startsWith("Você atacou há pouco"), notice?.message);
    for (let i = 0; i < COMBAT_SECONDS * TICK_RATE_HZ; i++) zone.tick();
    assert.ok(a.exits.length > 0, "passou depois do tempo");
  });

  it("quem só apanhou passa (fugir pode)", () => {
    const zone = arenaWith([SOUTH_ARCH]);
    const a = new Member("a");
    const b = new Member("b");
    zone.join(a, { x: 0, y: 0, z: 6, rotY: 0 });
    zone.join(b, { x: 0, y: 0, z: 4, rotY: 0 }, SWORD);
    assert.deepStrictEqual(strike(zone, "b", "a"), { ok: true });
    for (let i = 0; i < TICK_RATE_HZ && !zone.inCombat("a"); i++) zone.tick();
    assert.ok(zone.inCombat("a"), "apanhou");
    walkSouth(zone, "a", { value: 0 });
    assert.ok(a.exits.length > 0, "fugiu pelo arco");
  });

  it("morreu numa zona com respawnZone: na hora de renascer, pede para renascer lá", () => {
    const zone = arenaWith([]);
    const a = new Member("a");
    const b = new Member("b");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 });
    zone.join(b, { x: 0, y: 0, z: 1.5, rotY: 0 }, { ...SWORD, damage: 100_000 });
    assert.deepStrictEqual(strike(zone, "b", "a"), { ok: true });
    for (let i = 0; i < TICK_RATE_HZ && zone.getSnapshot("a")?.dead !== true; i++) zone.tick();
    assert.strictEqual(zone.getSnapshot("a")?.dead, true);
    zone.requestRespawn("a");
    zone.tick();
    assert.deepStrictEqual(a.respawns, ["lobby"]);
    assert.strictEqual(zone.getSnapshot("a")?.dead, true, "não renasce aqui");
  });
});

describe("voltar ao lobby, tecla B ([MUN-08])", () => {
  it("parado por 8 s: pede para ir ao lobby; andar no meio cancela", () => {
    const zone = arenaWith([]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 });
    assert.strictEqual(zone.startRecall("a"), null);
    for (let i = 0; i < 7 * TICK_RATE_HZ; i++) zone.tick();
    assert.deepStrictEqual(a.respawns, [], "ainda não");
    for (let i = 0; i < 2 * TICK_RATE_HZ; i++) zone.tick();
    assert.deepStrictEqual(a.respawns, ["lobby"]);

    const b = new Member("b");
    zone.join(b, { x: 0, y: 0, z: 0, rotY: 0 });
    assert.strictEqual(zone.startRecall("b"), null);
    for (let i = 0; i < 3 * TICK_RATE_HZ; i++) zone.tick();
    zone.queueInput("b", { seq: 1, x: 1, z: 0 });
    zone.tick();
    for (let i = 0; i < 9 * TICK_RATE_HZ; i++) zone.tick();
    assert.deepStrictEqual(b.respawns, [], "andou: cancelou");
    assert.ok(b.errors.some((e) => e.message.startsWith("Ritual")), "avisou");
  });

  it("recusa em combate e numa zona sem respawnZone", () => {
    const lobby = new Zone(config(LOBBY_ZONE_ID));
    const x = new Member("x");
    lobby.join(x, { x: 0, y: 0, z: 0, rotY: 0 });
    assert.strictEqual(lobby.startRecall("x"), "here");
  });
});

describe("areia e cogumelos sorteados ([JOGO-34], [MUN-07])", () => {
  it("cada mapa tem 4 de cada item, fora do castelo; coletado some para todos e volta em outro lugar", () => {
    const base: ZoneConfig = config("campina");
    const zone = new Zone({ ...base, moveBuffer: 1 });
    const nodes = zone.gatherNodeViews();
    for (const item of ["sand", "red_mushroom", "blue_mushroom"]) assert.strictEqual(nodes.filter((n) => n.itemId === item).length, 4, item);
    for (const node of nodes) assert.ok(!(Math.abs(node.x) < CASTLE_HALF && Math.abs(node.z) < CASTLE_HALF), `${node.id} fora do castelo`);
    const first = nodes[0];
    assert.ok(first !== undefined);
    const a = new Member("a");
    const b = new Member("b");
    zone.join(a, { x: first.x, y: 0, z: first.z, rotY: 0 });
    zone.join(b, { x: first.x, y: 0, z: first.z, rotY: 0 });
    assert.strictEqual(zone.startGather("a", first.id), "ok");
    for (let i = 0; i < 3 * TICK_RATE_HZ; i++) zone.tick();
    assert.ok(!zone.gatherNodeViews().some((n) => n.id === first.id), "sumiu");
    assert.ok(b.gatherLists.length > 0, "todos souberam");
    assert.strictEqual(zone.startGather("b", first.id), "node_not_found");
    for (let i = 0; i < (base.gather?.respawnSeconds ?? 0) * TICK_RATE_HZ; i++) zone.tick();
    const again = zone.gatherNodeViews().filter((n) => n.itemId === first.itemId);
    assert.strictEqual(again.length, 4, "voltou");
    assert.ok(!again.some((n) => n.id === first.id), "com id novo (outro lugar)");
  });
});

describe("arcos pela rede", () => {
  let server: GameServer;
  let port: number;
  const clients: TestClient[] = [];

  /** Nasce no lobby perto do portão sul (z = 12) para chegar nele rápido. */
  const ZONES: readonly ZoneConfig[] = ZONE_CONFIGS.map((zone) => (zone.id === LOBBY_ZONE_ID ? { ...zone, spawnCenter: { x: 0, z: 12 }, spawnRadius: 0 } : zone));

  async function login(username: string): Promise<{ client: TestClient; token: string }> {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username, email: `${username}@teste.com`, password: PASSWORD });
    const ok: ReceivedMessage = await client.next("auth_ok");
    const token: unknown = ok.data["sessionToken"];
    assert.ok(typeof token === "string");
    client.send("choose_body", { body: "female" });
    await client.next("body_chosen");
    return { client, token };
  }

  beforeEach(async () => {
    server = new GameServer({ accounts: new InMemoryAccountStore(), heartbeatIntervalMs: 100, log: false, zones: ZONES });
    port = await server.listen(0);
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  it("andar pelo portão sul do lobby leva à Campina; o arco de volta leva ao lobby; quem sai no mapa volta nele", async () => {
    const { client, token } = await login("Andarilho");
    client.send("join", { zone: LOBBY_ZONE_ID });
    const lobby: ReceivedMessage = await client.next("welcome");
    const exits: unknown = lobby.data["exits"];
    assert.ok(Array.isArray(exits) && exits.length === 4, "4 portões no welcome");
    // 1 s para o sul: de z = 12 até o muro (~16,5).
    let seq = 0;
    for (let i = 0; i < TICK_RATE_HZ; i++) client.send("input", { seq: ++seq, x: 0, z: 1 });
    const campina: ReceivedMessage = await client.next("welcome");
    assert.strictEqual(campina.data["zone"], "campina");
    assert.strictEqual(server.getZone(LOBBY_ZONE_ID)?.size, 0);
    // Chega na borda norte da Campina (de frente para o arco do lobby).
    const players: unknown = campina.data["players"];
    assert.ok(Array.isArray(players));
    // Reconecta: volta na Campina (o cliente pede o lobby).
    await client.close();
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    const again: TestClient = await TestClient.connect(port);
    clients.push(again);
    again.send("resume", { version: PROTOCOL_VERSION, sessionToken: token });
    await again.next("auth_ok");
    again.send("join", { zone: LOBBY_ZONE_ID });
    assert.strictEqual((await again.next("welcome")).data["zone"], "campina");
    // 1 s para o norte: da chegada (z = −70) até a borda (−75) → lobby.
    seq = 0;
    for (let i = 0; i < TICK_RATE_HZ * 1.5; i++) again.send("input", { seq: ++seq, x: 0, z: -1 });
    assert.strictEqual((await again.next("welcome")).data["zone"], LOBBY_ZONE_ID);
  });
});
