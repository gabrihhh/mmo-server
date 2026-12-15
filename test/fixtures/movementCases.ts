/**
 * Casos de referência da simulação de movimento para o TESTE DE PARIDADE do cliente (mmo-docs [INFRA-09], [CLI-12]).
 *
 * O servidor calcula cada caso com `src/sim/movement.ts` e grava entrada + resultado em
 * `mmo-client/tests/fixtures/movement_cases.json`; o `tests/test_runner.gd` do cliente refaz as mesmas contas com
 * `scripts/sim/movement.gd` e exige o MESMO double, bit a bit. Se divergirem, a predição do cliente erra e o boneco
 * leva puxão para trás (rubber band).
 *
 * Os números vão como hexadecimal dos 8 bytes do double (little-endian), não como texto decimal: assim a leitura no
 * GDScript é exata (`String.hex_decode().decode_double(0)`), sem depender de como cada lado converte texto em número.
 *
 * ATENÇÃO: o formato do JSON é lido por mmo-client/tests/test_runner.gd (`_test_movement_parity`).
 * Mudou `movement.ts`/`movement.gd` → `npm run fixtures:client` e commitar o JSON novo no mmo-client.
 */
import { castleBoxes } from "../../src/castles/castleLayout.js";
import { constrainArena, constrainWalls, dashMovement, quantize, stepMovement, type ArenaBounds, type MoveState, type WallBox, type WallPost, type WallRing } from "../../src/sim/movement.js";

/** Versão do formato do arquivo (o cliente recusa versão que não conhece). */
export const MOVEMENT_CASES_VERSION = 1;

/** Operação conferida num caso (cada uma é uma função de `movement.ts` / `movement.gd`). */
export type MovementOp = "quantize" | "step" | "dash" | "arena" | "walk" | "walls" | "boxes";

/**
 * Um caso: `args` e `out` são doubles em hexadecimal ({@link encodeDouble}).
 * - `quantize`: args `[v]` → out `[resultado]`.
 * - `step`:  args `[x, y, z, rotY, inputX, inputZ, dt s, speed m/s, halfSize m]` → out `[x, y, z, rotY]`.
 * - `dash`:  args `[x, y, z, rotY, dirX, dirZ, distância m, halfSize m]` → out `[x, y, z, rotY]`.
 * - `arena`: args `[x, y, z, rotY, raio m, lado (-1|0|1), folga da barreira m]` → out `[x, y, z, rotY]`.
 * - `walls`: args `[x, y, z, rotY, cx, cz, raio, gapX, gapZ, gapHalf, px, pz, praio]` (um anel e uma torre) → out `[x, y, z, rotY]`.
 * - `boxes`: args `[x, y, z, rotY, (x0, z0, x1, z1) × N]` (paredes retas do castelo, [JOGO-29]) → out `[x, y, z, rotY]`.
 * - `walk`:  args `[x, y, z, rotY, inputX, inputZ, dt s, speed m/s, halfSize m, passos]` → out `[x, y, z, rotY]`
 *   (o mesmo `step` repetido; pega erro que só aparece acumulado).
 */
export interface MovementCase {
  readonly op: MovementOp;
  /** Texto curto para achar o caso quando falha (não é conferido). */
  readonly note: string;
  readonly args: readonly string[];
  readonly out: readonly string[];
}

/** Conteúdo de `movement_cases.json`. */
export interface MovementCasesFile {
  readonly comment: string;
  readonly version: number;
  readonly cases: readonly MovementCase[];
}

/** 8 bytes do double em hexadecimal, little-endian (o `decode_double` do Godot lê assim em x86 e ARM). */
export function encodeDouble(value: number): string {
  const bytes: Buffer = Buffer.alloc(8);
  bytes.writeDoubleLE(value, 0);
  return bytes.toString("hex");
}

