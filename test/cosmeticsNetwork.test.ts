import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { fullKitInventory } from "../src/items/inventory.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { EMPTY_PREMIUM } from "../src/premium/premium.js";
import { TestClient, type ReceivedMessage, ZONES_WITH_FAKES } from "./helpers.js";

/** Cosméticos pela rede ([JOGO-37]): Guarda-roupa, visual que todos veem, posse nunca vai para os outros. */

const PASSWORD = "senha-forte-123";
const ZONE = "lobby";

/** Eventos `look` de [playerId] dentro de um snapshot. */
function lookEvents(message: ReceivedMessage, playerId: string): Record<string, unknown>[] {
  const events: unknown = message.data["events"];
  if (!Array.isArray(events)) return [];
  return events.filter(
    (e: unknown): e is Record<string, unknown> => typeof e === "object" && e !== null && Reflect.get(e, "type") === "look" && Reflect.get(e, "id") === playerId,
  );
}

describe("cosméticos pela rede (wardrobe_set, look)", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  beforeEach(async () => {
    store = new InMemoryAccountStore(fullKitInventory);
    server = new GameServer({ accounts: store, heartbeatIntervalMs: 100, log: false, zones: ZONES_WITH_FAKES });
    port = await server.listen(0);
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  async function connect(): Promise<TestClient> {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    return client;
  }

  /** Cadastra com o corpo escolhido; devolve cliente e playerId. */
  async function registered(username: string): Promise<{ client: TestClient; id: string }> {
    const client: TestClient = await connect();
    client.send("register", { version: PROTOCOL_VERSION, username, email: `${username}@teste.com`, password: PASSWORD });
    const id: unknown = (await client.next("auth_ok")).data["playerId"];
    assert.ok(typeof id === "string");
    client.send("choose_body", { body: "male" });
    await client.next("body_chosen");
    return { client, id };
  }

  /** Entra de novo na conta (o `premium` gravado no store vale no login) e vai para a zona. */
  async function relogin(username: string): Promise<TestClient> {
    const client: TestClient = await connect();
    client.send("login", { version: PROTOCOL_VERSION, login: username, password: PASSWORD });
    await client.next("auth_ok");
    client.send("join", { zone: ZONE });
    await client.next("welcome");
    return client;
  }

  /** Veste os itens [itemIds] (da mochila) um por vez. */
  async function wear(client: TestClient, itemIds: readonly string[]): Promise<void> {
    for (const itemId of itemIds) {
      const inventory: ReceivedMessage = await client.nextMatching("inventory", (m) => {
        const bag: unknown = m.data["bag"];
        return Array.isArray(bag) && bag.some((item: unknown) => Reflect.get(item ?? {}, "itemId") === itemId);
      });
      const bag: unknown = inventory.data["bag"];
      assert.ok(Array.isArray(bag));
      const stack: unknown = bag.find((item: unknown) => Reflect.get(item ?? {}, "itemId") === itemId);
      client.send("equip", { uid: Reflect.get(stack ?? {}, "uid") });
    }
  }

  /** A com a skin do Cavaleiro e a aura (gravadas no store), B olhando, os dois no lobby. */
  async function scene(): Promise<{ a: TestClient; aId: string; b: TestClient }> {
    const first = await registered("Vaidoso");
    await store.savePremium(first.id, { ...EMPTY_PREMIUM, cosmetics: ["skin_set_knight", "aura_arcane"] });
    first.client.socket.terminate();
    const a: TestClient = await relogin("Vaidoso");
    const second = await registered("Olheiro");
    second.client.send("join", { zone: ZONE });
    await second.client.next("welcome");
    return { a, aId: first.id, b: second.client };
  }

  it("skin do conjunto: todos veem com cabeça+peito+pés do Cavaleiro; tirando o elmo, volta ao normal", async () => {
    const { a, aId, b } = await scene();
    await wear(a, ["knight_helm", "knight_plate", "knight_greaves"]);
    a.send("wardrobe_set", { kind: "set", set: "Cavaleiro", cosmeticId: "skin_set_knight" });
    const premium: ReceivedMessage = await a.nextMatching("premium", (m) => Reflect.get(Reflect.get(m.data["wardrobe"] ?? {}, "sets") ?? {}, "Cavaleiro") === "skin_set_knight");
    assert.deepStrictEqual(premium.data["cosmetics"], ["skin_set_knight", "aura_arcane"], "o dono vê o que possui");
    const withSkin: ReceivedMessage = await b.nextMatching("snapshot", (m) => lookEvents(m, aId).some((e) => Reflect.get(e["cosmetics"] ?? {}, "set") === "skin_set_knight"), 3000);
    for (const event of lookEvents(withSkin, aId)) {
      assert.ok(!("wardrobe" in event), "o Guarda-roupa não vai para os outros");
      assert.ok(Object.keys(event["cosmetics"] ?? {}).every((key) => ["set", "weapon", "aura", "trail"].includes(key)), "só o visual efetivo");
    }
    a.send("unequip", { slot: "head" });
    await b.nextMatching("snapshot", (m) => lookEvents(m, aId).some((e) => e["cosmetics"] === undefined || Reflect.get(e["cosmetics"] ?? {}, "set") === undefined), 3000);
  });

  it("aura aparece no player_joined de quem entra depois, sem a lista do que possui", async () => {
    const { a, aId } = await scene();
    a.send("wardrobe_set", { kind: "aura", set: null, cosmeticId: "aura_arcane" });
    await a.nextMatching("premium", (m) => Reflect.get(m.data["wardrobe"] ?? {}, "aura") === "aura_arcane");
    const late = await registered("Atrasado");
    late.client.send("join", { zone: ZONE });
    const welcome: ReceivedMessage = await late.client.next("welcome");
    const players: unknown = welcome.data["players"];
    assert.ok(Array.isArray(players));
    const info: unknown = players.find((p: unknown) => Reflect.get(p ?? {}, "id") === aId);
    assert.deepStrictEqual(Reflect.get(info ?? {}, "cosmetics"), { aura: "aura_arcane" });
    assert.strictEqual(JSON.stringify(info).includes("skin_set_knight"), false, "a skin que ele possui (mas não usa) não vaza");
  });

  it("recusa cosmético que não possui e do conjunto errado", async () => {
    const { a } = await scene();
    a.send("wardrobe_set", { kind: "trail", set: null, cosmeticId: "trail_stardust" });
    assert.strictEqual((await a.next("error")).data["code"], "cosmetic_not_owned");
    a.send("wardrobe_set", { kind: "set", set: "Mago", cosmeticId: "skin_set_knight" });
    assert.strictEqual((await a.next("error")).data["code"], "cosmetic_wrong_set");
  });
});
