import assert from "assert";

import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore, type Account } from "../src/accounts/AccountStore.js";
import type { Inventory } from "../src/items/inventory.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import type { PremiumState } from "../src/premium/premium.js";
import { TestClient, sleep, type ReceivedMessage, ZONES_WITH_FAKES } from "./helpers.js";

/**
 * Loja premium pela rede ([JOGO-27]): compra de teste de pacote, produtos, histórico, servidor sem compra de teste,
 * Vitrine, preço esperado (`premium_price_changed`), trava de compra, convidado e +10 mochila.
 */

const PASSWORD = "senha-forte-123";

/** Store que demora para gravar a compra (para testar a trava de uma compra por vez). */
class SlowStore extends InMemoryAccountStore {
  override async savePurchase(playerId: string, premium: PremiumState, inventory: Inventory): Promise<void> {
    await sleep(300);
    await super.savePurchase(playerId, premium, inventory);
  }
}

/** Preço agora de [productId] na mensagem `premium` (com o desconto da Vitrine, se houver). */
function priceIn(premium: ReceivedMessage, productId: string): number {
  const products: unknown = premium.data["products"];
  assert.ok(Array.isArray(products));
  const found: unknown = products.find((p: unknown) => typeof p === "object" && p !== null && Reflect.get(p, "id") === productId);
  const price: unknown = typeof found === "object" && found !== null ? Reflect.get(found, "price") : undefined;
  assert.ok(typeof price === "number", `preço de ${productId}`);
  return price;
}

