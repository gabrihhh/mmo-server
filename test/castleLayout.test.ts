import assert from "node:assert/strict";
import { describe, it } from "mocha";

import {
  CASTLE_HALF,
  CASTLE_OUTER_GATE_HALF,
  CASTLE_OUTER_WALL,
  castleBoxes,
  floorOf,
  knightLevels,
  knightSpawns,
} from "../src/castles/castleLayout.js";
import { constrainWalls, type MoveState } from "../src/sim/movement.js";
import { wallBlocks } from "../src/zones/wallNav.js";
import { LOBBY_WALLS, WORLD_MAPS, campWallsOf, mapLayout } from "../src/zones/world.js";

const at = (x: number, z: number): MoveState => ({ x, y: 0, z, rotY: 0 });

describe("castleLayout: andares e cavaleiros", () => {
  it("andar por anel quadrado (Chebyshev)", () => {
    assert.strictEqual(floorOf(0, 0), 3);
    assert.strictEqual(floorOf(5.9, -5.9), 3);
    assert.strictEqual(floorOf(6, 0), 2);
    assert.strictEqual(floorOf(10.9, 10.9), 2);
    assert.strictEqual(floorOf(0, -11), 1);
    assert.strictEqual(floorOf(20, 20), 1);
    assert.strictEqual(floorOf(20.1, 0), null);
  });

  it("níveis dos cavaleiros pela faixa do mapa", () => {
    assert.deepStrictEqual(knightLevels({ minLevel: 0, maxLevel: 5 }), { floor1: [0, 1], floor2: [2, 3], floor3: 4, boss: 5 });
    assert.deepStrictEqual(knightLevels({ minLevel: 5, maxLevel: 10 }), { floor1: [5, 6], floor2: [7, 8], floor3: 9, boss: 10 });
    for (const map of WORLD_MAPS) {
      assert.strictEqual(knightLevels(map).boss, map.maxLevel);
    }
  });

  it("12/8/4 cavaleiros (24) + 1 boss, cada um no seu andar e fora dos vãos dos eixos", () => {
    const spawns = knightSpawns({ minLevel: 0, maxLevel: 5 });
    const count = (floor: number): number => spawns.filter((s) => s.floor === floor && !s.boss).length;
    assert.deepStrictEqual([count(1), count(2), count(3)], [12, 8, 4]);
    const bosses = spawns.filter((s) => s.boss);
    assert.strictEqual(bosses.length, 1);
    assert.strictEqual(bosses[0]?.floor, 3);
    assert.strictEqual(bosses[0]?.level, 5);
    for (const s of spawns) {
      assert.strictEqual(floorOf(s.x, s.z), s.floor, `(${s.x}, ${s.z}) no andar certo`);
      assert.ok(s.level >= 0 && s.level <= 5);
    }
  });
});

describe("castleLayout: paredes", () => {
  it("3 anéis de 8 caixas + 4 torres de canto, nos 8 mapas e não no lobby", () => {
    assert.strictEqual(castleBoxes().length, 28);
    for (const map of WORLD_MAPS) {
      assert.strictEqual(campWallsOf(mapLayout(map), map.id).boxes?.length, 28, map.id);
    }
    assert.strictEqual(LOBBY_WALLS.boxes, undefined);
  });

  it("parede externa fecha o quadrado, com vão centralizado nos 4 lados", () => {
    const walls = { rings: [], posts: [], boxes: castleBoxes() };
    const gate = at(0, -CASTLE_OUTER_WALL);
    assert.strictEqual(constrainWalls(gate, walls), gate, "norte livre no vão");
    for (const [x, z] of [[0, CASTLE_OUTER_WALL], [CASTLE_OUTER_WALL, 0], [-CASTLE_OUTER_WALL, 0]] as const) {
      const state = at(x, z);
      assert.strictEqual(constrainWalls(state, walls), state, `vão em (${x}, ${z})`);
    }
    const inWall: MoveState = constrainWalls(at(CASTLE_OUTER_GATE_HALF + 4, -CASTLE_OUTER_WALL), walls);
    assert.ok(Math.abs(inWall.z) > CASTLE_OUTER_WALL + 0.8 || Math.abs(inWall.z) < CASTLE_OUTER_WALL - 0.8, "empurrado para fora da parede");
    assert.ok(Math.max(Math.abs(inWall.x), Math.abs(inWall.z)) <= CASTLE_HALF + 0.001 || Math.abs(inWall.z) > CASTLE_OUTER_WALL);
  });

  it("a torre de canto bloqueia por fora e a face de dentro continua a das paredes", () => {
    const walls = { rings: [], posts: [], boxes: castleBoxes() };
    // Por fora, ao lado da parede externa, rumo ao canto: para na torre (face de fora a 21,5 m + corpo).
    let state: MoveState = at(30, 20.5);
    for (let i = 0; i < 300; i++) state = constrainWalls({ ...state, x: state.x - 0.1 }, walls);
    assert.ok(state.x >= 21.5 + 0.4 - 0.001, `parou na torre: x = ${state.x}`);
    // Por dentro, a face da torre (18,5 m) coincide com a da parede: quem anda junto à parede continua livre até 18,1 m.
    const inside: MoveState = at(18.0, 10);
    assert.strictEqual(constrainWalls(inside, walls), inside);
  });

  it("andando de fora ao centro só se passa pelos vãos", () => {
    const walls = { rings: [], posts: [], boxes: castleBoxes() };
    // Reto contra a parede, longe do vão (z = 10): não passa.
    let state: MoveState = at(30, 10);
    for (let i = 0; i < 400; i++) state = constrainWalls({ ...state, x: state.x - 0.1 }, walls);
    assert.ok(Math.max(Math.abs(state.x), Math.abs(state.z)) > CASTLE_OUTER_WALL, "não atravessou");
    // Pelo eixo norte: chega ao centro.
    state = at(0, -30);
    for (let i = 0; i < 400; i++) state = constrainWalls({ ...state, z: state.z + 0.1 }, walls);
    assert.ok(state.z > 0, "atravessou os 3 vãos");
  });

  it("caixas bloqueiam a linha de visão e o vão não", () => {
    const walls = { rings: [], posts: [], boxes: castleBoxes() };
    assert.strictEqual(wallBlocks(walls, 15, 15, 5, 5), true, "diagonal bate na parede interna");
    assert.strictEqual(wallBlocks(walls, 0, -30, 0, 0), false, "pelo eixo passa");
    assert.strictEqual(wallBlocks(walls, 9, 9, 13, 13), true);
    assert.strictEqual(wallBlocks(walls, 14, 14, 16, 16), false, "mesmo andar");
  });
});
