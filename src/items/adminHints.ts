import { ATTRIBUTE_ALIASES, plain } from "./adminItems.js";
import { ITEMS } from "./catalog.js";
import { itemNameOf } from "./inventory.js";
import { STACKABLES } from "./stackables.js";

/**
 * Ajuda de digitação dos comandos do admin (`/give`, `/upgrade`, `/castelo`; mmo-docs [JOGO-41] e [JOGO-43]): dado o
 * texto que o admin digita no chat, diz qual comando é, qual parte ele está escrevendo e o que pode vir ali. Puro (sem
 * rede nem banco) para testar; quem confere se a conta é admin e responde é o `GameServer`.
 */

/** Uma sugestão: `value` é o que entra no texto; `label` explica (nome exibido, descrição). */
export interface AdminHintOption {
  readonly value: string;
  readonly label: string;
}

/** Resposta de `admin_hint`. ATENÇÃO: lido em mmo-client/scripts/ui/chat_panel.gd (via Network.admin_hint_received). */
export interface AdminHint {
  /** O texto que foi analisado (o cliente descarta a resposta se o campo já mudou). */
  readonly text: string;
  /** Partes do comando para mostrar, ex.: `["/give", "<jogador>", "<item>", "[quantidade]"]`. Vazio = comando desconhecido. */
  readonly params: readonly string[];
  /** Índice em `params` da parte que está sendo digitada; -1 se nenhuma. */
  readonly active: number;
  /** Exemplo completo do comando. */
  readonly example: string;
  /** Posição (em caracteres) onde começa a parte sendo digitada; o Tab troca de `start` até o fim do texto. */
  readonly start: number;
  /** Sugestões para a parte atual, as que começam com o que foi digitado primeiro. */
  readonly options: readonly AdminHintOption[];
}

/** Contexto que só o servidor sabe. */
export interface AdminHintContext {
  /** Nomes dos jogadores online. */
  readonly players: readonly string[];
  /** Ids dos mapas com castelo. */
  readonly maps: readonly string[];
}

/** Máximo de sugestões devolvidas. */
export const ADMIN_HINT_MAX_OPTIONS = 8;

/** Uma parte do comando. `options` devolve todas as sugestões possíveis (o filtro pelo que foi digitado é de fora). */
interface Param {
  readonly label: string;
  readonly options: (ctx: AdminHintContext) => readonly AdminHintOption[];
}

/** Um comando: descrição, partes (podem depender do que já foi digitado) e exemplo. */
interface CommandSpec {
  readonly name: string;
  readonly description: string;
  readonly params: (done: readonly string[]) => readonly Param[];
  readonly example: (done: readonly string[]) => string;
}

const NONE = (): readonly AdminHintOption[] => [];
const PLAYER: Param = { label: "<jogador>", options: (ctx) => ctx.players.map((name) => ({ value: name, label: "online" })) };
const MAP: Param = { label: "<mapa>", options: (ctx) => ctx.maps.map((id) => ({ value: id, label: "castelo" })) };

/** Todos os ids de item (equipamento e empilháveis) com o nome exibido. */
function itemOptions(): readonly AdminHintOption[] {
  return [...Object.keys(ITEMS), ...Object.keys(STACKABLES)].map((id) => ({ value: id, label: itemNameOf(id) }));
}

const COMMANDS: readonly CommandSpec[] = [
  {
    name: "give",
    description: "dá um item a um jogador online",
    params: () => [PLAYER, { label: "<item>", options: itemOptions }, { label: "[quantidade]", options: NONE }],
    example: () => "/give Ana knight_helm 1",
  },
  {
    name: "upgrade",
    description: "melhora o item que você veste",
    params: () => [
      { label: "<espaço>", options: () => [{ value: "head", label: "cabeça" }, { value: "chest", label: "peito" }, { value: "hand", label: "mão" }, { value: "feet", label: "pés" }] },
      { label: "<níveis>", options: NONE },
      { label: "<atributo>", options: () => Object.entries(ATTRIBUTE_ALIASES).map(([name, id]) => ({ value: name, label: id })) },
    ],
    example: () => "/upgrade chest 10 dano",
  },
  {
    name: "castelo",
    description: "testes dos castelos (ouro, bolsa)",
    params: (done) => {
      const action: Param = { label: "<ouro|bolsa>", options: () => [{ value: "ouro", label: "soma ao cofre" }, { value: "bolsa", label: "vira o cofre numa bolsa" }] };
      return plain(done[0] ?? "") === "bolsa" ? [action, MAP] : [action, MAP, { label: "<valor>", options: NONE }];
    },
    example: (done) => (plain(done[0] ?? "") === "bolsa" ? "/castelo bolsa campina" : "/castelo ouro campina 5000"),
  },
];

/** Sugestões de `all` para o que foi digitado: as que COMEÇAM com `typed` primeiro, depois as que só CONTÊM (no valor ou no nome). */
function rank(all: readonly AdminHintOption[], typed: string): AdminHintOption[] {
  const key: string = plain(typed);
  const starts: AdminHintOption[] = [];
  const contains: AdminHintOption[] = [];
  for (const option of all) {
    if (plain(option.value).startsWith(key)) starts.push(option);
    else if (plain(option.value).includes(key) || plain(option.label).includes(key)) contains.push(option);
  }
  return [...starts, ...contains].slice(0, ADMIN_HINT_MAX_OPTIONS);
}

/**
 * Analisa `text` (o que está no campo do chat). Devolve `null` se não começa com `/` (não é comando). A parte sendo
 * digitada é a última (depois do último espaço); texto terminado em espaço = parte nova, vazia.
 */
export function adminHint(text: string, ctx: AdminHintContext): AdminHint | null {
  if (!text.startsWith("/")) return null;
  const tokens: string[] = text.slice(1).split(" ");
  const typed: string = tokens[tokens.length - 1] ?? "";
  const start: number = text.length - typed.length;
  if (tokens.length === 1) {
    const all: AdminHintOption[] = COMMANDS.map((command) => ({ value: command.name, label: command.description }));
    const options: AdminHintOption[] = rank(all, typed);
    const first: CommandSpec | undefined = COMMANDS.find((command) => command.name === options[0]?.value);
    return { text, params: ["/<comando>"], active: 0, example: first?.example([]) ?? "", start, options };
  }
  const command: CommandSpec | undefined = COMMANDS.find((candidate) => candidate.name === plain(tokens[0] ?? ""));
  if (command === undefined) return { text, params: [], active: -1, example: "", start, options: [] };
  const done: string[] = tokens.slice(1, -1);
  const params: readonly Param[] = command.params([...done, typed]);
  const index: number = tokens.length - 2;
  const param: Param | undefined = params[index];
  return {
    text,
    params: [`/${command.name}`, ...params.map((each) => each.label)],
    active: param === undefined ? -1 : index + 1,
    example: command.example(done),
    start,
    options: param === undefined ? [] : rank(param.options(ctx), typed),
  };
}
