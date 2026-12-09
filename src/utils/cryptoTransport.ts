/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Client-side End-to-End Transmission Encryption Layer
 * Uses Web Crypto API: ECDH (P-256) key agreement + HKDF-SHA256 + AES-256-GCM
 * with per-packet random IV, AAD path binding, timestamp, and replay-protection nonce.
 */

import { getApiBaseUrl, resolveApiUrl } from './api';

export interface EncryptedEnvelope {
  encrypted: true;
  alg: 'ECDH-P256-AES-256-GCM';
  kid: string;
  iv: string;
  ct: string;
  ts: number;
  nonce: string;
}

interface SessionCipherState {
  kid: string;
  aesKey: CryptoKey;
  expiresAt: number;
}

let activeCipher: SessionCipherState | null = null;
let handshakeInFlight: Promise<SessionCipherState | null> | null = null;
let handshakeDisabled = false;

export function isWebCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.crypto !== 'undefined' &&
    typeof window.crypto.subtle !== 'undefined'
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomNonceHex(byteLen = 12): string {
  const arr = new Uint8Array(byteLen);
  window.crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  if (!isWebCryptoAvailable()) {
    // Lightweight deterministic fallback hash if insecure HTTP LAN lacks crypto.subtle
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv1a_${(h >>> 0).toString(16)}`;
  }
  const encoded = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function resetTransportCipher() {
  activeCipher = null;
}

async function performHandshake(): Promise<SessionCipherState | null> {
  if (!isWebCryptoAvailable() || handshakeDisabled) return null;
  if (activeCipher && Date.now() < activeCipher.expiresAt - 60000) {
    return activeCipher;
  }
  if (handshakeInFlight) return handshakeInFlight;

  handshakeInFlight = (async () => {
    try {
      const clientKeyPair = await window.crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveBits']
      );
      const clientPublicJwk = await window.crypto.subtle.exportKey('jwk', clientKeyPair.publicKey);

      const res = await fetch(resolveApiUrl('/api/crypto/handshake'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest'
        },
        credentials: getApiBaseUrl() ? 'include' : 'same-origin',
        body: JSON.stringify({ clientPublicJwk })
      });

      if (res.status === 404) {
        handshakeDisabled = true;
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.disabled === true) {
        handshakeDisabled = true;
        return null;
      }
      if (!data?.kid || !data?.serverPublicJwk) return null;

      const serverPubKey = await window.crypto.subtle.importKey(
        'jwk',
        data.serverPublicJwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        []
      );

      const sharedBits = await window.crypto.subtle.deriveBits(
        { name: 'ECDH', public: serverPubKey },
        clientKeyPair.privateKey,
        256
      );

      const hkdfBaseKey = await window.crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
      const enc = new TextEncoder();
      const aesKey = await window.crypto.subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-256',
          salt: enc.encode('CBT-PRO-2026-TRANSPORT-V1'),
          info: enc.encode(String(data.hkdfInfo || data.kid))
        },
        hkdfBaseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );

      const cipherState: SessionCipherState = {
        kid: String(data.kid),
        aesKey,
        expiresAt: Number(data.expiresAt) || Date.now() + 6 * 3600 * 1000
      };
      activeCipher = cipherState;
      return cipherState;
    } catch {
      return null;
    } finally {
      handshakeInFlight = null;
    }
  })();

  return handshakeInFlight;
}

export async function encryptRequestPayload(
  method: string,
  path: string,
  plainJsonString: string
): Promise<{ body: string; kid: string } | null> {
  const cipher = await performHandshake();
  if (!cipher) return null;

  const ts = Date.now();
  const nonce = randomNonceHex(12);
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(iv);

  const enc = new TextEncoder();
  const aad = enc.encode(`${method.toUpperCase()}:${path}:${ts}:${nonce}`);
  const plaintextBytes = enc.encode(plainJsonString);

  const cipherBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    cipher.aesKey,
    plaintextBytes
  );

  const envelope: EncryptedEnvelope = {
    encrypted: true,
    alg: 'ECDH-P256-AES-256-GCM',
    kid: cipher.kid,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    ts,
    nonce
  };

  return {
    body: JSON.stringify(envelope),
    kid: cipher.kid
  };
}

export async function decryptResponsePayload<T = any>(path: string, payload: any): Promise<T> {
  if (!payload || payload.encrypted !== true) {
    return payload as T;
  }
  if (!activeCipher || activeCipher.kid !== payload.kid) {
    throw new Error('Kunci enkripsi sesi tidak cocok atau telah kedaluwarsa.');
  }

  const enc = new TextEncoder();
  const iv = base64ToBytes(payload.iv);
  const ct = base64ToBytes(payload.ct);
  const aad = enc.encode(`RES:${path}:${payload.ts}:${payload.nonce}`);

  const plainBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
    activeCipher.aesKey,
    ct
  );
  const decoded = new TextDecoder().decode(plainBuffer);
  return JSON.parse(decoded) as T;
}
