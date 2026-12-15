/**
 * Geometria do castelo das guildas ([JOGO-29], plano `mmo-docs/plans/plan-5/`): módulo PURO (sem rede, sem Zone), usado
 * pela colisão (`campWallsOf`), pelos cavaleiros e pela captura.
 *
 * O castelo ocupa o quadrado central de {@link CASTLE_HALF} × 2 m de cada um dos 8 mapas da grade (o lobby não tem),
 * centrado na origem do mapa. Altura é só visual ([INFRA-09]: o servidor simula em X/Z): um "andar" aqui é uma **faixa
 * por distância ao centro** (distância de Chebyshev, `max(|x|, |z|)`), em 3 anéis quadrados:
 *
 * | andar | faixa (m)    | o que tem                                    |
 * |-------|--------------|----------------------------------------------|
 * | 1     | 11 a 20      | térreo: 12 cavaleiros                         |
 * | 2     | 6 a 11       | elevado: 8 cavaleiros                         |
 * | 3     | até 6        | topo: 4 cavaleiros, boss, bandeira e o baú    |
 *
 * Entre os andares há paredes retas ({@link CastleWalls}, caixas de {@link WallBox}) com **4 vãos centralizados** (um por
 * lado, nos eixos). A parede externa (andar 1) fica em {@link CASTLE_OUTER_WALL} e fecha o quadrado, com os 4 arcos.
 *
 * ATENÇÃO: o cenário voxel do castelo (mmo-create, job `castelo-voxel`) e a imagem de altura dos mapas seguem estes
 * números; mudou um limite aqui → mude lá (e vice-versa). Espelho de dados no cliente só pelas caixas do `welcome`.
 */
import type { WallBox } from "../sim/movement.js";
import type { WorldMap } from "../zones/world.js";

/** Metade do lado do quadrado do castelo (m): 40 × 40 m no centro de cada mapa ([MUN-07]). */
export const CASTLE_HALF = 20;

/** Distância de Chebyshev (m) do eixo da parede externa do castelo ao centro: 1 m para dentro da borda do quadrado. */
export const CASTLE_OUTER_WALL = 19;
/** Distância de Chebyshev (m) da parede entre o térreo (andar 1) e o andar 2. */
export const CASTLE_WALL_FLOOR_2 = 11;
/** Distância de Chebyshev (m) da parede entre o andar 2 e o topo (andar 3). */
export const CASTLE_WALL_FLOOR_3 = 6;
/** Espessura (m) das paredes do castelo (sem o corpo do jogador). */
export const CASTLE_WALL_THICKNESS = 1;
/** Corpo do jogador (m) somado em cada lado da parede: a caixa de colisão já o inclui (como `WallPost`). */
export const CASTLE_BODY_MARGIN = 0.4;
/** Meia-largura andável (m) do arco da parede externa, nos 4 lados (centro do jogador). */
export const CASTLE_OUTER_GATE_HALF = 3;
/** Meia-largura andável (m) dos vãos das paredes internas, nos 4 lados. */
export const CASTLE_INNER_GATE_HALF = 2.5;

/** Centro (m, em x e em z, nos 4 cantos) das torres de canto: o canto do quadrado do castelo. */
export const CASTLE_TOWER_CENTER = 20;
/** Meio lado (m) do corpo de pedra de cada torre de canto (3 m de lado; a face de dentro, 18,5 m, é a das paredes). */
export const CASTLE_TOWER_HALF = 1.5;

/** Número de andares do castelo. */
export const CASTLE_FLOORS = 3;
/** Andar (1 = térreo, 3 = topo). */
export type CastleFloor = 1 | 2 | 3;

/** Ponto (x, z) em m, coordenadas do mapa. */
export interface CastlePoint {
  readonly x: number;
  readonly z: number;
}

/** Um cavaleiro do castelo: onde fica, em que andar e com que nível. */
export interface KnightSpawn extends CastlePoint {
  /** Andar onde o cavaleiro fica. */
  readonly floor: CastleFloor;
  /** Nível (dentro da faixa do mapa). */
  readonly level: number;
  /** O chefe do 3º andar (nível máximo do mapa). */
  readonly boss: boolean;
}

/** Bandeira de captura: centro do 3º andar (m). Aparece quando todos os cavaleiros estão mortos. */
export const CASTLE_FLAG: CastlePoint = { x: 0, z: 0 };
/** Distância máxima (m) do jogador ao baú para abrir e levar uma bolsa. Provisório. */
export const CASTLE_CHEST_RANGE = 3;
/**
 * Baú do castelo no topo (m): onde as bolsas de 3 em 3 h aparecem. Num canto PLANO do 3º andar (as escadas do chão ocupam
 * os eixos, |x| ou |z| ≤ 2,9 m); o modelo (`bau-castelo-voxel`, 1,7 m) vira de frente para a bandeira.
 */
