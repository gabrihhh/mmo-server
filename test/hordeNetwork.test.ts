import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore, type Account } from "../src/accounts/AccountStore.js";
import { hordeReward } from "../src/horde/rewards.js";
import { bagCapacityOf } from "../src/items/inventory.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import type { ZoneConfig } from "../src/zones/Zone.js";
import { LOBBY_ZONE_ID } from "../src/zones/zones.js";
import { TestClient, sleep, type ReceivedMessage } from "./helpers.js";

/** Horda pela rede (plan-6): fila, aceite, arena, votação, prêmio, Sacola de horda, bloqueios e ranking. */

const PASSWORD = "senha-forte-123";

/** Lobby mínimo: todo mundo nasce nele (a fila só se entra lá). */
const LOBBY: ZoneConfig = { id: LOBBY_ZONE_ID, halfSize: 50, maxPlayers: 20, spawnRadius: 3, pvp: false, dummies: [] };

interface Player {
  readonly client: TestClient;
  readonly token: string;
  readonly id: string;
  readonly name: string;
}

describe("Horda pela rede (horde_*)", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  /** Sobe o servidor com tempos curtos; `monsters` = monstros por horda (0 = a horda se limpa sozinha), `voteEvery` = votação. */
  async function boot(monsters: number, voteEvery: number): Promise<void> {
    store = new InMemoryAccountStore();
    server = new GameServer({
      accounts: store,
      heartbeatIntervalMs: 1000,
      log: false,
      zones: [LOBBY],
      horde: { acceptWindowMs: 2000, loadingSeconds: 5, countdownStartSeconds: 0.3, countdownNextSeconds: 0.3, voteSeconds: 3, random: () => 0.5, monstersPerWave: monsters, voteEvery },
    });
    port = await server.listen(0);
  }

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  /** Cadastra, escolhe o corpo e entra no lobby. */
  async function enter(username: string): Promise<Player> {
    const first: TestClient = await TestClient.connect(port);
    clients.push(first);
    first.send("register", { version: PROTOCOL_VERSION, username, email: `${username}@teste.com`, password: PASSWORD });
    const ok: ReceivedMessage = await first.next("auth_ok");
    const token: unknown = ok.data["sessionToken"];
    const id: unknown = ok.data["playerId"];
    assert.ok(typeof token === "string" && typeof id === "string");
    first.send("choose_body", { body: "male" });
    await first.next("body_chosen");
    await first.close();
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("resume", { version: PROTOCOL_VERSION, sessionToken: token });
    await client.next("auth_ok");
    client.send("join", { zone: LOBBY_ZONE_ID });
    const welcome: ReceivedMessage = await client.next("welcome");
    assert.strictEqual(welcome.data["kind"], undefined, "lobby é zona comum");
    return { client, token, id, name: username };
  }

  async function saved(player: Player): Promise<Account> {
    const account: Account | null = await store.resume(player.token);
    assert.ok(account !== null);
    return account;
  }

  /** Todos entram na fila pelo líder, aceitam e chegam na arena da Horda (o líder puxa). */
  async function startMatch(players: readonly Player[]): Promise<void> {
    const [leader] = players;
    assert.ok(leader !== undefined);
    leader.client.send("horde_queue", {});
    assert.strictEqual((await leader.client.next("horde_info")).data["queued"], true);
    for (const player of players) assert.strictEqual((await player.client.next("horde_found")).data["total"], players.length);
    for (const player of players) player.client.send("horde_accept", {});
    for (const player of players) {
      const welcome: ReceivedMessage = await player.client.nextMatching("welcome", (m) => m.data["kind"] === "horde", 3000);
      assert.deepStrictEqual(welcome.data["horde"], { radius: 20 });
      assert.strictEqual(welcome.data["pvp"], false);
      assert.deepStrictEqual(welcome.data["exits"], []);
      assert.ok(Array.isArray(welcome.data["players"]) && welcome.data["players"].length >= 1);
      player.client.send("horde_ready", {});
    }
  }

  it("solo: fila → aceite → arena → votação (horda 1) → sair → XP, moedas e Sacola +1 → volta ao lobby → abre a sacola", async function () {
    this.timeout(20000);
    await boot(0, 1);
    const a: Player = await enter("Alfa");
    const before: Account = await saved(a);
    a.client.send("horde_open", {});
    assert.deepStrictEqual((await a.client.next("horde_info")).data, { queued: false, waiting: 0 });
    await startMatch([a]);

    // Dentro: serviços recusados; a mochila real continua (inventário normal, não o da arena).
    a.client.send("shop_open", {});
    assert.strictEqual((await a.client.nextMatching("error", (m) => m.data["code"] === "in_horde")).data["code"], "in_horde");
    a.client.send("horde_queue", {});
    assert.strictEqual((await a.client.nextMatching("error", (m) => m.data["code"] === "in_horde")).data["code"], "in_horde");
    const vote: ReceivedMessage = await a.client.nextMatching("horde_state", (m) => m.data["phase"] === "vote", 5000);
    assert.strictEqual(vote.data["wave"], 1);
    a.client.send("horde_vote", { choice: "leave" });

    const result: ReceivedMessage = await a.client.next("horde_result", 5000);
    const prize = hordeReward(1);
    assert.strictEqual(result.data["outcome"], "left");
    assert.strictEqual(result.data["wave"], 1);
    assert.strictEqual(result.data["gold"], prize.gold);
    assert.strictEqual(result.data["xp"], prize.xp);
    assert.strictEqual(result.data["bags"], 1);
    const back: ReceivedMessage = await a.client.nextMatching("welcome", (m) => m.data["kind"] === undefined, 3000);
    assert.strictEqual(back.data["zone"], LOBBY_ZONE_ID);
    await sleep(150);
    const after: Account = await saved(a);
    assert.strictEqual(after.progress.gold, before.progress.gold + prize.gold);
    const bag = after.inventory.bag.find((stack) => stack.itemId === "horde_bag_1");
    assert.ok(bag !== undefined, "Sacola de horda +1 na mochila");
    assert.strictEqual(after.lastPosition?.zone, LOBBY_ZONE_ID, "a posição da arena nunca é salva");

    // Fora da arena a sacola abre: 5 sorteios, o resultado vai para a mochila.
    a.client.send("horde_bag_open", { uid: bag.uid });
    const opened: ReceivedMessage = await a.client.next("horde_bag_result");
    assert.strictEqual(opened.data["wave"], 1);
    const items: unknown = opened.data["items"];
    assert.ok(Array.isArray(items));
    assert.ok(items.length + Number(opened.data["fragments"]) / 2 === 5, "5 sorteios (cada fragmento = 2 no nível 1)");
    await sleep(100);
    const opened2: Account = await saved(a);
    assert.ok(!opened2.inventory.bag.some((stack) => stack.itemId === "horde_bag_1"), "a sacola foi gasta");
    a.client.send("horde_bag_open", { uid: "nao-existe" });
    assert.strictEqual((await a.client.next("error")).data["code"], "horde_bag_failed");
  });

  it("todos mortos: 'Finalizado' sem prêmio, volta ao lobby, e a horda alcançada vai para o ranking da Horda", async function () {
    this.timeout(30000);
    await boot(20, 5);
    const a: Player = await enter("Bravo");
    const before: Account = await saved(a);
    await startMatch([a]);
    const result: ReceivedMessage = await a.client.next("horde_result", 25000);
    assert.strictEqual(result.data["outcome"], "wiped");
    assert.strictEqual(result.data["wave"], 1);
    assert.strictEqual(result.data["gold"], 0);
    assert.strictEqual(result.data["xp"], 0);
    assert.strictEqual(result.data["bags"], 0);
    await a.client.nextMatching("welcome", (m) => m.data["kind"] === undefined, 3000);
    await sleep(150);
    const after: Account = await saved(a);
    assert.strictEqual(after.progress.gold, before.progress.gold, "morrer não tira moedas");
    assert.strictEqual(after.progress.xp, before.progress.xp);
    assert.deepStrictEqual(after.inventory.bag, before.inventory.bag, "nem itens");
    a.client.send("ranking_request", { category: "horde", period: "global" });
    const ranking: ReceivedMessage = await a.client.next("ranking");
    const rows: unknown = ranking.data["rows"];
    assert.ok(Array.isArray(rows) && rows.length === 1);
    assert.deepStrictEqual({ name: Reflect.get(rows[0], "name"), value: Reflect.get(rows[0], "value") }, { name: "Bravo", value: 1 });
    assert.strictEqual(Reflect.get(ranking.data["me"] ?? {}, "value"), 1);
  });

  it("grupo de 3: só o líder puxa; todos aceitam; recusa cancela tudo sem punição; já na fila a Horda recusa de novo", async function () {
    this.timeout(20000);
    await boot(0, 1);
    const a: Player = await enter("Lider");
    const b: Player = await enter("Dois");
    const c: Player = await enter("Tres");
    for (const other of [b, c]) {
      a.client.send("group_invite", { playerId: other.id });
      await other.client.next("group_invited");
      other.client.send("group_answer", { fromId: a.id, accept: true });
      await other.client.next("group");
    }
    b.client.send("horde_queue", {});
    assert.strictEqual((await b.client.next("error")).data["code"], "horde_not_leader");
    a.client.send("horde_queue", {});
    for (const p of [a, b, c]) assert.strictEqual((await p.client.next("horde_found")).data["total"], 3);
    // Já na fila: Coliseu e a Horda de novo são recusados.
    a.client.send("horde_queue", {});
    assert.strictEqual((await a.client.nextMatching("error", (m) => m.data["code"] === "horde_already_queued")).data["code"], "horde_already_queued");
    a.client.send("horde_accept", {});
    b.client.send("horde_accept", {});
    c.client.send("horde_decline", {});
    assert.deepStrictEqual((await c.client.next("horde_cancelled")).data, { reason: "you_refused" });
    assert.deepStrictEqual((await a.client.next("horde_cancelled")).data, { reason: "other_refused" });
    // Sem punição: pode entrar na fila de novo na hora.
    c.client.send("horde_open", {});
    await c.client.nextMatching("horde_info", (m) => m.data["queued"] === false);
    a.client.send("horde_queue", {});
    await a.client.nextMatching("horde_info", (m) => m.data["queued"] === true);
    for (const p of [a, b, c]) await p.client.next("horde_found");
  });

  it("queda e volta: o corpo fica na arena e o 'join' devolve à partida; quem está offline na saída recebe o prêmio no banco", async function () {
    this.timeout(30000);
    await boot(0, 1);
    const a: Player = await enter("Primeiro");
    const b: Player = await enter("Segundo");
    const c: Player = await enter("Terceiro");
    for (const other of [b, c]) {
      a.client.send("group_invite", { playerId: other.id });
      await other.client.next("group_invited");
      other.client.send("group_answer", { fromId: a.id, accept: true });
      await other.client.next("group");
    }
    await startMatch([a, b, c]);
    const beforeC: Account = await saved(c);
    // O Terceiro cai (sem fechar direito) e o Segundo cai e volta no meio da partida.
    c.client.socket.terminate();
    b.client.socket.terminate();
    await sleep(200);
    const back: TestClient = await TestClient.connect(port);
    clients.push(back);
    back.send("resume", { version: PROTOCOL_VERSION, sessionToken: b.token });
    await back.next("auth_ok");
    back.send("join", { zone: LOBBY_ZONE_ID });
    const rejoin: ReceivedMessage = await back.nextMatching("welcome", (m) => m.data["kind"] === "horde", 3000);
    assert.ok(Array.isArray(rejoin.data["players"]) && rejoin.data["players"].length === 3, "os três corpos continuam na arena");
    const state: ReceivedMessage = await back.nextMatching("horde_state", (m) => m.data["phase"] === "vote", 5000);
    const members: unknown = state.data["members"];
    assert.ok(Array.isArray(members) && members.some((m: unknown) => Reflect.get(m as object, "offline") === true), "o Terceiro aparece offline");
    // Segundo e Primeiro votam sair (2 de 3 = maioria; o offline conta como ficar).
    a.client.send("horde_vote", { choice: "leave" });
    back.send("horde_vote", { choice: "leave" });
    const result: ReceivedMessage = await a.client.next("horde_result", 5000);
    assert.strictEqual(result.data["outcome"], "left");
    await sleep(300);
    const afterC: Account = await saved(c);
    const prize = hordeReward(1);
    assert.strictEqual(afterC.progress.gold, beforeC.progress.gold + prize.gold, "offline recebeu as moedas");
    assert.ok(afterC.inventory.bag.some((stack) => stack.itemId === "horde_bag_1"), "e a sacola");
  });

  it("mochila cheia: quem está sem vaga para a sacola não entra na fila (e o grupo todo fica de fora)", async function () {
    this.timeout(10000);
    await boot(0, 1);
    const a: Player = await enter("Cheio");
    const account: Account = await saved(a);
    const bag = Array.from({ length: bagCapacityOf(account.inventory) }, (_, i) => ({ uid: `u${i}`, itemId: "knight_sword" }));
    await store.saveInventory(a.id, { ...account.inventory, bag });
    // Reconecta para a sessão ler a mochila cheia (a antiga é derrubada).
    const again: TestClient = await TestClient.connect(port);
    clients.push(again);
    again.send("resume", { version: PROTOCOL_VERSION, sessionToken: a.token });
    await again.next("auth_ok");
    again.send("join", { zone: LOBBY_ZONE_ID });
    await again.next("welcome");
    again.send("horde_queue", {});
    assert.strictEqual((await again.next("error")).data["code"], "horde_no_bag_space");
    again.send("horde_open", {});
    assert.strictEqual((await again.next("horde_info")).data["queued"], false);
  });
});
