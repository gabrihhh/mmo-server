/**
 * Regras de nome além do formato ({@link isValidUsername}): nomes proibidos (cadastro e troca de nome) e, na Loja
 * premium, a troca de nome com espera e reserva ([JOGO-38], [INFRA-07]). Regras puras, sem banco.
 *
 * ATENÇÃO: o cliente repete a lista de proibidos só para avisar na hora (mmo-client/scripts/network/protocol.gd,
 * `is_forbidden_username`). Quem decide é sempre o servidor.
 */

/** Começos proibidos, já na forma de {@link nameVariantKey} (decisão do dono, 2026-12-09). */
const FORBIDDEN_PREFIXES: readonly string[] = ["admin", "suporte", "moderador", "patara", "convidado"];

/** "GM" sozinho ou seguido de números (GM, GM1, G_M); "Agmar" passa. Testado em minúsculas sem `_` (sem trocar números). */
const FORBIDDEN_GM: RegExp = /^gm\d*$/;

/** O nome do convidado: `Convidado_` + números (como o cliente gera). */
const GUEST_NAME: RegExp = /^convidado_\d+$/i;

/** Números parecidos com letras, para pegar variações como `Adm1n` e `5uporte`. */
const LOOKALIKE: Readonly<Record<string, string>> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" };

/**
 * Forma de comparar com a lista de proibidos: minúsculas, sem `_` e com números parecidos trocados por letras
 * (`Adm1n_` → `admin`). Só para essa conferência; a unicidade usa `normalizeKey`.
 */
export function nameVariantKey(username: string): string {
  let key: string = "";
  for (const char of username.trim().toLowerCase()) {
    if (char === "_") continue;
    key += LOOKALIKE[char] ?? char;
  }
  return key;
}

/**
 * `true` se [username] é proibido: começa com Admin, Suporte, Moderador, Patara ou Convidado, ou é "GM" (+ números),
 * em qualquer variação de maiúsculas, `_` e números parecidos. Exceção: `Convidado_<n>` no **cadastro** com o e-mail
 * do convidado ([guestEmail] = `true`), que é o botão "Entrar como convidado". Na troca de nome passe `false`.
 */
export function isForbiddenUsername(username: string, guestEmail: boolean): boolean {
  if (guestEmail && GUEST_NAME.test(username.trim())) return false;
  const key: string = nameVariantKey(username);
  const plain: string = username.trim().toLowerCase().replaceAll("_", "");
  return FORBIDDEN_GM.test(plain) || FORBIDDEN_PREFIXES.some((prefix) => key.startsWith(prefix));
}


/** Espera entre trocas de nome, em ms (30 dias, [JOGO-38]). */
export const RENAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
/** Quanto tempo o nome antigo fica reservado para o dono, em ms (30 dias). */
export const NAME_RESERVATION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Uma chave de nome da conta (campo `nameKeys`, com índice único no banco): o nome atual (`until` = `null`) ou um nome
 * antigo reservado até `until` (ms). Duas contas nunca têm a mesma `key`; a mesma conta pode (voltar ao antigo).
 */
export interface NameKey {
  /** O nome normalizado (`normalizeKey`): é o que o índice único compara. */
  readonly key: string;
  /** O nome como foi digitado (para mostrar "Voltar para X"). */
  readonly username: string;
  /** Fim da reserva (ms); `null` = nome atual. */
  readonly until: number | null;
}

/** Uma linha do histórico de nomes (só a equipe vê, nos tickets). */
export interface NameHistoryEntry {
  /** O nome que a conta usou. */
  readonly username: string;
  /** Até quando (ms) usou esse nome. */
  readonly until: number;
}

/** Recusa da troca de nome antes de ir ao banco. */
export type RenameCheckFailure = "invalid_username" | "username_forbidden" | "same_username" | "rename_cooldown";

/** Resultado da conferência: pode seguir (e se é a volta a um nome reservado próprio) ou o motivo. */
export type RenameCheck =
  | { readonly ok: true; readonly returning: boolean }
  | { readonly ok: false; readonly reason: RenameCheckFailure; readonly availableAt?: number };