export const CASTLE_CHEST: CastlePoint = { x: 3.9, z: -3.9 };

/** Meia-largura (m) do corredor das escadas em cada eixo: cavaleiros comuns não nascem com |x| ou |z| abaixo disto. */
export const CASTLE_STAIR_HALF = 2.9;

/**
 * Em que andar está o ponto (x, z) do mapa? `null` = fora do quadrado do castelo ({@link CASTLE_HALF}).
 * Usa a distância de Chebyshev ao centro: térreo a partir de {@link CASTLE_WALL_FLOOR_2}, 2º andar a partir de
 * {@link CASTLE_WALL_FLOOR_3}, topo dentro disso.
 */
export function floorOf(x: number, z: number): CastleFloor | null {
  const distance: number = Math.max(Math.abs(x), Math.abs(z));
  if (distance > CASTLE_HALF) return null;
  if (distance >= CASTLE_WALL_FLOOR_2) return 1;
  if (distance >= CASTLE_WALL_FLOOR_3) return 2;
  return 3;
}

/** O ponto está dentro do quadrado do castelo (qualquer andar)? */
export function insideCastle(x: number, z: number): boolean {
  return floorOf(x, z) !== null;
}

/**
 * Nível dos cavaleiros de cada andar para o mapa: térreo `min` e `min+1`, 2º andar `min+2` e `min+3`, topo `min+4`, boss
 * = `max` do mapa (mapa 0-5: 0,1 / 2,3 / 4 / 5; mapa 5-10: 5,6 / 7,8 / 9 / 10).
 */
export function knightLevels(map: Pick<WorldMap, "minLevel" | "maxLevel">): { readonly floor1: readonly [number, number]; readonly floor2: readonly [number, number]; readonly floor3: number; readonly boss: number } {
  const cap = (level: number): number => Math.min(level, map.maxLevel);
  return {
    floor1: [cap(map.minLevel), cap(map.minLevel + 1)],
    floor2: [cap(map.minLevel + 2), cap(map.minLevel + 3)],
    floor3: cap(map.minLevel + 4),
    boss: map.maxLevel,
  };
}

/**
 * Cavaleiros do castelo de [map], em ordem fixa (a posição na lista vira o `n` do id `knight_<mapa>_<n>`): **12 no térreo**
 * (4 nos cantos a 15 m + 8 em volta, níveis alternados), **8 no 2º andar**, **4 no topo** e o boss (24 comuns + boss; era
 * 4/4/3: o castelo é conteúdo de guilda, quer 3+ jogadores, [JOGO-29]). Nenhum fica nos vãos dos eixos (as escadas ocupam
 * |x| ou |z| ≤ {@link CASTLE_STAIR_HALF}) nem em cima do baú ou da bandeira; o boss fica no centro do topo. Cada um só
 * ataca quando o jogador entra no alcance dele (`aggroRadius`), então as posições são espaçadas (≥ 8 m no térreo).
 */
export function knightSpawns(map: Pick<WorldMap, "minLevel" | "maxLevel">): readonly KnightSpawn[] {
  const levels = knightLevels(map);
  const result: KnightSpawn[] = [];
  const corners: ReadonlyArray<readonly [number, number]> = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // Térreo (cheb 11,9 a 18,1): 4 cantos (o índice 3 é o (15, 15)) + 4 junto da parede leste/oeste + 4 junto da norte/sul.
  const ground: Array<readonly [number, number]> = corners.map(([sx, sz]): readonly [number, number] => [sx * 15, sz * 15]);
  for (const [sx, sz] of corners) ground.push([sx * 14.5, sz * 6.5]);
  for (const [sx, sz] of corners) ground.push([sx * 6.5, sz * 14.5]);
  ground.forEach(([x, z], index: number) => {
    result.push({ x, z, floor: 1, level: levels.floor1[index % 2] ?? levels.floor1[0], boss: false });
  });
  // 2º andar (cheb 6,9 a 10,1): 2 por canto, longe dos eixos.
  const middle: Array<readonly [number, number]> = [];
  for (const [sx, sz] of corners) middle.push([sx * 8.5, sz * 4.5], [sx * 4.5, sz * 8.5]);
  middle.forEach(([x, z], index: number) => {
    result.push({ x, z, floor: 2, level: levels.floor2[index % 2] ?? levels.floor2[0], boss: false });
  });
  // Topo (cheb até 5,1): os quadrantes de canto, fora das escadas; o do baú (3,9, −3,9) leva o cavaleiro na borda.
  for (const [x, z] of [[-4, -4], [-4, 4], [4, 4], [3.2, -4.9]] as const) {
    result.push({ x, z, floor: 3, level: levels.floor3, boss: false });
  }
  result.push({ x: 0, z: 2.2, floor: 3, level: levels.boss, boss: true });
  return result;
}

