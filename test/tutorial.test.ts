import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore, type Account } from "../src/accounts/AccountStore.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { countInBag } from "../src/items/crafting.js";
import { TUTORIAL_BASE_CHANCE, TutorialStep, isAckStep, isTutorialActive, nextTutorialStep, readTutorialStep } from "../src/progression/tutorial.js";
import { upgradeChance, upgradeItem } from "../src/items/upgrade.js";
import type { ZoneConfig } from "../src/zones/Zone.js";
import { TestClient, sleep, type ReceivedMessage, ZONES_WITH_FAKES } from "./helpers.js";

/** Tutorial da primeira entrada ([JOGO-40]): passos, presentes, chance simulada e conta antiga. */

const PASSWORD = "senha-forte-123";

/** Lobby de teste com o Ferreiro e a Bancada colados no nascimento. */
const ZONES: readonly ZoneConfig[] = ZONES_WITH_FAKES.map((zone) => ({
  ...zone,
  spawnRadius: 0,
  spawnCenter: { x: 0, z: 0 },
  dummies: zone.dummies.map((dummy) =>
    dummy.id === "alchemy" ? { ...dummy, x: 1, z: 0 } : dummy.id === "blacksmith" ? { ...dummy, x: -1, z: 0 } : dummy,
  ),
}));

describe("regras do tutorial ([JOGO-40])", () => {
  it("passo lido do banco: falta ou formato estranho = concluído (conta antiga)", () => {
    assert.strictEqual(readTutorialStep(undefined), TutorialStep.Done);
    assert.strictEqual(readTutorialStep("3"), TutorialStep.Done);
    assert.strictEqual(readTutorialStep(-1), TutorialStep.Done);
    assert.strictEqual(readTutorialStep(2.5), TutorialStep.Done);
    assert.strictEqual(readTutorialStep(0), TutorialStep.Walk);
    assert.strictEqual(readTutorialStep(4), TutorialStep.Upgrade);
    assert.strictEqual(readTutorialStep(99), TutorialStep.Done);
  });

  it("ordem dos passos: cada um leva ao seguinte até Done; só três terminam por aviso do cliente", () => {
    assert.strictEqual(nextTutorialStep(TutorialStep.Walk), TutorialStep.Smith);
    assert.strictEqual(nextTutorialStep(TutorialStep.Hunt), TutorialStep.Done);
    assert.strictEqual(nextTutorialStep(TutorialStep.Done), TutorialStep.Done);
    assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter(isAckStep), [0, 1, 2]);
    assert.ok(isTutorialActive(TutorialStep.Hunt) && !isTutorialActive(TutorialStep.Done));
  });

  it("chance simulada: sem o rubi o +0 nunca falha; com o rubi vermelho vira 69% e ele é gasto", () => {
    assert.strictEqual(upgradeChance(0), 1);
    const inventory = {
      equipped: { hand: { uid: "w", itemId: "knight_sword" }, head: null, chest: null, feet: null },
      bag: [{ uid: "r", itemId: "ruby_red", count: 1 }],
      grants: [],
    };
    // Sorteio 0,65: a chance de 59% falharia sozinha, com o rubi (69%) dá certo.
    const win = upgradeItem(inventory, "w", "damage", 100, 0.65, "ruby_red", TUTORIAL_BASE_CHANCE);
    assert.ok(win.ok && win.success);
    assert.strictEqual(countInBag(win.inventory, "ruby_red"), 0, "rubi gasto");
    const lose = upgradeItem(inventory, "w", "damage", 100, 0.7, "ruby_red", TUTORIAL_BASE_CHANCE);
    assert.ok(lose.ok && !lose.success);
    assert.strictEqual(countInBag(lose.inventory, "ruby_red"), 0, "rubi gasto também na falha");
  });
});

