import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore, type Account } from "../src/accounts/AccountStore.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { GRANTS } from "../src/items/catalog.js";
import type { ItemStack } from "../src/items/inventory.js";
import type { ZoneConfig } from "../src/zones/Zone.js";
import { TestClient, sleep, type ReceivedMessage, ZONES_WITH_FAKES } from "./helpers.js";

/** Alquimia pela rede ([JOGO-34]): craft na estação certa, longe recusa, cartas de poção e beber. */

const PASSWORD = "senha-forte-123";

/** Lobby de teste com a Bancada colada no nascimento e o Ferreiro longe (Fornalha fora de alcance). */
const ZONES: readonly ZoneConfig[] = ZONES_WITH_FAKES.map((zone) => ({
  ...zone,
  spawnRadius: 0,
  spawnCenter: { x: 0, z: 0 },
  dummies: zone.dummies.map((dummy) =>
    dummy.id === "alchemy" ? { ...dummy, x: 1, z: 0 } : dummy.id === "blacksmith" ? { ...dummy, x: 15, z: 15 } : dummy,
  ),
}));

describe("alquimia pela rede (craft, consumable_*)", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  /** Cadastra com [bag] na mochila e entra no lobby. */
  async function ready(username: string, bag: ItemStack[]): Promise<{ client: TestClient; token: string }> {
    const first: TestClient = await TestClient.connect(port);
    clients.push(first);
    first.send("register", { version: PROTOCOL_VERSION, username, email: `${username}@teste.com`, password: PASSWORD });
    const ok: ReceivedMessage = await first.next("auth_ok");
    const { playerId, sessionToken } = ok.data;
    assert.ok(typeof playerId === "string" && typeof sessionToken === "string");
    first.send("choose_body", { body: "male" });
    await first.next("body_chosen");
    await first.close();
    await store.saveInventory(playerId, { equipped: { hand: null, head: null, chest: null, feet: null }, bag, grants: Object.keys(GRANTS) });
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("resume", { version: PROTOCOL_VERSION, sessionToken });
    await client.next("auth_ok");
    client.send("join", { zone: "lobby" });
    const welcome: ReceivedMessage = await client.next("welcome");
    assert.ok(Array.isArray(welcome.data["recipes"]) && welcome.data["recipes"].length === 3, "receitas no welcome");
    return { client, token: sessionToken };
  }

  async function saved(token: string): Promise<Account> {
    const account: Account | null = await store.resume(token);
    assert.ok(account !== null);
    return account;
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

  it("Bancada faz poção perto; Fornalha (Ferreiro longe) recusa; faltar material recusa", async () => {
    const { client, token } = await ready("Alquimista", [
      { uid: "g", itemId: "glass", count: 3 },
      { uid: "r", itemId: "red_mushroom", count: 2 },
      { uid: "s", itemId: "sand", count: 4 },
    ]);
    client.send("craft", { recipe: "health_potion", times: 2 });
    const result: ReceivedMessage = await client.next("craft_result");
    assert.deepStrictEqual(result.data, { recipe: "health_potion", itemId: "health_potion", itemName: "Poção de vida", made: 2 });
    client.send("craft", { recipe: "health_potion", times: 1 });
    assert.strictEqual((await client.next("error")).data["code"], "not_enough_materials");
    client.send("craft", { recipe: "glass", times: 1 });
    assert.strictEqual((await client.next("error")).data["code"], "too_far");
    await sleep(80);
    const bag = (await saved(token)).inventory.bag;
    assert.deepStrictEqual(bag.map((s) => [s.itemId, s.count]), [["glass", 1], ["sand", 4], ["health_potion", 2]]);
  });

  it("carta de poção: equipa, vida cheia não gasta (already_full), carta mostra a quantidade", async () => {
    const { client, token } = await ready("Bebedor", [{ uid: "p", itemId: "health_potion", count: 2 }]);
    client.send("consumable_set", { card: 0, itemId: "health_potion" });
    const inventory: ReceivedMessage = await client.nextMatching("inventory", (m) => Array.isArray(m.data["consumables"]) && m.data["consumables"][0] !== null);
    assert.deepStrictEqual((inventory.data["consumables"] as unknown[])[0], { itemId: "health_potion", name: "Poção de vida", count: 2 });
    client.send("consumable_use", { card: 0 });
    assert.strictEqual((await client.next("error")).data["code"], "already_full");
    client.send("consumable_use", { card: 1 });
    assert.strictEqual((await client.next("error")).data["code"], "item_not_found");
    await sleep(80);
    assert.deepStrictEqual((await saved(token)).inventory.consumables, ["health_potion", null]);
  });
});
