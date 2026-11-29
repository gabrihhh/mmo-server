import assert from "assert";
import { existsSync, readFileSync } from "fs";

import { dashMovement, stepMovement, type MoveState, quantize } from "../src/sim/movement.js";
import { buildMovementCases, renderMovementCases } from "./fixtures/movementCases.js";
import { CLIENT_MOVEMENT_CASES_PATH } from "./fixtures/writeClientFixtures.js";

/**
 * Valores de referência da simulação. O cliente (mmo-client/scripts/sim/movement.gd) tem que
 * chegar nos MESMOS números; se mudar a fórmula, atualize os dois lados e estes casos.
 */
describe("stepMovement (simulação compartilhada)", () => {
  const params = { speed: 5, halfSize: 150 };
  const origin: MoveState = { x: 0, y: 0, z: 0, rotY: 0 };

  it("anda speed*dt na direção e vira para ela", () => {
    const s: MoveState = stepMovement(origin, { x: 0, z: -1 }, 0.05, params);
    assert.deepStrictEqual(s, { x: 0, y: 0, z: -0.25, rotY: Math.atan2(-0, 1) });
  });

  it("diagonal com comprimento > 1 é normalizada (e arredondada ao milímetro)", () => {
    const s: MoveState = stepMovement(origin, { x: 1, z: 1 }, 0.05, params);
    // 0,25 / √2 = 0,17678 m → 0,177 m.
    assert.deepStrictEqual([s.x, s.z], [0.177, 0.177]);
  });

  it("quantize: milímetro com a conta floor(v × 1000 + 0,5) (igual no GDScript), também nos negativos", () => {
    assert.deepStrictEqual([quantize(0.0125), quantize(-0.0125), quantize(-0.0124), quantize(1.0004), quantize(-2.5)], [0.013, -0.012, -0.012, 1, -2.5]);
    // Andar muitos passos não acumula erro além do milímetro: cada passo cai na grade.
    let s: MoveState = origin;
    for (let i = 0; i < 1000; i++) s = stepMovement(s, { x: 0.3, z: -0.7 }, 0.05, params);
    assert.strictEqual(quantize(s.x), s.x);
    assert.strictEqual(quantize(s.z), s.z);
  });

  it("input quase zero não move nem gira", () => {
    const start: MoveState = { x: 1, y: 0, z: 2, rotY: 0.7 };
    assert.strictEqual(stepMovement(start, { x: 0.001, z: 0 }, 0.05, params), start);
  });

  it("limita às bordas", () => {
    const s: MoveState = stepMovement({ x: 149.9, y: 0, z: -149.9, rotY: 0 }, { x: 1, z: -1 }, 1, params);
    assert.strictEqual(s.x, 150);
    assert.strictEqual(s.z, -150);
  });

  it("dashMovement: desloca a distância na direção normalizada, vira e respeita a borda", () => {
    const s: MoveState = dashMovement(origin, 3, 4, 10, 150);
    assert.ok(Math.abs(s.x - 6) < 1e-12 && Math.abs(s.z - 8) < 1e-12);
    assert.strictEqual(s.rotY, Math.atan2(-0.6, -0.8));
    assert.strictEqual(dashMovement({ x: 149, y: 0, z: 0, rotY: 0 }, 1, 0, 6, 150).x, 150);
    assert.strictEqual(dashMovement(origin, 0, 0, 6, 150), origin);
  });
});

/**
 * Teste de paridade com o cliente (mmo-docs [CLI-12]): o `tests/test_runner.gd` do mmo-client confere o movement.gd
 * contra `tests/fixtures/movement_cases.json`. Aqui garante que aquele arquivo é o que o movement.ts de HOJE gera.
 */
describe("casos de referência do cliente (movement_cases.json)", () => {
  it("estão em dia com o movement.ts (senão: npm run fixtures:client e commitar no mmo-client)", function () {
    if (!existsSync(CLIENT_MOVEMENT_CASES_PATH)) this.skip();
    assert.strictEqual(readFileSync(CLIENT_MOVEMENT_CASES_PATH, "utf8"), renderMovementCases(buildMovementCases()));
  });
});
