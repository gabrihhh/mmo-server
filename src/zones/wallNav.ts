/**
 * Monstros e as paredes dos acampamentos ([JOGO-18], [JOGO-32]): linha de visão e caminho pela abertura.
 *
 * Só o servidor usa (monstro não é previsto pelo cliente), então pode usar `atan2`, `cos` e `sin`. A geometria é a
 * mesma de {@link constrainWalls} (`CampWalls`): a paliçada é o círculo de raio `radius` menos a abertura.
 */
import { castleWaypoint } from "../castles/castleLayout.js";
import { constrainWalls, type CampWalls, type WallBox, type WallRing } from "../sim/movement.js";

/** Folga (m) do corpo do jogador/monstro: a abertura física é `gapHalf` + isto (o `gapHalf` já desconta o corpo). */
const BODY_RADIUS = 0.4;
/** Quanto (m) antes e depois da abertura o caminho passa para entrar reto nela. */
const GATE_LEAD = 1.5;
/** Quanto (m) em volta do portão (no sentido de entrar) vale "já estou na porta, siga reto". */
const GATE_DEPTH = 2;
/** Volta máxima (rad) por passo de decisão ao contornar o acampamento por fora (curta: a corda não corta a parede). */
const MAX_ARC = 0.25;
/** Quanto (m) além da paliçada fica o caminho em volta do acampamento (sai da abertura já afastando-se dela). */
const ARC_MARGIN = 2.5;

/** Ponto (x, z). */
export interface Point {
  readonly x: number;
  readonly z: number;
}

/** Folga (m) a mais que o raio de uma barraca/torre/totem para a casa de um monstro não ficar colada nela. */
const HOME_MARGIN = 0.15;

/**
 * Lugar livre mais perto de `p` para a CASA de um monstro: se `p` cai dentro de uma barraca, totem, torre ou em cima da
 * paliçada ([JOGO-18]), empurra para fora (mesma conta da colisão, {@link constrainWalls}, com `HOME_MARGIN` de folga).
 * Sem isto o monstro nasce preso: a colisão o tira da casa no primeiro passo e ele nunca mais consegue chegar nela
 * (fica "parado" encostado na barraca, voltando para casa para sempre; bug do dono, 2026-12-14).
 */
export function freeSpot(walls: CampWalls | undefined, p: Point): Point {
  if (walls === undefined) return p;
  const padded: CampWalls = {
    rings: walls.rings,
    posts: walls.posts.map((post) => ({ ...post, radius: post.radius + HOME_MARGIN })),
    boxes: (walls.boxes ?? []).map((box) => ({ x0: box.x0 - HOME_MARGIN, x1: box.x1 + HOME_MARGIN, z0: box.z0 - HOME_MARGIN, z1: box.z1 + HOME_MARGIN })),
  };
  let spot = { x: p.x, y: 0, z: p.z, rotY: 0 };
  // Empurrar de um objeto pode jogar dentro de outro: repete até estabilizar.
  for (let i = 0; i < 8; i++) {
    const next = constrainWalls(spot, padded);
    if (next === spot) break;
    spot = next;
  }
  return { x: spot.x, z: spot.z };
}

/** O ponto `p` passa pela abertura do anel (ou seja, a paliçada não está ali)? */
function inGap(ring: WallRing, px: number, pz: number): boolean {
  const dx: number = px - ring.x;
  const dz: number = pz - ring.z;
  return dx * ring.gapX + dz * ring.gapZ > 0 && Math.abs(dx * ring.gapZ - dz * ring.gapX) < ring.gapHalf + BODY_RADIUS;
}

/** Valores de t em (0, 1) onde o segmento a→b cruza o círculo (centro `c`, raio `r`). */
function circleCrossings(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, r: number): number[] {
  const dx: number = bx - ax;
  const dz: number = bz - az;
  const fx: number = ax - cx;
  const fz: number = az - cz;
  const a: number = dx * dx + dz * dz;
  if (a < 1e-12) return [];
  const b: number = 2 * (fx * dx + fz * dz);
  const c: number = fx * fx + fz * fz - r * r;
  const disc: number = b * b - 4 * a * c;
  if (disc < 0) return [];
  const root: number = Math.sqrt(disc);
  return [(-b - root) / (2 * a), (-b + root) / (2 * a)].filter((t: number) => t > 0 && t < 1);
}

/** Menor distância (m) do centro do anel ao segmento `a`→`b`. */
function segmentDistance(a: Point, b: Point, ring: WallRing): number {
  const dx: number = b.x - a.x;
  const dz: number = b.z - a.z;
  const length2: number = dx * dx + dz * dz;
  const t: number = length2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((ring.x - a.x) * dx + (ring.z - a.z) * dz) / length2));
  return Math.hypot(a.x + dx * t - ring.x, a.z + dz * t - ring.z);
}

