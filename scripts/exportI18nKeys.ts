/**
 * Exporta para o cliente os textos do servidor que ele traduz (mmo-docs [INFRA-15], [CLI-16]):
 *
 * - `mmo-client/i18n/server_keys.json`: `messages` (cada chave de `src/i18n/messages.ts` com os seus marcadores) e
 *   `catalog` (nomes e descrições por id: itens, materiais/poções, habilidades, conjuntos, mapas, NPCs, produtos da
 *   Loja e pacotes), com o português do servidor. O teste do cliente confere que toda chave daqui existe no `pt.json`
 *   e no `en.json`; o teste do servidor confere que este arquivo está em dia.
 * - funde essas chaves no `mmo-client/i18n/pt.json` (o português do servidor é a fonte da verdade; as outras chaves
 *   do arquivo, do cliente, ficam como estão). O inglês (`en.json`) é escrito à mão.
 *
 * Rodar depois de mudar uma frase, um item, uma habilidade, um mapa ou um NPC: `npm run i18n:export`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildServerKeys, type ServerKeys } from "../src/i18n/export.js";

const here: string = dirname(fileURLToPath(import.meta.url));
const CLIENT_I18N: string = resolve(here, "../../mmo-client/i18n");

const keys: ServerKeys = buildServerKeys();
writeFileSync(resolve(CLIENT_I18N, "server_keys.json"), `${JSON.stringify(keys, null, 1)}\n`);
console.log(`server_keys.json: ${Object.keys(keys.messages).length} frases, ${Object.keys(keys.catalog).length} nomes`);

const ptFile: string = resolve(CLIENT_I18N, "pt.json");
const pt: Record<string, string> = existsSync(ptFile) ? readStrings(readFileSync(ptFile, "utf8")) : {};
for (const [key, entry] of Object.entries(keys.messages)) pt[key] = entry.pt;
for (const [key, text] of Object.entries(keys.catalog)) pt[key] = text;
const sorted: Record<string, string> = Object.fromEntries(Object.entries(pt).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
writeFileSync(ptFile, `${JSON.stringify(sorted, null, 1)}\n`);
console.log(`pt.json: ${Object.keys(sorted).length} chaves`);

/** Lê um JSON plano chave → texto (o formato dos arquivos de idioma). */
function readStrings(raw: string): Record<string, string> {
  const parsed: unknown = JSON.parse(raw);
  const out: Record<string, string> = {};
  if (typeof parsed !== "object" || parsed === null) return out;
  for (const [key, value] of Object.entries(parsed)) if (typeof value === "string") out[key] = value;
  return out;
}