/**
 * Uma parede quadrada fechada (anel) com 4 vãos centralizados, como 8 caixas: para cada lado, 2 segmentos que vão da
 * borda do vão até a quina. `center` = distância de Chebyshev do eixo da parede ao centro do castelo; `gateHalf` =
 * meia-largura andável do vão. As caixas já levam o corpo do jogador ({@link CASTLE_BODY_MARGIN}).
 */
export function wallRing(center: number, gateHalf: number): WallBox[] {
  const reach: number = CASTLE_WALL_THICKNESS / 2 + CASTLE_BODY_MARGIN;
  const near: number = center - reach;
  const far: number = center + reach;
  return [
    // Norte (z negativo) e sul (z positivo): dois segmentos cada, um de cada lado do vão em x = 0.
    { x0: gateHalf, x1: far, z0: -far, z1: -near },
    { x0: -far, x1: -gateHalf, z0: -far, z1: -near },
    { x0: gateHalf, x1: far, z0: near, z1: far },
    { x0: -far, x1: -gateHalf, z0: near, z1: far },
    // Leste (x positivo) e oeste (x negativo): um de cada lado do vão em z = 0.
    { x0: near, x1: far, z0: gateHalf, z1: far },
    { x0: near, x1: far, z0: -far, z1: -gateHalf },
    { x0: -far, x1: -near, z0: gateHalf, z1: far },
    { x0: -far, x1: -near, z0: -far, z1: -gateHalf },
  ];
}

/** As 4 torres de canto como caixas (corpo de pedra de {@link CASTLE_TOWER_HALF} m de meio lado + o corpo do jogador). */
export function towerBoxes(): WallBox[] {
  const reach: number = CASTLE_TOWER_HALF + CASTLE_BODY_MARGIN;
  const boxes: WallBox[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx: number = sx * CASTLE_TOWER_CENTER;
      const cz: number = sz * CASTLE_TOWER_CENTER;
      boxes.push({ x0: cx - reach, x1: cx + reach, z0: cz - reach, z1: cz + reach });
    }
  }
  return boxes;
}

/**
 * Todas as paredes do castelo, como caixas de colisão em coordenadas do mapa: a externa (4 arcos de
 * {@link CASTLE_OUTER_GATE_HALF}), as duas internas (vãos de {@link CASTLE_INNER_GATE_HALF}) e as 4 torres de canto
 * ({@link CASTLE_TOWER_CENTER}; sem elas quem anda por fora atravessaria o modelo). Vão no `welcome`
 * (`sim.walls.boxes`) para o cliente prever o movimento igual ([INFRA-09]).
 */
export function castleBoxes(): readonly WallBox[] {
  return [
    ...wallRing(CASTLE_OUTER_WALL, CASTLE_OUTER_GATE_HALF),
    ...wallRing(CASTLE_WALL_FLOOR_2, CASTLE_INNER_GATE_HALF),
    ...wallRing(CASTLE_WALL_FLOOR_3, CASTLE_INNER_GATE_HALF),
    ...towerBoxes(),
  ];
}

/** Distâncias de Chebyshev (m) das 3 paredes, de fora para dentro: índice `i` separa a zona `i` da `i + 1`. */
const WALL_RINGS: readonly number[] = [CASTLE_OUTER_WALL, CASTLE_WALL_FLOOR_2, CASTLE_WALL_FLOOR_3];
/** Meia-largura andável (m) do vão de cada parede de {@link WALL_RINGS}. */
const WALL_GATES: readonly number[] = [CASTLE_OUTER_GATE_HALF, CASTLE_INNER_GATE_HALF, CASTLE_INNER_GATE_HALF];
/** Distância de Chebyshev (m) da linha do meio de cada zona 0 (fora), 1, 2 (o topo, zona 3, nunca tem parede no meio). */
const BAND_MIDDLE: readonly number[] = [24, 15, 8.5];
/** Quanto (m) antes e depois de um vão o caminho passa para atravessá-lo reto. */
const GATE_LEAD = 1.8;
/** Quanto (m) em volta de um vão (ao longo do eixo) já vale "estou na porta, siga reto". */
const GATE_DEPTH = 2.5;
/** Passo (m) de cada decisão ao contornar uma zona andando pela linha do meio dela. */
const WALK_AROUND_STEP = 3;

