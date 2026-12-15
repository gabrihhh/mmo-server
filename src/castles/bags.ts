/**
 * Bolsa de gold do castelo ([JOGO-29], plano `mmo-docs/plans/plan-5/`): tipos, constantes e a conta do círculo de PvP.
 * Módulo PURO. Quem guarda a bolsa é a `Zone`: **carregada** por um jogador ({@link BagInfo} no jogador) ou **no chão**
 * ({@link GroundBag}) no ponto onde caiu. O gold dela sai do baú do castelo (`Castles.takeBag`) e só vira dinheiro de
 * verdade quando o jogador entra no lobby com ela (`GameServer.moveToZone`). A bolsa NÃO é item do inventário: não vai
 * para troca, mercado nem Armazém.
 *
 * Soltar: dar ou receber dano (jogador ou monstro), morrer ou desconectar → cai no ponto e o círculo fica ali.
 * Pegar do chão: {@link BAG_PICKUP_SECONDS} s parado, qualquer dano (dado ou recebido) reseta.
 * Círculo: raio {@link BAG_CIRCLE_RADIUS} m em volta de quem carrega e de cada bolsa no chão; dentro dele o PvP vale
 * sem limite de nível (grupo e guilda iguais continuam sem se bater).
 */

/** Raio (m) do círculo de PvP livre em volta da bolsa carregada ou no chão. Provisório ([JOGO-29]). */
export const BAG_CIRCLE_RADIUS = 40;
/** Segundos parado, sem levar nem dar dano, para pegar uma bolsa do chão. */
export const BAG_PICKUP_SECONDS = 10;
/** Distância máxima (m) do jogador à bolsa no chão para começar a pegar. Provisório. */
export const BAG_PICKUP_RANGE = 2.5;

/** Uma bolsa: de que castelo saiu (para a entrega e o reinício) e quanto gold tem (valor exato). */
export interface BagInfo {
  /** Identificador único enquanto o servidor está ligado. */
  readonly id: string;
  /** Mapa do castelo de onde saiu. */
  readonly mapId: string;
  /** Gold dentro dela (inteiro). */
  readonly gold: number;
}

/** Bolsa no chão de uma zona: a bolsa e o ponto (m, coordenadas do mapa) onde caiu. */
export interface GroundBag extends BagInfo {
  readonly x: number;
  readonly z: number;
}

/** O ponto (x, z) está dentro do círculo de PvP de alguma das bolsas em `centers` (distância ≤ {@link BAG_CIRCLE_RADIUS})? */
export function inBagCircle(x: number, z: number, centers: Iterable<{ readonly x: number; readonly z: number }>): boolean {
  for (const center of centers) {
    if (Math.hypot(x - center.x, z - center.z) <= BAG_CIRCLE_RADIUS) return true;
  }
  return false;
}
