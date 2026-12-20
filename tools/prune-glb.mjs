#!/usr/bin/env node
// tools/prune-glb.mjs — Lossless glTF binary (GLB v2) optimizer for assets/claris.glb (zero dependencies, Node 22).
//   node tools/prune-glb.mjs [inPath=assets/claris.glb] [outPath=inPath] [--eps=1e-4]
//
// Operations:
//   1. Keep only the animation clips actually used by 雲夢仙途 (12 clips).
//   2. Collapse constant animation channels (all keyframes within eps of frame 0) to a single keyframe (count=1).
//   3. Drop unreferenced accessors and bufferViews, compact the binary chunk with 4-byte alignment.
//   4. Preserve all meshes, skins, nodes, materials, 6 raw PNG textures, and extensions (KHR_materials_unlit).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const epsArg = args.find(a => a.startsWith('--eps='));
const EPS = epsArg ? Number(epsArg.slice(6)) : 1e-4;
const posArgs = args.filter(a => !a.startsWith('--'));
const inPath = path.resolve(posArgs[0] || path.join(ROOT, 'assets/claris.glb'));
const outPath = path.resolve(posArgs[1] || inPath);

const KEEP_ANIMS = new Set([
  'Combat_Idle',
  'Explore_Walk',
  'Explore_Run3',
  'Combat_Dodge',
  'Combat_Fall',
  'Combat_Attack_1',
  'Combat_Attack_2',
  'Combat_Attack_3',
  'Skill_ChargedSlash_Charging',
  'Skill_ChargedSlash_Attack',
  'B(Design_Pose_2)',
  'A(T-Pose)'
]);

const COMP_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function pad4(n) { return (n + 3) & ~3; }

function readGLB(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('Not a GLB file');
  const version = buf.readUInt32LE(4);
  if (version !== 2) throw new Error(`Unsupported GLB version: ${version}`);
  let off = 12, json = null, bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const chunk = buf.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  if (!json || !bin) throw new Error('Missing JSON or BIN chunk in GLB');
  return { origSize: buf.length, json, bin };
}

function readAccessorSlice(json, bin, ai) {
  const acc = json.accessors[ai];
  if (acc.sparse) throw new Error(`Sparse accessor ${ai} not supported`);
  const bv = json.bufferViews[acc.bufferView];
  const cBytes = COMP_BYTES[acc.componentType];
  const nComp = TYPE_COUNT[acc.type];
  const elemBytes = cBytes * nComp;
  if (bv.byteStride && bv.byteStride !== elemBytes) {
    throw new Error(`Interleaved bufferView ${acc.bufferView} (stride=${bv.byteStride}, elem=${elemBytes}) not supported for animation`);
  }
  const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const len = acc.count * elemBytes;
  const copy = Buffer.from(bin.subarray(start, start + len));
  return { acc, cBytes, nComp, raw: copy };
}

function isConstantFloat(raw, count, nComp, eps) {
  if (count <= 1) return false;
  const f = new Float32Array(raw.buffer, raw.byteOffset, count * nComp);
  for (let i = 1; i < count; i++) {
    for (let j = 0; j < nComp; j++) {
      if (Math.abs(f[i * nComp + j] - f[j]) > eps) return false;
    }
  }
  return true;
}

function makeMinMax(raw, count, nComp) {
  const f = new Float32Array(raw.buffer, raw.byteOffset, count * nComp);
  const min = new Array(nComp).fill(Infinity);
  const max = new Array(nComp).fill(-Infinity);
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < nComp; j++) {
      const v = f[i * nComp + j];
      if (v < min[j]) min[j] = v;
      if (v > max[j]) max[j] = v;
    }
  }
  return { min, max };
}

const { origSize, json, bin } = readGLB(inPath);

// Copy top-level JSON structure, rebuild bufferViews, accessors, and animations.
const outJson = structuredClone(json);
const newBufferViews = [];
const newAccessors = [];
const binChunks = [];
let binOff = 0;

