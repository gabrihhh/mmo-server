import { createReadStream, type Stats } from "node:fs";
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ServerResponse } from "node:http";

/**
 * Arquivos do atualizador do jogo: `GET /updates/<plataforma>/<arquivo>`. Ver mmo-docs [INFRA-08].
 *
 * A pasta (padrão `./updates`, ou a variável UPDATES_DIR) tem uma subpasta por plataforma
 * (`android`, `desktop`), porque o pacote muda com o formato de textura. Cada uma contém:
 * - `manifest.json` — `{ version, url, sha256, size, minLauncherVersion }`, gerado pelo
 *   script de publicação do cliente (mmo-client/tools/publish_update.sh);
 * - `game-<versão>.pck` — o pacote do jogo.
 *
 * Links de download para instalar o jogo: `GET /updates/baixar/<nome>` (ver {@link DOWNLOADS}), servindo o arquivo de
 * `<dir>/baixar/` como anexo (o navegador baixa). Sem o arquivo na pasta: 404 "ainda não disponível".
 *
 * ATENÇÃO: o formato do manifesto é lido por mmo-client/scripts/boot/updater.gd e scripts/boot/live_updater.gd;
 * a versão também por `src/http/updateWatcher.ts` (manda atualizar quem está na versão velha).
 */

/** Prefixo da rota. */
export const UPDATES_ROUTE = "/updates/";

/** Pasta padrão, relativa ao diretório onde o servidor é iniciado (a raiz do mmo-server). */
export const DEFAULT_UPDATES_DIR = "updates";

/** Só nomes simples (sem `/`, sem `..` no início): impede ler arquivos fora da pasta. */
const SAFE_FILE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** Nome de plataforma: só letras minúsculas (ex.: `android`, `desktop`). */
const SAFE_PLATFORM = /^[a-z]+$/;

/** Content-Type por extensão. Outras extensões não são servidas. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".json": "application/json; charset=utf-8",
  ".pck": "application/octet-stream",
};

/** Subpasta (e prefixo da rota) dos downloads de instalar. Não tem manifesto: o `UpdateWatcher` a ignora. */
export const DOWNLOADS_FOLDER = "baixar";

/** Um download de instalar: arquivo em `<dir>/baixar/` e seu Content-Type. */
interface DownloadEntry {
  readonly file: string;
  readonly contentType: string;
}

/**
 * `GET /updates/baixar/<nome>` → arquivo. Os zips de PC saem de mmo-client/tools/build_desktop.sh
 * (`build/dist/MMO-<sistema>.zip`); o APK, do export Android; iOS não tem build ainda (mmo-docs [CLI-06]).
 */
export const DOWNLOADS: Readonly<Record<string, DownloadEntry>> = {
  "mmo-windows": { file: "MMO-windows.zip", contentType: "application/zip" },
  "mmo-linux": { file: "MMO-linux.zip", contentType: "application/zip" },
  "mmo-mac": { file: "MMO-mac.zip", contentType: "application/zip" },
  "mmo-android": { file: "MMO-android.apk", contentType: "application/vnd.android.package-archive" },
  "mmo-ios": { file: "MMO-ios.ipa", contentType: "application/octet-stream" },
};

/** Extensão do nome (com o ponto), ou "" se não houver. */
const extensionOf = (name: string): string => {
  const dot: number = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
};

/**
 * Responde um pedido `GET /updates/<plataforma>/<arquivo>` servindo `<dir>/<plataforma>/<arquivo>`.
 * `relativePath` é o que vem depois de `/updates/`.
 * 404 para caminho inválido, extensão não permitida ou arquivo inexistente.
 *
 * O manifesto vai com `Cache-Control: no-cache` (sempre conferir a versão); os `.pck` têm o número
 * da versão no nome e nunca mudam, então podem ficar em cache.
 */
export async function serveUpdateFile(relativePath: string, dir: string, res: ServerResponse): Promise<void> {
  const parts: string[] = relativePath.split("/");
  const platform: string = parts[0] ?? "";
  const fileName: string = parts[1] ?? "";
  if (platform === DOWNLOADS_FOLDER) {
    await serveDownload(parts.length === 2 ? fileName : "", dir, res);
    return;
  }
  const contentType: string | undefined = CONTENT_TYPES[extensionOf(fileName)];
  if (parts.length !== 2 || !SAFE_PLATFORM.test(platform) || !SAFE_FILE_NAME.test(fileName) || contentType === undefined) {
    res.writeHead(404).end();
    return;
  }

  const path: string = join(resolve(dir), platform, fileName);
  let info: Stats;
  try {
    info = await stat(path);
  } catch {
    res.writeHead(404).end();
    return;
  }
  if (!info.isFile()) {
    res.writeHead(404).end();
    return;
  }

  res.writeHead(200, {
    "content-type": contentType,
    "content-length": info.size,
    "cache-control": fileName === "manifest.json" ? "no-cache" : "public, max-age=31536000, immutable",
  });
  createReadStream(path)
    .on("error", () => res.destroy())
    .pipe(res);
}

/**
 * `GET /updates/baixar/<nome>`: o arquivo de instalar de {@link DOWNLOADS}, como anexo e sem cache (o nome não muda
 * a cada geração). Nome desconhecido: 404; conhecido sem o arquivo na pasta: 404 "ainda não disponível".
 */
async function serveDownload(name: string, dir: string, res: ServerResponse): Promise<void> {
  const entry: DownloadEntry | undefined = Object.hasOwn(DOWNLOADS, name) ? DOWNLOADS[name] : undefined;
  if (entry === undefined) {
    res.writeHead(404).end();
    return;
  }
  const path: string = join(resolve(dir), DOWNLOADS_FOLDER, entry.file);
  let info: Stats;
  try {
    info = await stat(path);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end(`Ainda não disponível: ${name}`);
    return;
  }
  if (!info.isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end(`Ainda não disponível: ${name}`);
    return;
  }
  res.writeHead(200, {
    "content-type": entry.contentType,
    "content-length": info.size,
    "cache-control": "no-cache",
    "content-disposition": `attachment; filename="${entry.file}"`,
  });
  createReadStream(path)
    .on("error", () => res.destroy())
    .pipe(res);
}
