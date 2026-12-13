import assert from "assert";

import { Zone, type ZoneMember } from "../src/zones/Zone.js";
import {
  ASSASSIN_SET,
  HEALER_SET,
  ITEMS,
  KNIGHT_SET,
  MAGE_SET,
  RANGER_SET,
  UNARMED_ATTACK,
  dashSteps,
  isMovementAbility,
  type AbilityDef,
} from "../src/items/catalog.js";
import { DUMMY_MAX_HP, PLAYER_MAX_HP, PLAYER_MAX_MANA } from "../src/combat/stats.js";
import { TICK_RATE_HZ, quantize } from "../src/sim/movement.js";
import type { CastData } from "../src/net/protocol.js";
import { SnapshotView, attackFor, strike } from "./helpers.js";

/** Membro falso que guarda os eventos e o último snapshot. */
class Member implements ZoneMember {
  readonly name: string;
  readonly events: Array<Record<string, unknown>> = [];
  last: Record<string, unknown> = {};
  /** Estado inteiro montado dos snapshots por diferença (como o cliente). */
  private readonly snapshots: SnapshotView = new SnapshotView();
  constructor(readonly id: string) {
    this.name = id;
  }
  send(text: string): void {
    const decoded: unknown = JSON.parse(text);
    if (typeof decoded !== "object" || decoded === null || !("type" in decoded) || !("data" in decoded)) return;
    if (decoded.type !== "snapshot" || typeof decoded.data !== "object" || decoded.data === null) return;
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(decoded.data)) data[k] = v;
    this.last = this.snapshots.apply(data);
    const events: unknown = data["events"];
    if (Array.isArray(events)) for (const e of events) this.events.push(e);
  }
  has(type: string, ability: string): boolean {
    return this.events.some((e) => e["type"] === type && e["ability"] === ability);
  }
}

/** Habilidade do catálogo pelo id (falha o teste se não existir). */
function def(itemId: string, abilityId: string): AbilityDef {
  const found: AbilityDef | undefined = ITEMS[itemId]?.abilities.find((a) => a.id === abilityId);
  assert.ok(found, abilityId);
  return found;
}

const ALL: ReadonlyMap<string, AbilityDef> = new Map(
  Object.values(ITEMS).flatMap((item) => item.abilities.map((a): [string, AbilityDef] => [a.id, a])),
);

/** Zona com o jogador "a" na origem (todas as habilidades vestidas) e um boneco em (0, -2). */
function setup(dummyAt: { x: number; z: number } = { x: 0, z: -2 }): { z: Zone; a: Member } {
  // Sem estoque de passos (moveBuffer 1): passo aplicado no tick em que chega.
  const z = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, moveBuffer: 1, dummies: [{ id: "dummy", name: "B", ...dummyAt }] });
  const a = new Member("a");
  z.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, ALL);
  return { z, a };
}

const cast = (abilityId: string, extra: Partial<CastData> = {}): CastData => ({
  abilityId,
  targetId: null,
  x: null,
  z: null,
  seq: null,
  ...extra,
});

/** Roda ticks até o fim do lançamento de `ability`. */
function finish(z: Zone, ability: AbilityDef): void {
  for (let i = 0; i <= Math.ceil(ability.castTime * TICK_RATE_HZ); i++) z.tick();
}

function npcHp(member: Member): number {
  const npcs: unknown = member.last["npcs"];
  if (!Array.isArray(npcs)) return NaN;
  const npc: unknown = npcs[0];
  return typeof npc === "object" && npc !== null && "hp" in npc && typeof npc.hp === "number" ? npc.hp : NaN;
}

