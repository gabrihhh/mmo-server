/**
 * Pontos de coleta dos mapas ([JOGO-34], [MUN-07]): montinhos de areia e cogumelos. Chegar perto e segurar "Coletar"
 * {@link GATHER_SECONDS} s dá 1 unidade. Cada mapa tem {@link WORLD_GATHER_PER_ITEM} pontos de cada item em lugares
 * **sorteados** (fora do quadrado do castelo, dos acampamentos e da frente dos arcos); coletado, o ponto **some para
 * todos** e volta em **outro lugar sorteado** {@link WORLD_GATHER_RESPAWN_SECONDS} s depois. Quem conta o tempo, a
 * distância e o sumiço é a `Zone`; aqui ficam as regras fixas e o sorteio do lugar.
 *
 * > mudança (2026-12-09, pedido do dono): antes a areia ficava fixa na praia e os cogumelos fixos pelo mapa 0-40, e o
 * > ponto sumia só para quem coletou (60 s).
 *
 * ATENÇÃO: os pontos vão ao cliente no `welcome` e no `gather_nodes` (`gatherNodes`), desenhados por
 * `mmo-client/scripts/world/gather_nodes.gd`.
 */

/** Tempo segurando "Coletar" até ganhar o item (s). Levar dano, andar ou morrer cancela. */
export const GATHER_SECONDS = 2;
/** Distância máxima (m, do centro do jogador ao ponto, sem contar o corpo) para começar a coletar. */
export const GATHER_RANGE = 2.5;

/** Itens que nascem nos mapas: areia (vidro na fornalha) e os dois cogumelos (poções). */
export const WORLD_GATHER_ITEMS: readonly string[] = ["sand", "red_mushroom", "blue_mushroom"];
/** Pontos de cada item por mapa ("pode ter pouco nascimento", pedido do dono). */
export const WORLD_GATHER_PER_ITEM = 4;
/** Segundos entre coletar um ponto e ele voltar em outro lugar. */
export const WORLD_GATHER_RESPAWN_SECONDS = 180;

/** Onde podem nascer os pontos de coleta de uma zona e quantos de cada item. Metros. */
export interface GatherConfig {
  /** Itens (ids do catálogo) e quantos pontos de cada um. */
  readonly items: readonly string[];
  readonly perItem: number;
  /** Segundos até um ponto coletado voltar (em outro lugar). */
  readonly respawnSeconds: number;
  /** Nascem dentro do quadrado ±`half` em volta do centro... */
  readonly half: number;
  /** ...fora do quadrado ±`clearSquareHalf` do centro (o castelo)... */
  readonly clearSquareHalf: number;
  /** ...e fora destes círculos (acampamentos, frente dos arcos). */
  readonly blockers: readonly { readonly x: number; readonly z: number; readonly radius: number }[];
}

/** Distância mínima (m) entre dois pontos de coleta vivos ao mesmo tempo. */
const MIN_NODE_SPACING = 6;
/** Tentativas de sortear um lugar livre antes de aceitar um que só respeita o castelo e os círculos. */
const PLACE_TRIES = 40;

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** `true` se (x, z) está num lugar proibido de [config] (castelo ou círculo). */
function blocked(config: GatherConfig, x: number, z: number): boolean {
  if (Math.abs(x) < config.clearSquareHalf && Math.abs(z) < config.clearSquareHalf) return true;
  return config.blockers.some((circle) => Math.hypot(x - circle.x, z - circle.z) < circle.radius);
}

/**
 * Sorteia um lugar (m, arredondado a 10 cm) para um ponto de coleta de [config], longe dos pontos [taken] (pelo menos
 * {@link MIN_NODE_SPACING} m). Puro: recebe o sorteador.
 */
export function randomGatherPoint(
  config: GatherConfig,
  taken: readonly { readonly x: number; readonly z: number }[],
  random: () => number,
): { readonly x: number; readonly z: number } {
  let fallback: { readonly x: number; readonly z: number } | null = null;
  for (let i = 0; i < PLACE_TRIES; i++) {
    const x: number = round1((random() * 2 - 1) * config.half);
    const z: number = round1((random() * 2 - 1) * config.half);
    if (blocked(config, x, z)) continue;
    if (taken.every((other) => Math.hypot(other.x - x, other.z - z) >= MIN_NODE_SPACING)) return { x, z };
    fallback ??= { x, z };
  }
  // Mapa cheio (não acontece com os números de hoje): fica com um lugar permitido, ou a borda do castelo.
  return fallback ?? { x: round1(config.clearSquareHalf + 1), z: 0 };
}
