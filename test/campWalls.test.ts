import assert from "assert";

import { constrainWalls, type CampWalls, type MoveState } from "../src/sim/movement.js";
import { WORLD_MAPS, campWallsOf, mapLayout } from "../src/zones/world.js";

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
      const result: CampWalls = campWallsOf(layout);
      assert.strictEqual(result.rings.length, 4, `${map.id}: 3 médios + 1 grande`);
      assert.strictEqual(result.posts.length, 4, `${map.id}: torres do grande`);
      for (const ring of result.rings) {
        // A abertura aponta do centro do acampamento para a origem (o lobby).
        assert.ok(ring.x * ring.gapX + ring.z * ring.gapZ < 0, `${map.id}: abertura virada para a praça`);
        assert.ok(Math.abs(Math.hypot(ring.gapX, ring.gapZ) - 1) < 0.001);
      }
    }
  });
});
