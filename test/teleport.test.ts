import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { Zone, type ZoneConfig, type ZoneMember } from "../src/zones/Zone.js";
import { LOBBY_WALL_RADIUS, LOBBY_ZONE_ID, MAP_0_40_ZONE_ID, ZONE_CONFIGS } from "../src/zones/zones.js";
import { TestClient, type ReceivedMessage } from "./helpers.js";

/** Lobby, mapa 0-40 e o portal entre eles ([MUN-06]). */

const PASSWORD = "senha-forte-123";

const member = (id: string): ZoneMember => ({ id, name: id, send: (): void => {} });

function config(id: string): ZoneConfig {
  const found: ZoneConfig | undefined = ZONE_CONFIGS.find((zone) => zone.id === id);
  assert.ok(found !== undefined, `zona ${id}`);
  return found;
}

describe("lobby e mapa 0-40 (zonas)", () => {
  it("lobby: sem PvP, muro redondo, portal + Mercador/Armazém/Ferreiro; destino Mapa 0-40", () => {
    const lobby: ZoneConfig = config(LOBBY_ZONE_ID);
    assert.strictEqual(lobby.pvp, false);
    assert.strictEqual(lobby.wallRadius, LOBBY_WALL_RADIUS);
    const services: string[] = lobby.dummies.map((d) => d.behavior?.kind ?? "").filter((k) => ["portal", "market", "storage", "blacksmith"].includes(k));
    assert.deepStrictEqual(services.sort(), ["blacksmith", "market", "portal", "storage"]);
    assert.deepStrictEqual(lobby.teleports?.map((t) => [t.zone, t.minLevel, t.maxLevel]), [[MAP_0_40_ZONE_ID, 0, 40]]);
    for (const npc of lobby.dummies) assert.ok(Math.hypot(npc.x, npc.z) <= LOBBY_WALL_RADIUS, `${npc.id} dentro do muro`);
  });

  it("mapa 0-40: PvP com praça segura, sem NPCs de serviço além do portal; destino Lobby", () => {
    const map: ZoneConfig = config(MAP_0_40_ZONE_ID);
    assert.strictEqual(map.pvp, true);
    assert.ok((map.safeZoneHalf ?? 0) > 0);
    const kinds: string[] = map.dummies.map((d) => d.behavior?.kind ?? "dummy");
    assert.deepStrictEqual(kinds.filter((k) => k !== "zombie"), ["portal"], "só zumbis e o portal");
    assert.deepStrictEqual(map.teleports?.map((t) => t.zone), [LOBBY_ZONE_ID]);
  });

  it("muro redondo prende quem anda para fora; nasce no círculo de spawnCenter", () => {
    const zone = new Zone({ id: "z", halfSize: 20, wallRadius: 5, maxPlayers: 4, spawnRadius: 1, spawnCenter: { x: 0, z: 3 }, pvp: false, dummies: [], moveBuffer: 1 });
    assert.strictEqual(zone.simParams.wallRadius, 5);
    zone.join(member("n"));
    const spawn = zone.getSnapshot("n");
    assert.ok(spawn !== undefined && Math.hypot(spawn.x, spawn.z - 3) <= 1.001, "nasce perto do centro do spawn");
    zone.join(member("a"), { x: 4.5, y: 0, z: 0, rotY: 0 });
    for (let seq = 1; seq <= 2 * TICK_RATE_HZ; seq++) {
      zone.queueInput("a", { seq, x: 1, z: 0 });
      zone.tick();
    }
    const after = zone.getSnapshot("a");
    assert.ok(after !== undefined && Math.hypot(after.x, after.z) <= 5.001, `parou no muro (${after?.x})`);
    assert.ok(after !== undefined && after.x > 4.9, "andou até o muro");
  });

  it("perto do portal = nearPortal; longe ou sem portal = não", () => {
    const zone = new Zone({ ...config(LOBBY_ZONE_ID), spawnRadius: 0 });
    zone.join(member("perto"), { x: 0, y: 0, z: 3, rotY: 0 });
    zone.join(member("longe"), { x: 0, y: 0, z: 10, rotY: 0 });
    assert.strictEqual(zone.nearPortal("perto"), true);
    assert.strictEqual(zone.nearPortal("longe"), false);
  });
});

