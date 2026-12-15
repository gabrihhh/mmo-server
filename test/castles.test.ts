import assert from "assert";

import { CASTLE_CHEST, CASTLE_FLAG } from "../src/castles/castleLayout.js";
import { CASTLE_PAYOUT_MS, CASTLE_TAX, Castles, readCastleRecord, type CastleRecord } from "../src/castles/castles.js";
import { InMemoryAccountStore } from "../src/accounts/AccountStore.js";
import { GameServer } from "../src/GameServer.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import type { GuildRecord } from "../src/social/guilds.js";
import { Zone, type DummyConfig, type ZoneConfig, type ZoneMember } from "../src/zones/Zone.js";
import { hpIn, keepAttacking } from "./helpers.js";

/** Castelos com o gravador anotando o último registro de cada mapa e o relógio desde `t0`. */
function setup(): { castles: Castles; saved: Map<string, CastleRecord>; saves: () => number } {
  const saved: Map<string, CastleRecord> = new Map();
  let count = 0;
  const castles = new Castles({
    save: (record): void => {
      saved.set(record.mapId, record);
      count++;
    },
  });
  castles.load([], ["campina", "bosque"]);
  castles.start(0);
  return { castles, saved, saves: (): number => count };
}

describe("Castles (dono, taxa, relógio e baú)", () => {
  it("taxa só com dono; o cavaleiro entra igual; valor arredondado", () => {
    const { castles } = setup();
    assert.strictEqual(castles.addTax("campina", 100), 0, "sem dono não acumula");
    assert.strictEqual(castles.treasury("campina"), 0);
    castles.setOwner("campina", "g1");
    assert.strictEqual(castles.addTax("campina", 100), Math.round(100 * CASTLE_TAX));
    castles.addTax("campina", 7); // 1,4 → 1
    assert.strictEqual(castles.treasury("campina"), 21);
    assert.strictEqual(castles.addTax("bosque", 100), 0, "outro mapa continua sem dono");
    assert.strictEqual(castles.addTax("nao_existe", 100), 0);
  });

  it("a cada 3 h fixas o cofre vira uma bolsa com o valor exato; sem gold não há bolsa; as bolsas acumulam", () => {
    const { castles } = setup();
    castles.setOwner("campina", "g1");
    castles.addTax("campina", 500); // 100
    assert.deepStrictEqual(castles.tick(CASTLE_PAYOUT_MS - 1), [], "ainda não deu 3 h");
    assert.deepStrictEqual(castles.tick(CASTLE_PAYOUT_MS), ["campina"]);
    assert.deepStrictEqual(castles.chestBags("campina"), [100]);
    assert.strictEqual(castles.treasury("campina"), 0, "cofre zerou");
    assert.deepStrictEqual(castles.tick(2 * CASTLE_PAYOUT_MS), [], "sem gold: nenhuma bolsa vazia");
    castles.addTax("campina", 250); // 50
    castles.tick(3 * CASTLE_PAYOUT_MS);
    assert.deepStrictEqual(castles.chestBags("campina"), [100, 50], "acumulam");
    // Servidor parado por muito tempo: o horário fixo não atrasa, e só o primeiro tem gold.
    castles.addTax("campina", 50); // 10
    assert.deepStrictEqual(castles.tick(10 * CASTLE_PAYOUT_MS), ["campina"]);
    assert.deepStrictEqual(castles.chestBags("campina"), [100, 50, 10]);
  });

  it("troca de dono mantém cofre e bolsas; sem dono não acumula mais", () => {
    const { castles } = setup();
    castles.setOwner("campina", "g1");
    castles.addTax("campina", 100);
    castles.tick(CASTLE_PAYOUT_MS);
    castles.addTax("campina", 50);
    castles.setOwner("campina", "g2");
    assert.strictEqual(castles.owner("campina"), "g2");
    assert.strictEqual(castles.treasury("campina"), 10);
    assert.deepStrictEqual(castles.chestBags("campina"), [20]);
    assert.deepStrictEqual(castles.onGuildRemoved("g2"), ["campina"]);
    assert.strictEqual(castles.owner("campina"), null);
    assert.strictEqual(castles.addTax("campina", 100), 0, "sem dono: sem taxa");
    assert.strictEqual(castles.treasury("campina"), 10, "o que já tinha fica guardado");
    assert.deepStrictEqual(castles.onGuildRemoved("g2"), []);
  });

  it("baú: só a guilda dona, uma bolsa por vez, a mais antiga primeiro", () => {
    const { castles } = setup();
    castles.setOwner("campina", "g1");
    castles.addTax("campina", 100);
    castles.tick(CASTLE_PAYOUT_MS);
    castles.addTax("campina", 50);
    castles.tick(2 * CASTLE_PAYOUT_MS);
    assert.deepStrictEqual(castles.takeBag("campina", "p1", "g2"), { ok: false, reason: "not_owner" });
    assert.deepStrictEqual(castles.takeBag("campina", "p1", null), { ok: false, reason: "not_owner" });
    assert.deepStrictEqual(castles.takeBag("campina", "p1", "g1"), { ok: true, gold: 20 });
    assert.deepStrictEqual(castles.takeBag("campina", "p1", "g1"), { ok: false, reason: "busy" }, "uma por vez");
    assert.deepStrictEqual(castles.takeBag("campina", "p2", "g1"), { ok: true, gold: 10 }, "outro membro leva a próxima");
    assert.deepStrictEqual(castles.takeBag("campina", "p3", "g1"), { ok: false, reason: "empty" });
    castles.release("p1");
    assert.deepStrictEqual(castles.takeBag("campina", "p1", "g1"), { ok: false, reason: "empty" }, "livre, mas o baú acabou");
  });

  it("grava na hora o que importa e em lote a taxa", () => {
    const { castles, saved, saves } = setup();
    castles.setOwner("campina", "g1");
    assert.strictEqual(saved.get("campina")?.ownerGuildId, "g1");
    const before = saves();
    castles.addTax("campina", 100);
    castles.addTax("campina", 100);
    assert.strictEqual(saves(), before, "taxa só vai no flush");
    castles.flush();
    assert.strictEqual(saved.get("campina")?.treasury, 40);
    castles.flush();
    assert.strictEqual(saves(), before + 1, "nada novo: nada gravado");
  });

  it("reinício: bolsa levada ou solta (em trânsito) volta ao baú com o valor exato", () => {
    const { castles, saved } = setup();
    castles.setOwner("campina", "g1");
    castles.addTax("campina", 100);
    castles.tick(CASTLE_PAYOUT_MS);
    castles.addTax("campina", 150);
    castles.tick(2 * CASTLE_PAYOUT_MS);
    assert.deepStrictEqual(castles.takeBag("campina", "p1", "g1"), { ok: true, gold: 20 });
    const onDisk = saved.get("campina");
    assert.deepStrictEqual(onDisk?.inTransit, [20], "gravada em trânsito");
    // Servidor desligou e ligou: lê o que estava no banco.
    const again = setup();
    again.castles.load(onDisk === undefined ? [] : [onDisk], ["campina", "bosque"]);
    assert.deepStrictEqual(again.castles.chestBags("campina"), [30, 20], "voltou ao baú, valor exato");
    assert.deepStrictEqual(again.saved.get("campina")?.inTransit, []);
    assert.strictEqual(again.castles.owner("campina"), "g1");
    // Entregue no lobby: sai do trânsito de vez.
    castles.settle("campina", 20);
    assert.deepStrictEqual(saved.get("campina")?.inTransit, []);
  });

  it("admin: põe ouro no cofre e vira a bolsa agora, sem mexer no relógio de 3 h", () => {
    const { castles } = setup();
    assert.strictEqual(castles.adminAddTreasury("campina", 5000), 5000);
    assert.strictEqual(castles.adminAddTreasury("campina", 100), 5100);
    assert.strictEqual(castles.adminAddTreasury("nada", 100), null);
    assert.strictEqual(castles.adminAddTreasury("campina", -5), null);
    assert.strictEqual(castles.adminPayoutNow("campina"), 5100);
    assert.deepStrictEqual(castles.chestBags("campina"), [5100]);
    assert.strictEqual(castles.treasury("campina"), 0);
    assert.strictEqual(castles.adminPayoutNow("campina"), null, "cofre vazio");
    // O relógio de 3 h segue o dele: nada novo no primeiro horário.
    assert.deepStrictEqual(castles.tick(CASTLE_PAYOUT_MS), []);
  });

  it("lê o registro do banco com tolerância a lixo", () => {
    assert.strictEqual(readCastleRecord(null), null);
    assert.strictEqual(readCastleRecord({ mapId: "" }), null);
    assert.deepStrictEqual(readCastleRecord({ mapId: "x", ownerGuildId: 5, treasury: -3, bags: [1, "a", 0, 2], inTransit: "no" }), {
      mapId: "x",
      ownerGuildId: null,
      treasury: 0,
      bags: [1, 2],
      inTransit: [],
    });
  });
});