/** Gerador pseudoaleatório com semente (mulberry32): o arquivo sai igual toda vez. Devolve números em [0, 1). */
function seededRandom(seed: number): () => number {
  let a: number = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t: number = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Estado em lista na ordem do arquivo. */
function stateValues(s: MoveState): number[] {
  return [s.x, s.y, s.z, s.rotY];
}

/** Monta um caso codificando entradas e saídas. */
function makeCase(op: MovementOp, note: string, args: readonly number[], out: readonly number[]): MovementCase {
  return { op, note, args: args.map(encodeDouble), out: out.map(encodeDouble) };
}

/**
 * Todos os casos, sempre na mesma ordem: bordas escolhidas a dedo (milímetro com ,5, input quase parado, diagonal
 * maior que 1, parede da zona, muro e barreira da arena) e um lote pseudoaleatório com semente fixa.
 */
export function buildMovementCases(): MovementCasesFile {
  const cases: MovementCase[] = [];
  const dt: number = 1 / 30;
  const speed: number = 5;
  const half: number = 150;

  for (const v of [0, 0.0125, -0.0125, -0.0124, 1.0004, -2.5, 0.0005, -0.0005, 149.9995, -149.9995, 1e-9, 123.4565]) {
    cases.push(makeCase("quantize", `quantize ${v}`, [v], [quantize(v)]));
  }

  const handSteps: ReadonlyArray<readonly [string, MoveState, number, number]> = [
    ["parado", { x: 1, y: 0, z: 2, rotY: 0.5 }, 0, 0],
    ["input abaixo do mínimo", { x: 1, y: 0, z: 2, rotY: 0.5 }, 0.005, 0.005],
    ["para -Z", { x: 0, y: 0, z: 0, rotY: 0 }, 0, -1],
    ["diagonal > 1 normalizada", { x: 0, y: 0, z: 0, rotY: 0 }, 1, 1],
    ["joystick parcial", { x: 3.21, y: 0.5, z: -7.65, rotY: 1 }, 0.3, -0.7],
    ["parede +X", { x: 149.99, y: 0, z: 0, rotY: 0 }, 1, 0],
    ["parede -Z", { x: 0, y: 0, z: -149.95, rotY: 0 }, 0, -1],
    ["canto -X +Z", { x: -149.99, y: 0, z: 149.99, rotY: 0 }, -1, 1],
  ];
  for (const [note, state, ix, iz] of handSteps) {
    const out: MoveState = stepMovement(state, { x: ix, z: iz }, dt, { speed, halfSize: half });
    cases.push(makeCase("step", note, [...stateValues(state), ix, iz, dt, speed, half], stateValues(out)));
  }

  const handDashes: ReadonlyArray<readonly [string, MoveState, number, number, number]> = [
    ["investida reta", { x: 0, y: 0, z: 0, rotY: 0 }, 0, -1, 0.75],
    ["investida diagonal", { x: 10.5, y: 0, z: -3.25, rotY: 2 }, 3, 4, 0.75],
    ["investida na parede", { x: 149.5, y: 0, z: 0, rotY: 0 }, 1, 0.1, 2],
    ["direção quase zero", { x: 1, y: 0, z: 1, rotY: 0.3 }, 0.001, 0.002, 1],
  ];
  for (const [note, state, dx, dz, dist] of handDashes) {
    const out: MoveState = dashMovement(state, dx, dz, dist, half);
    cases.push(makeCase("dash", note, [...stateValues(state), dx, dz, dist, half], stateValues(out)));
  }

  const handArena: ReadonlyArray<readonly [string, MoveState, ArenaBounds]> = [
    ["dentro, sem barreira", { x: 1, y: 0, z: 1, rotY: 0 }, { radius: 12, side: 0, barrierGap: 1 }],
    ["fora do muro", { x: 10, y: 0, z: 10, rotY: 1 }, { radius: 12, side: 0, barrierGap: 1 }],
    ["barreira time 0", { x: 0.4, y: 0, z: 3, rotY: 0 }, { radius: 12, side: -1, barrierGap: 1 }],
    ["barreira time 1", { x: -0.4, y: 0, z: -3, rotY: 0 }, { radius: 12, side: 1, barrierGap: 1 }],
    ["muro e barreira", { x: 13, y: 0, z: -2, rotY: 0 }, { radius: 12, side: -1, barrierGap: 1 }],
  ];
  for (const [note, state, bounds] of handArena) {
    const out: MoveState = constrainArena(state, bounds);
    cases.push(makeCase("arena", note, [...stateValues(state), bounds.radius, bounds.side, bounds.barrierGap], stateValues(out)));
  }

  const random: () => number = seededRandom(20261129);
  const span = (min: number, max: number): number => min + (max - min) * random();
  for (let i = 0; i < 300; i++) {
    const state: MoveState = { x: quantize(span(-150, 150)), y: quantize(span(0, 3)), z: quantize(span(-150, 150)), rotY: span(-Math.PI, Math.PI) };
    const ix: number = span(-1.5, 1.5);
    const iz: number = span(-1.5, 1.5);
    const out: MoveState = stepMovement(state, { x: ix, z: iz }, dt, { speed, halfSize: half });
    cases.push(makeCase("step", `aleatório ${i}`, [...stateValues(state), ix, iz, dt, speed, half], stateValues(out)));
  }
  for (let i = 0; i < 60; i++) {
    const state: MoveState = { x: quantize(span(-150, 150)), y: 0, z: quantize(span(-150, 150)), rotY: 0 };
    const dx: number = span(-1, 1);
    const dz: number = span(-1, 1);
    const dist: number = span(0.1, 3);
    const out: MoveState = dashMovement(state, dx, dz, dist, half);
    cases.push(makeCase("dash", `investida aleatória ${i}`, [...stateValues(state), dx, dz, dist, half], stateValues(out)));
  }
  for (let i = 0; i < 60; i++) {
    const state: MoveState = { x: quantize(span(-16, 16)), y: 0, z: quantize(span(-16, 16)), rotY: span(-Math.PI, Math.PI) };
    const side: -1 | 0 | 1 = i % 3 === 0 ? -1 : i % 3 === 1 ? 0 : 1;
    const bounds: ArenaBounds = { radius: 12, side, barrierGap: 1 };
    const out: MoveState = constrainArena(state, bounds);
    cases.push(makeCase("arena", `arena aleatória ${i}`, [...stateValues(state), bounds.radius, bounds.side, bounds.barrierGap], stateValues(out)));
  }

  const ring: WallRing = { x: -60, z: -60, radius: 11.6, gapX: 0.7071, gapZ: 0.7071, gapHalf: 1.3 };
  const post: WallPost = { x: -64.4, z: -66.6, radius: 1.7 };
  const addWalls = (note: string, state: MoveState): void => {
    const out: MoveState = constrainWalls(state, { rings: [ring], posts: [post] });
    cases.push(makeCase("walls", note, [...stateValues(state), ring.x, ring.z, ring.radius, ring.gapX, ring.gapZ, ring.gapHalf, post.x, post.z, post.radius], stateValues(out)));
  };
  addWalls("longe de tudo", { x: 0, y: 0, z: 0, rotY: 0 });
  addWalls("dentro, perto da parede", { x: -60 - 11.3, y: 0, z: -60, rotY: 0.2 });
  addWalls("fora, perto da parede", { x: -60 - 11.9, y: 0, z: -60.4, rotY: 0.2 });
  addWalls("na abertura", { x: -60 + 8.2, y: 0, z: -60 + 8.2, rotY: 0 });
  addWalls("ao lado da abertura", { x: -60 + 9, y: 0, z: -60 + 3.2, rotY: 0 });
  addWalls("na torre", { x: -64.0, y: 0, z: -66.0, rotY: 1 });
  addWalls("no centro da torre", { x: -64.4, y: 0, z: -66.6, rotY: 1 });
  for (let i = 0; i < 120; i++) {
    addWalls(`parede aleatória ${i}`, { x: quantize(-60 + span(-14, 14)), y: 0, z: quantize(-60 + span(-14, 14)), rotY: span(-Math.PI, Math.PI) });
  }

  // Paredes retas do castelo ([JOGO-29]): as 24 caixas reais (3 anéis × 8), juntas, como no welcome.
  const boxes: readonly WallBox[] = castleBoxes();
  const boxArgs: number[] = boxes.flatMap((box: WallBox): number[] => [box.x0, box.z0, box.x1, box.z1]);
  const addBoxes = (note: string, state: MoveState): void => {
    const out: MoveState = constrainWalls(state, { rings: [], posts: [], boxes });
    cases.push(makeCase("boxes", note, [...stateValues(state), ...boxArgs], stateValues(out)));
  };
  addBoxes("castelo: longe", { x: 50, y: 0, z: 50, rotY: 0 });
  addBoxes("castelo: no arco externo", { x: 0, y: 0, z: -19, rotY: 0 });
  addBoxes("castelo: dentro da parede externa", { x: 5, y: 0, z: -19.2, rotY: 0.3 });
  addBoxes("castelo: no meio da parede (empate)", { x: 6, y: 0, z: 19, rotY: 0 });
  addBoxes("castelo: quina", { x: 19.5, y: 0, z: 19.5, rotY: 1 });
  addBoxes("castelo: parede do 2º andar", { x: -11.1, y: 0, z: 7, rotY: 2 });
  addBoxes("castelo: parede do topo", { x: 3, y: 0, z: 6, rotY: 2 });
  for (let i = 0; i < 150; i++) {
    addBoxes(`castelo aleatório ${i}`, { x: quantize(span(-21, 21)), y: 0, z: quantize(span(-21, 21)), rotY: span(-Math.PI, Math.PI) });
  }

  const walks: ReadonlyArray<readonly [string, number, number, number]> = [
    ["caminhada longa", 0.3, -0.7, 1000],
    ["caminhada até a parede", 1, 0.2, 1200],
    ["caminhada diagonal cheia", -1, -1, 900],
  ];
  for (const [note, ix, iz, steps] of walks) {
    const start: MoveState = { x: 0.123, y: 0, z: -4.567, rotY: 0 };
    let s: MoveState = start;
    for (let n = 0; n < steps; n++) s = stepMovement(s, { x: ix, z: iz }, dt, { speed, halfSize: half });
    cases.push(makeCase("walk", note, [...stateValues(start), ix, iz, dt, speed, half, steps], stateValues(s)));
  }

  return {
    comment:
      "GERADO por mmo-server (npm run fixtures:client), não editar à mão. Doubles em hexadecimal little-endian. " +
      "Conferido por tests/test_runner.gd contra scripts/sim/movement.gd. mmo-docs [CLI-12].",
    version: MOVEMENT_CASES_VERSION,
    cases,
  };
}

/** Texto exato do arquivo (JSON com 1 caso por linha, para o diff do git ficar legível). */
export function renderMovementCases(file: MovementCasesFile): string {
  const lines: string[] = file.cases.map((c: MovementCase): string => "    " + JSON.stringify(c));
  return (
    "{\n" +
    `  "comment": ${JSON.stringify(file.comment)},\n` +
    `  "version": ${file.version},\n` +
    '  "cases": [\n' +
    lines.join(",\n") +
    "\n  ]\n}\n"
  );
}
