/**
 * IA dos monstros ([JOGO-32], passo 6 do [ROAD-07], skills `game-ai` e `ai-behavior-trees-utility-ai`): a memória de
 * cada monstro ({@link MonsterMind}) e as contas puras que a zona usa a cada tick (`Zone.zombieThink`). Testadas sem
 * zona em `test/monsterAi.test.ts`.
 *
 * Estados (uma máquina pequena; árvore de comportamento seria exagero para o tamanho de hoje):
 * - **parado/passeando** (sem ninguém na ameaça): de vez em quando anda devagar até um ponto a até
 *   {@link WANDER_RADIUS} m de casa — só se houver jogador por perto (área vazia não gasta nada);
 * - **notou** ({@link REACTION_SECONDS}): alguém entrou na ameaça; vira para ele e espera (o cliente mostra "!");
 * - **luta**: alvo pela ameaça ([JOGO-14]); persegue com folga ({@link chaseStep}), o papel decide o resto
 *   ({@link MonsterRole}): à distância recua de quem encosta, chefe fica com raiva abaixo da metade da vida;
 * - **voltando** (desistiu): anda para casa e enche a vida (já existia, `returning`).
 * Em todos: monstros não entram um no outro ({@link separationPush}).
 */

/** Papel do monstro na luta. Monstro novo ("mais tipos de monstro") = escolher um destes + números. */
export type MonsterRole = "melee" | "ranged" | "boss";

/** Tempo (s) entre notar alguém e começar a agir (o jogador vê o "!" e pode reagir). */
export const REACTION_SECONDS = 0.4;
/** Perseguição com folga: chega a esta fração do alcance do golpe e só volta a andar quando o alvo sai do alcance. */
export const CHASE_STOP_FRACTION = 0.8;
/** Distância mínima (m) entre os corpos de dois monstros (somada aos raios deles). */
export const SEPARATION_GAP = 0.15;
/** Fração da sobreposição desfeita por tick (suave: não "pula"). */
export const SEPARATION_STRENGTH = 0.5;
/** Passeio: até quantos metros de casa, a que fração da velocidade e de quanto em quanto tempo (s). */
export const WANDER_RADIUS = 2.5;
export const WANDER_SPEED_FRACTION = 0.35;
export const WANDER_MIN_SECONDS = 4;
export const WANDER_MAX_SECONDS = 9;
/** Só passeia se houver jogador a até esta distância (m) de casa. */
export const WANDER_ACTIVE_RADIUS = 40;
/** À distância: recua quando o alvo chega a menos de tantos metros, anda tantos metros para trás e espera (s). */
export const KITE_TRIGGER_DISTANCE = 3;
export const KITE_STEP_DISTANCE = 3.5;
export const KITE_COOLDOWN_SECONDS = 3;
/** Chefe: fica com raiva abaixo desta fração da vida; com raiva anda mais rápido e a habilidade volta mais cedo. */
export const RAGE_HP_FRACTION = 0.5;
export const RAGE_SPEED_MULTIPLIER = 1.25;
export const RAGE_COOLDOWN_MULTIPLIER = 0.5;

/** Ponto no chão (m). */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

/** Memória de um monstro entre um tick e outro. Zera ao reaparecer e ao voltar para casa ({@link resetMind}). */
export interface MonsterMind {
  /** Notou alguém: só age a partir deste tick (0 = não está esperando). */
  alertUntilTick: number;
  /** Já passou do "notou" nesta luta. */
  engaged: boolean;
  /** Perseguindo (com folga, {@link chaseStep}). */
  chasing: boolean;
  /** Passeio: para onde está indo (`null` = parado) e quando escolhe o próximo ponto. */
  wanderTarget: GroundPoint | null;
  nextWanderTick: number;
  /** À distância: para onde está recuando (`null` = não está), até quando, e quando pode recuar de novo. */
  kiteTarget: GroundPoint | null;
  kiteUntilTick: number;
  kiteReadyTick: number;
  /** Chefe com raiva (abaixo de {@link RAGE_HP_FRACTION} da vida) nesta luta. */
  enraged: boolean;
}

/** Memória nova (monstro em casa, calmo). */
export function newMind(): MonsterMind {
  return {
    alertUntilTick: 0,
    engaged: false,
    chasing: false,
    wanderTarget: null,
    nextWanderTick: 0,
    kiteTarget: null,
    kiteUntilTick: 0,
    kiteReadyTick: 0,
    enraged: false,
  };
}

/** Esquece a luta (voltou para casa, reapareceu). O próximo passeio fica para `nextWanderTick`. */
export function resetMind(mind: MonsterMind, nextWanderTick: number = 0): void {
  Object.assign(mind, newMind(), { nextWanderTick });
}

