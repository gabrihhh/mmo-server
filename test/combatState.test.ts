import assert from "assert";

import { COMBAT_SECONDS, Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { GameServer } from "../src/GameServer.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { PROTOCOL_VERSION } from "../src/net/protocol.js";
import { SnapshotView, TestClient, strike, type ReceivedMessage } from "./helpers.js";

/** Membro falso que monta o estado dos snapshots (para ler o `me`). */
class Member implements ZoneMember {
  readonly name: string;
  last: Record<string, unknown> = {};
  private readonly snapshots: SnapshotView = new SnapshotView();
  constructor(readonly id: string) {
    this.name = id;
  }
  send(text: string): void {
    const decoded: unknown = JSON.parse(text);
    if (typeof decoded !== "object" || decoded === null || !("type" in decoded) || !("data" in decoded)) return;
    if (decoded.type !== "snapshot" || typeof decoded.data !== "object" || decoded.data === null) return;
    this.last = this.snapshots.apply(Object.fromEntries(Object.entries(decoded.data)));
  }
  /** `me.combat` do último estado (NaN = não veio). */
  combat(): number {
    const me: unknown = this.last["me"];
    if (typeof me !== "object" || me === null || !("combat" in me) || typeof me.combat !== "number") return NaN;
    return me.combat;
  }
}

/** Espada do teste: alcance folgado e golpe rápido. */
const SWORD: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), id: "sword_attack", range: 2.5, cooldown: 1, castTime: 0.5, damage: 10 };

/** Zumbi parado e sem dano (só para apanhar). */
const ZOMBIE: DummyConfig = {
  id: "zumbi",
  name: "Zumbi",
  x: 0,
  z: -2,
  level: 0,
  maxHp: 5000,
  respawnSeconds: 60,
  damageMultiplier: 0,
  body: "zombie",
  behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 0, leashRadius: 40, speed: 0 },
};

function zone(dummies: DummyConfig[]): Zone {
  return new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, dummies });
}

function join(z: Zone, id: string, x: number, zPos: number): Member {
  const member = new Member(id);
  z.join(member, { x, y: 0, z: zPos, rotY: 0 }, SWORD);
  return member;
}

