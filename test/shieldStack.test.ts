import assert from "assert";

import { Zone, type ZoneMember } from "../src/zones/Zone.js";
import { ITEMS, UNARMED_ATTACK, type AbilityDef } from "../src/items/catalog.js";
import { TICK_RATE_HZ } from "../src/sim/movement.js";
import type { CastData } from "../src/net/protocol.js";
import { SnapshotView, strike } from "./helpers.js";

/** Membro falso que monta o estado dos snapshots (para ler o `me.effects`). */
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
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(decoded.data)) data[k] = v;
    this.last = this.snapshots.apply(data);
  }
  /** `me.effects` do último estado como "kind:ability:seconds". */
  effects(): string[] {
    const me: unknown = this.last["me"];
    if (typeof me !== "object" || me === null || !("effects" in me) || !Array.isArray(me.effects)) return [];
    return me.effects.map((e: unknown) => {
      if (typeof e !== "object" || e === null) return "?";
      return `${String("kind" in e ? e.kind : "")}:${String("ability" in e ? e.ability : "")}:${String("seconds" in e ? e.seconds : "")}`;
    });
  }
}

const ALL: ReadonlyMap<string, AbilityDef> = new Map(
  Object.values(ITEMS).flatMap((item) => item.abilities.map((a): [string, AbilityDef] => [a.id, a])),
);

const cast = (abilityId: string): CastData => ({ abilityId, targetId: null, x: null, z: null, seq: null });

function ticks(zone: Zone, seconds: number): void {
  for (let i = 0; i < Math.ceil(seconds * TICK_RATE_HZ); i++) zone.tick();
}

function shieldOf(zone: Zone, id: string): number {
  return zone.getSnapshot(id)?.shield ?? NaN;
}

describe("escudos acumulados e barra de efeitos (me.effects)", () => {
  function setup(): { zone: Zone; a: Member } {
    const zone = new Zone({ id: "t", halfSize: 150, maxPlayers: 10, spawnRadius: 0, pvp: true, moveBuffer: 1, dummies: [] });
    const a = new Member("a");
    zone.join(a, { x: 0, y: 0, z: 0, rotY: 0 }, UNARMED_ATTACK, ALL);
    return { zone, a };
  }

  it("dois escudos somam, cada um com o seu tempo, na ordem em que chegaram", () => {
    const { zone, a } = setup();
    zone.castAbility("a", cast("leather_guard")); // 35 por 4 s
    ticks(zone, 0.5);
    zone.castAbility("a", cast("holy_shield")); // 40 por 5 s
    ticks(zone, 0.6);
    assert.ok(shieldOf(zone, "a") > 35, "somou os dois");
    const effects: string[] = a.effects();
    assert.strictEqual(effects.length, 2);
    assert.ok(effects[0]?.startsWith("shield:leather_guard:"), effects[0]);
    assert.ok(effects[1]?.startsWith("shield:holy_shield:"), effects[1]);

    // O primeiro (4 s) acaba antes do segundo (5 s): sobra só o sagrado.
    ticks(zone, 3.5);
    assert.deepStrictEqual(a.effects().map((e) => e.split(":")[1]), ["holy_shield"]);
    assert.ok(Math.abs(shieldOf(zone, "a") - 40) < 0.2, String(shieldOf(zone, "a")));
    ticks(zone, 2);
    assert.deepStrictEqual(a.effects(), []);
    assert.strictEqual(shieldOf(zone, "a"), 0);
  });

  it("o dano gasta primeiro o escudo que acaba antes e o resto continua valendo", () => {
    const { zone, a } = setup();
    const b = new Member("b");
    const hit: AbilityDef = { ...UNARMED_ATTACK, damage: 40, castTime: 0.05, range: 5 };
    zone.join(b, { x: 1, y: 0, z: 0, rotY: 0 }, hit, ALL);
    zone.castAbility("a", cast("leather_guard")); // 35, acaba antes
    ticks(zone, 0.5);
    zone.castAbility("a", cast("holy_shield")); // 40, acaba depois
    ticks(zone, 0.6);
    const total: number = shieldOf(zone, "a");
    strike(zone, "b", "a");
    zone.tick();
    // O golpe (40) esgota o de 35 e come 5 do outro: sobra o sagrado, menor que o total antes.
    assert.ok(Math.abs(shieldOf(zone, "a") - (total - 40)) < 0.5, `${shieldOf(zone, "a")} de ${total}`);
    assert.deepStrictEqual(a.effects().map((e) => e.split(":")[1]), ["holy_shield"]);
  });
});
