import assert from "assert";

import {
  STARTING_PROGRESS,
  addGold,
  addXp,
  goldReward,
  monsterFactor,
  playerFactor,
  xpFactor,
  killsToLevel,
  MONSTER_EDGE,
  readProgress,
  groupXp,
  xpReward,
  xpToNextLevel,
} from "../src/progression/level.js";
import { Zone, type DummyConfig, type ZoneMember } from "../src/zones/Zone.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { PLAYER_MAX_HP, PLAYER_MAX_MANA } from "../src/combat/stats.js";
import type { Progress } from "../src/progression/level.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import { SnapshotView, keepAttacking, strike } from "./helpers.js";
import { NO_EFFECTS, monsterDefense, type AttributeEffects } from "../src/items/attributes.js";

/** Membro falso: guarda o último snapshot e o progresso salvo. */
class Member implements ZoneMember {
  readonly name: string;
  last: Record<string, unknown> = {};
  /** Estado inteiro montado dos snapshots por diferença (como o cliente). */
  private readonly snapshots: SnapshotView = new SnapshotView();
  saved: Progress | null = null;
  constructor(readonly id: string) {
    this.name = id;
  }
  send(text: string): void {
    const decoded: unknown = JSON.parse(text);
    if (typeof decoded !== "object" || decoded === null || !("type" in decoded) || decoded.type !== "snapshot") return;
    if (!("data" in decoded) || typeof decoded.data !== "object" || decoded.data === null) return;
    this.last = this.snapshots.apply(Object.fromEntries(Object.entries(decoded.data)));
  }
  onProgress(progress: Progress): void {
    this.saved = progress;
  }
  me(): Record<string, unknown> {
    const me: unknown = this.last["me"];
    return typeof me === "object" && me !== null ? Object.fromEntries(Object.entries(me)) : {};
  }
  /** Campo `key` da entidade `id` (jogador ou NPC) no último snapshot. */
  field(id: string, key: string): unknown {
    for (const list of [this.last["players"], this.last["npcs"]]) {
      if (!Array.isArray(list)) continue;
      for (const e of list) if (typeof e === "object" && e !== null && "id" in e && e.id === id) return Reflect.get(e, key);
    }
    return undefined;
  }
  events(type: string): Array<Record<string, unknown>> {
    const events: unknown = this.last["events"];
    if (!Array.isArray(events)) return [];
    return events.filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null && Reflect.get(e, "type") === type);
  }
}

/** Ataque de espada só do teste, com os números da antiga espada de treino (saiu do jogo em 2026-11-17). */
const SWORD: AbilityDef = { ...(ITEMS["knight_sword"]?.basicAttack ?? UNARMED_ATTACK), id: "sword_attack", range: 2.5, cooldown: 1, castTime: 1, damage: 10 };

function zombieConfig(kind: "fighter" | "shooter", x: number, z: number, level: number = 1): DummyConfig {
  const fighter: boolean = kind === "fighter";
  return {
    id: "zombie",
    name: "Zumbi",
    x,
    z,
    level,
    maxHp: 100,
    respawnSeconds: 10,
    body: "male",
    behavior: { kind: "zombie", role: fighter ? "melee" : "ranged", attack: fighter ? "zombie_punch" : "zombie_spit", ability: fighter ? "zombie_bash" : "acid_glob", aggroRadius: 8, leashRadius: 20, speed: 3.5 },
  };
}

function zoneWith(dummies: DummyConfig[]): Zone {
  return new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false, dummies });
}

function ticks(zone: Zone, count: number): void {
  for (let i = 0; i < count; i++) zone.tick();
}