describe("portal pela rede (teleport)", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  /** Zonas do jogo, nascendo a 2 m do portal (o lobby nasce na estrela, a 6,8 m) para dar para usar o portal. */
  const ZONES: readonly ZoneConfig[] = ZONE_CONFIGS.map((zone) => ({ ...zone, spawnCenter: { x: 0, z: 2 }, spawnRadius: 0 }));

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
    store = new InMemoryAccountStore();
    server = new GameServer({ accounts: store, heartbeatIntervalMs: 100, log: false, zones: ZONES });
    port = await server.listen(0);
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  it("welcome do lobby traz os destinos e o muro; o portal leva ao mapa e volta", async () => {
    const { client } = await login("Viajante");
    client.send("join", { zone: LOBBY_ZONE_ID });
    const lobby: ReceivedMessage = await client.next("welcome");
    assert.strictEqual(lobby.data["zone"], LOBBY_ZONE_ID);
    assert.strictEqual(lobby.data["pvp"], false);
    assert.deepStrictEqual(lobby.data["teleports"], [{ zone: MAP_0_40_ZONE_ID, name: "Mapa 0-40", minLevel: 0, maxLevel: 40 }]);
    const sim: unknown = lobby.data["sim"];
    assert.ok(typeof sim === "object" && sim !== null && "wallRadius" in sim && sim.wallRadius === LOBBY_WALL_RADIUS);
    client.send("teleport", { zone: MAP_0_40_ZONE_ID });
    const map: ReceivedMessage = await client.next("welcome");
    assert.strictEqual(map.data["zone"], MAP_0_40_ZONE_ID);
    assert.deepStrictEqual(map.data["teleports"], [{ zone: LOBBY_ZONE_ID, name: "Lobby" }]);
    assert.strictEqual(server.getZone(LOBBY_ZONE_ID)?.size, 0);
    assert.strictEqual(server.getZone(MAP_0_40_ZONE_ID)?.size, 1);
    client.send("teleport", { zone: LOBBY_ZONE_ID });
    assert.strictEqual((await client.next("welcome")).data["zone"], LOBBY_ZONE_ID);
  });

  it("destino que não é do portal ou desconhecido → teleport_denied; longe do portal → teleport_denied", async () => {
    const { client } = await login("Teimoso");
    client.send("join", { zone: LOBBY_ZONE_ID });
    await client.next("welcome");
    client.send("teleport", { zone: LOBBY_ZONE_ID });
    assert.strictEqual((await client.next("error")).data["code"], "teleport_denied", "já está no lobby");
    client.send("teleport", { zone: "nao_existe" });
    assert.strictEqual((await client.next("error")).data["code"], "teleport_denied");
    // Anda para longe do portal (2 m → mais de 4,4 m) e tenta.
    for (let seq = 1; seq <= TICK_RATE_HZ; seq++) client.send("input", { seq, x: 0, z: 1 });
    // 1 s a 5 m/s: z de 2 para ~7 m.
    await client.nextMatching("snapshot", (m) => m.data["ack"] === TICK_RATE_HZ);
    client.send("teleport", { zone: MAP_0_40_ZONE_ID });
    const error: ReceivedMessage = await client.next("error");
    assert.strictEqual(error.data["code"], "teleport_denied");
    assert.strictEqual(error.data["message"], "Chegue perto do portal.");
  });

  it("quem saiu do jogo no mapa volta para o mapa ao entrar (o cliente pede o lobby)", async () => {
    const { client, token } = await login("Volta");
    client.send("join", { zone: LOBBY_ZONE_ID });
    await client.next("welcome");
    client.send("teleport", { zone: MAP_0_40_ZONE_ID });
    await client.next("welcome");
    await client.close();
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    const again: TestClient = await TestClient.connect(port);
    clients.push(again);
    again.send("resume", { version: PROTOCOL_VERSION, sessionToken: token });
    await again.next("auth_ok");
    again.send("join", { zone: LOBBY_ZONE_ID });
    assert.strictEqual((await again.next("welcome")).data["zone"], MAP_0_40_ZONE_ID);
  });
});