/** O que a conferência precisa saber da conta. */
export interface RenameSubject {
  readonly username: string;
  readonly renamedAt: number | null;
  readonly nameKeys: readonly NameKey[];
}

/** Reservas ainda valendo em [nowMs] (sem o nome atual). */
export function activeReservations(keys: readonly NameKey[], nowMs: number): NameKey[] {
  return keys.filter((entry) => entry.until !== null && entry.until > nowMs);
}

/** Quando (ms) a conta pode trocar de nome de novo; 0 = já pode. */
export function renameAvailableAt(renamedAt: number | null): number {
  return renamedAt === null ? 0 : renamedAt + RENAME_COOLDOWN_MS;
}

/**
 * Confere a troca de [subject] para [newUsername] em [nowMs], sem banco: formato, proibidos, igual ao atual (até nas
 * maiúsculas), espera de 30 dias. Só mudar maiúsculas/minúsculas é aceito (custa e conta a espera). Voltar a um nome
 * antigo **reservado para a própria conta** não espera. Quem está livre/reservado por outro é decidido no banco.
 */
export function checkRename(subject: RenameSubject, newUsername: string, nowMs: number, isValid: (name: string) => boolean): RenameCheck {
  const name: string = newUsername.trim();
  if (!isValid(name)) return { ok: false, reason: "invalid_username" };
  if (isForbiddenUsername(name, false)) return { ok: false, reason: "username_forbidden" };
  if (name === subject.username) return { ok: false, reason: "same_username" };
  const key: string = name.toLowerCase();
  const returning: boolean = activeReservations(subject.nameKeys, nowMs).some((entry) => entry.key === key);
  const availableAt: number = renameAvailableAt(subject.renamedAt);
  if (!returning && availableAt > nowMs) return { ok: false, reason: "rename_cooldown", availableAt };
  return { ok: true, returning };
}

/**
 * Chaves de nome depois da troca de [oldName] para [newName] em [nowMs]: o novo vira o atual, o antigo fica reservado
 * por {@link NAME_RESERVATION_MS}, as reservas vencidas saem e o novo sai da lista de reservas (se era uma volta).
 * Só maiúsculas mudaram (mesma chave) = só o atual, sem reserva.
 */
export function nextNameKeys(keys: readonly NameKey[], oldName: string, newName: string, nowMs: number): NameKey[] {
  const oldKey: string = oldName.trim().toLowerCase();
  const newKey: string = newName.trim().toLowerCase();
  const kept: NameKey[] = activeReservations(keys, nowMs).filter((entry) => entry.key !== newKey && entry.key !== oldKey);
  const reserved: NameKey[] = oldKey === newKey ? [] : [{ key: oldKey, username: oldName.trim(), until: nowMs + NAME_RESERVATION_MS }];
  return [{ key: newKey, username: newName.trim(), until: null }, ...reserved, ...kept];
}

/** Lê as chaves de nome guardadas; sem nada (conta antiga) = só o nome atual. */
export function readNameKeys(raw: unknown, username: string): NameKey[] {
  const current: NameKey = { key: username.trim().toLowerCase(), username, until: null };
  if (!Array.isArray(raw)) return [current];
  const reserved: NameKey[] = [];
  for (const value of raw) {
    if (typeof value !== "object" || value === null) continue;
    const key: unknown = Reflect.get(value, "key");
    const name: unknown = Reflect.get(value, "username");
    const until: unknown = Reflect.get(value, "until");
    if (typeof key !== "string" || typeof until !== "number" || key === current.key) continue;
    reserved.push({ key, username: typeof name === "string" ? name : key, until });
  }
  return [current, ...reserved];
}

/** Lê o histórico de nomes guardado; estragado = vazio. */
export function readNameHistory(raw: unknown): NameHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: NameHistoryEntry[] = [];
  for (const value of raw) {
    if (typeof value !== "object" || value === null) continue;
    const username: unknown = Reflect.get(value, "username");
    const until: unknown = Reflect.get(value, "until");
    if (typeof username === "string" && typeof until === "number") result.push({ username, until });
  }
  return result;
}