describe("evolução (nível e XP)", () => {
  it("começa no nível 0; jogador +1% por nível, monstro 2% acumulando; XP para subir = monstros do seu nível", () => {
    assert.deepStrictEqual(STARTING_PROGRESS, { level: 0, xp: 0, gold: 0 });
    assert.strictEqual(xpFactor(0), 1);
    assert.ok(Math.abs(xpFactor(3) - 1.02 ** 3) < 1e-12);
    // Jogador: 1% da base por nível, sem acumular; monstro: 2% acumulando (e vida +20%).
    assert.strictEqual(playerFactor(0), 1);
    assert.strictEqual(playerFactor(50), 1.5);
    assert.strictEqual(playerFactor(100), 2);
    assert.ok(Math.abs(monsterFactor(10) - 1.02 ** 10) < 1e-12);
    assert.ok(monsterFactor(100) / playerFactor(100) > 3.5, "no nível 100 o monstro já passou muito do jogador");
    assert.strictEqual(MONSTER_EDGE, 1.2);
    // [JOGO-31]: XP de killsToLevel monstros do seu nível (8 no nível 0, cada vez mais) — sem nível máximo.
    assert.strictEqual(killsToLevel(0), 8);
    assert.strictEqual(xpToNextLevel(0), 160); // 8 × 20
    assert.strictEqual(xpToNextLevel(1), 174); // (8 + 0,7) × 20
    assert.ok(Math.abs(xpToNextLevel(50) / xpReward(50) - killsToLevel(50)) < 0.01);
    assert.ok(killsToLevel(100) > killsToLevel(50) && killsToLevel(50) > killsToLevel(20));
    assert.strictEqual(xpReward(1), 20);
    assert.strictEqual(xpReward(3), 20.8); // 20 × 1,02² = 20,808
    assert.ok(xpToNextLevel(60) / xpReward(1) > 60, "no nível 60, zumbi de nível 1 rende pouco");
  });

  it("bônus de grupo: +10% por jogador a mais, para cada um (não divide)", () => {
    assert.strictEqual(groupXp(20, 1), 20);
    assert.strictEqual(groupXp(20, 2), 22);
    assert.strictEqual(groupXp(20, 5), 28);
    assert.strictEqual(groupXp(20, 6), 28, "teto de +40%");
    assert.strictEqual(groupXp(20, 40), 28, "grupo grande não passa do teto");
    assert.strictEqual(groupXp(20, 0), 20, "sem ninguém na lista não tira XP");
  });

  it("addXp sobe de nível e passa a sobra adiante (1 casa); não há nível máximo", () => {
    assert.deepStrictEqual(addXp(STARTING_PROGRESS, 159.9), { level: 0, xp: 159.9, gold: 0 });
    assert.deepStrictEqual(addXp(STARTING_PROGRESS, 165.3), { level: 1, xp: 5.3, gold: 0 });
    assert.deepStrictEqual(addXp(STARTING_PROGRESS, 334), { level: 2, xp: 0, gold: 0 }); // 160 + 174
    assert.ok(addXp({ level: 50, xp: 0, gold: 0 }, 1_000_000).level > 50);
    assert.deepStrictEqual(addXp(STARTING_PROGRESS, -50), STARTING_PROGRESS);
    // 8 zumbis de nível 1 (20 cada) = 160: sobe do 0 para o 1.
    let progress: Progress = STARTING_PROGRESS;
    for (let i = 0; i < 8; i++) progress = addXp(progress, xpReward(1));
    assert.deepStrictEqual(progress, { level: 1, xp: 0, gold: 0 });
  });

  it("readProgress: conta antiga/estragada vira nível 0; XP fora da faixa é limitada; nível alto vale", () => {
    assert.deepStrictEqual(readProgress(undefined), STARTING_PROGRESS);
    assert.deepStrictEqual(readProgress({ level: "3" }), STARTING_PROGRESS);
    assert.deepStrictEqual(readProgress({ level: -1, xp: 5 }), STARTING_PROGRESS);
    assert.deepStrictEqual(readProgress({ level: 3, xp: 40.25, gold: 0 }), { level: 3, xp: 40.3, gold: 0 });
    assert.deepStrictEqual(readProgress({ level: 0, xp: 999999, gold: 0 }), { level: 0, xp: 159.9, gold: 0 });
    assert.deepStrictEqual(readProgress({ level: 999, xp: 10, gold: 0 }), { level: 999, xp: 10, gold: 0 });
  });

  it("o snapshot leva o nível de todos e a XP só no `me`; vida/mana máximas crescem com o nível", () => {
    const zone = zoneWith([]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 0, { level: 10, xp: 12.5, gold: 0 });
    zone.tick();
    assert.strictEqual(a.me()["level"], 10);
    assert.strictEqual(a.me()["xp"], 12.5);
    assert.strictEqual(a.me()["xpNext"], xpToNextLevel(10));
    assert.strictEqual(a.field("a", "level"), 10);
    assert.strictEqual(a.field("a", "xp"), undefined);
    // Jogador nível 10: +1% da base por nível, sem acumular → × 1,1.
    assert.strictEqual(a.field("a", "maxHp"), Math.round(PLAYER_MAX_HP * 1.1 * 10) / 10);
    assert.strictEqual(a.field("a", "maxMana"), Math.round(PLAYER_MAX_MANA * 1.1 * 10) / 10);
  });

  it("multiplicador de dano do monstro vale junto com o nível", () => {
    const zone = zoneWith([{ ...zombieConfig("fighter", 0, -2, 0), damageMultiplier: 0.5 }]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 });
    let damage: Record<string, unknown> | undefined;
    for (let i = 0; i < 100 && damage === undefined; i++) {
      zone.tick();
      damage = a.events("damage").find((e) => e["target"] === "a");
    }
    assert.strictEqual(damage?.["amount"], 7); // Corte em linha 14 × 0,5
  });

  it("monstro cresce 2% acumulando: zumbi nível 3 bate × 1,02³ e tem vida × 1,2 × 1,02³", () => {
    const zone = zoneWith([zombieConfig("fighter", 0, -2, 3)]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 });
    let damage: Record<string, unknown> | undefined;
    for (let i = 0; i < 100 && damage === undefined; i++) {
      zone.tick();
      damage = a.events("damage").find((e) => e["target"] === "a");
    }
    assert.ok(damage !== undefined);
    // Primeiro golpe: Corte em linha (14) × 1,02³ = 14,86 → 14,9.
    assert.strictEqual(damage["amount"], 14.9);
    assert.strictEqual(a.field("zombie", "maxHp"), Math.round(100 * 1.2 * 1.02 ** 3 * 10) / 10);
  });
});

