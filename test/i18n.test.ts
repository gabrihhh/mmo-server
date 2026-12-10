import assert from "assert";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { buildServerKeys } from "../src/i18n/export.js";
import { MESSAGES, type MessageKey } from "../src/i18n/messages.js";
import { PARAM_NAMES, placeholdersOf, render, say } from "../src/i18n/text.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { PREMIUM_PACKS } from "../src/premium/premium.js";
import { Trades, type TradeHost } from "../src/zones/trades.js";
import { TestClient, type ReceivedMessage, ZONES_WITH_FAKES } from "./helpers.js";

/**
 * Textos do servidor por chave ([INFRA-15], [CLI-16]): frases com marcadores permitidos, troca em uma passada,
 * português igual ao de antes, arquivo do cliente em dia, preço por moeda e o formato na rede (v54).
 */

const here: string = dirname(fileURLToPath(import.meta.url));
const allowed: ReadonlySet<string> = new Set(PARAM_NAMES);

describe("i18n do servidor ([INFRA-15])", () => {
  it("todo marcador das frases é um nome de param permitido e nenhuma chave fica sem texto", () => {
    for (const [key, text] of Object.entries(MESSAGES)) {
      assert.ok(key.startsWith("srv."), key);
      assert.ok(text.trim() !== "", key);
      for (const name of placeholdersOf(text)) assert.ok(allowed.has(name), `${key}: {${name}} não está em PARAM_NAMES`);
    }
  });

  it("say() monta o português igual ao de antes e guarda os params crus", () => {
    const left = say("srv.group.left_disbanded", { name: "Ana" });
    assert.deepStrictEqual(left, { key: "srv.group.left_disbanded", params: { name: "Ana" }, message: "Ana saiu do grupo. O grupo acabou." });
    const cooldown = say("srv.cast.cooldown", { ability: "fireball", seconds: 1.5 }, { ability: "Bola de fogo", seconds: "1.5" });
    assert.strictEqual(cooldown.message, "Bola de fogo recarrega em 1.5 s.");
    assert.deepStrictEqual(cooldown.params, { ability: "fireball", seconds: 1.5 }, "o id vai cru para o cliente traduzir");
    const exit = say("srv.exit.soon_levels", { map: "outra", min: 5, max: 10 }, { map: "Outra" });
    assert.strictEqual(exit.message, "Em breve: Outra (nv 5-10).");
    assert.strictEqual(say("srv.rename.cooldown_until", { date: 0 }, { date: "01/01/2027" }).message, "Você trocou de nome há pouco. Você poderá trocar em 01/01/2027.");
  });

  it("nome de jogador com {marcador} sai igual (troca em uma passada)", () => {
    const text = say("srv.guild.request_accepted", { tag: "{guild}", guild: "{tag}" });
    assert.strictEqual(text.message, "Seu pedido foi aceito: bem-vindo à guilda [{guild}] {tag}!");
    assert.strictEqual(render("{name} e {name}", { name: "{name}" }), "{name} e {name}");
    assert.deepStrictEqual(text.params, { tag: "{guild}", guild: "{tag}" });
  });

  it("server_keys.json do cliente está em dia (rode npm run i18n:export)", () => {
    const file: string = resolve(here, "../../mmo-client/i18n/server_keys.json");
    const onDisk: unknown = JSON.parse(readFileSync(file, "utf8"));
    assert.deepStrictEqual(onDisk, JSON.parse(JSON.stringify(buildServerKeys())));
  });

  it("toda chave de frase vai para o cliente com os marcadores", () => {
    const keys = buildServerKeys();
    for (const key of Object.keys(MESSAGES) as MessageKey[]) {
      assert.deepStrictEqual(keys.messages[key]?.params, placeholdersOf(MESSAGES[key]), key);
    }
    assert.strictEqual(keys.catalog["map.campina.name"], "Campina dos Novatos");
    assert.strictEqual(keys.catalog["npc.campina_boss.name"], "Lavrador Parrudo");
    assert.strictEqual(keys.catalog["npc.dummy.name"], "Boneco de treino");
  });

  it("pacotes de Diamantes com o preço em centavos por moeda (tabela do dono, 2026-12-10)", () => {
    assert.deepStrictEqual(
      PREMIUM_PACKS.map((pack) => [pack.id, pack.prices.BRL, pack.prices.USD]),
      [
        ["diamonds_100", 490, 499],
        ["diamonds_220", 990, 999],
        ["diamonds_600", 2490, 2499],
        ["diamonds_1300", 4990, 4999],
        ["diamonds_2800", 9990, 9999],
      ],
    );
    for (const pack of PREMIUM_PACKS) assert.ok(!("priceLabel" in pack), "sem priceLabel");
  });

  it("cancelar a troca: chave diferente para quem cancelou e para o outro", () => {
    const sent: { to: string; key: unknown; params: unknown }[] = [];
    const host: TradeHost = {
      send: (to, message) => {
        if (message.type === "trade_notice") sent.push({ to, key: message.data.key, params: message.data.params });
      },
      nameOf: (id) => (id === "a" ? "Ana" : "Bia"),
      distance: () => 1,
      bagOf: () => [],
      goldOf: () => 0,
      bagCapacityOf: () => 30,
      autoAnswer: () => null,
      autoConfirms: () => false,
      apply: () => undefined,
    };
    const trades: Trades = new Trades(host);
    assert.ok(trades.request("a", "b", 0).ok);
    assert.ok(trades.answer("b", "a", true, 0).ok);
    assert.ok(trades.cancel("a", 0).ok);
    assert.deepStrictEqual(
      sent.map((s) => [s.to, s.key, s.params]),
      [
        ["a", "srv.trade.cancelled_self", {}],
        ["b", "srv.trade.cancelled", { name: "Ana" }],
      ],
    );
  });
});