describe("tutorial pela rede", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  /** Cadastra, escolhe corpo e espada, e entra no lobby. */
  async function start(username: string): Promise<{ client: TestClient; playerId: string; token: string }> {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username, email: `${username}@teste.com`, password: PASSWORD });
    const ok: ReceivedMessage = await client.next("auth_ok");
    const { playerId, sessionToken } = ok.data;
    assert.ok(typeof playerId === "string" && typeof sessionToken === "string");
    client.send("choose_body", { body: "male", weapon: "knight_sword" });
    await client.next("body_chosen");
    client.send("join", { zone: "lobby" });
    await client.next("welcome");
    return { client, playerId, token: sessionToken };
  }

  async function account(token: string): Promise<Account> {
    const found: Account | null = await store.resume(token);
    assert.ok(found !== null);
    return found;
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

  it("conta nova começa no passo Andar; avisos fora de hora são ignorados", async () => {
    const { client, token } = await start("Novato");
    const first: ReceivedMessage = await client.next("tutorial");
    assert.deepStrictEqual(first.data, { step: TutorialStep.Walk, fresh: false });
    // Ferreiro (passo 1) antes de andar não vale.
    client.send("tutorial_ack", { step: TutorialStep.Smith });
    await sleep(60);
    assert.strictEqual(client.hasPending("tutorial"), false);
    assert.strictEqual((await account(token)).tutorial, TutorialStep.Walk);
  });

  it("caminho completo até a Campina: fragmentos, rubi, melhoria guiada", async () => {
    const { client, token } = await start("Aprendiz");
    await client.next("tutorial");

    client.send("tutorial_ack", { step: TutorialStep.Walk });
    assert.deepStrictEqual((await client.next("tutorial")).data, { step: TutorialStep.Smith, fresh: true });
    client.send("tutorial_ack", { step: TutorialStep.Smith });
    assert.deepStrictEqual((await client.next("tutorial")).data, { step: TutorialStep.Alchemy, fresh: true });
    // Entrou na Bancada: ganha os 10 fragmentos.
    await sleep(60);
    assert.strictEqual(countInBag((await account(token)).inventory, "ruby_fragment"), 10);

    client.send("tutorial_ack", { step: TutorialStep.Alchemy });
    assert.deepStrictEqual((await client.next("tutorial")).data, { step: TutorialStep.Craft, fresh: true });
    client.send("craft", { recipe: "ruby_red", times: 1 });
    await client.next("craft_result");
    assert.deepStrictEqual((await client.next("tutorial")).data, { step: TutorialStep.Upgrade, fresh: true });
    await sleep(60);
    const before: Account = await account(token);
    assert.strictEqual(countInBag(before.inventory, "ruby_red"), 1);
    assert.ok(before.progress.gold >= 50, "moedas para a melhoria");

    const weapon: string | undefined = before.inventory.equipped.hand?.uid;
    assert.ok(weapon !== undefined);
    // Sem o rubi a melhoria guiada é recusada (nada é cobrado).
    client.send("upgrade", { uid: weapon, attribute: "damage", stone: null });
    assert.strictEqual((await client.next("error")).data["code"], "no_upgrade_stone");
    client.send("upgrade", { uid: weapon, attribute: "damage", stone: "ruby_red" });
    await client.next("upgrade_result");
    assert.deepStrictEqual((await client.next("tutorial")).data, { step: TutorialStep.Field, fresh: true });
    await sleep(60);
    const after: Account = await account(token);
    assert.strictEqual(countInBag(after.inventory, "ruby_red"), 0, "o rubi foi gasto (a chance simulada é menor que 100%)");
    assert.strictEqual(after.tutorial, TutorialStep.Field);
  });

  it("reconectar retoma o passo salvo, sem o aviso de passo novo", async () => {
    const { client, playerId } = await start("Lutador");
    await client.next("tutorial");
    await store.saveTutorial(playerId, TutorialStep.Attack);
    // Sai e volta: o passo é retomado (sem `fresh`).
    client.socket.terminate();
    const again: TestClient = await TestClient.connect(port);
    clients.push(again);
    const login: ReceivedMessage = await (async () => {
      again.send("login", { version: PROTOCOL_VERSION, login: "Lutador", password: PASSWORD });
      return again.next("auth_ok");
    })();
    assert.ok(typeof login.data["sessionToken"] === "string");
    again.send("join", { zone: "lobby" });
    await again.next("welcome");
    assert.deepStrictEqual((await again.next("tutorial")).data, { step: TutorialStep.Attack, fresh: false });
  });

  /** Sai do jogo (o passo e o progresso já gravados) e entra de novo pela conta. */
  async function reenter(username: string): Promise<TestClient> {
    const again: TestClient = await TestClient.connect(port);
    clients.push(again);
    again.send("login", { version: PROTOCOL_VERSION, login: username, password: PASSWORD });
    await again.next("auth_ok");
    again.send("join", { zone: "lobby" });
    await again.next("welcome");
    return again;
  }

  it("subiu de nível no passo Caçar: conclui e dá o prêmio (moedas e poções)", async () => {
    const { client, playerId, token } = await start("Cacador");
    await client.next("tutorial");
    client.socket.terminate();
    await sleep(50);
    await store.saveProgress(playerId, { level: 1, xp: 0, gold: 0 });
    await store.saveTutorial(playerId, TutorialStep.Hunt);
    const again: TestClient = await reenter("Cacador");
    assert.deepStrictEqual((await again.next("tutorial")).data, { step: TutorialStep.Hunt, fresh: false });
    assert.deepStrictEqual((await again.next("tutorial")).data, { step: TutorialStep.Done, fresh: true });
    await sleep(80);
    const rewarded: Account = await account(token);
    assert.strictEqual(rewarded.tutorial, TutorialStep.Done);
    assert.strictEqual(rewarded.progress.gold, 200);
    assert.strictEqual(rewarded.progress.level, 1);
    assert.strictEqual(rewarded.progress.xp, 20);
    assert.strictEqual(countInBag(rewarded.inventory, "health_potion"), 5);
    assert.strictEqual(countInBag(rewarded.inventory, "mana_potion"), 5);
  });

  it("ataque simples conclui o passo Ataque e uma habilidade conclui o passo Habilidade", async () => {
    const { client, playerId } = await start("Espadachim");
    await client.next("tutorial");
    client.socket.terminate();
    await sleep(50);
    await store.saveTutorial(playerId, TutorialStep.Attack);
    const again: TestClient = await reenter("Espadachim");
    await again.next("tutorial");
    // Habilidade antes do ataque: o passo atual é o do ataque, então nada muda.
    again.send("cast", { abilityId: "line_cleave", targetId: null, x: 0, z: -1, seq: null });
    await sleep(900);
    assert.strictEqual(again.hasPending("tutorial"), false);
    again.send("cast", { abilityId: "knight_attack", targetId: null, x: 0, z: -1, seq: null });
    assert.deepStrictEqual((await again.next("tutorial")).data, { step: TutorialStep.Skill, fresh: true });
    await sleep(900);
    again.send("cast", { abilityId: "challenge", targetId: null, x: null, z: null, seq: null });
    assert.deepStrictEqual((await again.next("tutorial")).data, { step: TutorialStep.Hunt, fresh: true });
  });

  it("sem arma na conta, o passo da melhoria entrega uma espada para melhorar", async () => {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username: "Desarmado", email: "desarmado@teste.com", password: PASSWORD });
    const ok: ReceivedMessage = await client.next("auth_ok");
    const { playerId, sessionToken } = ok.data;
    assert.ok(typeof playerId === "string" && typeof sessionToken === "string");
    client.send("choose_body", { body: "male" });
    await client.next("body_chosen");
    client.socket.terminate();
    await sleep(50);
    await store.saveTutorial(playerId, TutorialStep.Craft);
    const again: TestClient = await reenter("Desarmado");
    await again.next("tutorial");
    await sleep(60);
    assert.strictEqual(countInBag((await account(sessionToken)).inventory, "ruby_fragment"), 10, "retomar no passo Rubi completa os fragmentos");
    again.send("craft", { recipe: "ruby_red", times: 1 });
    await again.next("craft_result");
    await sleep(100);
    const after: Account = await account(sessionToken);
    assert.strictEqual(after.tutorial, TutorialStep.Upgrade);
    assert.ok(after.inventory.bag.some((stack) => stack.itemId === "knight_sword"), "espada de reserva na mochila");
  });

  it("conta antiga (sem o campo) não vê tutorial", async () => {
    const { client, playerId } = await start("Veterano");
    await client.next("tutorial");
    await store.saveTutorial(playerId, TutorialStep.Done);
    client.socket.terminate();
    const again: TestClient = await TestClient.connect(port);
    clients.push(again);
    again.send("login", { version: PROTOCOL_VERSION, login: "Veterano", password: PASSWORD });
    await again.next("auth_ok");
    again.send("join", { zone: "lobby" });
    await again.next("welcome");
    await sleep(80);
    assert.strictEqual(again.hasPending("tutorial"), false);
  });
});
