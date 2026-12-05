/**
 * Empacota o servidor Node.js (src/server.js) como sidecar autônomo em src-tauri/sidecar/.
 * Inclui bundle ESM via esbuild, node_modules de produção (sem devDependencies),
 * frontend/dist e o binário portátil node.exe.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {sourceReleaseId} from '../src/autonomy/evidence.js';
import {agentBrowserInstalled,agentBrowserBinary} from '../src/automation/agent-browser-observer.js';
import {copyOmniRouteSidecar} from './copy-omniroute-sidecar.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const appVersion = JSON.parse(fs.readFileSync(path.join(rootDir,'src-tauri','tauri.conf.json'),'utf8')).version;
const configuredSidecarDir = process.env.DESAPEGA_SIDECAR_OUTDIR?.trim() || null;
const sidecarDir = configuredSidecarDir ? path.resolve(configuredSidecarDir) : path.join(rootDir, 'src-tauri', 'sidecar');

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyDirIfExists(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.cpSync(src, dest, { recursive: true, force: true });
  return true;
}

const PRUNE_DIR_NAMES = new Set(['test', 'tests', '__tests__', 'docs', 'doc', 'example', 'examples', '.github']);
const PRUNE_FILE_EXTS = new Set(['.map', '.md', '.markdown', '.tsbuildinfo']);

function pruneNodeModules(dir) {
  let removed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (PRUNE_DIR_NAMES.has(entry.name.toLowerCase())) {
        fs.rmSync(full, { recursive: true, force: true });
        removed += 1;
      } else {
        removed += pruneNodeModules(full);
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (PRUNE_FILE_EXTS.has(ext)) {
        fs.rmSync(full, { force: true });
        removed += 1;
      }
    }
  }
  return removed;
}

async function main() {
  console.log('[sidecar] Preparando diretório:', sidecarDir);
  if (configuredSidecarDir) {
    if (!path.isAbsolute(configuredSidecarDir) || fs.existsSync(sidecarDir)) {
      throw new Error('DESAPEGA_SIDECAR_OUTDIR deve apontar para um diretório absoluto novo.');
    }
    fs.mkdirSync(sidecarDir, { recursive: true });
  } else {
    ensureCleanDir(sidecarDir);
  }

  // 1. Empacota src/server.js com esbuild mantendo módulos nativos/dinâmicos externos
  await build({
    entryPoints: [path.join(rootDir, 'src', 'server.js')],
    outfile: path.join(sidecarDir, 'server.mjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    sourcemap: false,
    define: {__DESAPEGA_RELEASE_ID__:JSON.stringify(sourceReleaseId(rootDir)),__DESAPEGA_VERSION__:JSON.stringify(appVersion)},
    banner: {
      js: "import { createRequire as __desapegaCreateRequire } from 'node:module'; const require = __desapegaCreateRequire(import.meta.url);",
    },
    external: [
      'node:sqlite',
      'playwright',
      'playwright-core',
      '@whiskeysockets/baileys',
      '@primno/dpapi',
      'qrcode',
      'sharp',
      'jimp',
    ],
  });
  console.log('[sidecar] Bundle server.mjs gerado.');
  await build({entryPoints:[path.join(rootDir,'src','autonomy','admin.js')],outfile:path.join(sidecarDir,'autonomy-admin.mjs'),bundle:true,platform:'node',target:'node22',format:'esm',sourcemap:false,define:{__DESAPEGA_RELEASE_ID__:JSON.stringify(sourceReleaseId(rootDir)),__DESAPEGA_VERSION__:JSON.stringify(appVersion)},banner:{js:"import { createRequire as __desapegaCreateRequire } from 'node:module'; const require = __desapegaCreateRequire(import.meta.url);"},external:['node:sqlite','@primno/dpapi','playwright','playwright-core','@whiskeysockets/baileys','qrcode','sharp','jimp']});

  // Ajusta o caminho de frontendDistRoot no bundle para apontar para ./frontend/dist dentro do sidecar
  const bundledPath = path.join(sidecarDir, 'server.mjs');
  const bundledCode = fs.readFileSync(bundledPath, 'utf8').replace(
    /\.resolve\(([^,]+),\s*"\.\.",\s*"frontend",\s*"dist"\)/g,
    '.resolve($1, "frontend", "dist")'
  );
  fs.writeFileSync(bundledPath, bundledCode, 'utf8');

  fs.copyFileSync(path.join(rootDir, 'src', 'automation', 'optional-observer-worker.mjs'), path.join(sidecarDir, 'optional-observer-worker.mjs'));
  fs.copyFileSync(path.join(rootDir, 'src', 'automation', 'optional-observer-worker.py'), path.join(sidecarDir, 'optional-observer-worker.py'));
  fs.copyFileSync(path.join(rootDir, 'src', 'integrations', 'native-messaging-host.mjs'), path.join(sidecarDir, 'native-messaging-host.mjs'));
  fs.copyFileSync(path.join(rootDir, 'src', 'runtime', 'mcp-server.mjs'), path.join(sidecarDir, 'mcp-server.mjs'));
  fs.copyFileSync(path.join(rootDir, 'src', 'runtime', 'action-hub.mjs'), path.join(sidecarDir, 'action-hub.mjs'));
  copyDirIfExists(
    path.join(rootDir, 'extensions', 'desapega-companion'),
    path.join(sidecarDir, 'extensions', 'desapega-companion'),
  );

  // 2. Copia frontend/dist e src/ui (fallback) para que o sidecar sirva a UI
  const distCopied = copyDirIfExists(
    path.join(rootDir, 'frontend', 'dist'),
    path.join(sidecarDir, 'frontend', 'dist')
  );
  copyDirIfExists(path.join(rootDir, 'src', 'ui'), path.join(sidecarDir, 'ui'));
  console.log(`[sidecar] UI copiada (frontend/dist=${distCopied}).`);

  // 3. Copia node.exe portátil atual (Node v22+)
  const targetNodeExe = path.join(sidecarDir, 'node.exe');
  fs.copyFileSync(process.execPath, targetNodeExe);
  console.log('[sidecar] node.exe portátil copiado:', targetNodeExe);

  // 4. Copia node_modules de produção (excluindo ferramentas de dev/build)
  const srcModules = path.join(rootDir, 'node_modules');
  const destModules = path.join(sidecarDir, 'node_modules');
  const skipPrefixes = new Set(['@tauri-apps', 'esbuild', '@esbuild']);

  if (fs.existsSync(srcModules)) {
    fs.mkdirSync(destModules, { recursive: true });
    for (const entry of fs.readdirSync(srcModules, { withFileTypes: true })) {
      if (skipPrefixes.has(entry.name) || entry.name === '.bin') continue;
      const srcPath = path.join(srcModules, entry.name);
      const destPath = path.join(destModules, entry.name);
      fs.cpSync(srcPath, destPath, { recursive: true, force: true });
    }
    const pruned = pruneNodeModules(destModules);
    console.log(`[sidecar] node_modules de produção copiado (${pruned} itens desnecessários removidos).`);
  }

  // Optional audited native observer; copy only runtime, manifests and licenses.
  const agentRoot=process.env.DESAPEGA_AGENT_BROWSER_BUILD_ROOT;
  if(agentRoot){
    if(!path.isAbsolute(agentRoot)||!agentBrowserInstalled(agentRoot))throw Error('Agent Browser source not audited or binary mismatch');
    const destination=path.join(sidecarDir,'agent-browser');
    const files=['package.json','package-lock.json','desapega-audit-v1.json','node_modules/agent-browser/package.json','node_modules/agent-browser/LICENSE','node_modules/agent-browser/cli/src/native/a11y/LICENSE-axe-core.txt','node_modules/agent-browser/cli/src/native/a11y/LICENSE-axe-core-THIRD-PARTY.txt','node_modules/@agent-browser/cli-win32-x64-msvc/package.json',path.relative(agentRoot,agentBrowserBinary(agentRoot))];
    for(const rel of files){const dest=path.join(destination,rel);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(agentRoot,rel),dest);}
    if(!agentBrowserInstalled(destination))throw Error('Bundled Agent Browser validation failed');
    console.log('[sidecar] Agent Browser 0.44.0 audited binary and licenses included.');
  }

  const omniRoot=process.env.DESAPEGA_OMNIROUTE_BUILD_ROOT;
  if(omniRoot){
    copyOmniRouteSidecar(omniRoot,path.join(sidecarDir,'omniroute'));
    console.log('[sidecar] Build standalone auditado do OmniRoute incluído.');
  }

  // 5. Copia package.json mínimo (type: module) para ESM
  fs.writeFileSync(
    path.join(sidecarDir, 'package.json'),
    JSON.stringify({
      name: 'desapega-sidecar',
      version: appVersion,
      private: true,
      type: 'module',
    }, null, 2)
  );
  if(omniRoot){
    execFileSync(process.execPath,[path.join(__dirname,'smoke-omniroute-sidecar.mjs'),sidecarDir],{
      stdio:'inherit',timeout:50_000,windowsHide:true,
    });
  }
  console.log('[sidecar] Concluído com sucesso.');
}

main().catch((err) => {
  console.error('[sidecar] Erro:', err);
  process.exit(1);
});
