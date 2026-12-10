import assert from "assert";

import { InMemoryAccountStore, isTicketStaff, type RenameRequest } from "../src/accounts/AccountStore.js";
import { NAME_RESERVATION_MS, RENAME_COOLDOWN_MS } from "../src/accounts/names.js";
import { EMPTY_PREMIUM, type PremiumState } from "../src/premium/premium.js";

/** Troca de nome no armazenamento ([JOGO-38]): atômica, reserva, espera, admin por playerId. */

const PASSWORD = "senha-forte-123";
const NOW = 2_000_000_000_000;

/** Pedido de troca para [username] com saldo [diamonds] já cobrado (300). */
const request = (username: string, diamonds: number, nowMs: number = NOW, ignoreCooldown: boolean = false): RenameRequest => {
  const premium: PremiumState = { ...EMPTY_PREMIUM, diamonds: diamonds - 300 };
  return { username, price: 300, premium, nowMs, ignoreCooldown };
};

describe("troca de nome no armazenamento", () => {
  let store: InMemoryAccountStore;
  let me: string;

  beforeEach(async () => {
    store = new InMemoryAccountStore();
    const reg = await store.register("Gabriel", "g@teste.com", PASSWORD);
    assert.ok(reg.ok);
    me = reg.account.playerId;
    await store.savePremium(me, { ...EMPTY_PREMIUM, diamonds: 1000 });
  });

  it("grava nome, chave, renamedAt, histórico e premium juntos; login pelo novo, não pelo antigo", async () => {
    const result = await store.renameAccount(me, request("Gabi", 1000));
    assert.ok(result.ok);
    assert.strictEqual(result.username, "Gabi");
    const login = await store.login("gabi", PASSWORD);
    assert.ok(login !== null);
    assert.strictEqual(login.account.username, "Gabi");
    assert.strictEqual(login.account.premium.diamonds, 700);
    assert.strictEqual(login.account.renamedAt, NOW);
    assert.deepStrictEqual(login.account.nameHistory, [{ username: "Gabriel", until: NOW }]);
    assert.strictEqual(await store.login("Gabriel", PASSWORD), null, "o nome antigo não entra na conta");
  });

  it("nome em uso ou reservado por outro: recusa e nada é cobrado", async () => {
    const other = await store.register("Outro", "o@teste.com", PASSWORD);
    assert.ok(other.ok);
    assert.deepStrictEqual(await store.renameAccount(me, request("OUTRO", 1000)), { ok: false, reason: "username_taken" });
    await store.savePremium(other.account.playerId, { ...EMPTY_PREMIUM, diamonds: 1000 });
    assert.ok((await store.renameAccount(other.account.playerId, request("Livre", 1000))).ok);
    assert.deepStrictEqual(await store.renameAccount(me, request("outro", 1000)), { ok: false, reason: "username_reserved" });
    const still = await store.login("Gabriel", PASSWORD);
    assert.strictEqual(still?.account.premium.diamonds, 1000);
  });

  it("reserva vencida de outro é liberada; cadastro com nome reservado é recusado", async () => {
    const other = await store.register("Outro", "o@teste.com", PASSWORD);
    assert.ok(other.ok);
    await store.savePremium(other.account.playerId, { ...EMPTY_PREMIUM, diamonds: 1000 });
    assert.ok((await store.renameAccount(other.account.playerId, request("Livre", 1000))).ok);
    assert.deepStrictEqual(await store.register("outro", "x@teste.com", PASSWORD), { ok: false, reason: "username_taken" });
    const later: number = NOW + NAME_RESERVATION_MS + 1;
    assert.ok((await store.renameAccount(me, request("Outro", 1000, later))).ok, "depois de 30 dias o nome fica livre");
  });

  it("espera de 30 dias e saldo conferidos no banco; volta ao próprio nome ignora a espera", async () => {
    assert.ok((await store.renameAccount(me, request("Gabi", 1000))).ok);
    assert.deepStrictEqual(await store.renameAccount(me, request("Outra", 700, NOW + 1000)), { ok: false, reason: "rename_cooldown" });
    assert.ok((await store.renameAccount(me, request("Gabriel", 700, NOW + 1000, true))).ok, "volta sem espera");
    const expensive: RenameRequest = { ...request("Rica", 9999, NOW + RENAME_COOLDOWN_MS + 2000), price: 5000 };
    assert.deepStrictEqual(await store.renameAccount(me, expensive), { ok: false, reason: "not_enough_diamonds" }, "saldo guardado (400) < preço");
  });

  it("admin preso ao playerId: trocar o nome não dá nem tira", async () => {
    store.setAdmin(me, true);
    assert.ok((await store.renameAccount(me, request("Gabi", 1000))).ok);
    const login = await store.login("Gabi", PASSWORD);
    assert.ok(login !== null && isTicketStaff(login.account));
    const other = await store.register("Patarinha", "p@teste.com", PASSWORD);
    assert.ok(other.ok && !other.account.admin);
  });

  it("nameHistoriesOf devolve os nomes antigos (para a equipe)", async () => {
    assert.ok((await store.renameAccount(me, request("Gabi", 1000))).ok);
    const histories = await store.nameHistoriesOf([me, "ninguem"]);
    assert.deepStrictEqual([...histories.entries()], [[me, ["Gabriel"]]]);
  });
});