function appendChunk(buf, target) {
  const aligned = pad4(binOff);
  if (aligned > binOff) {
    binChunks.push(Buffer.alloc(aligned - binOff, 0));
    binOff = aligned;
  }
  const bv = { buffer: 0, byteOffset: binOff, byteLength: buf.length };
  if (target != null) bv.target = target;
  const idx = newBufferViews.length;
  newBufferViews.push(bv);
  binChunks.push(buf);
  binOff += buf.length;
  return idx;
}

const bvMap = new Map();
const accMap = new Map();
const animAccMap = new Map();

function copyBufferView(oldBvIdx) {
  if (bvMap.has(oldBvIdx)) return bvMap.get(oldBvIdx);
  const old = json.bufferViews[oldBvIdx];
  const raw = Buffer.from(bin.subarray(old.byteOffset || 0, (old.byteOffset || 0) + old.byteLength));
  const aligned = pad4(binOff);
  if (aligned > binOff) {
    binChunks.push(Buffer.alloc(aligned - binOff, 0));
    binOff = aligned;
  }
  const bv = { ...old, buffer: 0, byteOffset: binOff, byteLength: raw.length };
  const idx = newBufferViews.length;
  newBufferViews.push(bv);
  binChunks.push(raw);
  binOff += raw.length;
  bvMap.set(oldBvIdx, idx);
  return idx;
}

function copyAccessor(oldAccIdx) {
  if (accMap.has(oldAccIdx)) return accMap.get(oldAccIdx);
  const old = structuredClone(json.accessors[oldAccIdx]);
  if (old.bufferView != null) old.bufferView = copyBufferView(old.bufferView);
  const idx = newAccessors.length;
  newAccessors.push(old);
  accMap.set(oldAccIdx, idx);
  return idx;
}

function copyAnimAccessorSlice(oldAccIdx, info) {
  if (animAccMap.has(oldAccIdx)) return animAccMap.get(oldAccIdx);
  const bvIdx = appendChunk(info.raw);
  const acc = structuredClone(info.acc);
  acc.bufferView = bvIdx;
  delete acc.byteOffset;
  const idx = newAccessors.length;
  newAccessors.push(acc);
  animAccMap.set(oldAccIdx, idx);
  return idx;
}

// Deduplicate tiny constant 1-keyframe buffers by exact hex bytes
const constAccMap = new Map();
function addConstAccessor(raw, componentType, type, count) {
  const key = `${componentType}:${type}:${count}:${raw.toString('hex')}`;
  if (constAccMap.has(key)) return constAccMap.get(key);
  const bvIdx = appendChunk(raw);
  const acc = { bufferView: bvIdx, componentType, count, type };
  if (componentType === 5126 && type === 'SCALAR') {
    const mm = makeMinMax(raw, count, 1);
    acc.min = mm.min;
    acc.max = mm.max;
  }
  const idx = newAccessors.length;
  newAccessors.push(acc);
  constAccMap.set(key, idx);
  return idx;
}

// 1. Copy images (PNG/JPEG buffers)
for (const im of outJson.images || []) {
  if (im.bufferView != null) im.bufferView = copyBufferView(im.bufferView);
}

// 2. Copy meshes (primitives: indices + attributes + targets)
for (const m of outJson.meshes || []) {
  for (const p of m.primitives || []) {
    if (p.indices != null) p.indices = copyAccessor(p.indices);
    for (const k of Object.keys(p.attributes || {})) p.attributes[k] = copyAccessor(p.attributes[k]);
    for (const t of p.targets || []) {
      for (const k of Object.keys(t)) t[k] = copyAccessor(t[k]);
    }
  }
}

// 3. Copy skins (inverseBindMatrices)
for (const s of outJson.skins || []) {
  if (s.inverseBindMatrices != null) s.inverseBindMatrices = copyAccessor(s.inverseBindMatrices);
}

// 4. Filter animations & collapse constant channels
const keptAnims = [];
let totalChannels = 0, collapsedChannels = 0;

