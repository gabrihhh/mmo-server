/**
 * Modelo do balanceamento ([JOGO-31], passo 5 do [ROAD-07], skill `rpg`): uma conta simples, por nível, de quanto
 * tempo um jogador leva para matar um zumbi do seu nível, quanto tempo aguenta apanhando dele e quantos minutos leva
 * para subir. Usa os números de verdade do servidor (catálogo, zumbis, curvas de nível); não roda luta. Serve para
 * o `test/balance.test.ts` (falha se sair dos alvos aprovados pelo dono) e para imprimir a tabela
 * (`npm run balance`).
 *
 * Suposições (estimativas, não medidas em jogo — conferir no aparelho):
 * - o jogador usa o ataque simples e as cartas da ARMA sempre que prontas, e acerta {@link HIT_RATE} dos golpes;
 *   lançar uma carta tira esse tempo do ataque simples;
 * - "itens do seu nível": {@link GEAR_DAMAGE_PER_LEVEL} de dano por nível (4 peças comuns do nível dele: ~2 pontos
 *   por nível cada, espalhados por ~4 atributos ⇒ ~2 pontos de Dano por nível no total, +1% cada);
 * - o zumbi usa o golpe e a habilidade sempre que prontos e acerta tudo (sem desviar);
 * - entre um zumbi e outro: {@link TRAVEL_SECONDS} andando/respirando.
 */
import { ITEMS, MONSTER_ABILITIES, type AbilityDef, type ItemDef } from "../items/catalog.js";
import { monsterDefense } from "../items/attributes.js";
import { PLAYER_MAX_HP } from "../combat/stats.js";
import { ZOMBIE_DAMAGE_MULTIPLIER, ZOMBIE_FIGHTER_HP } from "../zones/zones.js";
import { MONSTER_EDGE, killsToLevel, monsterFactor, playerFactor } from "./level.js";

/** Fração dos golpes do jogador que acertam (mira livre, alvo andando). */
export const HIT_RATE = 0.8;
/** Dano extra dos itens do seu nível, por nível (0,02 = +2% por nível). */
export const GEAR_DAMAGE_PER_LEVEL = 0.02;
/** Segundos entre um zumbi e o próximo (andar até ele, esperar reaparecer). */
export const TRAVEL_SECONDS = 12;

/** Arma de cada classe usada na conta. */
export const CLASS_WEAPONS: Readonly<Record<string, string>> = {
  Mago: "arcane_staff",
  Cavaleiro: "knight_sword",
  Atirador: "ranger_crossbow",
  Assassino: "assassin_daggers",
  Curandeiro: "healer_tome",
};

/** Dano por segundo da arma `weaponId` com força 1 (ataque simples + cartas de dano, já com {@link HIT_RATE}). */
export function weaponDps(weaponId: string): number {
  const def: ItemDef | undefined = ITEMS[weaponId];
  if (def === undefined || def.basicAttack === null) return 0;
  const basic: AbilityDef = def.basicAttack;
  let castingShare: number = 0;
  let cardsDps: number = 0;
  for (const card of def.abilities) {
    if (card.damage <= 0 || card.cooldown <= 0) continue;
    castingShare += card.castTime / card.cooldown;
    cardsDps += card.damage / card.cooldown;
  }
  const basicDps: number = basic.castTime > 0 ? basic.damage / basic.castTime : 0;
  return (basicDps * Math.max(0, 1 - castingShare) + cardsDps) * HIT_RATE;
}

/** Dano por segundo de um zumbi (golpe + habilidade, força 1). */
export function zombieDps(fighter: boolean): number {
  const [attack, skill] = fighter ? ["zombie_punch", "zombie_bash"] : ["zombie_spit", "acid_glob"];
  let dps: number = 0;
  for (const id of [attack, skill]) {
    const ability: AbilityDef | undefined = id === undefined ? undefined : MONSTER_ABILITIES[id];
    if (ability !== undefined && ability.cooldown > 0) dps += ability.damage / ability.cooldown;
  }
  return dps * ZOMBIE_DAMAGE_MULTIPLIER;
}

/** Uma linha da tabela. */
export interface BalanceRow {
  readonly level: number;
  /** Vida máxima do jogador (itens +0). */
  readonly playerHp: number;
  /** Vida do zumbi lutador do mesmo nível. */
  readonly zombieHp: number;
  /** Segundos para matar o lutador, por classe (com itens do seu nível). */
  readonly killSeconds: Readonly<Record<string, number>>;
  /** Segundos para matar o lutador sem itens (+0), por classe. */
  readonly killSecondsNoGear: Readonly<Record<string, number>>;
  /** Segundos que o jogador aguenta apanhando do lutador (itens +0, sem defesa, sem desviar). */
  readonly surviveSeconds: number;
  /** Idem contra o cuspidor. */
  readonly surviveShooterSeconds: number;
  /** Minutos para subir de nível (Mago com itens do seu nível, um zumbi por vez). */
  readonly minutesToLevel: number;
}

/** Calcula a linha do nível `level`. */
export function balanceRow(level: number): BalanceRow {
  const pf: number = playerFactor(level);
  const mf: number = monsterFactor(level);
  const zombieHp: number = ZOMBIE_FIGHTER_HP * MONSTER_EDGE * mf;
  const defense: number = monsterDefense(level);
  const gear: number = 1 + GEAR_DAMAGE_PER_LEVEL * level;
  const killSeconds: Record<string, number> = {};
  const killSecondsNoGear: Record<string, number> = {};
  for (const [name, weapon] of Object.entries(CLASS_WEAPONS)) {
    const dps: number = weaponDps(weapon) * pf * (1 - defense);
    killSeconds[name] = dps > 0 ? zombieHp / (dps * gear) : Infinity;
    killSecondsNoGear[name] = dps > 0 ? zombieHp / dps : Infinity;
  }
  const playerHp: number = PLAYER_MAX_HP * pf;
  const mageKill: number = killSeconds["Mago"] ?? Infinity;
  return {
    level,
    playerHp,
    zombieHp,
    killSeconds,
    killSecondsNoGear,
    surviveSeconds: playerHp / (zombieDps(true) * mf),
    surviveShooterSeconds: playerHp / (zombieDps(false) * mf),
    minutesToLevel: (killsToLevel(level) * (mageKill + TRAVEL_SECONDS)) / 60,
  };
}

/** Horas para ir do nível 0 até `level` (soma dos {@link BalanceRow.minutesToLevel}). */
export function hoursToReach(level: number): number {
  let minutes: number = 0;
  for (let l: number = 0; l < level; l++) minutes += balanceRow(l).minutesToLevel;
  return minutes / 60;
}