/**
 * Perseguição com folga (sem o "passo, para, passo"): parado, só volta a andar quando o alvo sai do alcance
 * (`distance` > `range`); andando, só para quando chega a {@link CHASE_STOP_FRACTION} do alcance. Devolve se deve
 * andar neste tick.
 */
export function chaseStep(chasing: boolean, distance: number, range: number): boolean {
  if (chasing) return distance > range * CHASE_STOP_FRACTION;
  return distance > range;
}

/** Vizinho para {@link separationPush}: onde está e o raio do corpo (m). */
export interface BodyCircle extends GroundPoint {
  readonly radius: number;
}

/**
 * Empurrão (m) que afasta um monstro em `self` dos `neighbors` que encostam nele: para cada um mais perto que a soma
 * dos raios + {@link SEPARATION_GAP}, {@link SEPARATION_STRENGTH} da sobreposição na direção contrária; o total fica
 * limitado a `maxStep`. Dois no mesmo ponto: separa por uma direção fixa (determinística) a partir do índice.
 */
export function separationPush(self: BodyCircle, neighbors: readonly BodyCircle[], maxStep: number): GroundPoint {
  let pushX: number = 0;
  let pushZ: number = 0;
  neighbors.forEach((other, index) => {
    const dx: number = self.x - other.x;
    const dz: number = self.z - other.z;
    const distance: number = Math.sqrt(dx * dx + dz * dz);
    const minimum: number = self.radius + other.radius + SEPARATION_GAP;
    if (distance >= minimum) return;
    const overlap: number = (minimum - distance) * SEPARATION_STRENGTH;
    if (distance < 1e-6) {
      const angle: number = (index + 1) * 2.399963; // ângulo de ouro: espalha em volta
      pushX += Math.cos(angle) * overlap;
      pushZ += Math.sin(angle) * overlap;
      return;
    }
    pushX += (dx / distance) * overlap;
    pushZ += (dz / distance) * overlap;
  });
  const length: number = Math.sqrt(pushX * pushX + pushZ * pushZ);
  if (length > maxStep && length > 0) {
    pushX = (pushX / length) * maxStep;
    pushZ = (pushZ / length) * maxStep;
  }
  return { x: pushX, z: pushZ };
}

/** Ponto do passeio: sorteado num círculo de {@link WANDER_RADIUS} m em volta de `home` (`random` de 0 a 1). */
export function wanderPoint(home: GroundPoint, random: () => number): GroundPoint {
  const angle: number = random() * Math.PI * 2;
  const distance: number = Math.sqrt(random()) * WANDER_RADIUS;
  return { x: home.x + Math.cos(angle) * distance, z: home.z + Math.sin(angle) * distance };
}

/** Ticks até o próximo passeio (entre {@link WANDER_MIN_SECONDS} e {@link WANDER_MAX_SECONDS}). */
export function wanderDelayTicks(random: () => number, tickRateHz: number): number {
  return Math.round((WANDER_MIN_SECONDS + random() * (WANDER_MAX_SECONDS - WANDER_MIN_SECONDS)) * tickRateHz);
}

/**
 * Para onde o monstro à distância recua: {@link KITE_STEP_DISTANCE} m para longe do alvo, mas sem passar de
 * `leashRadius` − 1 m de casa (se passaria, recua só até lá; nunca desiste por causa do recuo).
 */
export function kitePoint(self: GroundPoint, target: GroundPoint, home: GroundPoint, leashRadius: number): GroundPoint {
  let dx: number = self.x - target.x;
  let dz: number = self.z - target.z;
  let length: number = Math.sqrt(dx * dx + dz * dz);
  if (length < 1e-6) {
    dx = self.x - home.x;
    dz = self.z - home.z;
    length = Math.sqrt(dx * dx + dz * dz);
    if (length < 1e-6) {
      dx = 0;
      dz = 1;
      length = 1;
    }
  }
  let x: number = self.x + (dx / length) * KITE_STEP_DISTANCE;
  let z: number = self.z + (dz / length) * KITE_STEP_DISTANCE;
  const maxFromHome: number = Math.max(0, leashRadius - 1);
  const hx: number = x - home.x;
  const hz: number = z - home.z;
  const fromHome: number = Math.sqrt(hx * hx + hz * hz);
  if (fromHome > maxFromHome && fromHome > 0) {
    x = home.x + (hx / fromHome) * maxFromHome;
    z = home.z + (hz / fromHome) * maxFromHome;
  }
  return { x, z };
}

/** O chefe deve ficar com raiva agora? (papel chefe, ainda calmo e com vida ≤ {@link RAGE_HP_FRACTION}). */
export function shouldEnrage(role: MonsterRole, enraged: boolean, hp: number, maxHp: number): boolean {
  return role === "boss" && !enraged && maxHp > 0 && hp / maxHp <= RAGE_HP_FRACTION;
}