/** Em que zona está o ponto: 0 = fora do castelo, 1 = térreo, 2 = andar 2, 3 = topo (contado pelas paredes). */
export function castleZoneOf(x: number, z: number): number {
  const distance: number = Math.max(Math.abs(x), Math.abs(z));
  let zone = 0;
  for (const ring of WALL_RINGS) if (distance < ring) zone++;
  return zone;
}

/** Posição (m) no perímetro do quadrado de meio-lado `half` (0 até 8·half), dando a volta no sentido horário a partir de (−half, −half). */
function perimeterPosition(x: number, z: number, half: number): number {
  const distance: number = Math.max(Math.abs(x), Math.abs(z));
  const k: number = distance < 1e-9 ? 0 : half / distance;
  const px: number = x * k;
  const pz: number = z * k;
  const side: number = 2 * half;
  if (distance < 1e-9 || pz <= -half + 1e-9) return distance < 1e-9 ? 0 : px + half; // norte (z = −half)
  if (px >= half - 1e-9) return side + (pz + half); // leste
  if (pz >= half - 1e-9) return 2 * side + (half - px); // sul
  return 3 * side + (half - pz); // oeste
}

/** Ponto do perímetro do quadrado de meio-lado `half` na posição `s` (inverso de {@link perimeterPosition}). */
function perimeterPoint(s: number, half: number): CastlePoint {
  const side: number = 2 * half;
  const t: number = ((s % (4 * side)) + 4 * side) % (4 * side);
  if (t < side) return { x: -half + t, z: -half };
  if (t < 2 * side) return { x: half, z: -half + (t - side) };
  if (t < 3 * side) return { x: half - (t - 2 * side), z: half };
  return { x: -half, z: half - (t - 3 * side) };
}

/**
 * Caminho dos monstros pelo castelo (o servidor é o único que anda monstros, então pode usar divisão e comparação à
 * vontade). Sem estado: vale a cada tick a partir de onde o monstro está. Devolve `null` se a linha reta `from → to`
 * não precisa de ajuda (mesma zona e sem parede no meio); a chamadora decide se ela está livre.
 *
 * - Zonas diferentes: vai até o vão (o do eixo mais perto) da parede a cruzar, atravessa reto e segue na próxima volta.
 * - Mesma zona mas parede no meio (dar a volta numa parede interna): anda pela linha do meio da zona rumo ao destino,
 *   no sentido mais curto, {@link WALK_AROUND_STEP} m por vez.
 */
export function castleWaypoint(from: CastlePoint, to: CastlePoint): CastlePoint | null {
  const fromZone: number = castleZoneOf(from.x, from.z);
  const toZone: number = castleZoneOf(to.x, to.z);
  if (fromZone === toZone) {
    const half: number | undefined = BAND_MIDDLE[fromZone];
    if (half === undefined) return null;
    const side: number = 8 * half;
    const here: number = perimeterPosition(from.x, from.z, half);
    let diff: number = perimeterPosition(to.x, to.z, half) - here;
    if (diff > side / 2) diff -= side;
    if (diff < -side / 2) diff += side;
    return perimeterPoint(here + Math.max(-WALK_AROUND_STEP, Math.min(WALK_AROUND_STEP, diff)), half);
  }
  const inward: boolean = toZone > fromZone;
  const index: number = inward ? fromZone : fromZone - 1;
  const ring: number | undefined = WALL_RINGS[index];
  const gateHalf: number | undefined = WALL_GATES[index];
  if (ring === undefined || gateHalf === undefined) return null;
  // Eixo do vão mais perto de onde está (empate: norte, depois oeste).
  const horizontal: boolean = Math.abs(from.x) > Math.abs(from.z);
  const unitX: number = horizontal ? (from.x < 0 ? -1 : 1) : 0;
  const unitZ: number = horizontal ? 0 : from.z > 0 ? 1 : -1;
  const along: number = from.x * unitX + from.z * unitZ;
  const lateral: number = from.x * unitZ - from.z * unitX;
  const inDoor: boolean = Math.abs(lateral) < gateHalf && Math.abs(along - ring) <= GATE_DEPTH;
  const target: number = ring + (inDoor === inward ? -GATE_LEAD : GATE_LEAD);
  return { x: unitX * target, z: unitZ * target };
}