/** O segmento a→b atravessa a parede reta `box` (encolhida do corpo: só a parede em si bloqueia a vista)? */
function boxBlocks(box: WallBox, ax: number, az: number, bx: number, bz: number): boolean {
  const x0: number = box.x0 + BODY_RADIUS;
  const x1: number = box.x1 - BODY_RADIUS;
  const z0: number = box.z0 + BODY_RADIUS;
  const z1: number = box.z1 - BODY_RADIUS;
  // Teste de "lajes" (slab): intervalo de t em [0, 1] em que o segmento está dentro de cada faixa.
  let tMin = 0;
  let tMax = 1;
  const axes: ReadonlyArray<readonly [number, number, number, number]> = [
    [ax, bx - ax, x0, x1],
    [az, bz - az, z0, z1],
  ];
  for (const [origin, delta, low, high] of axes) {
    if (Math.abs(delta) < 1e-12) {
      if (origin <= low || origin >= high) return false;
      continue;
    }
    const t1: number = (low - origin) / delta;
    const t2: number = (high - origin) / delta;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin >= tMax) return false;
  }
  return true;
}

/** O segmento a→b bate na paliçada (fora da abertura) ou numa torre? Quem está dentro da parede também conta. */
export function wallBlocks(walls: CampWalls | undefined, ax: number, az: number, bx: number, bz: number): boolean {
  if (walls === undefined) return false;
  for (const ring of walls.rings) {
    for (const t of circleCrossings(ax, az, bx, bz, ring.x, ring.z, ring.radius)) {
      if (!inGap(ring, ax + (bx - ax) * t, az + (bz - az) * t)) return true;
    }
  }
  for (const post of walls.posts) {
    const dx: number = bx - ax;
    const dz: number = bz - az;
    const length2: number = dx * dx + dz * dz;
    const t: number = length2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((post.x - ax) * dx + (post.z - az) * dz) / length2));
    // O círculo da torre já inclui o corpo: o que bloqueia a vista é só a torre em si.
    if (Math.hypot(ax + dx * t - post.x, az + dz * t - post.z) < post.radius - BODY_RADIUS) return true;
  }
  for (const box of walls.boxes ?? []) {
    if (boxBlocks(box, ax, az, bx, bz)) return true;
  }
  return false;
}

/**
 * Para onde andar agora para chegar em `to` sem bater na paliçada: o próprio `to` se o caminho está livre; senão um
 * ponto no caminho da abertura (entrar/sair do acampamento) ou, vindo de fora do outro lado, um ponto em volta dele.
 * Sem estado: vale a cada tick a partir de onde o monstro está.
 */
export function wallWaypoint(walls: CampWalls | undefined, from: Point, to: Point): Point {
  if (walls === undefined) return to;
  for (const ring of walls.rings) {
    const fromIn: boolean = Math.hypot(from.x - ring.x, from.z - ring.z) < ring.radius;
    const toIn: boolean = Math.hypot(to.x - ring.x, to.z - ring.z) < ring.radius;
    if (fromIn === toIn && (fromIn || segmentDistance(from, to, ring) >= ring.radius + 0.6)) continue;
    const onAxis = (along: number): Point => ({ x: ring.x + ring.gapX * along, z: ring.z + ring.gapZ * along });
    if (fromIn !== toIn) {
      const along: number = (from.x - ring.x) * ring.gapX + (from.z - ring.z) * ring.gapZ;
      const lateral: number = (from.x - ring.x) * ring.gapZ - (from.z - ring.z) * ring.gapX;
      const inDoor: boolean = Math.abs(along - ring.radius) <= GATE_DEPTH && Math.abs(lateral) < ring.gapHalf;
      // Na porta: segue reto para o lado de lá. Senão vai até a frente da porta do lado em que está.
      if (inDoor) return onAxis(ring.radius + (toIn ? -GATE_LEAD : GATE_LEAD));
      if (fromIn) return onAxis(ring.radius - GATE_LEAD);
    }
    // Fora do acampamento e longe da porta (ou cruzando-o de um lado a outro): anda em volta, rumo à porta ou ao destino.
    const goalAngle: number = fromIn !== toIn ? Math.atan2(ring.gapX, ring.gapZ) : Math.atan2(to.x - ring.x, to.z - ring.z);
    const here: number = Math.atan2(from.x - ring.x, from.z - ring.z);
    let diff: number = goalAngle - here;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    if (fromIn !== toIn && Math.abs(diff) < MAX_ARC) return onAxis(ring.radius + GATE_LEAD);
    const angle: number = here + Math.max(-MAX_ARC, Math.min(MAX_ARC, diff));
    const r: number = ring.radius + ARC_MARGIN;
    return { x: ring.x + Math.sin(angle) * r, z: ring.z + Math.cos(angle) * r };
  }
  // Castelo ([JOGO-29]): parede reta no meio do caminho → vai pelo vão / dá a volta (castleWaypoint).
  if ((walls.boxes ?? []).some((box) => boxBlocks(box, from.x, from.z, to.x, to.z))) {
    const way: Point | null = castleWaypoint(from, to);
    if (way !== null) return way;
  }
  return to;
}
