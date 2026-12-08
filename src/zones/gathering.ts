/**
 * Pontos de coleta do mapa ([JOGO-34]): montinhos de areia e cogumelos. Chegar perto e segurar "Coletar"
 * {@link GATHER_SECONDS} s dá 1 unidade; o ponto some **só para quem coletou** e volta para ele em
 * {@link GATHER_RESPAWN_SECONDS} s. Quem conta o tempo, a distância e o sumiço é a `Zone`; aqui ficam as regras fixas
 * e onde cada ponto fica.
 *
 * ATENÇÃO: os pontos vão ao cliente no `welcome` (`gatherNodes`), desenhados por
 * `mmo-client/scripts/world/gather_nodes.gd`.
 */

/** Tempo segurando "Coletar" até ganhar o item (s). Levar dano, andar ou morrer cancela. */
export const GATHER_SECONDS = 2;
/** Depois de coletado, quanto tempo (s) o ponto fica sumido para quem coletou. */
export const GATHER_RESPAWN_SECONDS = 60;
/** Distância máxima (m, do centro do jogador ao ponto, sem contar o corpo) para começar a coletar. */
export const GATHER_RANGE = 2.5;

/** Um ponto de coleta: o item que dá e onde fica (m). */
export interface GatherNodeConfig {
  readonly id: string;
  readonly itemId: string;
  readonly x: number;
  readonly z: number;
}

/**
 * Centro (m) e raio (m) da praia do mapa 0-40: ao sul-sudeste da praça, entre a trilha do sul e a diagonal, na área dos
 * níveis baixos. ATENÇÃO: igual ao acampamento `praia` do mapa voxel (mmo-create/jobs/mapa-0-40-voxel, raio 6,5).
 */
export const MAP_0_40_BEACH = { x: 10, z: 22, radius: 6 } as const;
/** Montinhos de areia na praia. */
export const MAP_0_40_SAND_NODES = 12;
/** Cogumelos de cada cor no mapa 0-40. */
export const MAP_0_40_MUSHROOMS_PER_COLOR = 40;
/** Os cogumelos ficam fora deste quadrado em volta do centro (m, metade do lado): praça e degraus. */
const MUSHROOM_CLEAR_HALF = 13;
/** Distância (m) do centro: mais da metade dos cogumelos fica até {@link MUSHROOM_NEAR_RADIUS} (Campina e Bosque). */
const MUSHROOM_NEAR_RADIUS = 60;
/** Raio máximo (m) dos cogumelos: um pouco antes do limite andável (±150 m). */
const MUSHROOM_FAR_RADIUS = 140;
/** Parte dos cogumelos perto do centro (0,6 = 60%). */
const MUSHROOM_NEAR_SHARE = 0.6;

/** Sorteador com semente (mulberry32): o mesmo mapa toda vez que o servidor sobe. */
function seeded(seed: number): () => number {
  let state: number = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t: number = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/**
 * Pontos de coleta do mapa 0-40: {@link MAP_0_40_SAND_NODES} montinhos de areia espalhados na praia
 * ({@link MAP_0_40_BEACH}) e {@link MAP_0_40_MUSHROOMS_PER_COLOR} cogumelos de cada cor pelo mapa, 60% até 60 m do
 * centro (mais na Campina e no Bosque) e o resto até 140 m, fora da praça. Posições fixas (semente).
 */
export function map040GatherNodes(): GatherNodeConfig[] {
  const random: () => number = seeded(40_2026);
  const nodes: GatherNodeConfig[] = [];
  for (let i: number = 0; i < MAP_0_40_SAND_NODES; i++) {
    // Raiz quadrada: espalha por igual na área do círculo (sem amontoar no meio).
    const angle: number = random() * Math.PI * 2;
    const distance: number = Math.sqrt(random()) * (MAP_0_40_BEACH.radius - 1);
    nodes.push({ id: `sand_${i + 1}`, itemId: "sand", x: round1(MAP_0_40_BEACH.x + Math.cos(angle) * distance), z: round1(MAP_0_40_BEACH.z + Math.sin(angle) * distance) });
  }
  for (const itemId of ["red_mushroom", "blue_mushroom"]) {
    for (let i: number = 0; i < MAP_0_40_MUSHROOMS_PER_COLOR; i++) {
      const near: boolean = random() < MUSHROOM_NEAR_SHARE;
      const min: number = near ? MUSHROOM_CLEAR_HALF + 2 : MUSHROOM_NEAR_RADIUS;
      const max: number = near ? MUSHROOM_NEAR_RADIUS : MUSHROOM_FAR_RADIUS;
      let x: number = 0;
      let z: number = 0;
      // Sorteia de novo se caiu na praça ou na praia (raro).
      do {
        const angle: number = random() * Math.PI * 2;
        const distance: number = min + random() * (max - min);
        x = round1(Math.cos(angle) * distance);
        z = round1(Math.sin(angle) * distance);
      } while (
        (Math.abs(x) < MUSHROOM_CLEAR_HALF && Math.abs(z) < MUSHROOM_CLEAR_HALF) ||
        Math.hypot(x - MAP_0_40_BEACH.x, z - MAP_0_40_BEACH.z) < MAP_0_40_BEACH.radius + 1
      );
      nodes.push({ id: `${itemId}_${i + 1}`, itemId, x, z });
    }
  }
  return nodes;
}
