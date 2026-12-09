import assert from "assert";

import type { DummyConfig } from "../src/zones/Zone.js";
import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { TestClient, type ReceivedMessage } from "./helpers.js";

/** Zumbi de 1 de vida que não bate: um soco mata e abre o baú do acampamento. */
const ZOMBIE: DummyConfig = {
  id: "zumbi",
  name: "Zumbi",
  x: 0,
  z: -1,
  level: 3,
  maxHp: 1,
  respawnSeconds: 60,
  damageMultiplier: 0,
  body: "zombie",
  behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 0, leashRadius: 40, speed: 0 },
};

describe("baú: Pegar tudo (chest_take_all, [JOGO-19])", () => {
  let server: GameServer;
  let port: number;
  const clients: TestClient[] = [];

  beforeEach(async () => {
    server = new GameServer({
      accounts: new InMemoryAccountStore(),
      heartbeatIntervalMs: 100,
      log: false,
      zones: [{ id: "camp", halfSize: 50, maxPlayers: 4, spawnRadius: 0, pvp: false, dummies: [ZOMBIE], camps: [{ id: "c1", x: 0, z: -1, monsterIds: ["zumbi"] }] }],
    });
    port = await server.listen(0);
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  it("pega moedas e todos os itens numa mensagem: baú vazio e itens na mochila", async () => {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username: "Saqueador", email: "saque@teste.com", password: "senha-forte-123" });
    await client.next("auth_ok");
    client.send("choose_body", { body: "female" });
    await client.next("body_chosen");
    client.send("join", { zone: "camp" });
    await client.next("welcome");
    client.send("cast", { abilityId: "punch", targetId: null, x: 0, z: -1, seq: null });
    await client.nextMatching("snapshot", (m: ReceivedMessage) => {
      const events: unknown = m.data["events"];
      return Array.isArray(events) && events.some((e: unknown) => typeof e === "object" && e !== null && "type" in e && e.type === "chest" && "open" in e && e.open === true);
    });
    // Espera o "Em combate" acabar? Não precisa: o único inimigo morreu, então o combate já acabou.
    client.send("chest_open", { chestId: "c1" });
    const opened: ReceivedMessage = await client.next("chest_loot");
    const before: unknown = opened.data["entries"];
    assert.ok(Array.isArray(before) && before.length >= 2, "itens + moedas");
    const items: number = before.filter((e: unknown) => typeof e === "object" && e !== null && "item" in e && e.item !== null && e.item !== undefined).length;
    client.send("chest_take_all", { chestId: "c1" });
    assert.ok(items > 0);
    // O inventário de antes (da entrada) pode estar na fila: espera o que chega com os itens do baú.
    await client.nextMatching("inventory", (m: ReceivedMessage) => {
      const bag: unknown = m.data["bag"];
      return Array.isArray(bag) && bag.length >= items;
    });
    const after: ReceivedMessage = await client.next("chest_loot");
    assert.deepStrictEqual(after.data["entries"], [], "baú vazio");
  });

  it("baú que não existe → chest_not_found", async () => {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username: "Curioso", email: "curioso@teste.com", password: "senha-forte-123" });
    await client.next("auth_ok");
    client.send("choose_body", { body: "male" });
    await client.next("body_chosen");
    client.send("join", { zone: "camp" });
    await client.next("welcome");
    client.send("chest_take_all", { chestId: "nao_existe" });
    assert.strictEqual((await client.next("error")).data["code"], "chest_not_found");
  });
});
