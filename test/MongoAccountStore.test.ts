import assert from "assert";
import { MongoClient } from "mongodb";

import { MongoAccountStore } from "../src/accounts/MongoAccountStore.js";
import { hashSessionToken } from "../src/accounts/AccountStore.js";
import { NAME_RESERVATION_MS, RENAME_COOLDOWN_MS } from "../src/accounts/names.js";
import { EMPTY_PREMIUM } from "../src/premium/premium.js";

/** Banco separado só para testes (apagado a cada execução). Precisa do Mongo local: npm run db:up. */
const TEST_MONGO_URL: string = process.env["MONGO_TEST_URL"] ?? "mongodb://localhost:27017/mmo_test";

describe("MongoAccountStore (MongoDB real)", function () {
  let store: MongoAccountStore | null = null;

  before(async function () {
    const admin: MongoClient = new MongoClient(TEST_MONGO_URL, { serverSelectionTimeoutMS: 1500 });
    try {
      await admin.connect();
      await admin.db().dropDatabase();
    } catch {
      console.warn(`    (pulado: MongoDB não está acessível em ${TEST_MONGO_URL}; rode npm run db:up)`);
      this.skip();
    } finally {
      await admin.close();
    }
    store = await MongoAccountStore.connect(TEST_MONGO_URL);
  });

  after(async () => {
    await store?.close();
  });

  it("castelos das guildas ([JOGO-29]): grava, substitui e lê de volta com bolsas e trânsito", async () => {
    assert.ok(store);
    assert.deepStrictEqual(await store.loadCastles(), []);
    await store.saveCastle({ mapId: "campina", ownerGuildId: "g1", treasury: 40, bags: [100, 50], inTransit: [20] });
    await store.saveCastle({ mapId: "bosque", ownerGuildId: null, treasury: 0, bags: [], inTransit: [] });
    await store.saveCastle({ mapId: "campina", ownerGuildId: "g2", treasury: 41, bags: [100], inTransit: [] });
    const castles = (await store.loadCastles()).sort((a, b) => a.mapId.localeCompare(b.mapId));
    assert.deepStrictEqual(castles, [
      { mapId: "bosque", ownerGuildId: null, treasury: 0, bags: [], inTransit: [] },
      { mapId: "campina", ownerGuildId: "g2", treasury: 41, bags: [100], inTransit: [] },
    ]);
  });

  it("cadastra, recusa repetidos sem diferenciar maiúsculas e guarda o nome como digitado", async () => {
    assert.ok(store);
    const created = await store.register("Joao_Pe", "Joao@Mail.com", "senha-1234");
    assert.ok(created.ok);
    assert.strictEqual(created.account.username, "Joao_Pe");

    assert.deepStrictEqual(await store.register("JOAO_PE", "outro@mail.com", "senha-1234"), { ok: false, reason: "username_taken" });
    assert.deepStrictEqual(await store.register("Outro", "joao@mail.com", "senha-1234"), { ok: false, reason: "email_taken" });
  });

  it("login por username/e-mail, sessão, logout e posição", async () => {
    assert.ok(store);
    assert.strictEqual(await store.login("joao_pe", "errada-000"), null);
    const byName = await store.login("joao_pe", "senha-1234");
    const byEmail = await store.login("JOAO@MAIL.COM", "senha-1234");
    assert.ok(byName && byEmail);
    assert.strictEqual(byName.account.username, "Joao_Pe");
    assert.strictEqual(byEmail.account.playerId, byName.account.playerId);

    await store.savePosition(byName.account.playerId, { zone: "zone_1", x: 1, y: 0, z: 2, rotY: 3 });
    const resumed = await store.resume(byName.sessionToken);
    assert.deepStrictEqual(resumed?.lastPosition, { zone: "zone_1", x: 1, y: 0, z: 2, rotY: 3 });

    const resumedInventory = resumed?.inventory;
    assert.strictEqual(resumedInventory?.equipped.hand, null, "conta nova nasce pelada");
    assert.deepStrictEqual(resumedInventory?.bag, [], "e sem nada na mochila ([JOGO-04])");
    const sword = { uid: "espada", itemId: "knight_sword" };
    await store.saveInventory(byName.account.playerId, { ...resumedInventory, equipped: { ...resumedInventory.equipped, hand: sword } });
    assert.deepStrictEqual((await store.resume(byName.sessionToken))?.inventory.equipped.hand, sword, "inventário salvo");

    await store.logout(byName.sessionToken);
    assert.strictEqual(await store.resume(byName.sessionToken), null);
    assert.ok(await store.resume(byEmail.sessionToken), "outra sessão continua valendo");
    assert.strictEqual(await store.isHealthy(), true);
  });

  it("amizade mútua, remoção, nomes e Configuração social; conta antiga sem os campos é lida com o padrão", async () => {
    assert.ok(store);
    const a = await store.register("Amiga_A", "a@amigos.com", "senha-1234");
    const b = await store.register("Amigo_B", "b@amigos.com", "senha-1234");
    assert.ok(a.ok && b.ok);
    assert.deepStrictEqual(a.account.friends, []);
    assert.deepStrictEqual(a.account.social, { friendRequests: "always", groupInvites: "always", guildInvites: "always", profile: "public", tradeRequests: "always" });
    const idA: string = a.account.playerId;
    const idB: string = b.account.playerId;

    await store.addFriendship(idA, idB);
    await store.addFriendship(idB, idA);
    assert.deepStrictEqual((await store.resume(a.sessionToken))?.friends, [idB], "sem repetir");
    assert.deepStrictEqual((await store.resume(b.sessionToken))?.friends, [idA], "mútua");
    assert.deepStrictEqual([...(await store.usernamesOf([idA, idB, "sem-conta"])).entries()].sort(), [
      [idA, "Amiga_A"],
      [idB, "Amigo_B"],
    ].sort());
    await store.removeFriendship(idB, idA);
    assert.deepStrictEqual((await store.resume(a.sessionToken))?.friends, []);
    assert.deepStrictEqual((await store.resume(b.sessionToken))?.friends, []);

    await store.saveSocialSettings(idA, { friendRequests: "hide", groupInvites: "hide", guildInvites: "hide", profile: "friends", tradeRequests: "always" });
    assert.deepStrictEqual((await store.resume(a.sessionToken))?.social, { friendRequests: "hide", groupInvites: "hide", guildInvites: "hide", profile: "friends", tradeRequests: "always" });

    // Conta antiga (de antes da amizade): sem `friends` nem `social`.
    const admin: MongoClient = new MongoClient(TEST_MONGO_URL);
    try {
      await admin.connect();
      await admin.db().collection("accounts").insertOne({
        playerId: "antiga01",
        username: "Antiga",
        usernameKey: "antiga",
        emailKey: "antiga@x.com",
        passwordHash: "x",
        sessionHashes: [hashSessionToken("token-antigo")],
        createdAt: new Date(),
        lastLoginAt: new Date(),
        lastPosition: null,
      });
    } finally {
      await admin.close();
    }
    const old = await store.resume("token-antigo");
    assert.deepStrictEqual(old?.friends, []);
    assert.deepStrictEqual(old?.social, { friendRequests: "always", groupInvites: "always", guildInvites: "always", profile: "public", tradeRequests: "always" });
    assert.deepStrictEqual(old?.stats, { monsterXp: 0, kills: 0, deaths: 0 }, "conta antiga: contadores zerados");
  });

  it("recuperar senha ([INFRA-13]): acha por username/e-mail, guarda o código e a senha nova derruba as sessões", async () => {
    assert.ok(store);
    const created = await store.register("Rita_Reset", "Rita@Reset.com", "senha-antiga-1");
    assert.ok(created.ok);
    const target = await store.findForReset("RITA@reset.com");
    assert.deepStrictEqual(target, { playerId: created.account.playerId, username: "Rita_Reset", email: "rita@reset.com", reset: null });
    const record = { codeHash: "abc", expiresAt: 10, attempts: 1, sentAt: 5 };
    await store.saveReset(created.account.playerId, record);
    assert.deepStrictEqual((await store.findForReset("rita_reset"))?.reset, record);
    await store.setPassword(created.account.playerId, "senha-nova-123");
    assert.strictEqual(await store.resume(created.sessionToken), null, "sessão encerrada");
    assert.strictEqual(await store.login("rita_reset", "senha-antiga-1"), null);
    assert.ok(await store.login("rita_reset", "senha-nova-123"));
    assert.strictEqual((await store.findForReset("rita_reset"))?.reset, null, "código apagado");
    assert.strictEqual(await store.findForReset("ninguem"), null);
  });

  it("migração ([JOGO-38]): conta antiga ganha nameKeys, o patara vira admin e o índice único existe", async () => {
    assert.ok(store);
    const client: MongoClient = new MongoClient(TEST_MONGO_URL);
    await client.connect();
    try {
      const accounts = client.db().collection("accounts");
      await accounts.insertOne({ playerId: "legado01", username: "Patara", usernameKey: "patara", emailKey: "p@legado.com", passwordHash: "x", sessionHashes: [] });
      const again: MongoAccountStore = await MongoAccountStore.connect(TEST_MONGO_URL);
      await again.close();
      const doc = await accounts.findOne({ playerId: "legado01" });
      assert.deepStrictEqual(doc?.["nameKeys"], [{ key: "patara", username: "Patara", until: null }]);
      assert.strictEqual(doc?.["admin"], true);
      const indexes = await accounts.indexes();
      assert.ok(indexes.some((index) => index.unique === true && "nameKeys.key" in index.key));
    } finally {
      await client.close();
    }
  });

  it("troca atômica: reserva válida recusa, vencida libera; saldo e espera no filtro", async () => {
    assert.ok(store);
    const a = await store.register("Ana_Mongo", "ana@mongo.com", "senha-1234");
    const b = await store.register("Bia_Mongo", "bia@mongo.com", "senha-1234");
    assert.ok(a.ok && b.ok);
    const rich = { ...EMPTY_PREMIUM, diamonds: 1000 };
    await store.savePremium(a.account.playerId, rich);
    await store.savePremium(b.account.playerId, rich);
    const now: number = Date.now();
    const charged = { ...EMPTY_PREMIUM, diamonds: 700 };
    const renamed = await store.renameAccount(a.account.playerId, { username: "Ana_Nova", price: 300, premium: charged, nowMs: now, ignoreCooldown: false });
    assert.ok(renamed.ok);
    assert.deepStrictEqual(
      await store.renameAccount(b.account.playerId, { username: "ana_mongo", price: 300, premium: charged, nowMs: now, ignoreCooldown: false }),
      { ok: false, reason: "username_reserved" },
    );
    assert.deepStrictEqual(await store.register("ANA_MONGO", "outra@mongo.com", "senha-1234"), { ok: false, reason: "username_taken" });
    const later: number = now + NAME_RESERVATION_MS + 1000;
    const taken = await store.renameAccount(b.account.playerId, { username: "Ana_Mongo", price: 300, premium: charged, nowMs: later, ignoreCooldown: false });
    assert.ok(taken.ok, "reserva vencida é liberada");
    assert.deepStrictEqual(
      await store.renameAccount(a.account.playerId, { username: "Ana_Outra", price: 300, premium: charged, nowMs: now + 1000, ignoreCooldown: false }),
      { ok: false, reason: "rename_cooldown" },
    );
    assert.deepStrictEqual(
      await store.renameAccount(a.account.playerId, { username: "Ana_Rica", price: 5000, premium: charged, nowMs: now + RENAME_COOLDOWN_MS + 1, ignoreCooldown: false }),
      { ok: false, reason: "not_enough_diamonds" },
    );
    const login = await store.login("ana_nova", "senha-1234");
    assert.strictEqual(login?.account.premium.diamonds, 700, "recusas não cobram");
    assert.deepStrictEqual(login?.account.nameHistory, [{ username: "Ana_Mongo", until: now }]);
  });
});
