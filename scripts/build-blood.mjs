// Checks, tests and compiles the rules in blood/ to src/game/closecall.wasm, which is committed so that
// building and deploying the site doesn't need Blood. Run with `npm run blood` after changing a .blood file.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const cwd = join(import.meta.dirname, '../blood');

/** Blood links wasm with wasm-ld, which Xcode doesn't ship but the Android NDK does. */
function wasmLinker() {
  if (process.env.BLOOD_WASM_LD) return process.env.BLOOD_WASM_LD;
  const ndk = join(homedir(), 'Library/Android/sdk/ndk');
  const versions = existsSync(ndk) ? readdirSync(ndk).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })) : [];
  return versions.map((v) => join(ndk, v, 'toolchains/llvm/prebuilt/darwin-x86_64/bin/wasm-ld')).find(existsSync) ?? 'wasm-ld';
}

const blood = (...args) =>
  execFileSync('mise', ['exec', '--', 'blood', ...args], { cwd, stdio: 'inherit', env: { ...process.env, BLOOD_WASM_LD: wasmLinker() } });

blood('check');
blood('lint');
blood('test');
blood('build', 'boundary.step', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '--opt', 's', '-o', '../src/game/closecall.wasm');