for (const anim of json.animations || []) {
  if (!KEEP_ANIMS.has(anim.name)) continue;
  const newSamplers = [];
  const newChannels = [];

  for (const ch of anim.channels || []) {
    totalChannels++;
    const sp = anim.samplers[ch.sampler];
    const inInfo = readAccessorSlice(json, bin, sp.input);
    const outInfo = readAccessorSlice(json, bin, sp.output);
    const isFloat = inInfo.acc.componentType === 5126 && outInfo.acc.componentType === 5126;
    const canCollapse = isFloat && inInfo.acc.count > 1 && outInfo.acc.count === inInfo.acc.count &&
      (sp.interpolation || 'LINEAR') !== 'CUBICSPLINE' &&
      isConstantFloat(outInfo.raw, outInfo.acc.count, outInfo.nComp, EPS);

    let inAccIdx, outAccIdx, interp = sp.interpolation || 'LINEAR';
    if (canCollapse) {
      collapsedChannels++;
      const t0 = Buffer.alloc(4);
      t0.writeFloatLE(0, 0);
      const v0 = Buffer.from(outInfo.raw.subarray(0, outInfo.cBytes * outInfo.nComp));
      inAccIdx = addConstAccessor(t0, 5126, 'SCALAR', 1);
      outAccIdx = addConstAccessor(v0, 5126, outInfo.acc.type, 1);
      interp = 'STEP';
    } else {
      inAccIdx = copyAnimAccessorSlice(sp.input, inInfo);
      outAccIdx = copyAnimAccessorSlice(sp.output, outInfo);
    }

    const spIdx = newSamplers.length;
    const newSp = { input: inAccIdx, output: outAccIdx };
    if (interp !== 'LINEAR') newSp.interpolation = interp;
    newSamplers.push(newSp);
    newChannels.push({ sampler: spIdx, target: structuredClone(ch.target) });
  }

  keptAnims.push({ name: anim.name, samplers: newSamplers, channels: newChannels });
}

// Verify all expected animations were kept
const keptNames = new Set(keptAnims.map(a => a.name));
const missing = [...KEEP_ANIMS].filter(n => !keptNames.has(n));
if (missing.length) throw new Error(`Missing expected animations: ${missing.join(', ')}`);

outJson.bufferViews = newBufferViews;
outJson.accessors = newAccessors;
outJson.animations = keptAnims;
const binBufRaw = Buffer.concat(binChunks);
const binPad = pad4(binBufRaw.length) - binBufRaw.length;
const binBuf = binPad ? Buffer.concat([binBufRaw, Buffer.alloc(binPad, 0)]) : binBufRaw;
outJson.buffers = [{ byteLength: binBuf.length }];

// Build GLB v2
let jsonBuf = Buffer.from(JSON.stringify(outJson), 'utf8');
const jsonPad = pad4(jsonBuf.length) - jsonBuf.length;
if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); // 'glTF'
header.writeUInt32LE(2, 4);
header.writeUInt32LE(totalLen, 8);

const jsonHdr = Buffer.alloc(8);
jsonHdr.writeUInt32LE(jsonBuf.length, 0);
jsonHdr.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

const binHdr = Buffer.alloc(8);
binHdr.writeUInt32LE(binBuf.length, 0);
binHdr.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

const outBuf = Buffer.concat([header, jsonHdr, jsonBuf, binHdr, binBuf]);
fs.writeFileSync(outPath, outBuf);

console.log(
  `[prune-glb] ${path.relative(ROOT, inPath)} -> ${path.relative(ROOT, outPath)}: ` +
  `${(origSize / 1048576).toFixed(2)} MB -> ${(outBuf.length / 1048576).toFixed(2)} MB ` +
  `(-${((1 - outBuf.length / origSize) * 100).toFixed(1)}%) | ` +
  `anims ${(json.animations || []).length}->${keptAnims.length}, ` +
  `collapsed ${collapsedChannels}/${totalChannels} const channels, ` +
  `accessors ${(json.accessors || []).length}->${newAccessors.length}, ` +
  `meshes ${(outJson.meshes || []).length}, mats ${(outJson.materials || []).length}, ` +
  `images ${(outJson.images || []).length}, nodes ${(outJson.nodes || []).length}`
);
