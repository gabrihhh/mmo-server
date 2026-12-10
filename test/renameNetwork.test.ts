import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { EMPTY_PREMIUM } from "../src/premium/premium.js";
import type { ZoneConfig } from "../src/zones/Zone.js";
import { TestClient, type ReceivedMessage, ZONES_WITH_FAKES } from "./helpers.js";

/** Trocar o nome pela rede ([JOGO-38]): resultado, zona, login novo, espera, bloqueios, tickets da equipe. */

const PASSWORD = "senha-forte-123";
const ZONE = "lobby";
/** Os fakes encostados no spawn (para o pedido de troca alcançar, [SOC-05]). */
const ZONES: readonly ZoneConfig[] = ZONES_WITH_FAKES.map((zone) => ({
  ...zone,
  fakePlayers: (zone.fakePlayers ?? []).map((fake) => ({ ...fake, x: 1, z: 0 })),
}));

describe("trocar o nome pela rede (premium_rename)", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  beforeEach(async () => {
    store = new InMemoryAccountStore();
    server = new GameServer({ accounts: store, heartbeatIntervalMs: 100, log: false, zones: ZONES });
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

  /** Cadastra, escolhe o corpo, ganha [diamonds] (gravados no store), entra de novo e vai para a zona. */
  async function ready(username: string, diamonds: number): Promise<{ client: TestClient; id: string; token: string }> {
    const first: TestClient = await connect();
    first.send("register", { version: PROTOCOL_VERSION, username, email: `${username}@teste.com`, password: PASSWORD });
    const id: unknown = (await first.next("auth_ok")).data["playerId"];
    assert.ok(typeof id === "string");
    first.send("choose_body", { body: "male" });
    await first.next("body_chosen");
    await store.savePremium(id, { ...EMPTY_PREMIUM, diamonds });
    first.socket.terminate();
    const client: TestClient = await connect();
    client.send("login", { version: PROTOCOL_VERSION, login: username, password: PASSWORD });
    const token: unknown = (await client.next("auth_ok")).data["sessionToken"];
    assert.ok(typeof token === "string");
    client.send("join", { zone: ZONE });
    await client.next("welcome");
    return { client, id, token };
  }

  /** Preço da troca de nome agora (com desconto da Vitrine, se houver). */
  async function renamePrice(client: TestClient): Promise<number> {
    client.send("premium_open", {});
    const premium: ReceivedMessage = await client.next("premium");
    const price: unknown = Reflect.get(premium.data["rename"] ?? {}, "price");
    assert.ok(typeof price === "number");
    return price;
  }

  it("troca: resultado, o outro jogador vê o boneco com o nome novo e ele continua no grupo", async () => {
    const a = await ready("Antigo", 1000);
    const b = await ready("Vizinho", 0);
    a.client.send("group_invite", { playerId: b.id });
    await b.client.next("group_invited");
    b.client.send("group_answer", { fromId: a.id, accept: true });
    await a.client.nextMatching("group", (m) => m.data["group"] !== null);
    const price: number = await renamePrice(a.client);
    a.client.send("premium_rename", { username: "Novo_Nome", expectedPrice: price });
    const result: ReceivedMessage = await a.client.next("premium_result");
    assert.deepStrictEqual(result.data, { kind: "rename", id: "rename", name: "Novo_Nome", diamonds: price });
    assert.strictEqual((await a.client.next("rename_result")).data["username"], "Novo_Nome");
    const after: ReceivedMessage = await a.client.nextMatching("premium", (m) => m.data["diamonds"] === 1000 - price);
    assert.ok(Number(Reflect.get(after.data["rename"] ?? {}, "availableIn")) > 29 * 24 * 3600, "espera de 30 dias");
    const reserved: unknown = Reflect.get(after.data["rename"] ?? {}, "reserved");
    assert.ok(Array.isArray(reserved) && Reflect.get(reserved[0] ?? {}, "username") === "Antigo", "o antigo fica reservado para ele");
    await b.client.nextMatching("player_left", (m) => m.data["id"] === a.id);
    const joined: ReceivedMessage = await b.client.nextMatching("player_joined", (m) => Reflect.get(m.data["player"] ?? {}, "id") === a.id);
    assert.strictEqual(Reflect.get(joined.data["player"] ?? {}, "name"), "Novo_Nome");
    a.client.send("group_leave", {});
    const left: ReceivedMessage = await b.client.nextMatching("group_notice", (m) => m.data["code"] === "left" || m.data["code"] === "disbanded");
    assert.ok(left.data["code"] === "disbanded" || left.data["name"] === "Novo_Nome", "ainda estavam no mesmo grupo");
  });

  it("login com o nome novo funciona e com o antigo não; o token continua valendo", async () => {
    const a = await ready("Velho", 1000);
    a.client.send("premium_rename", { username: "Jovem", expectedPrice: await renamePrice(a.client) });
    await a.client.next("rename_result");
    const byNew: TestClient = await connect();
    byNew.send("login", { version: PROTOCOL_VERSION, login: "jovem", password: PASSWORD });
    assert.strictEqual((await byNew.next("auth_ok")).data["username"], "Jovem");
    const byOld: TestClient = await connect();
    byOld.send("login", { version: PROTOCOL_VERSION, login: "Velho", password: PASSWORD });
    assert.strictEqual((await byOld.next("error")).data["code"], "invalid_credentials");
    const byToken: TestClient = await connect();
    byToken.send("resume", { version: PROTOCOL_VERSION, sessionToken: a.token });
    assert.strictEqual((await byToken.next("auth_ok")).data["username"], "Jovem");
  });

  it("segunda troca na espera, nome em uso, proibido e em troca com jogador: recusa sem cobrar", async () => {
    const a = await ready("Trocador", 2000);
    await ready("Ocupado", 0);
    const price: number = await renamePrice(a.client);
    a.client.send("premium_rename", { username: "ocupado", expectedPrice: price });
    assert.strictEqual((await a.client.next("error")).data["code"], "username_taken");
    a.client.send("premium_rename", { username: "Moderador1", expectedPrice: price });
    assert.strictEqual((await a.client.next("error")).data["code"], "username_forbidden");
    a.client.send("trade_request", { playerId: "fake_accept" });
    await a.client.next("trade_state");
    a.client.send("premium_rename", { username: "Livre", expectedPrice: price });
    assert.strictEqual((await a.client.next("error")).data["code"], "rename_blocked");
    a.client.send("trade_cancel", {});
    a.client.send("premium_rename", { username: "Livre", expectedPrice: price });
    await a.client.next("rename_result");
    a.client.send("premium_rename", { username: "Outra_Vez", expectedPrice: price });
    const cooldown: ReceivedMessage = await a.client.next("error");
    assert.strictEqual(cooldown.data["code"], "rename_cooldown");
    assert.match(String(cooldown.data["message"]), /\d{2}\/\d{2}\/\d{4}/, "diz a data em que poderá trocar");
    a.client.send("premium_open", {});
    const all: ReceivedMessage[] = [];
    for (;;) {
      const premium: ReceivedMessage = await a.client.next("premium");
      all.push(premium);
      if (premium.data["diamonds"] !== 2000) break;
    }
    assert.strictEqual(all.at(-1)?.data["diamonds"], 2000 - price, "só a troca aceita foi cobrada");
  });

  it("ticket da equipe mostra os nomes anteriores de quem abriu", async () => {
    const a = await ready("Reclamao", 1000);
    a.client.send("ticket_create", { kind: "bug", title: "Bug", text: "Algo quebrou.", device: "" });
    await a.client.next("ticket_list");
    a.client.send("premium_rename", { username: "Calmo", expectedPrice: await renamePrice(a.client) });
    await a.client.next("rename_result");
    const staff = await ready("Equipe", 0);
    store.setModerator(staff.id, true);
    staff.client.socket.terminate();
    const again: TestClient = await connect();
    again.send("login", { version: PROTOCOL_VERSION, login: "Equipe", password: PASSWORD });
    await again.next("auth_ok");
    again.send("ticket_staff_list", {});
    const list: unknown = (await again.next("ticket_staff_list")).data["tickets"];
    assert.ok(Array.isArray(list) && list.length === 1);
    assert.strictEqual(Reflect.get(list[0] ?? {}, "playerName"), "Calmo", "o ticket mostra o nome atual");
    assert.deepStrictEqual(Reflect.get(list[0] ?? {}, "previousNames"), ["Reclamao"]);
  });
});