describe("zumbis", () => {
  it("parado até alguém entrar no raio; aí anda até o jogador e bate", () => {
    const zone = zoneWith([zombieConfig("fighter", 0, -12)]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 9, rotY: 0 }, SWORD); // 21 m de casa: fora do raio de 8 m
    ticks(zone, 20);
    assert.strictEqual(a.field("zombie", "z"), -12);
    assert.strictEqual(zone.npcSnapshots().find((n) => n.id === "zombie")?.monster, true, "monstro no welcome");
    assert.strictEqual(a.field("zombie", "level"), 1);
    const zone2 = zoneWith([zombieConfig("fighter", 0, -12)]);
    const b = new Member("b");
    zone2.join(b, { x: 0, y: 0, z: -5, rotY: 0 }, SWORD); // 7 m de casa
    // Notou: "!" e espera a reação (0,4 s) sem andar ([JOGO-32]).
    let alerted = false;
    for (let i = 0; i < 3; i++) {
      zone2.tick();
      alerted = alerted || b.events("monster_alert").some((e) => e["id"] === "zombie");
    }
    assert.ok(alerted, "mandou o \"!\"");
    assert.strictEqual(b.field("zombie", "z"), -12, "parado durante a reação");
    ticks(zone2, 40); // + 1,33 s a 3,5 m/s (30 ticks/s)
    const z: unknown = b.field("zombie", "z");
    assert.ok(typeof z === "number" && z > -12 + 2, `andou até o jogador (z=${String(z)})`);
    let hit = false;
    for (let i = 0; i < 100 && !hit; i++) {
      zone2.tick();
      hit = b.events("damage").some((e) => e["source"] === "zombie" && e["target"] === "b");
    }
    assert.ok(hit, "bateu no jogador");
  });

  it("usa a habilidade dele: lutador o Pancadão, cuspidor a Bola de gosma (projétil)", () => {
    for (const [kind, ability] of [["fighter", "zombie_bash"], ["shooter", "acid_glob"]] as const) {
      const zone = zoneWith([zombieConfig(kind, 0, -4)]);
      const a = new Member("a");
      zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 });
      let used = false;
      for (let i = 0; i < 60 && !used; i++) {
        zone.tick();
        used = a.events("cast_start").some((e) => e["source"] === "zombie" && e["ability"] === ability);
      }
      assert.ok(used, `${kind} usou ${ability}`);
    }
  });

  it("passou de 20 m de casa: desiste, volta e enche a vida", () => {
    const zone = zoneWith([zombieConfig("fighter", 0, 0)]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 6, rotY: 0 }, SWORD);
    keepAttacking(zone, "a", "zombie");
    // Bate até ele levar dano e foge para +Z (mais rápido que o zumbi).
    let seq = 0;
    for (let i = 0; i < 40; i++) zone.tick();
    for (let i = 0; i < 200; i++) {
      zone.queueInput("a", { seq: ++seq, x: 0, z: 1 });
      zone.tick();
    }
    const z: unknown = a.field("zombie", "z");
    assert.ok(typeof z === "number" && z < 20.5, `não passa muito de 20 m (z=${String(z)})`);
    ticks(zone, 200);
    assert.strictEqual(a.field("zombie", "z"), 0, "voltou para casa");
    assert.strictEqual(a.field("zombie", "hp"), a.field("zombie", "maxHp"), "vida cheia");
  });

  it("atacado de fora do raio: vai atrás de quem bateu", () => {
    const zone = zoneWith([zombieConfig("fighter", 0, 0)]);
    const a = new Member("a");
    const staff: AbilityDef = ITEMS["arcane_staff"]?.basicAttack ?? UNARMED_ATTACK;
    // 8,4 m de casa: fora do raio de 8 m, mas no alcance do cajado (8 m + 0,5 de folga).
    zone.join(a, { x: 0, y: 0, z: 8.4, rotY: 0 }, staff);
    ticks(zone, 20);
    assert.strictEqual(a.field("zombie", "z"), 0, "parado antes de apanhar");
    keepAttacking(zone, "a", "zombie");
    ticks(zone, 60);
    const z: unknown = a.field("zombie", "z");
    assert.ok(typeof z === "number" && z > 1, `veio atrás (z=${String(z)})`);
  });

  it("quem mata ganha XP do nível do zumbi e salva; zumbi não dá XP a NPC nem ao morrer de novo", () => {
    const zone = zoneWith([{ ...zombieConfig("fighter", 0, -2), maxHp: 1 }]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    keepAttacking(zone, "a", "zombie");
    let died = false;
    for (let i = 0; i < 60 && !died; i++) {
      zone.tick();
      died = a.events("death").some((e) => e["id"] === "zombie");
    }
    assert.ok(died);
    assert.deepStrictEqual(a.saved, { level: 0, xp: 20, gold: goldReward(1) });
    assert.strictEqual(a.me()["xp"], 20);
  });

  it("chefe ([JOGO-18]): maior no snapshot, corpo maior no alcance e XP/moedas × rewardMultiplier", () => {
    const reach: number = SWORD.range + 0.5; // fora do alcance de um zumbi normal (tolerância < 0,5)
    const boss: DummyConfig = {
      ...zombieConfig("fighter", 0, -reach),
      maxHp: 1,
      scale: 2.5,
      boss: true,
      rewardMultiplier: 10,
      damageMultiplier: 0,
      behavior: { kind: "zombie", role: "boss", attack: "boss_smash", ability: "king_wrath", aggroRadius: 0.1, leashRadius: 50, speed: 0 },
    };
    const zone = zoneWith([boss]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    zone.tick();
    // Campos fixos vão no welcome (npcSnapshots), não em todo snapshot ([INFRA-11]).
    const info = zone.npcSnapshots().find((n) => n.id === "zombie");
    assert.strictEqual(info?.scale, 2.5);
    assert.strictEqual(info?.boss, true);
    keepAttacking(zone, "a", "zombie");
    let died = false;
    for (let i = 0; i < 60 && !died; i++) {
      zone.tick();
      died = a.events("death").some((e) => e["id"] === "zombie");
    }
    assert.ok(died, "o corpo grande fica no alcance da espada");
    // 20 × 10 = 200 XP: sobe para o nível 1 (pede 100) e sobram 100.
    assert.deepStrictEqual(a.saved, { level: 1, xp: xpReward(1) * 10 - xpToNextLevel(0), gold: goldReward(1) * 10 });
  });

  it("zumbi normal não tem escala nem chefe no welcome", () => {
    const zone = zoneWith([zombieConfig("fighter", 0, -12)]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 });
    zone.tick();
    const info = zone.npcSnapshots().find((n) => n.id === "zombie");
    assert.strictEqual(info?.scale, undefined);
    assert.strictEqual(info?.boss, undefined);
  });

  it("todos que bateram no monstro ganham a XP inteira + bônus de grupo quando ele morre (não divide)", () => {
    const zone = zoneWith([{ ...zombieConfig("fighter", 0, -2), maxHp: 40 }]);
    const a = new Member("a");
    const b = new Member("b");
    const staff: AbilityDef = ITEMS["arcane_staff"]?.basicAttack ?? UNARMED_ATTACK;
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    zone.join(b, { x: 1, y: 0, z: 0, rotY: 0 }, staff);
    keepAttacking(zone, "a", "zombie");
    keepAttacking(zone, "b", "zombie");
    let died = false;
    for (let i = 0; i < 600 && !died; i++) {
      zone.tick();
      died = a.events("death").some((e) => e["id"] === "zombie");
    }
    assert.ok(died, "zumbi morreu");
    assert.deepStrictEqual(a.saved, { level: 0, xp: groupXp(xpReward(1), 2), gold: goldReward(1) }, "XP inteira + 10% do grupo");
    assert.deepStrictEqual(b.saved, { level: 0, xp: groupXp(xpReward(1), 2), gold: goldReward(1) });
  });

  it("quem curou quem lutava também ganha a XP; quem só estava perto não", () => {
    const zone = zoneWith([{ ...zombieConfig("fighter", 0, -2), maxHp: 40 }]);
    const a = new Member("a");
    const healer = new Member("healer");
    const idle = new Member("idle");
    // Raio que cura aliado (o do Livro era assim até 2026-11-27; hoje só fere): a regra de XP de quem cura não depende do catálogo.
    const base: AbilityDef = ITEMS["healer_tome"]?.basicAttack ?? UNARMED_ATTACK;
    const tome: AbilityDef = { ...base, heal: 4, damage: 2 };
    assert.ok(tome.projectileSpeed > 0, "raio em linha");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    zone.join(healer, { x: 3, y: 0, z: 0, rotY: 0 }, tome);
    zone.join(idle, { x: -3, y: 0, z: 0, rotY: 0 }, SWORD);
    keepAttacking(zone, "a", "zombie");
    keepAttacking(zone, "healer", "a");
    let died = false;
    for (let i = 0; i < 600 && !died; i++) {
      zone.tick();
      died = a.events("death").some((e) => e["id"] === "zombie");
    }
    assert.ok(died, "zumbi morreu");
    assert.deepStrictEqual(a.saved, { level: 0, xp: groupXp(xpReward(1), 2), gold: goldReward(1) });
    assert.deepStrictEqual(healer.saved, { level: 0, xp: groupXp(xpReward(1), 2), gold: goldReward(1) }, "curou quem batia: ganhou");
    assert.strictEqual(idle.saved, null, "só estava perto: não ganhou");
  });

  it("monstro desistiu e voltou para casa: quem bateu antes não ganha a XP de uma morte depois", () => {
    const zone = zoneWith([{ ...zombieConfig("fighter", 0, -2), maxHp: 40 }]);
    const a = new Member("a");
    const b = new Member("b");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    // a bate uma vez e foge para longe (o zumbi vai atrás, passa de 20 m de casa e desiste).
    keepAttacking(zone, "a", "zombie");
    let hit = false;
    for (let i = 0; i < 100 && !hit; i++) {
      zone.tick();
      hit = a.events("damage").some((e) => e["target"] === "zombie" && e["source"] === "a");
    }
    assert.ok(hit, "a bateu");
    keepAttacking(zone, "a", null);
    let seq = 0;
    for (let i = 0; i < 200; i++) {
      zone.queueInput("a", { seq: ++seq, x: 1, z: 0 });
      zone.tick();
    }
    ticks(zone, 300); // volta para casa e enche a vida
    zone.join(b, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
    keepAttacking(zone, "b", "zombie");
    let died = false;
    for (let i = 0; i < 600 && !died; i++) {
      zone.tick();
      died = b.events("death").some((e) => e["id"] === "zombie");
    }
    assert.ok(died, "b matou");
    assert.deepStrictEqual(b.saved, { level: 0, xp: xpReward(1), gold: goldReward(1) });
    assert.strictEqual(a.saved, null, "a lutou antes da desistência: não ganha");
  });

  it("golpe do zumbi é por direção com aviso no chão: quem sai a tempo não toma; quem fica, toma", () => {
    const run = (dodge: boolean): number => {
      // Zumbi parado (speed 0) bem na frente; estoque de passos 1 (o passo vale no tick em que chega).
      const config: DummyConfig = { ...zombieConfig("fighter", 0, -1.5), behavior: { kind: "zombie", role: "melee", attack: "zombie_punch", ability: "zombie_bash", aggroRadius: 8, leashRadius: 20, speed: 0 } };
      const zone = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false, moveBuffer: 1, dummies: [config] });
      const a = new Member("a");
      zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD);
      let started = false;
      for (let i = 0; i < 60 && !started; i++) {
        zone.tick();
        started = a.events("cast_start").some((e) => e["source"] === "zombie" && e["aim"] === "direction");
      }
      assert.ok(started, "zumbi começou um golpe com aviso");
      let seq = 0;
      let damage = 0;
      for (let i = 0; i < TICK_RATE_HZ; i++) {
        if (dodge) zone.queueInput("a", { seq: ++seq, x: 1, z: 0 }); // sai para o lado
        zone.tick();
        damage += a.events("damage").filter((e) => e["target"] === "a").length;
      }
      return damage;
    };
    assert.strictEqual(run(true), 0, "saiu do aviso: não tomou");
    assert.ok(run(false) > 0, "ficou: tomou");
  });

  it("subir de nível manda `level_up` para todos e aumenta vida/mana máximas", () => {
    const zone = zoneWith([{ ...zombieConfig("fighter", 0, -2), maxHp: 1 }]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, { level: 0, xp: 150, gold: 0 });
    keepAttacking(zone, "a", "zombie");
    let levelUp: Record<string, unknown> | undefined;
    for (let i = 0; i < 60 && levelUp === undefined; i++) {
      zone.tick();
      levelUp = a.events("level_up")[0];
    }
    assert.deepStrictEqual(levelUp, { type: "level_up", id: "a", level: 1 });
    assert.deepStrictEqual(a.saved, { level: 1, xp: 10, gold: goldReward(1) });
    assert.strictEqual(a.field("a", "maxHp"), 101);
    assert.strictEqual(a.field("a", "maxMana"), 101);
  });
});

