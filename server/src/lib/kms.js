// Local envelope-encryption KMS. The ONLY server module that touches NTAG key material.
//
// Each key batch has a random 16-byte AES root key, stored wrapped (AES-256-GCM) under the master key
// from KMS_MASTER_KEY (64 hex chars). Wrapped format: "local-v1.<iv>.<ciphertext>.<tag>" (base64url).
// The interface (createBatchRootKey / metaReadKey / tagKeys / fileReadKey) is what an AWS KMS / CloudHSM
// implementation must provide later; callers never see the root key.
//
// Derivation (NXP AN10922, see packages/ntag424 diversifyKey; system id ASCII "TRUTAG"):
//   k1 (SDM meta read, per key batch) = diversifyKey(root, 00000000000000, 1)   - independent of the UID,
//        so the server can decrypt the PICC data before it knows which tag it is
//   kN (N = 0, 2, 3, 4, per tag)      = diversifyKey(root, UID, N)
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { diversifyKey } from 'ntag424';

const PREFIX = 'local-v1';
const AAD = Buffer.from('trutag-kms:batch-root-key:v1');
let cachedMaster = null;
let warned = false;

function masterKey() {
  if (cachedMaster) return cachedMaster;
  const hex = process.env.KMS_MASTER_KEY;
  if (hex) {
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error('KMS_MASTER_KEY must be 64 hex characters (32 bytes)');
    cachedMaster = Buffer.from(hex, 'hex');
    return cachedMaster;
  }
  if (process.env.NODE_ENV === 'production') throw new Error('KMS_MASTER_KEY is required in production');
  if (!warned) {
    warned = true;
    console.warn('[kms] KMS_MASTER_KEY not set - using a fixed development master key. Never use this in production.');
  }
  cachedMaster = createHash('sha256').update('trutag-signal development master key (not secret)').digest();
  return cachedMaster;
}

function wrap(plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', masterKey(), iv);
  c.setAAD(AAD);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  const tag = c.getAuthTag();
  return [PREFIX, iv.toString('base64url'), ct.toString('base64url'), tag.toString('base64url')].join('.');
}

function unwrap(wrapped) {
  if (typeof wrapped !== 'string') throw new Error('kms: wrapped key must be a string');
  const parts = wrapped.split('.');
  if (parts.length !== 4 || parts[0] !== PREFIX) throw new Error('kms: unsupported wrapped key format');
  const [, ivB, ctB, tagB] = parts;
  const iv = Buffer.from(ivB, 'base64url');
  const ct = Buffer.from(ctB, 'base64url');
  const tag = Buffer.from(tagB, 'base64url');
  if (iv.length !== 12 || tag.length !== 16 || ct.length !== 16) throw new Error('kms: malformed wrapped key');
  const d = createDecipheriv('aes-256-gcm', masterKey(), iv);
  d.setAAD(AAD);
  d.setAuthTag(tag);
  try {
    return Buffer.concat([d.update(ct), d.final()]);
  } catch {
    throw new Error('kms: wrapped key failed authentication (wrong master key or tampered data)');
  }
}

function uidBuf(uidHex) {
  if (typeof uidHex !== 'string' || !/^[0-9a-fA-F]{14}$/.test(uidHex)) throw new Error('kms: uid must be 14 hex characters');
  return Buffer.from(uidHex, 'hex');
}

async function withRoot(wrapped, fn) {
  const root = unwrap(wrapped);
  try {
    return fn(root);
  } finally {
    root.fill(0);
  }
}

const BATCH_DIV_UID = Buffer.alloc(7);

/** New random 16-byte batch root key, returned wrapped. */
export async function createBatchRootKey() {
  const root = randomBytes(16);
  try {
    return wrap(root);
  } finally {
    root.fill(0);
  }
}

/** k1: SDM meta-read key for the whole key batch (does not depend on the UID). */
export async function metaReadKey(wrapped) {
  return withRoot(wrapped, (root) => diversifyKey(root, BATCH_DIV_UID, 1));
}

/** All 5 application keys of one tag. k1 = metaReadKey; k0, k2, k3, k4 diversified by UID. */
export async function tagKeys(wrapped, uidHex) {
  const uid = uidBuf(uidHex);
  return withRoot(wrapped, (root) => ({
    k0: diversifyKey(root, uid, 0),
    k1: diversifyKey(root, BATCH_DIV_UID, 1),
    k2: diversifyKey(root, uid, 2),
    k3: diversifyKey(root, uid, 3),
    k4: diversifyKey(root, uid, 4),
  }));
}

/** k2: SDM file-read (CMAC) key of one tag. */
export async function fileReadKey(wrapped, uidHex) {
  const uid = uidBuf(uidHex);
  return withRoot(wrapped, (root) => diversifyKey(root, uid, 2));
}

// Names used in CONTRACT.md "Key management".
export const createBatchKey = createBatchRootKey;
export const deriveTagKeys = tagKeys;

/** Zero every Buffer in a key object (call after use). */
export function wipeKeys(keys) {
  if (!keys) return;
  for (const v of Object.values(keys)) if (Buffer.isBuffer(v)) v.fill(0);
}

/** Test hook: forget the cached master key (e.g. after changing process.env.KMS_MASTER_KEY). */
export function _resetForTests() {
  if (cachedMaster) cachedMaster.fill(0);
  cachedMaster = null;
}
