// Which WebAssembly post-MVP features does a .wasm binary need?
//
// Used by sync-core.mjs and build.mjs to keep the two engines honest:
//   - the LEGACY engine must only need features Chromium 88 (Hisense VIDAA
//     U6, issue #37) supports — above all no reference types (externref),
//     which Chromium only ships from 96;
//   - every feature the MODERN engine needs must be covered by the runtime
//     detector (patches/custom/wasm-detect.js), otherwise a TV lacking it
//     would be sent the modern engine and fail to compile it.
//
// Two independent sources, reported as one set:
//   1. the `target_features` custom section LLVM/wasm-ld emit ("+name");
//   2. a structural scan for externref (0x6F) in the type, import, table
//      and global sections — so a binary whose custom section was stripped
//      (wasm-opt --strip-target-features) still cannot sneak externref past.
import { readFileSync } from 'node:fs';

// Features Chromium 88 supports (webassembly.org/features: mutable globals
// 74, sign-extension 74, non-trapping float-to-int 75, bulk memory 75,
// multi-value 85; reference types 96, SIMD 91, exceptions 95).
export const CHROMIUM_88_FEATURES = ['mutable-globals', 'sign-ext', 'nontrapping-fptoint', 'bulk-memory', 'multivalue'];

function leb(buf, i) {
  let result = 0, shift = 0, byte;
  do {
    byte = buf[i++];
    result += (byte & 0x7f) * 2 ** shift;
    shift += 7;
  } while (byte & 0x80);
  return [result, i];
}

function readName(buf, i) {
  const [len, j] = leb(buf, i);
  return [buf.subarray(j, j + len).toString('utf8'), j + len];
}

// Skip a limits encoding (flags, min[, max]).
function skipLimits(buf, i) {
  const flags = buf[i++];
  [, i] = leb(buf, i);
  if (flags & 1) [, i] = leb(buf, i);
  return i;
}

/**
 * @param {Buffer|string} input  wasm bytes or a path
 * @returns {{ features: string[], declared: string[]|null, externref: string[] }}
 *   features: sorted union (declared target_features + 'reference-types' if
 *   externref was found structurally); declared: the custom section as-is
 *   (null if absent); externref: where externref was found.
 */
export function wasmFeatures(input) {
  const buf = typeof input === 'string' ? readFileSync(input) : Buffer.from(input);
  if (buf.readUInt32BE(0) !== 0x0061736d) throw new Error('not a wasm binary');
  let declared = null;
  const externref = [];
  let i = 8;
  while (i < buf.length) {
    const id = buf[i++];
    const [size, start] = leb(buf, i);
    const end = start + size;
    let j = start;
    if (id === 0) {
      const [name, k] = readName(buf, j);
      if (name === 'target_features') {
        declared = [];
        let [count, p] = leb(buf, k);
        for (let n = 0; n < count; n++) {
          const prefix = String.fromCharCode(buf[p++]);
          let feat;
          [feat, p] = readName(buf, p);
          if (prefix === '+') declared.push(feat);
        }
      }
    } else if (id === 1) { // types
      let [count, p] = leb(buf, j);
      for (let n = 0; n < count; n++) {
        if (buf[p++] !== 0x60) break; // not a plain func type: stop scanning (newer encodings)
        let np, nr;
        [np, p] = leb(buf, p);
        for (let q = 0; q < np; q++) if (buf[p + q] === 0x6f) { externref.push(`type ${n} param`); break; }
        p += np;
        [nr, p] = leb(buf, p);
        for (let q = 0; q < nr; q++) if (buf[p + q] === 0x6f) { externref.push(`type ${n} result`); break; }
        p += nr;
      }
    } else if (id === 2) { // imports
      let [count, p] = leb(buf, j);
      for (let n = 0; n < count; n++) {
        let mod, field;
        [mod, p] = readName(buf, p);
        [field, p] = readName(buf, p);
        const kind = buf[p++];
        if (kind === 0) [, p] = leb(buf, p);
        else if (kind === 1) { if (buf[p] === 0x6f) externref.push(`imported table ${mod}.${field}`); p = skipLimits(buf, p + 1); }
        else if (kind === 2) p = skipLimits(buf, p);
        else if (kind === 3) { if (buf[p] === 0x6f) externref.push(`imported global ${mod}.${field}`); p += 2; }
        else break;
      }
    } else if (id === 4) { // tables
      let [count, p] = leb(buf, j);
      for (let n = 0; n < count; n++) {
        if (buf[p] === 0x6f) externref.push(`table ${n}`);
        p = skipLimits(buf, p + 1);
      }
    } else if (id === 6) { // globals: only the value type of the first one is cheap to read reliably
      const [count, p] = leb(buf, j);
      if (count > 0 && buf[p] === 0x6f) externref.push('global 0');
    }
    i = end;
  }
  const features = new Set(declared || []);
  if (externref.length) features.add('reference-types');
  return { features: [...features].sort(), declared, externref };
}

/** Features in `needed` that are not in `allowed`. */
export function unsupported(needed, allowed) {
  return needed.filter(f => !allowed.includes(f));
}