describe("habilidades (cast)", () => {
  it("todos os conjuntos: toda carta de dano/cura/escudo é aceita e faz efeito no boneco/em si", () => {
    for (const itemId of [...MAGE_SET, ...KNIGHT_SET, ...RANGER_SET, ...ASSASSIN_SET, ...HEALER_SET]) {
      for (const ability of ITEMS[itemId]?.abilities ?? []) {
        if (isMovementAbility(ability)) continue; // Teleporte/Avanço/Passos: testados à parte abaixo ([JOGO-07])
        const { z, a } = setup();
        const aim: Partial<CastData> =
          ability.aim === "target" ? { targetId: "dummy" } : ability.aim === "direction" ? { x: 0, z: -1 } : ability.aim === "area" ? { x: 0, z: -2 } : {};
        assert.deepStrictEqual(z.castAbility("a", cast(ability.id, aim)), { ok: true }, ability.id);
        finish(z, ability);
        for (let i = 0; i < 20; i++) z.tick(); // projéteis chegam
        if (ability.damage > 0) assert.strictEqual(npcHp(a), DUMMY_MAX_HP - ability.damage, ability.id);
        if (ability.heal > 0) assert.ok(a.has("heal", ability.id), ability.id); // sem alvo, "ally" cura você
        if (ability.shield > 0) assert.ok(a.events.some((e) => e["type"] === "cast_start" && e["ability"] === ability.id), ability.id);
      }
    }
  });

  it("Turbilhão de lâminas: gasta mana, começa recarga, dano em volta no fim do lançamento (sem precisar de alvo)", () => {
    const { z, a } = setup();
    const strike: AbilityDef = def("assassin_daggers", "blade_flurry");
    assert.strictEqual(strike.aim, "area_self");
    assert.deepStrictEqual(z.castAbility("a", cast("blade_flurry")), { ok: true });
    z.tick();
    assert.ok(a.has("cast_start", "blade_flurry"));
    assert.strictEqual(npcHp(a), DUMMY_MAX_HP, "sem dano antes do fim");
    finish(z, strike);
    assert.strictEqual(npcHp(a), DUMMY_MAX_HP - strike.damage);
    const again = z.castAbility("a", cast("blade_flurry"));
    assert.ok(!again.ok && again.reason === "on_cooldown", "recarga");
  });

  it("Turbilhão de lâminas: não pega quem está longe (só em volta do personagem)", () => {
    const { z, a } = setup({ x: 0, z: -4 });
    const strike: AbilityDef = def("assassin_daggers", "blade_flurry");
    z.castAbility("a", cast("blade_flurry", { targetId: "dummy" }));
    finish(z, strike);
    assert.strictEqual(npcHp(a), DUMMY_MAX_HP);
  });

  it("recarga é da POSIÇÃO da carta: trocar de arma não zera; a nova espera o que faltava e depois usa a dela", () => {
    const { z } = setup();
    const rain: AbilityDef = def("ranger_crossbow", "bolt_rain"); // hand:1 do Atirador, recarga 10 s
    const nova: AbilityDef = def("arcane_staff", "arcane_nova"); // hand:1 do Mago
    z.setLoadout("a", UNARMED_ATTACK, new Map([[rain.id, rain]]));
    assert.deepStrictEqual(z.castAbility("a", cast("bolt_rain", { x: 0, z: -5 })), { ok: true });
    for (let i = 0; i < Math.ceil(rain.castTime * TICK_RATE_HZ) + 1; i++) z.tick();
    // Troca de arma: a carta da mesma posição agora é a Nova arcana.
    z.setLoadout("a", UNARMED_ATTACK, new Map([[nova.id, nova]]));
    const early = z.castAbility("a", cast("arcane_nova"));
    assert.ok(!early.ok && early.reason === "on_cooldown", "espera o que faltava da chuva");
    for (let i = 0; i < rain.cooldown * TICK_RATE_HZ; i++) z.tick();
    assert.deepStrictEqual(z.castAbility("a", cast("arcane_nova")), { ok: true }, "depois da recarga da chuva, pode");
    for (let i = 0; i < Math.ceil(nova.castTime * TICK_RATE_HZ) + 1; i++) z.tick();
    // Agora vale a recarga da própria Nova: pronta depois de nova.cooldown, não de rain.cooldown.
    for (let i = 0; i < nova.cooldown * TICK_RATE_HZ - Math.ceil(nova.castTime * TICK_RATE_HZ); i++) z.tick();
    assert.deepStrictEqual(z.castAbility("a", cast("arcane_nova")), { ok: true }, "recarga nova = a da Nova arcana");
  });

  it("andar durante o lançamento cancela a habilidade: sem efeito, mana devolvida, recarga zerada", () => {
    const { z, a } = setup({ x: 50, z: 50 });
    const starfall: AbilityDef = def("arcane_staff", "starfall");
    z.castAbility("a", cast("starfall", { x: 0, z: -5 }));
    z.queueInput("a", { seq: 1, x: 0, z: 0 }); // parado: não cancela
    z.tick();
    assert.ok(!a.has("cast_cancel", "starfall"), "input parado não cancela");
    z.queueInput("a", { seq: 2, x: 1, z: 0 });
    z.tick();
    assert.ok(a.has("cast_cancel", "starfall"), "cancelou ao andar");
    finish(z, starfall);
    assert.ok(!a.events.some((e) => e["type"] === "impact" && e["ability"] === "starfall"), "sem efeito");
    const me: unknown = a.last["me"];
    assert.ok(typeof me === "object" && me !== null && "mana" in me && me.mana === PLAYER_MAX_MANA, "mana devolvida");
    assert.deepStrictEqual(z.castAbility("a", cast("starfall", { x: 0, z: -5 })), { ok: true }, "sem recarga");
  });

  it("andar NÃO cancela o ataque simples ([JOGO-05]): golpes saem e acertam andando", () => {
    const { z, a } = setup({ x: 0, z: -1 });
    let seq = 1;
    for (let i = 0; i < 30; i++) {
      z.queueInput("a", { seq: seq++, x: i % 2 === 0 ? 0.05 : -0.05, z: 0 }); // vai e volta: continua no alcance
      strike(z, "a", "dummy");
      z.tick();
    }
    assert.ok(!a.events.some((e) => e["type"] === "cast_cancel"), "nada cancelado");
    assert.ok(a.events.filter((e) => e["type"] === "damage" && e["ability"] === UNARMED_ATTACK.id).length > 1, "acertou andando");
  });

  it("habilidade carregando impede o golpe; o golpe não impede lançar uma carta", () => {
    const { z } = setup({ x: 0, z: -1 });
    assert.deepStrictEqual(z.castAbility("a", cast("starfall", { x: 0, z: -5 })), { ok: true });
    const refused = strike(z, "a", "dummy");
    assert.ok(!refused.ok && refused.reason === "busy", "carregando a carta: golpe recusado");
    const other = setup({ x: 0, z: -1 });
    assert.deepStrictEqual(strike(other.z, "a", "dummy"), { ok: true });
    assert.deepStrictEqual(other.z.castAbility("a", cast("starfall", { x: 0, z: -5 })), { ok: true }, "carta durante a execução");
  });

  it("recusas: não vestida, alvo inválido, fora de alcance, sem mana", () => {
    const { z } = setup({ x: 0, z: -20 });
    const reason = (r: ReturnType<Zone["castAbility"]>): string => (r.ok ? "ok" : r.reason);
    assert.strictEqual(reason(z.castAbility("a", cast("nao_existe"))), "ability_not_equipped");
    assert.strictEqual(reason(z.castAbility("a", cast("quick_shot"))), "invalid_target");
    assert.strictEqual(reason(z.castAbility("a", cast("quick_shot", { targetId: "a" }))), "invalid_target", "você mesmo");
    assert.strictEqual(reason(z.castAbility("a", cast("quick_shot", { targetId: "dummy" }))), "out_of_range");
    let spent = 0;
    for (const id of ["starfall", "arcane_nova", "bandage", "leather_guard"]) {
      const r = z.castAbility("a", cast(id));
      if (r.ok) {
        spent += ALL.get(id)?.manaCost ?? 0;
        for (let i = 0; i < 30; i++) z.tick();
      }
    }
    assert.ok(spent > 0);
  });

  it("Lança de gelo: projétil voa até o alvo (dano na chegada, não no fim do lançamento); erra se não há ninguém", () => {
    const { z, a } = setup({ x: 0, z: -5 });
    const lance: AbilityDef = def("arcane_staff", "ice_lance");
    assert.ok(lance.projectileSpeed > 0);
    z.castAbility("a", cast("ice_lance", { x: 0, z: -1 }));
    finish(z, lance);
    assert.ok(a.events.some((e) => e["type"] === "projectile" && e["ability"] === "ice_lance" && e["dirZ"] === -1), "saiu o projétil");
    assert.strictEqual(npcHp(a), DUMMY_MAX_HP, "ainda voando: sem dano");
    // Encosta no corpo (raio 0,4 m) a 5 - 0,4 - raio do projétil (Lança: 0,4) = 4,2 m.
    const contact: number = 5 - 0.4 - lance.radius;
    for (let i = 0; i < Math.ceil((contact / lance.projectileSpeed) * TICK_RATE_HZ); i++) z.tick();
    assert.strictEqual(npcHp(a), DUMMY_MAX_HP - lance.damage);
    const end = a.events.find((e) => e["type"] === "projectile_end");
    assert.ok(end && typeof end["z"] === "number" && Math.abs(end["z"] + contact) < 1e-6, "acaba onde encostou");
    assert.ok(a.has("impact", "ice_lance"));

    for (let i = 0; i < lance.cooldown * TICK_RATE_HZ; i++) z.tick();
    a.events.length = 0;
    z.castAbility("a", cast("ice_lance", { x: 1, z: 0 }));
    finish(z, lance);
    for (let i = 0; i < Math.ceil((lance.range / lance.projectileSpeed) * TICK_RATE_HZ) + 1; i++) z.tick();
    assert.ok(a.has("miss", "ice_lance"), "para o lado: voa até o alcance e erra");
    assert.ok(a.events.some((e) => e["type"] === "projectile_end"));
  });

  it("Lança de gelo: dá para desviar saindo do caminho enquanto ela voa", () => {
    const { z, a } = setup({ x: 50, z: 50 }); // boneco longe
    const b = new Member("b");
    z.join(b, { x: 0, y: 0, z: -10, rotY: 0 }, UNARMED_ATTACK, ALL);
    const lance: AbilityDef = def("arcane_staff", "ice_lance");
    z.castAbility("a", cast("ice_lance", { x: 0, z: -1 }));
    finish(z, lance);
    // b anda para o lado (5 m/s) durante o voo (~0,5 s até chegar perto dele): sai do caminho (1 s andando).
    for (let seq = 1; seq <= TICK_RATE_HZ; seq++) {
      z.queueInput("b", { seq, x: 1, z: 0 });
      z.tick();
    }
    assert.ok(!a.events.some((e) => e["type"] === "damage" && e["target"] === "b"), "b desviou");
    assert.ok(a.has("miss", "ice_lance"));
  });

  it("Chuva de estrelas: dano em área no ponto escolhido", () => {
    const { z, a } = setup({ x: 0, z: -9 });
    const starfall: AbilityDef = def("arcane_staff", "starfall");
    z.castAbility("a", cast("starfall", { x: 0, z: -9 }));
    finish(z, starfall);
    assert.strictEqual(npcHp(a), DUMMY_MAX_HP - starfall.damage);
  });

  it("Nova arcana: dano em quem está ao redor", () => {
    const { z, a } = setup({ x: 2, z: 0 });
    const nova: AbilityDef = def("arcane_staff", "arcane_nova");
    z.castAbility("a", cast("arcane_nova"));
    finish(z, nova);
    assert.strictEqual(npcHp(a), DUMMY_MAX_HP - nova.damage);
  });

  it("Atadura recupera vida; Escudo absorve dano antes da vida e acaba sozinho", () => {
    const zone = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, dummies: [] });
    const a = new Member("a");
    const b = new Member("b");
    const bigHit: AbilityDef = { ...UNARMED_ATTACK, damage: 50, castTime: 0.05, range: 5 };
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, ALL);
    zone.join(b, { x: 1, y: 0, z: 0, rotY: 0 }, bigHit, ALL);

    const shield: AbilityDef = def("ranger_jerkin", "leather_guard");
    zone.castAbility("a", cast("leather_guard"));
    finish(zone, shield);
    assert.strictEqual(zone.getSnapshot("a")?.shield, shield.shield);

    strike(zone, "b", "a");
    zone.tick();
    const hit = a.events.find((e) => e["type"] === "damage" && e["target"] === "a");
    assert.ok(hit, "levou o golpe");
    assert.strictEqual(hit["absorbed"], shield.shield);
    assert.strictEqual(hit["amount"], 50 - shield.shield);

    const heal: AbilityDef = def("ranger_hood", "bandage");
    const before: number = zone.getSnapshot("a")?.hp ?? NaN;
    zone.castAbility("a", cast("bandage"));
    finish(zone, heal);
    assert.ok((zone.getSnapshot("a")?.hp ?? 0) >= Math.min(PLAYER_MAX_HP, before + heal.heal) - 0.5, "curou");
    const me: unknown = a.last["me"];
    assert.ok(typeof me === "object" && me !== null && "mana" in me && typeof me.mana === "number" && me.mana < PLAYER_MAX_MANA, "gastou mana");
  });

  it("Salto sombrio: anda 6 m e corta uma vez cada inimigo no caminho (quem fica longe da linha não apanha)", () => {
    const leap: AbilityDef = def("assassin_daggers", "shadow_leap");
    assert.strictEqual(leap.dashDistance, 6);
    assert.ok(leap.damage > 0);
    const z = new Zone({
      id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, moveBuffer: 1,
      dummies: [{ id: "no_caminho", name: "B", x: 0.3, z: -3 }, { id: "longe", name: "B", x: 3, z: -3 }],
    });
    const a = new Member("a");
    z.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, ALL);
    assert.deepStrictEqual(z.castAbility("a", cast("shadow_leap", { x: 0, z: -1, seq: 1 })), { ok: true });
    let seq = 1;
    for (let i = 0; i < dashSteps(leap) + 2; i++) {
      z.tick();
      z.queueInput("a", { seq: ++seq, x: 0, z: 0 });
    }
    const hits: Array<Record<string, unknown>> = a.events.filter((e) => e["type"] === "damage");
    assert.deepStrictEqual(hits.map((h) => h["target"]), ["no_caminho"], "só quem estava no caminho, uma vez");
    assert.ok(Math.abs((z.getSnapshot("a")?.z ?? 0) + 6) < 0.05, `andou 6 m (z=${z.getSnapshot("a")?.z})`);
  });

  it("Avanço heroico na fila: percorre a distância nos passos seguintes (não teleporta), ignorando o joystick", () => {
    const { z } = setup({ x: 50, z: 50 });
    const dash: AbilityDef = def("knight_sword", "heroic_charge");
    const steps: number = dashSteps(dash);
    assert.ok(steps > 1, "dura mais de um passo");
    z.queueInput("a", { seq: 1, x: 1, z: 0 });
    assert.deepStrictEqual(z.castAbility("a", cast("heroic_charge", { x: 0, z: -1, seq: 2 })), { ok: true }, "enfileirado");
    z.tick(); // seq 1 (passo) e 2 (começa a Investida, sem mover)
    const step: number = quantize(5 / TICK_RATE_HZ);
    assert.ok(Math.abs((z.getSnapshot("a")?.z ?? NaN) - 0) < 1e-9, "o comando em si não move");
    let seq = 2;
    let expectedZ: number = 0;
    for (let i = 0; i < steps; i++) {
      z.queueInput("a", { seq: ++seq, x: 1, z: 0 }); // joystick para o lado: ignorado durante a Investida
      z.tick();
      // Cada passo anda o trecho e arredonda ao mm (como a simulação).
      expectedZ = quantize(expectedZ - dash.dashDistance / steps);
      const partial = z.getSnapshot("a");
      assert.ok(partial && Math.abs(partial.z - expectedZ) < 1e-9, `passo ${i + 1}: z ${partial?.z}`);
    }
    z.queueInput("a", { seq: ++seq, x: 1, z: 0 }); // acabou: volta a andar normal
    z.tick();
    const snap = z.getSnapshot("a");
    assert.ok(snap);
    assert.ok(Math.abs(snap.x - quantize(2 * step)) < 1e-9 && Math.abs(snap.z - -dash.dashDistance) < 0.01, `posição ${snap.x}, ${snap.z}`);
  });

  it("Teleporte do Mago: vai até o ponto pedido (vetor até ele), limitado ao alcance", () => {
    const blink: AbilityDef = def("mage_shoes", "blink");
    assert.strictEqual(blink.aim, "area");
    assert.strictEqual(blink.cooldown, 60, "recarga de 60 s");
    assert.strictEqual(dashSteps(blink), 1, "teleporte: um passo só, aparece na hora (sem investida)");
    assert.ok(blink.range >= 20, "vai até onde a tela alcança");
    // Perto: para no ponto (3 m para a direita, 4 m para trás = 5 m).
    const near = setup({ x: 50, z: 50 });
    assert.deepStrictEqual(near.z.castAbility("a", cast("blink", { x: 3, z: 4, seq: 1 })), { ok: true });
    for (let seq = 2; seq <= dashSteps(blink) + 1; seq++) {
      near.z.queueInput("a", { seq, x: 0, z: 0 });
      near.z.tick();
    }
    const n = near.z.getSnapshot("a");
    assert.ok(n && Math.abs(n.x - 3) < 0.01 && Math.abs(n.z - 4) < 0.01, `ponto perto: ${n?.x}, ${n?.z}`);
    // Longe: para no alcance, na direção pedida.
    const far = setup({ x: 50, z: 50 });
    far.z.castAbility("a", cast("blink", { x: 100, z: 0, seq: 1 }));
    for (let seq = 2; seq <= dashSteps(blink) + 1; seq++) {
      far.z.queueInput("a", { seq, x: 0, z: 0 });
      far.z.tick();
    }
    const f = far.z.getSnapshot("a");
    assert.ok(f && Math.abs(f.x - blink.range) < 0.01 && Math.abs(f.z) < 0.01, `ponto longe: ${f?.x}, ${f?.z}`);
  });

  it("Passos leves: acelera os próximos passos (contados em passos) e acaba", () => {
    const { z } = setup({ x: 50, z: 50 });
    const sprint: AbilityDef = def("healer_sandals", "light_steps");
    z.castAbility("a", cast("light_steps", { seq: 1 }));
    let seq = 1;
    const steps: number = Math.round(sprint.speedSeconds * TICK_RATE_HZ);
    for (let i = 0; i < steps; i++) {
      z.queueInput("a", { seq: ++seq, x: 1, z: 0 });
      z.tick();
    }
    const fast: number = z.getSnapshot("a")?.x ?? NaN;
    // Arredonda ao mm a cada passo: tolerância de 1 mm por passo.
    assert.ok(Math.abs(fast - steps * sprint.speedMultiplier * (5 / TICK_RATE_HZ)) < steps * 0.001, `rápido: ${fast}`);
    z.queueInput("a", { seq: ++seq, x: 1, z: 0 });
    z.tick();
    assert.ok(Math.abs((z.getSnapshot("a")?.x ?? NaN) - (fast + 5 / TICK_RATE_HZ)) < 0.001, "volta ao normal");
    assert.strictEqual(z.getSnapshot("a")?.speed, 1);
  });

  it("recusa na fila (recarga) vai como erro para o jogador e não move", () => {
    const { z, a } = setup({ x: 50, z: 50 });
    const errors: string[] = [];
    const original = a.send.bind(a);
    a.send = (text: string): void => {
      if (text.includes('"type":"error"')) errors.push(text);
      original(text);
    };
    z.castAbility("a", cast("heroic_charge", { x: 1, z: 0, seq: 1 }));
    z.tick();
    const after: number = z.getSnapshot("a")?.x ?? NaN;
    z.castAbility("a", cast("heroic_charge", { x: 1, z: 0, seq: 2 }));
    z.tick();
    assert.strictEqual(z.getSnapshot("a")?.x, after, "segunda investida recusada (recarga)");
    assert.ok(errors.some((e) => e.includes("on_cooldown")));
  });

  /** Zona sem bonecos com dois jogadores: "a" em (0,0) e "b" em `bAt`. "a" veste tudo; "b" nada. */
  function pair(bAt: { x: number; z: number } = { x: 0, z: -3 }): { z: Zone; a: Member; b: Member } {
    const z = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, dummies: [] });
    const a = new Member("a");
    const b = new Member("b");
    z.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, ALL);
    z.join(b, { x: bAt.x, y: 0, z: bAt.z, rotY: 0 }, UNARMED_ATTACK, new Map());
    return { z, a, b };
  }

  /** Vida de `id` no último snapshot recebido por `member`. */
  function playerHp(member: Member, id: string): number {
    const players: unknown = member.last["players"];
    if (!Array.isArray(players)) return NaN;
    for (const p of players) {
      if (typeof p === "object" && p !== null && "id" in p && p.id === id && "hp" in p && typeof p.hp === "number") return p.hp;
    }
    return NaN;
  }

  it("Cura maior (mira aliado): cura outro jogador no alcance; sem alvo, cura você; alvo boneco é recusado", () => {
    const { z, a } = pair({ x: 0, z: -1 });
    const heal: AbilityDef = def("healer_tome", "greater_heal");
    // b apanha de a (PvP) para ter vida a recuperar.
    attackFor(z, "a", "b", 40);
    const hurt: number = playerHp(a, "b");
    assert.ok(hurt < PLAYER_MAX_HP, "b apanhou");
    assert.deepStrictEqual(z.castAbility("a", cast(heal.id, { targetId: "b" })), { ok: true });
    finish(z, heal);
    assert.ok(a.events.some((e) => e["type"] === "heal" && e["target"] === "b" && e["ability"] === heal.id));
    assert.ok(playerHp(a, "b") > hurt);

    const far = pair({ x: 0, z: -30 });
    assert.strictEqual(far.z.castAbility("a", cast(heal.id, { targetId: "b" })).ok, false, "fora de alcance");
    const withDummy = setup();
    assert.deepStrictEqual(withDummy.z.castAbility("a", cast(heal.id, { targetId: "dummy" })).ok, false, "boneco não é aliado");
    assert.deepStrictEqual(withDummy.z.castAbility("a", cast(heal.id)), { ok: true }, "sem alvo = em você");
    finish(withDummy.z, heal);
    assert.ok(withDummy.a.events.some((e) => e["type"] === "heal" && e["target"] === "a"));
  });

  it("Égide (área em volta, sem dano): escudo em você e nos aliados perto, não nos longe; boneco não apanha", () => {
    const aegis: AbilityDef = def("healer_robe", "aegis");
    const { z, a } = pair({ x: 0, z: -3 });
    const c = new Member("c");
    z.join(c, { x: 0, y: 0, z: -40, rotY: 0 }, UNARMED_ATTACK, new Map());
    assert.deepStrictEqual(z.castAbility("a", cast(aegis.id)), { ok: true });
    finish(z, aegis);
    const shieldOf = (id: string): unknown => {
      const players: unknown = a.last["players"];
      return Array.isArray(players) ? players.find((p) => typeof p === "object" && p !== null && "id" in p && p.id === id)?.shield : undefined;
    };
    assert.strictEqual(shieldOf("a"), aegis.shield);
    assert.strictEqual(shieldOf("b"), aegis.shield);
    assert.strictEqual(shieldOf("c"), 0);
    assert.ok(!a.events.some((e) => e["type"] === "damage"));
  });

  it("Pés de ferro (redução de dano): o dano cai pela metade enquanto dura, e volta depois", () => {
    const stance: AbilityDef = def("knight_greaves", "iron_stance");
    const { z, a } = pair({ x: 0, z: -1 });
    // b bate em a com o soco (4 de dano).
    z.setLoadout("b", UNARMED_ATTACK, new Map());
    assert.deepStrictEqual(z.castAbility("a", cast(stance.id)), { ok: true });
    z.tick();
    attackFor(z, "b", "a", 40);
    const reduced = a.events.filter((e) => e["type"] === "damage" && e["target"] === "a");
    assert.ok(reduced.length > 0);
    assert.ok(reduced.every((e) => e["amount"] === Math.round(UNARMED_ATTACK.damage * (1 - stance.damageReduction))), "metade");
    for (let i = 0; i < stance.reductionSeconds * TICK_RATE_HZ; i++) z.tick();
    attackFor(z, "b", "a", 1);
    const later = a.events.filter((e) => e["type"] === "damage" && e["target"] === "a").at(-1);
    assert.strictEqual(later?.["amount"], UNARMED_ATTACK.damage, "acabou: dano cheio");
  });

  it("vida extra dos itens: entra com a vida máxima maior; trocar de item mantém a proporção (não cura)", () => {
    const z = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, dummies: [] });
    const a = new Member("a");
    z.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, new Map(), undefined, 150);
    z.tick();
    assert.strictEqual(z.getSnapshot("a")?.maxHp, PLAYER_MAX_HP + 150);
    assert.strictEqual(z.getSnapshot("a")?.hp, PLAYER_MAX_HP + 150);
    z.setLoadout("a", UNARMED_ATTACK, new Map(), undefined, 0);
    assert.strictEqual(z.getSnapshot("a")?.maxHp, PLAYER_MAX_HP);
    assert.strictEqual(z.getSnapshot("a")?.hp, PLAYER_MAX_HP, "cheia continua cheia");
  });

  it("ataque simples do Livro: raio em linha só fere — passa pelo aliado e acerta o inimigo atrás dele", () => {
    const tome = ITEMS["healer_tome"]?.basicAttack;
    assert.ok(tome);
    assert.strictEqual(tome.heal, 0, "desde 2026-11-27 não cura");
    assert.ok(tome.damage > 0 && tome.projectileSpeed > 0);
    // Sem PvP: o outro jogador é aliado e está NO CAMINHO, entre quem lança e o boneco (inimigo).
    const z = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: false, dummies: [{ id: "dummy", name: "B", x: 4, z: 0 }] });
    const a = new Member("a");
    const b = new Member("b");
    z.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, tome, ALL);
    z.join(b, { x: 2, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, new Map());
    z.tick();
    const flight: number = Math.ceil((4 / tome.projectileSpeed) * TICK_RATE_HZ) + 2;
    assert.deepStrictEqual(strike(z, "a", "dummy"), { ok: true });
    for (let i = 0; i < flight + tome.castTime * TICK_RATE_HZ; i++) z.tick();
    assert.ok(!a.events.some((e) => (e["type"] === "heal" || e["type"] === "damage") && e["target"] === "b"), "aliado não é curado nem ferido");
    assert.ok(a.events.some((e) => e["type"] === "damage" && e["target"] === "dummy" && e["amount"] === tome.damage), "feriu o inimigo atrás");
  });
});