describe("Loja premium pela rede (premium_*)", () => {
  let server: GameServer;
  let store: InMemoryAccountStore;
  let port: number;
  const clients: TestClient[] = [];

  async function start(testPurchases: boolean, accounts: InMemoryAccountStore = new InMemoryAccountStore()): Promise<void> {
    store = accounts;
    server = new GameServer({ accounts: store, heartbeatIntervalMs: 100, log: false, zones: ZONES_WITH_FAKES, testPurchases });
    port = await server.listen(0);
  }

  /** Cadastra e devolve o cliente autenticado (sem entrar na zona: a Loja abre de qualquer lugar). */
  async function ready(username: string, email: string = `${username}@teste.com`): Promise<{ client: TestClient; token: string }> {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username, email, password: PASSWORD });
    const ok: ReceivedMessage = await client.next("auth_ok");
    const token: unknown = ok.data["sessionToken"];
    assert.ok(typeof token === "string");
    // Logo depois de autenticar vem o estado da Loja (saldo 0).
    assert.strictEqual((await client.next("premium")).data["diamonds"], 0);
    return { client, token };
  }

  async function saved(token: string): Promise<Account> {
    const account: Account | null = await store.resume(token);
    assert.ok(account !== null);
    return account;
  }

  /** Compra o pacote de teste [packId] e devolve o `premium` novo. */
  async function pack(client: TestClient, packId: string): Promise<ReceivedMessage> {
    client.send("premium_pack", { packId });
    await client.next("premium_result");
    return client.next("premium");
  }

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  it("compra de teste dá Diamantes (1ª em dobro), compra produtos pelo preço mostrado, salva e mostra o histórico", async () => {
    await start(true);
    const { client, token } = await ready("Rico");
    client.send("premium_open", {});
    const open: ReceivedMessage = await client.next("premium");
    assert.strictEqual(open.data["diamonds"], 0);
    assert.strictEqual(open.data["testPurchases"], true);
    assert.ok(Array.isArray(open.data["products"]) && open.data["products"].length > 0);

    client.send("premium_pack", { packId: "diamonds_1300" });
    const result: ReceivedMessage = await client.next("premium_result");
    assert.strictEqual(result.data["diamonds"], 2600);
    const rich: ReceivedMessage = await client.next("premium");
    assert.strictEqual(rich.data["diamonds"], 2600);

    const tabPrice: number = priceIn(rich, "storage_tab");
    client.send("premium_buy", { productId: "storage_tab", expectedPrice: tabPrice });
    assert.strictEqual((await client.next("premium_result")).data["diamonds"], tabPrice);
    const afterTab: ReceivedMessage = await client.next("premium");
    assert.strictEqual(afterTab.data["diamonds"], 2600 - tabPrice);

    const vipPrice: number = priceIn(afterTab, "vip_30d");
    client.send("premium_buy", { productId: "vip_30d", expectedPrice: vipPrice });
    assert.strictEqual((await client.next("premium_result")).data["id"], "vip_30d");
    const afterVip: ReceivedMessage = await client.next("premium");
    assert.strictEqual(afterVip.data["diamonds"], 2600 - tabPrice - vipPrice);
    assert.ok(typeof afterVip.data["vipSeconds"] === "number" && afterVip.data["vipSeconds"] > 29 * 24 * 3600);
    await sleep(50);
    const account: Account = await saved(token);
    assert.strictEqual(account.premium.diamonds, 2600 - tabPrice - vipPrice);
    assert.strictEqual(account.inventory.storageTabs, 1, "a aba comprada com Diamantes soma no Armazém");

    client.send("premium_history", {});
    const history: ReceivedMessage = await client.next("premium_history_list");
    const entries: unknown = history.data["entries"];
    assert.ok(Array.isArray(entries));
    assert.deepStrictEqual(entries.map((e: unknown) => (typeof e === "object" && e !== null ? Reflect.get(e, "diamonds") : null)), [-vipPrice, -tabPrice, 2600]);
  });

  it("sem a compra de teste ligada, pacote é recusado", async () => {
    await start(false);
    const { client } = await ready("Pobre");
    client.send("premium_pack", { packId: "diamonds_100" });
    assert.strictEqual((await client.next("error")).data["code"], "purchases_unavailable");
  });

  it("premium traz a Vitrine igual para dois jogadores e os produtos com preço cheio e desconto", async () => {
    await start(true);
    const a = await ready("Primeiro");
    const b = await ready("Segundo");
    a.client.send("premium_open", {});
    b.client.send("premium_open", {});
    const pa: ReceivedMessage = await a.client.next("premium");
    const pb: ReceivedMessage = await b.client.next("premium");
    const showcase: unknown = pa.data["showcase"];
    assert.ok(typeof showcase === "object" && showcase !== null);
    const daily: unknown = Reflect.get(showcase, "daily");
    assert.ok(Array.isArray(daily) && daily.length === 3);
    assert.notStrictEqual(Reflect.get(showcase, "banner"), null);
    const ids = (value: unknown): unknown =>
      typeof value === "object" && value !== null ? [Reflect.get(Reflect.get(value, "banner") ?? {}, "productId"), ...(Reflect.get(value, "daily") ?? [])] : null;
    assert.deepStrictEqual(JSON.stringify(ids(pb.data["showcase"])), JSON.stringify(ids(showcase)));
    const products: unknown = pa.data["products"];
    assert.ok(Array.isArray(products));
    for (const product of products) {
      const price: unknown = Reflect.get(product, "price");
      const base: unknown = Reflect.get(product, "basePrice");
      const discount: unknown = Reflect.get(product, "discount");
      assert.ok(typeof price === "number" && typeof base === "number" && typeof discount === "number");
      assert.strictEqual(price, Math.floor((base * (100 - discount)) / 100));
    }
    assert.ok(!products.some((p: unknown) => Reflect.get(p ?? {}, "id") === "skin_set_knight"), "skin sem modelo não aparece");
  });

  it("preço esperado diferente: premium_price_changed e nada cobrado; com o certo, cobra", async () => {
    await start(true);
    const { client } = await ready("Atento");
    const rich: ReceivedMessage = await pack(client, "diamonds_600");
    const price: number = priceIn(rich, "upgrade_stone");
    client.send("premium_buy", { productId: "upgrade_stone", expectedPrice: price + 7 });
    const refreshed: ReceivedMessage = await client.next("premium");
    assert.strictEqual(refreshed.data["diamonds"], 1200, "nada cobrado");
    assert.deepStrictEqual((await client.next("premium_price_changed")).data, { productId: "upgrade_stone", price });
    client.send("premium_buy", { productId: "upgrade_stone", expectedPrice: price });
    await client.next("premium_result");
    assert.strictEqual((await client.next("premium")).data["diamonds"], 1200 - price);
  });

  it("uma compra por vez: a segunda durante a primeira recebe purchase_pending", async () => {
    await start(true, new SlowStore());
    const { client } = await ready("Apressado");
    const rich: ReceivedMessage = await pack(client, "diamonds_600");
    client.send("premium_buy", { productId: "bag_slots", expectedPrice: priceIn(rich, "bag_slots") });
    client.send("premium_buy", { productId: "upgrade_stone", expectedPrice: priceIn(rich, "upgrade_stone") });
    assert.strictEqual((await client.next("error")).data["code"], "purchase_pending");
    await client.next("premium_result");
  });

  it("convidado: a Loja abre com guest e recusa compra, troca de nome e Guarda-roupa", async () => {
    await start(true);
    const { client } = await ready("Convidado_4321", "c4321@convidado.local");
    client.send("premium_open", {});
    assert.strictEqual((await client.next("premium")).data["guest"], true);
    client.send("premium_buy", { productId: "vip_30d", expectedPrice: 300 });
    assert.strictEqual((await client.next("error")).data["code"], "premium_guest");
    client.send("premium_rename", { username: "NomeNovo", expectedPrice: 300 });
    assert.strictEqual((await client.next("error")).data["code"], "premium_guest");
    client.send("wardrobe_set", { kind: "aura", set: null, cosmeticId: null });
    assert.strictEqual((await client.next("error")).data["code"], "premium_guest");
    client.send("premium_pack", { packId: "diamonds_100" });
    assert.strictEqual((await client.next("error")).data["code"], "premium_guest");
  });

  it("+10 mochila: inventário com 40 espaços, salvo; a segunda compra é already_owned", async () => {
    await start(true);
    const { client, token } = await ready("Mochileiro");
    const rich: ReceivedMessage = await pack(client, "diamonds_600");
    const price: number = priceIn(rich, "bag_slots");
    client.send("premium_buy", { productId: "bag_slots", expectedPrice: price });
    await client.next("premium_result");
    const after: ReceivedMessage = await client.next("premium");
    assert.strictEqual(after.data["diamonds"], 1200 - price);
    assert.strictEqual(after.data["bagSlots"], 10);
    await client.nextMatching("inventory", (m) => m.data["bagCapacity"] === 40);
    client.send("premium_buy", { productId: "bag_slots", expectedPrice: priceIn(after, "bag_slots") });
    assert.strictEqual((await client.next("error")).data["code"], "already_owned");
    await sleep(50);
    assert.strictEqual((await saved(token)).inventory.bagSlots, 10);
  });
});