describe("estado Em combate ([JOGO-33])", () => {
  it("bater num monstro põe em combate por COMBAT_SECONDS (me.combat)", () => {
    const z = zone([ZOMBIE]);
    const a = join(z, "a", 0, 0);
    z.tick();
    assert.strictEqual(z.inCombat("a"), false);
    assert.strictEqual(a.combat(), 0);
    assert.deepStrictEqual(strike(z, "a", "zumbi"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("a"), true);
    assert.strictEqual(a.combat(), COMBAT_SECONDS);
  });

  it("boneco de treino não põe em combate", () => {
    const z = zone([{ id: "boneco", name: "Boneco", x: 0, z: -2 }]);
    join(z, "a", 0, 0);
    assert.deepStrictEqual(strike(z, "a", "boneco"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("a"), false);
  });

  it("PvP: quem bate e quem apanha ficam em combate; sem novo golpe, acaba depois de COMBAT_SECONDS", () => {
    const z = zone([]);
    const a = join(z, "a", 0, 0);
    join(z, "b", 0, -2);
    assert.deepStrictEqual(strike(z, "a", "b"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("a"), true);
    assert.strictEqual(z.inCombat("b"), true);
    for (let i = 0; i < COMBAT_SECONDS * TICK_RATE_HZ; i++) z.tick();
    assert.strictEqual(z.inCombat("a"), false, "acabou depois do tempo");
    assert.strictEqual(z.inCombat("b"), false);
    assert.strictEqual(a.combat(), 0);
  });

  it("o monstro com quem lutava morreu: sai do combate na hora, sem esperar COMBAT_SECONDS", () => {
    const z = zone([{ ...ZOMBIE, maxHp: 5 }]);
    const a = join(z, "a", 0, 0);
    assert.deepStrictEqual(strike(z, "a", "zumbi"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("a"), false, "o golpe matou o único inimigo");
    assert.strictEqual(a.combat(), 0);
  });

  it("lutando com 2 monstros: só sai quando os 2 morrerem", () => {
    const z = zone([
      { ...ZOMBIE, id: "fraco", maxHp: 5 },
      { ...ZOMBIE, id: "forte", x: 2, z: 0, maxHp: 15 },
    ]);
    join(z, "a", 0, 0);
    assert.deepStrictEqual(strike(z, "a", "forte"), { ok: true });
    for (let i = 0; i < 2 * TICK_RATE_HZ; i++) z.tick();
    assert.deepStrictEqual(strike(z, "a", "fraco"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("a"), true, "o forte ainda está vivo");
    for (let i = 0; i < 2 * TICK_RATE_HZ; i++) z.tick();
    assert.deepStrictEqual(strike(z, "a", "forte"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("a"), false, "os 2 morreram");
  });

  it("PvP: o outro jogador saiu da zona → o combate acaba", () => {
    const z = zone([]);
    join(z, "a", 0, 0);
    join(z, "b", 0, -2);
    assert.deepStrictEqual(strike(z, "a", "b"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("a"), true);
    z.leave("b");
    z.tick();
    assert.strictEqual(z.inCombat("a"), false);
  });
});

describe("Em combate pela rede ([JOGO-33])", () => {
  let server: GameServer;
  let port: number;
  const clients: TestClient[] = [];

  beforeEach(async () => {
    // Nasce a 1 m de um zumbi (o soco alcança 1,5 m).
    const dummies: DummyConfig[] = [{ ...ZOMBIE, z: -1 }];
    server = new GameServer({
      accounts: new InMemoryAccountStore(),
      heartbeatIntervalMs: 100,
      log: false,
      zones: [{ id: "luta", halfSize: 50, maxPlayers: 4, spawnRadius: 0, pvp: false, dummies }],
    });
    port = await server.listen(0);
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.socket.terminate();
    await server.close();
  });

  it("depois de bater num zumbi: abrir a loja e o mercado → in_combat; recusar uma troca vale", async () => {
    const client: TestClient = await TestClient.connect(port);
    clients.push(client);
    client.send("register", { version: PROTOCOL_VERSION, username: "Brigao", email: "brigao@teste.com", password: "senha-forte-123" });
    await client.next("auth_ok");
    client.send("choose_body", { body: "female" });
    await client.next("body_chosen");
    client.send("join", { zone: "luta" });
    await client.next("welcome");
    client.send("cast", { abilityId: "punch", targetId: null, x: 0, z: -1, seq: null });
    await client.nextMatching("snapshot", (m: ReceivedMessage) => {
      const me: unknown = m.data["me"];
      return typeof me === "object" && me !== null && "combat" in me && me.combat === COMBAT_SECONDS;
    });
    client.send("shop_open", {});
    const shop: ReceivedMessage = await client.next("error");
    assert.strictEqual(shop.data["code"], "in_combat");
    assert.strictEqual(shop.data["message"], "Você está em combate.");
    client.send("market_mine", {});
    assert.strictEqual((await client.next("error")).data["code"], "in_combat");
    // Recusar (accept: false) não é bloqueado: a resposta é outra recusa (não há pedido), não in_combat.
    client.send("trade_answer", { fromId: "ninguem", accept: false });
    assert.notStrictEqual((await client.next("error")).data["code"], "in_combat");
  });

  it("em combate a vida não regenera; volta a regenerar quando o combate acaba", () => {
    const z = zone([]);
    join(z, "a", 0, 0);
    join(z, "b", 0, -2);
    assert.deepStrictEqual(strike(z, "a", "b"), { ok: true });
    z.tick();
    assert.strictEqual(z.inCombat("b"), true);
    const hurt: number = z.getSnapshot("b")?.hp ?? NaN;
    assert.ok(hurt < (z.getSnapshot("a")?.hp ?? 0), "b apanhou");
    for (let i = 0; i < (COMBAT_SECONDS - 1) * TICK_RATE_HZ; i++) z.tick();
    assert.strictEqual(z.inCombat("b"), true);
    assert.strictEqual(z.getSnapshot("b")?.hp, hurt, "em combate: sem regeneração de vida");
    for (let i = 0; i < 3 * TICK_RATE_HZ; i++) z.tick();
    assert.strictEqual(z.inCombat("b"), false);
    assert.ok((z.getSnapshot("b")?.hp ?? 0) > hurt, "fora de combate: regenera");
  });
});
