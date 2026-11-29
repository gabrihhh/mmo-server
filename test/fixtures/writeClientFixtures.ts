/**
 * `npm run fixtures:client`: grava os casos de referência do movimento em
 * `../mmo-client/tests/fixtures/movement_cases.json` (teste de paridade do cliente, mmo-docs [CLI-12]).
 * Rodar sempre que `src/sim/movement.ts` mudar e commitar o JSON no mmo-client.
 */
import { mkdirSync, writeFileSync } from "fs";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

import { buildMovementCases, renderMovementCases, type MovementCasesFile } from "./movementCases.js";

/** Caminho do arquivo no repositório irmão mmo-client. */
export const CLIENT_MOVEMENT_CASES_PATH: string = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../mmo-client/tests/fixtures/movement_cases.json",
);

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(dirname(CLIENT_MOVEMENT_CASES_PATH), { recursive: true });
  const file: MovementCasesFile = buildMovementCases();
  writeFileSync(CLIENT_MOVEMENT_CASES_PATH, renderMovementCases(file));
  console.log(`${file.cases.length} casos gravados em ${CLIENT_MOVEMENT_CASES_PATH}`);
}
