/**
 * Tutorial da primeira entrada (mmo-docs [JOGO-40]). Regras puras (sem banco nem rede): os passos, o que cada um
 * entrega e quando termina. Quem liga isto à conta e à rede é o `GameServer`.
 *
 * O jogador de conta nova segue uma fila de passos, **sem poder pular**: andar, ir ao Ferreiro, ir à Bancada de
 * alquimia, criar o rubi vermelho, melhorar a arma com ele, ir à Campina, usar o ataque, usar uma habilidade e
 * matar monstros até subir de nível. O passo atual fica na conta ({@link TutorialStep}); conta antiga (sem o campo)
 * conta como concluída.
 *
 * ATENÇÃO: os passos e o texto de cada um são espelhados no cliente (mmo-client/scripts/ui/tutorial_state.gd e
 * i18n/*.json, chaves `tutorial.*`): mudou a ordem ou os números → mudar lá também.
 */

/** Os passos do tutorial, em ordem. O número é o que a conta guarda e o protocolo manda (`tutorial.step`). */
export const TutorialStep = {
  /** Andar uns metros (joystick ou teclado). O cliente avisa ({@link TUTORIAL_WALK_METERS}). */
  Walk: 0,
  /** Chegar perto do Ferreiro (o servidor confere a distância). */
  Smith: 1,
  /** Chegar perto da Bancada de alquimia; aqui ganha os 10 fragmentos de rubi. */
  Alchemy: 2,
  /** Criar o rubi vermelho na Bancada. */
  Craft: 3,
  /** Voltar ao Ferreiro e melhorar a arma com o rubi no encaixe (a chance é simulada, {@link TUTORIAL_BASE_CHANCE}; sem o rubi o servidor recusa). */
  Upgrade: 4,
  /** Ir à Campina dos Novatos pelo portão do lobby. */
  Field: 5,
  /** Dar um golpe com o ataque simples da arma. */
  Attack: 6,
  /** Usar uma habilidade (carta) da arma. */
  Skill: 7,
  /** Matar monstros até subir de nível ({@link TUTORIAL_TARGET_LEVEL}). */
  Hunt: 8,
  /** Concluído (também o valor de contas antigas). */
  Done: 9,
} as const;

/** Número de um passo (0 a {@link TutorialStep.Done}). */
export type TutorialStepId = (typeof TutorialStep)[keyof typeof TutorialStep];

/** Passo de uma conta nova. */
export const TUTORIAL_START: TutorialStepId = TutorialStep.Walk;

/** Distância (m) que o cliente espera o jogador andar para dar o passo `Walk` por concluído. */
export const TUTORIAL_WALK_METERS = 6;

/** Fragmentos de rubi dados no passo `Alchemy`: o que a receita do rubi vermelho pede (`crafting.ts`). */
export const TUTORIAL_FRAGMENTS = 10;

/** Item da melhoria guiada: o rubi vermelho (+10%). */
export const TUTORIAL_STONE = "ruby_red";

/**
 * Chance (0 a 1) de sucesso **sem o rubi** na melhoria guiada: a de um item +10 (59%), para o rubi aparecer (69%) e ser
 * gasto — até o +5 a melhoria real nunca falha e o rubi não teria efeito. Só vale no passo `Upgrade`.
 */
export const TUTORIAL_BASE_CHANCE = 0.59;

/** Moedas mínimas que a conta precisa ter no passo `Upgrade` (o preço do +0 → +1, `BASE_UPGRADE_COST`). */
export const TUTORIAL_MIN_GOLD = 50;

/** Nível que o jogador precisa ter para o passo `Hunt` acabar (o jogo começa no nível 0: são ~8 monstros da Campina, [JOGO-31]). */
export const TUTORIAL_TARGET_LEVEL = 1;

/** Prêmio de concluir: moedas, XP (≈ 1 monstro do nível 1) e poções (id do item → quantidade). ATENÇÃO: o cliente mostra estes números (`TutorialDialog`). */
export const TUTORIAL_REWARD: { readonly gold: number; readonly xp: number; readonly items: Readonly<Record<string, number>> } = {
  gold: 200,
  xp: 20,
  items: { health_potion: 5, mana_potion: 5 },
};

/** Arma dada no passo `Upgrade` a quem não tem nenhuma (conta que não escolheu arma inicial). */
export const TUTORIAL_FALLBACK_WEAPON = "knight_sword";

/** Zona do passo `Field` em diante (mapa de nível baixo, ligado ao portão sul do lobby). */
export const TUTORIAL_FIELD_ZONE = "campina";

/** `true` se o passo termina por aviso do cliente (`tutorial_ack`); os outros, por eventos do servidor. */
export function isAckStep(step: number): boolean {
  return step === TutorialStep.Walk || step === TutorialStep.Smith || step === TutorialStep.Alchemy;
}

/** `true` se há tutorial em andamento neste passo (conta nova que ainda não terminou). */
export function isTutorialActive(step: number): boolean {
  return step >= TutorialStep.Walk && step < TutorialStep.Done;
}

/** Próximo passo depois de [step] (o último é `Done`). */
export function nextTutorialStep(step: number): TutorialStepId {
  return readTutorialStep(step + 1);
}

/**
 * Lê o passo guardado no banco: número inteiro de 0 a `Done`. `undefined` ou formato estranho = `Done` (conta antiga
 * nunca passa pelo tutorial).
 */
export function readTutorialStep(raw: unknown): TutorialStepId {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < TutorialStep.Walk) return TutorialStep.Done;
  return ORDER.find((step) => step === raw) ?? TutorialStep.Done;
}

/** Todos os passos em ordem (para validar o número lido). */
const ORDER: readonly TutorialStepId[] = [
  TutorialStep.Walk,
  TutorialStep.Smith,
  TutorialStep.Alchemy,
  TutorialStep.Craft,
  TutorialStep.Upgrade,
  TutorialStep.Field,
  TutorialStep.Attack,
  TutorialStep.Skill,
  TutorialStep.Hunt,
  TutorialStep.Done,
];
