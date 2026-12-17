import assert from "assert";

import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { BAG_CIRCLE_RADIUS } from "../src/castles/bags.js";
import { CASTLE_FLAG } from "../src/castles/castleLayout.js";
import { GameServer } from "../src/GameServer.js";
import { PROTOCOL_VERSION, ClientMessageType, parseClientMessage } from "../src/net/protocol.js";
import type { GuildRecord } from "../src/social/guilds.js";
import { Zone, type DummyConfig, type ZoneConfig } from "../src/zones/Zone.js";
import { LOBBY_ZONE_ID, ZONE_CONFIGS } from "../src/zones/zones.js";
import { strike, TestClient, type ReceivedMessage } from "./helpers.js";

const PASSWORD = "senha-1234";
const isRecordList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

describe("protocolo 61: mensagens do castelo", () => {
  it("as 5 mensagens do cliente (sem payload) passam pelo parser (versão 61 ou mais: a Horda subiu para 62)", () => {
    assert.ok(PROTOCOL_VERSION >= 61);
    for (const type of [
      ClientMessageType.CastleCapture,
      ClientMessageType.CastleCaptureCancel,
      ClientMessageType.CastleTakeBag,
      ClientMessageType.BagPickup,
      ClientMessageType.BagPickupCancel,
    ]) {
      const parsed = parseClientMessage(JSON.stringify({ type, data: {} }));
      assert.deepStrictEqual(parsed, { type, data: {} }, type);
    }
    assert.strictEqual(parseClientMessage(JSON.stringify({ type: "castle_nope", data: {} })), null);
  });
});