describe("moedas ([JOGO-15])", () => {
  it("monstro dá moedas pelo nível: 10 no nível 1, 2% a mais por nível, inteiro", () => {
    assert.strictEqual(goldReward(0), 10);
    assert.strictEqual(goldReward(1), 10);
    assert.strictEqual(goldReward(10), 12);
    assert.strictEqual(goldReward(50), 26);
    assert.strictEqual(goldReward(100), 71);
    assert.ok(Number.isInteger(goldReward(37)));
  });

  it("addGold soma inteiro e não tira; addXp mantém as moedas", () => {
    const start = { level: 0, xp: 0, gold: 5 };
    assert.deepStrictEqual(addGold(start, 10), { level: 0, xp: 0, gold: 15 });
    assert.deepStrictEqual(addGold(start, -3), start);
    assert.strictEqual(addXp(start, 150).gold, 5);
  });
});

describe("Defesa dos monstros e Penetração de armadura ([JOGO-16], 2026-11-27)", () => {
  /** Dano do primeiro golpe de espada (10) de um jogador com `effects` num zumbi de nível `level`. */
  function firstHit(level: number, effects: AttributeEffects): number {
    const zone = zoneWith([{ ...zombieConfig("fighter", 0, -2, level), maxHp: 10000 }]);
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, SWORD, new Map(), undefined, 0, undefined, effects);
    zone.tick();
    for (let i = 0; i < 30; i++) {
      strike(zone, "a", "zombie");
      zone.tick();
      const hit = a.events("damage").find((e) => e["target"] === "zombie");
      if (hit !== undefined) return Number(hit["amount"]);
    }
    return -1;
  }

  it("zumbi de nível alto toma menos dano; penetração devolve parte dele", () => {
    const low: number = firstHit(0, NO_EFFECTS);
    const high: number = firstHit(30, NO_EFFECTS);
    const pierced: number = firstHit(30, { ...NO_EFFECTS, armorPen: 0.9 });
    assert.strictEqual(low, 10, "nível 0: sem Defesa");
    assert.strictEqual(high, Math.round(10 * (1 - monsterDefense(30)) * 10) / 10, "nível 30: Defesa pelo nível");
    assert.ok(pierced > high && pierced <= low, `penetração ignora parte da Defesa (${high} → ${pierced})`);
  });
});
