import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { TestClient, type ReceivedMessage } from "./helpers.js";

/** Tickets pela rede ([SOC-10]): abrir, limite, equipe (moderador/admin) atende, aviso ao dono. */

const PASSWORD = "senha-forte-123";

describe("tickets pela rede", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  /** Cadastra, escolhe o corpo e entra no lobby; devolve o cliente e o `auth_ok`. */
  async function ready(username: string): Promise<{ readonly client: TestClient; readonly auth: ReceivedMessage }> {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username, email: `${username}@teste.com`, password: PASSWORD });
    const auth: ReceivedMessage = await client.next("auth_ok");
    client.send("choose_body", { body: "male" });
    await client.next("body_chosen");
    client.send("join", { zone: "lobby" });
    await client.next("welcome");
    return { client, auth };
  }

  /** Entra de novo na conta [username] (a flag de moderador vale no próximo login). */
  async function relogin(username: string): Promise<{ readonly client: TestClient; readonly auth: ReceivedMessage }> {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("login", { version: PROTOCOL_VERSION, login: username, password: PASSWORD });
    return { client, auth: await client.next("auth_ok") };
  }

  beforeEach(async () => {
    store = new InMemoryAccountStore();
    server = new GameServer({ accounts: store, heartbeatIntervalMs: 100, log: false });
    port = await server.listen(0);
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  it("jogador abre até 3; o 4º é recusado; título vazio é recusado; a lista não mostra dados da equipe", async () => {
    const { client, auth } = await ready("Jogador");
    assert.strictEqual(auth.data["staff"], false);
    client.send("ticket_create", { kind: "bug", title: "   ", text: "algo", device: "" });
    assert.strictEqual((await client.next("error")).data["code"], "invalid_ticket");
    for (let i = 0; i < 3; i++) {
      client.send("ticket_create", { kind: "bug", title: `Bug ${i}`, text: "O jogo travou\nna ponte.", device: "Moto G (Android 14)" });
      assert.strictEqual((await client.next("ticket_result")).data["action"], "create");
      const list: ReceivedMessage = await client.next("ticket_list");
      assert.strictEqual(list.data["open"], i + 1);
      assert.strictEqual(list.data["maxOpen"], 3);
    }
    client.send("ticket_create", { kind: "idea", title: "Mais um", text: "texto", device: "" });
    assert.strictEqual((await client.next("error")).data["code"], "too_many_tickets");
    client.send("ticket_list", {});
    const list: ReceivedMessage = await client.next("ticket_list");
    const tickets = list.data["tickets"];
    assert.ok(Array.isArray(tickets) && tickets.length === 3);
    const first: unknown = tickets[0];
    assert.ok(typeof first === "object" && first !== null && "device" in first && first.device === "");
    client.send("ticket_staff_list", {});
    assert.strictEqual((await client.next("error")).data["code"], "not_staff");
  });

  it("admin (flag na conta) vê tudo com aparelho e mapa, marca em andamento e fecha; o dono online recebe o aviso", async () => {
    const player = await ready("Reporta");
    player.client.send("ticket_create", { kind: "bug", title: "Caí do mapa", text: "Perto do portal.", device: "Moto G (Android 14)" });
    await player.client.next("ticket_list");
    const first = await ready("Dono");
    assert.strictEqual(first.auth.data["staff"], false, "admin não vem do nome");
    store.setAdmin(String(first.auth.data["playerId"]), true);
    first.client.socket.terminate();
    const admin = await relogin("Dono");
    assert.strictEqual(admin.auth.data["staff"], true);
    admin.client.send("ticket_staff_list", {});
    const staffList: ReceivedMessage = await admin.client.next("ticket_staff_list");
    const all = staffList.data["tickets"];
    assert.ok(Array.isArray(all) && all.length === 1);
    const ticket: unknown = all[0];
    assert.ok(typeof ticket === "object" && ticket !== null && "id" in ticket && typeof ticket.id === "string");
    assert.ok("device" in ticket && ticket.device === "Moto G (Android 14)");
    assert.ok("zone" in ticket && ticket.zone === "lobby");
    assert.ok("playerName" in ticket && ticket.playerName === "Reporta");
    admin.client.send("ticket_progress", { ticketId: ticket.id });
    assert.strictEqual((await admin.client.next("ticket_result")).data["action"], "progress");
    admin.client.send("ticket_close", { ticketId: ticket.id, reply: "  " });
    assert.strictEqual((await admin.client.next("error")).data["code"], "invalid_ticket");
    admin.client.send("ticket_close", { ticketId: ticket.id, reply: "Arrumado na próxima versão." });
    assert.strictEqual((await admin.client.next("ticket_result")).data["action"], "close");
    const answered: ReceivedMessage = await player.client.next("ticket_answered");
    assert.strictEqual(answered.data["title"], "Caí do mapa");
    const mine: ReceivedMessage = await player.client.next("ticket_list");
    assert.strictEqual(mine.data["open"], 0);
    admin.client.send("ticket_close", { ticketId: ticket.id, reply: "de novo" });
    assert.strictEqual((await admin.client.next("error")).data["code"], "ticket_gone");
  });

  it("moderador (flag no banco) atende; resposta com o dono offline chega quando ele entra", async () => {
    const player = await ready("Ausente");
    player.client.send("ticket_create", { kind: "idea", title: "Montaria", text: "Cavalos!", device: "" });
    await player.client.next("ticket_list");
    player.client.socket.terminate();
    const mod = await ready("Moder");
    assert.strictEqual(mod.auth.data["staff"], false);
    store.setModerator(String(mod.auth.data["playerId"]), true);
    const again = await relogin("Moder");
    assert.strictEqual(again.auth.data["staff"], true);
    again.client.send("ticket_staff_list", {});
    const all = (await again.client.next("ticket_staff_list")).data["tickets"];
    assert.ok(Array.isArray(all) && all.length === 1);
    const ticket: unknown = all[0];
    assert.ok(typeof ticket === "object" && ticket !== null && "id" in ticket);
    again.client.send("ticket_close", { ticketId: ticket.id, reply: "Boa ideia, anotada." });
    await again.client.next("ticket_result");
    const back = await relogin("Ausente");
    assert.strictEqual((await back.client.next("ticket_answered")).data["title"], "Montaria");
  });
});