describe("castelo pela rede (dois clientes, guildas diferentes)", () => {
  /** Cavaleiro de 1 de vida colado na bandeira: morre num golpe. */
  const knight: DummyConfig = {
    id: "knight_campina_0",
    name: "Cavaleiro",
    kind: "knight",
    x: 1.2,
    z: 0,
    level: 0,
    maxHp: 1,
    damageMultiplier: 0.0001,
    respawnSeconds: Number.POSITIVE_INFINITY,
    body: "male",
    behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "none", aggroRadius: 1, leashRadius: 5, speed: 3 },
  };

  function zones(): readonly ZoneConfig[] {
    const campina: ZoneConfig | undefined = ZONE_CONFIGS.find((z) => z.id === "campina");
    const lobby: ZoneConfig | undefined = ZONE_CONFIGS.find((z) => z.id === LOBBY_ZONE_ID);
    assert.ok(campina !== undefined && lobby !== undefined);
    return [
      lobby,
      {
        ...campina,
        dummies: [knight],
        camps: [],
        castle: { flag: CASTLE_FLAG, chest: { x: 0, z: -4.5 }, knightIds: [knight.id] },
        spawnCenter: { x: 0.3, z: 0 },
        spawnRadius: 0,
        exits: [],
      },
    ];
  }

  async function connect(port: number, username: string): Promise<{ client: TestClient; playerId: string }> {
    const client: TestClient = await TestClient.connect(port);
    client.send("login", { version: PROTOCOL_VERSION, login: username, password: PASSWORD });
    const ok: ReceivedMessage = await client.next("auth_ok");
    client.send("choose_body", { body: "female" });
    await client.next("body_chosen");
    client.send("join", { zone: "campina" });
    await client.next("welcome");
    const playerId: unknown = ok.data["playerId"];
    assert.ok(typeof playerId === "string");
    return { client, playerId };
  }

  const guild = (id: string, tag: string, leader: string): GuildRecord => ({
    id,
    name: `Guilda ${tag}`,
    tag,
    description: "",
    createdAt: 1,
    members: [{ id: leader, name: leader, role: "leader", joinedAt: 1 }],
    requests: [],
  });

  it("estado ao entrar, recusas com texto, captura por A, tomada por B", async () => {
    const accounts = new InMemoryAccountStore();
    const a = await accounts.register("Alfa", "alfa@teste.com", PASSWORD);
    const b = await accounts.register("Beta", "beta@teste.com", PASSWORD);
    assert.ok(a.ok && b.ok);
    await accounts.saveGuild(guild("g1", "AAA", a.account.playerId));
    await accounts.saveGuild(guild("g2", "BBB", b.account.playerId));
    const server = new GameServer({ accounts, heartbeatIntervalMs: 100, log: false, zones: zones() });
    const port: number = await server.listen(0);
    const clients: TestClient[] = [];
    try {
      // Só o Alfa entra primeiro: dois jogadores no mesmo ponto atrapalham o soco (acerta um alvo só).
      const alfa = await connect(port, "Alfa");
      clients.push(alfa.client);
      const zone: Zone | undefined = server.getZone("campina");
      assert.ok(zone !== undefined);

      // Estado ao entrar: castelo sem dono com o cavaleiro vivo e o círculo de 40 m.
      const first: ReceivedMessage = await alfa.client.next("castle_state");
      assert.strictEqual(first.data["mapId"], "campina");
      assert.strictEqual(first.data["ownerGuildId"], null);
      assert.strictEqual(first.data["knightsAlive"], 1);
      assert.strictEqual(first.data["flagActive"], false);
      const payoutIn: unknown = first.data["nextPayoutIn"];
      assert.ok(typeof payoutIn === "number" && payoutIn > 3 * 3600 - 120 && payoutIn <= 3 * 3600, `relógio de 3 h no castle_state (${String(payoutIn)})`);
      const bags: ReceivedMessage = await alfa.client.next("bag_state");
      assert.strictEqual(bags.data["radius"], BAG_CIRCLE_RADIUS);
      assert.deepStrictEqual(bags.data["carriers"], []);

      // Recusas pelo texto: bandeira ainda não existe; baú sem dono; não há bolsa no chão.
      alfa.client.send("castle_capture", {});
      assert.strictEqual((await alfa.client.next("error")).data["code"], "castle_denied");
      alfa.client.send("castle_take_bag", {});
      assert.strictEqual((await alfa.client.next("error")).data["code"], "castle_denied", "longe do baú");
      alfa.client.send("bag_pickup", {});
      assert.strictEqual((await alfa.client.next("error")).data["code"], "bag_blocked");

      // Alfa mata o cavaleiro: a bandeira aparece; o Beta entra depois e já recebe o estado com a bandeira.
      for (let i = 0; i < 40; i++) {
        strike(zone, alfa.playerId, knight.id);
        zone.tick();
      }
      const flagForAlfa: ReceivedMessage = await alfa.client.nextMatching("castle_state", (m) => m.data["flagActive"] === true);
      assert.strictEqual(flagForAlfa.data["knightsAlive"], 0);
      const beta = await connect(port, "Beta");
      clients.push(beta.client);
      const flag: ReceivedMessage = await beta.client.nextMatching("castle_state", (m) => m.data["flagActive"] === true);
      assert.strictEqual(flag.data["knightsAlive"], 0);

      // Alfa captura: a barra de 30 s chega para ele (e só para ele).
      alfa.client.send("castle_capture", {});
      const mine: ReceivedMessage = await alfa.client.nextMatching("castle_state", (m) => typeof m.data["captureEndsIn"] === "number");
      assert.ok((mine.data["captureEndsIn"] as number) > 25);
      const theirs: ReceivedMessage = await beta.client.nextMatching("castle_state", (m) => isRecordList(m.data["capturers"]) && m.data["capturers"].length === 1);
      assert.strictEqual(theirs.data["captureEndsIn"], null, "Beta não vê a barra do Alfa");
      for (let i = 0; i < 31 * 30; i++) zone.tick();
      const owned: ReceivedMessage = await beta.client.nextMatching("castle_state", (m) => m.data["ownerGuildId"] === "g1");
      assert.strictEqual(owned.data["ownerTag"], "AAA");
      assert.strictEqual(owned.data["ownerName"], "Guilda AAA");
      assert.strictEqual(owned.data["knightsAlive"], 1, "cavaleiros renasceram na captura");
      assert.strictEqual(server.castleRecord("campina")?.ownerGuildId, "g1");

      // Alfa (dona) sai de perto (para o soco do Beta não pegar nele); clicar na bandeira não faz nada; Beta mata o cavaleiro e toma o castelo.
      for (let i = 1; i <= 30; i++) {
        zone.queueInput(alfa.playerId, { seq: 1000 + i, x: -1, z: 0 });
        zone.tick();
      }
      for (let i = 0; i < 40; i++) {
        strike(zone, beta.playerId, knight.id);
        zone.tick();
      }
      // Aviso de ataque: o Beta (de fora) bateu nos cavaleiros do castelo do Alfa; a frase traz o nome do mapa.
      const alert: ReceivedMessage = await alfa.client.nextMatching("bag_notice", (m) => m.data["kind"] === "attacked");
      assert.strictEqual(alert.data["key"], "srv.castle.under_attack");
      assert.deepStrictEqual(alert.data["params"], { map: "campina" });
      assert.strictEqual(alert.data["message"], "Estão atacando o castelo de Campina dos Novatos!");
      alfa.client.send("castle_capture", {});
      assert.strictEqual((await alfa.client.next("error")).data["code"], "castle_denied");
      beta.client.send("castle_capture", {});
      await beta.client.nextMatching("castle_state", (m) => typeof m.data["captureEndsIn"] === "number");
      for (let i = 0; i < 31 * 30; i++) zone.tick();
      const taken: ReceivedMessage = await alfa.client.nextMatching("castle_state", (m) => m.data["ownerGuildId"] === "g2");
      assert.strictEqual(taken.data["ownerTag"], "BBB");
      assert.strictEqual(server.castleRecord("campina")?.ownerGuildId, "g2");
    } finally {
      for (const c of clients) c.socket.terminate();
      await server.close();
    }
  });
});