describe("castelo no GameServer (captura, taxa, guilda apagada, reinício)", () => {
  class Member implements ZoneMember {
    readonly name: string;
    constructor(readonly id: string) {
      this.name = id;
    }
    send(): void {}
    onProgress(): void {}
  }
  const LETHAL: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), damage: 99999, castTime: 0.05, cooldown: 0.05 };
  const STATS = { level: 4, xp: 0, gold: 0 };
  const guildRecord = (id: string): GuildRecord => ({
    id,
    name: `Guilda ${id}`,
    tag: id.toUpperCase().slice(0, 3).padEnd(3, "X"),
    description: "",
    createdAt: 1,
    members: [{ id: `${id}_leader`, name: `${id}_leader`, role: "leader", joinedAt: 1 }],
    requests: [],
  });
  const knight = (id: string, x: number, z: number): DummyConfig => ({
    id,
    name: id,
    kind: "knight",
    x,
    z,
    level: 1,
    maxHp: 100,
    damageMultiplier: 1,
    respawnSeconds: Number.POSITIVE_INFINITY,
    body: "male",
    behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 1, leashRadius: 5, speed: 3 },
  });
  const config = (): ZoneConfig => ({
    id: "campina",
    halfSize: 75,
    maxPlayers: 10,
    spawnRadius: 0,
    pvp: true,
    dummies: [knight("k1", 15, 15)],
    castle: { flag: CASTLE_FLAG, chest: CASTLE_CHEST, knightIds: ["k1"] },
  });

  it("captura grava o dono; matar o cavaleiro paga a taxa; guilda apagada deixa sem dono; reinício devolve o dono", async () => {
    const accounts = new InMemoryAccountStore();
    await accounts.saveGuild(guildRecord("g1"));
    const server = new GameServer({ accounts, log: false, zones: [config()] });
    await server.listen(0);
    try {
      const zone: Zone | undefined = server.getZone("campina");
      assert.ok(zone !== undefined);
      assert.strictEqual(server.castleRecord("campina")?.ownerGuildId, null);
      // A guilda g1 mata o cavaleiro e captura a bandeira.
      zone.join(new Member("a"), { x: 14.2, y: 0, z: 15, rotY: 0 }, LETHAL, new Map(), undefined, 0, STATS);
      zone.setGuild("a", { id: "g1", tag: "G1X" });
      keepAttacking(zone, "a", "k1");
      for (let i = 0; i < 20 && hpIn(zone, "k1") > 0; i++) zone.tick();
      keepAttacking(zone, "a", null);
      assert.strictEqual(hpIn(zone, "k1"), 0);
      zone.leave("a");
      zone.join(new Member("b"), { x: 0.2, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 0, STATS);
      zone.setGuild("b", { id: "g1", tag: "G1X" });
      assert.strictEqual(zone.castleCaptureStart("b"), "ok");
      for (let i = 0; i < 31 * 30; i++) zone.tick();
      assert.strictEqual(server.castleRecord("campina")?.ownerGuildId, "g1", "o GameServer gravou o dono");
      assert.strictEqual(zone.castleOwner, "g1");
      // Cavaleiro renasceu: matar de novo paga a taxa ao cofre (a guilda dona não o ataca; outro jogador mata).
      zone.join(new Member("c"), { x: 14.2, y: 0, z: 15, rotY: 0 }, LETHAL, new Map(), undefined, 0, STATS);
      keepAttacking(zone, "c", "k1");
      for (let i = 0; i < 20 && hpIn(zone, "k1") > 0; i++) zone.tick();
      keepAttacking(zone, "c", null);
      assert.ok((server.castleRecord("campina")?.treasury ?? 0) > 0, "taxa do cavaleiro entrou no cofre");
    } finally {
      await server.close();
    }
    // Fechar gravou a taxa; ligar de novo lê dono e cofre.
    const saved = await accounts.loadCastles();
    assert.strictEqual(saved.find((c) => c.mapId === "campina")?.ownerGuildId, "g1");
    assert.ok((saved.find((c) => c.mapId === "campina")?.treasury ?? 0) > 0);
    const second = new GameServer({ accounts, log: false, zones: [config()] });
    await second.listen(0);
    try {
      assert.strictEqual(second.getZone("campina")?.castleOwner, "g1", "dono volta ao ligar");
    } finally {
      await second.close();
    }
    // Guilda que não existe mais: o dono guardado cai.
    await accounts.deleteGuild("g1");
    const third = new GameServer({ accounts, log: false, zones: [config()] });
    await third.listen(0);
    try {
      assert.strictEqual(third.getZone("campina")?.castleOwner, null);
      assert.strictEqual(third.castleRecord("campina")?.ownerGuildId, null);
      assert.ok((third.castleRecord("campina")?.treasury ?? 0) > 0, "cofre guardado");
    } finally {
      await third.close();
    }
  });
});
