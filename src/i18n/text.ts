import { MESSAGES, type MessageKey } from "./messages.js";

/**
 * Texto do servidor por chave (mmo-docs [INFRA-15]): toda frase que o jogador vê (erro, aviso) sai daqui como
 * `key` + `params`, e o cliente traduz no idioma escolhido ([CLI-16]). O `message` em português continua indo junto
 * (contrato estável com cliente velho: ele mostra o `message`).
 *
 * Params são **dados crus**, nunca texto traduzido. O nome do param diz como o cliente o mostra
 * ({@link PARAM_NAMES}): `name`/`guild`/`tag` = texto do jogador (nunca traduzido); `item`/`ability`/`map`/
 * `product`/`npc` = id que o cliente traduz; `date` = timestamp em ms; `seconds` = número com 1 casa; o resto = número.
 *
 * ATENÇÃO: os nomes dos params são lidos em mmo-client/scripts/i18n/server_text.gd; a lista de chaves vai para
 * mmo-client/i18n/server_keys.json (`npm run i18n:export`).
 */

/** Valor de um param: texto cru (nome de jogador, id) ou número. */
export type ParamValue = string | number;

/** Nomes de param permitidos e o que cada um é para o cliente (ver o comentário do arquivo). */
export const PARAM_NAMES = [
  "name",
  "guild",
  "tag",
  "item",
  "ability",
  "map",
  "product",
  "npc",
  "date",
  "seconds",
  "n",
  "count",
  "max",
  "min",
  "cost",
  "range",
  "level",
  "minutes",
  "client",
  "server",
  "zone",
] as const;

/** Um nome de param permitido. */
export type ParamName = (typeof PARAM_NAMES)[number];

/** Nomes entre chaves no texto `S` (`"{name} saiu"` → `"name"`). */
export type Placeholders<S extends string> = S extends `${string}{${infer P}}${infer R}` ? P | Placeholders<R> : never;

/** Params exigidos pela chave `K` (um por marcador do texto em português). */
export type MessageParams<K extends MessageKey> = { readonly [P in Placeholders<(typeof MESSAGES)[K]>]: ParamValue };

/** Texto para mostrar no `message` português no lugar do param (nome do mapa, data `DD/MM/AAAA`, `1,5`). */
export type MessageDisplay<K extends MessageKey> = { readonly [P in Placeholders<(typeof MESSAGES)[K]>]?: string };

/** Argumentos de {@link say} depois da chave: nada se o texto não tem marcador; senão params (+ display). */
export type SayArgs<K extends MessageKey> = [Placeholders<(typeof MESSAGES)[K]>] extends [never]
  ? []
  : [params: MessageParams<K>, display?: MessageDisplay<K>];

/** Uma frase pronta para ir ao cliente: chave, params crus e o português montado (para cliente velho e log). */
export interface ServerText {
  readonly key: MessageKey;
  readonly params: Readonly<Record<string, ParamValue>>;
  readonly message: string;
}

/**
 * A frase `key` com seus params. O `message` é o português com os params trocados **em uma passada** (o valor de
 * um param nunca é lido de novo como marcador: nome de jogador `"{x}"` sai igual). `display` troca só no `message`
 * (o id de um mapa vira o nome dele, a data vira `DD/MM/AAAA`).
 */
export function say<K extends MessageKey>(key: K, ...args: SayArgs<K>): ServerText {
  const params: Readonly<Record<string, ParamValue>> = args[0] ?? {};
  const display: Readonly<Record<string, string | undefined>> = args[1] ?? {};
  return { key, params, message: render(MESSAGES[key], params, display) };
}

/** Troca `{nome}` em `template` (uma passada); marcador sem valor fica como está. */
export function render(
  template: string,
  params: Readonly<Record<string, ParamValue>>,
  display: Readonly<Record<string, string | undefined>> = {},
): string {
  return template.replace(/\{([a-z_]+)\}/g, (whole: string, name: string): string => {
    const shown: string | undefined = display[name];
    if (shown !== undefined) return shown;
    const value: ParamValue | undefined = params[name];
    return value === undefined ? whole : String(value);
  });
}

/** Marcadores de um texto, na ordem (para os testes e a exportação). */
export function placeholdersOf(template: string): string[] {
  return [...template.matchAll(/\{([a-z_]+)\}/g)].map((match: RegExpMatchArray): string => match[1] ?? "");
}
