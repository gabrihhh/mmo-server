import assert from "assert";

import { constrainWalls, type CampWalls, type MoveState } from "../src/sim/movement.js";
import { wallBlocks, wallWaypoint, type Point } from "../src/zones/wallNav.js";

/** Monstros e as paredes dos acampamentos ([JOGO-18]): vista bloqueada e caminho pela abertura. */
describe("paredes dos acampamentos: monstros", () => {
  // Acampamento em (0, 0), abertura virada para +Z, uma torre atrás.
  const walls: CampWalls = {
    rings: [{ x: 0, z: 0, radius: 10, gapX: 0, gapZ: 1, gapHalf: 1.4 }],
    posts: [{ x: 0, z: -7, radius: 1.7 }],
  };

  it("a vista passa pela abertura e por dentro, mas não pela paliçada nem pela torre", () => {
    assert.strictEqual(wallBlocks(walls, 0, 5, 0, 15), false, "pela abertura");
    assert.strictEqual(wallBlocks(walls, -3, 2, 4, -1), false, "tudo dentro");
    assert.strictEqual(wallBlocks(walls, 0, 14, 0, 16), false, "tudo fora");
    assert.strictEqual(wallBlocks(walls, -9, 0, -11, 0), true, "através da paliçada");
    assert.strictEqual(wallBlocks(walls, 5, 5, 5, 15), true, "ao lado da abertura");
    assert.strictEqual(wallBlocks(walls, 0, -3, 0, -12), true, "pela torre");
    assert.strictEqual(wallBlocks(undefined, 0, 0, 100, 100), false, "mapa sem paredes");
  });

  /** Anda como o monstro (waypoint + parede) e diz em quantos passos chegou; null = não chegou. */
  function walk(from: Point, to: Point, maxSteps: number = 900): number | null {
    let state: MoveState = { x: from.x, y: 0, z: from.z, rotY: 0 };
    const step = 5 / 30;
    for (let i = 0; i < maxSteps; i++) {
      if (Math.hypot(state.x - to.x, state.z - to.z) < 0.4) return i;
      const way: Point = wallWaypoint(walls, state, to);
      const length: number = Math.hypot(way.x - state.x, way.z - state.z);
      const k: number = length <= step ? 1 : step / length;
      state = constrainWalls({ ...state, x: state.x + (way.x - state.x) * k, z: state.z + (way.z - state.z) * k }, walls);
    }
    return null;
  }

  it("de dentro para fora, de fora para dentro e de um lado ao outro por fora: chega pela abertura", () => {
    const cases: [string, Point, Point][] = [
      ["dentro → fora, pela frente", { x: 0, z: 3 }, { x: 0, z: 18 }],
      ["dentro → fora, atrás da parede", { x: 0, z: -3 }, { x: 0, z: -16 }],
      ["dentro → fora, de lado", { x: -6, z: 0 }, { x: -16, z: 1 }],
      ["fora (atrás) → dentro", { x: 1, z: -18 }, { x: -2, z: 1 }],
      ["fora (lado) → dentro", { x: 17, z: 0 }, { x: 0, z: 0 }],
      ["dentro, colado na parede, alvo colado por fora", { x: -9.2, z: 0 }, { x: -10.9, z: 0 }],
      ["na porta, alvo colado na parede por fora", { x: -1, z: 9.5 }, { x: -10.9, z: 0 }],
      ["fora, lado oposto", { x: 0, z: -15 }, { x: 0, z: 15 }],
      ["fora, lado oposto 2", { x: -14, z: -3 }, { x: 14, z: 3 }],
    ];
    for (const [name, from, to] of cases) {
      assert.notStrictEqual(walk(from, to), null, `não chegou: ${name}`);
    }
  });

  it("andando em linha reta contra a parede o monstro não atravessa (só pela abertura)", () => {
    let state: MoveState = { x: -6, y: 0, z: 0, rotY: 0 };
    for (let i = 0; i < 200; i++) {
      state = constrainWalls({ ...state, x: state.x - 5 / 30 }, walls);
    }
    assert.ok(Math.hypot(state.x, state.z) <= 9.4 + 0.001);
  });
});
