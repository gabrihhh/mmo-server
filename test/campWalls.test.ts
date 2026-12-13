import assert from "assert";

import { constrainWalls, type CampWalls, type MoveState } from "../src/sim/movement.js";
import { LOBBY_WALLS, WORLD_MAPS, campWallsOf, mapLayout } from "../src/zones/world.js";

/** Paredes dos acampamentos ([JOGO-18]): a paliçada barra, a abertura deixa passar, a torre bloqueia. */
describe("paredes dos acampamentos", () => {
  // Acampamento em (0, 0) com a abertura virada para +Z.
  const walls: CampWalls = {
    rings: [{ x: 0, z: 0, radius: 10, gapX: 0, gapZ: 1, gapHalf: 1.4 }],
    posts: [{ x: 0, z: -4, radius: 1.5 }],
  };
  const at = (x: number, z: number): MoveState => ({ x, y: 0, z, rotY: 0 });

  it("fora da faixa da parede nada muda", () => {
    const state: MoveState = at(3, 2);
    assert.strictEqual(constrainWalls(state, walls), state);
    const outside: MoveState = at(-20, 0);
    assert.strictEqual(constrainWalls(outside, walls), outside);
  });

  it("de dentro, a parede segura na face interna; de fora, na externa", () => {
    assert.deepStrictEqual(constrainWalls(at(-9.7, 0), walls), at(-9.4, 0));
    assert.deepStrictEqual(constrainWalls(at(-10.2, 0), walls), at(-10.6, 0));
  });

  it("andar contra a parede desliza: não passa nunca, mesmo andando muitos passos", () => {
    let state: MoveState = at(-9.4, 0);
    for (let i = 0; i < 300; i++) {
      state = constrainWalls({ ...state, x: state.x - 0.167, z: state.z + 0.05 }, walls);
      const distance: number = Math.sqrt(state.x * state.x + state.z * state.z);
      assert.ok(distance <= 9.4 + 0.001 || state.z > 0, `passou: ${state.x}, ${state.z}`);
    }
  });

  it("a abertura deixa passar; ao lado dela não", () => {
    const gate: MoveState = at(0, 10);
    assert.strictEqual(constrainWalls(gate, walls), gate);
    const side: MoveState = at(1.0, 9.95);
    assert.strictEqual(constrainWalls(side, walls), side);
    const beside: MoveState = constrainWalls(at(2.5, 9.7), walls);
    const d: number = Math.sqrt(beside.x * beside.x + beside.z * beside.z);
    assert.ok(d <= 9.4 + 0.001 || d >= 10.6 - 0.001, `ficou dentro da parede: ${d}`);
  });

  it("a torre empurra para fora do círculo", () => {
    const pushed: MoveState = constrainWalls(at(0.5, -3.5), walls);
    assert.ok(Math.hypot(pushed.x - 0, pushed.z + 4) >= 1.5 - 0.001);
  });

  it("mapas da grade: médio e grande têm paliçada (4 torres no grande), pequeno não, abertura para a praça", () => {
    for (const map of WORLD_MAPS) {
      const layout = mapLayout(map);
      const result: CampWalls = campWallsOf(layout, map.id);
      assert.strictEqual(result.rings.length, 4, `${map.id}: 3 médios + 1 grande`);
      // 4 pequenos × 2 barracas + 3 médios × 4 objetos + grande (4 torres + 4 objetos; no trono, só o trono).
      assert.strictEqual(result.posts.length, 8 + 12 + 4 + (map.id === "trono" ? 1 : 4), `${map.id}: torres e objetos`);
      for (const ring of result.rings) {
        // A abertura aponta do centro do acampamento para a origem (o lobby).
        assert.ok(ring.x * ring.gapX + ring.z * ring.gapZ < 0, `${map.id}: abertura virada para a praça`);
        assert.ok(Math.abs(Math.hypot(ring.gapX, ring.gapZ) - 1) < 0.001);
      }
    }
  });

  it("barraca, totem e trono do acampamento bloqueiam; o lobby também", () => {
    const campina = WORLD_MAPS.find((map) => map.id === "campina");
    assert.ok(campina !== undefined);
    const small = mapLayout(campina).camps.find((camp) => camp.size === "small");
    assert.ok(small !== undefined);
    const walls: CampWalls = campWallsOf(mapLayout(campina), campina.id);
    // Uma barraca do pequeno empurra quem entra nela para fora do círculo.
    const tent = walls.posts.find((post) => Math.hypot(post.x - small.x, post.z - small.z) < 6);
    assert.ok(tent !== undefined);
    const pushed: MoveState = constrainWalls(at(tent.x + 0.1, tent.z), walls);
    assert.ok(Math.hypot(pushed.x - tent.x, pushed.z - tent.z) >= tent.radius - 0.001);
    // Lobby: o ferreiro (noroeste, encaixe a 240°) bloqueia; o centro da praça (spawn) e a janela de 4 m ficam livres.
    const smith = LOBBY_WALLS.posts.find((post) => post.x < -5 && post.z < -3 && post.z > -4);
    assert.ok(smith !== undefined);
    const inside: MoveState = constrainWalls(at(smith.x, smith.z), LOBBY_WALLS);
    assert.ok(Math.hypot(inside.x - smith.x, inside.z - smith.z) >= smith.radius - 0.001);
    assert.ok(smith.radius < 4, "o jogador ainda alcança o NPC (4 m)");
    const spawn: MoveState = at(0, 0);
    assert.strictEqual(constrainWalls(spawn, LOBBY_WALLS), spawn);
  });
});