describe("i18n pela rede (v54)", () => {
  let server: GameServer;
  let port: number;
  const clients: TestClient[] = [];

  beforeEach(async () => {
    server = new GameServer({ accounts: new InMemoryAccountStore(), heartbeatIntervalMs: 100, log: false, zones: ZONES_WITH_FAKES });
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

  it("cliente velho (53) recebe version_mismatch com code e message de sempre, mais key/params", async () => {
    const client: TestClient = await connect();
    client.send("login", { version: 53, login: "x", password: "y" });
    const error: ReceivedMessage = await client.next("error");
    assert.strictEqual(error.data["code"], "version_mismatch");
    assert.strictEqual(error.data["message"], `protocolo 53, servidor usa ${PROTOCOL_VERSION}`);
    assert.strictEqual(error.data["key"], "srv.version_mismatch");
    assert.deepStrictEqual(error.data["params"], { client: 53, server: PROTOCOL_VERSION });
  });

  it("erro de autenticação e premium_open chegam com chave e preço por moeda", async () => {
    const client: TestClient = await connect();
    client.send("login", { version: PROTOCOL_VERSION, login: "ninguem", password: "senha-errada-123" });
    const error: ReceivedMessage = await client.next("error");
    assert.strictEqual(error.data["key"], "srv.auth.invalid_credentials");
    assert.strictEqual(error.data["message"], "Usuário/e-mail ou senha incorretos.");
    assert.deepStrictEqual(error.data["params"], {});

    client.send("register", { version: PROTOCOL_VERSION, username: "Moeda", email: "moeda@teste.com", password: "senha-forte-123" });
    await client.next("auth_ok");
    const premium: ReceivedMessage = await client.next("premium");
    const packs: unknown = premium.data["packs"];
    assert.ok(Array.isArray(packs));
    const first: unknown = packs[0];
    assert.ok(typeof first === "object" && first !== null);
    assert.deepStrictEqual(Reflect.get(first, "prices"), { BRL: 490, USD: 499 });
    assert.strictEqual(Reflect.get(first, "priceLabel"), undefined);
  });
});
