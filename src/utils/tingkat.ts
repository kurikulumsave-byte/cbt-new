/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TingkatKelas } from '../types';
import { apiFetch } from './api';

export const DEFAULT_TINGKAT_LIST: TingkatKelas[] = [
  { id_tingkat: '10', nama_tingkat: 'Kelas X (10)', urutan: 1, status: 'Aktif' },
  { id_tingkat: '11', nama_tingkat: 'Kelas XI (11)', urutan: 2, status: 'Aktif' },
  { id_tingkat: '12', nama_tingkat: 'Kelas XII (12)', urutan: 3, status: 'Aktif' }
];

let cachedTingkat: TingkatKelas[] | null = null;
let inflightPromise: Promise<TingkatKelas[]> | null = null;

export function getCachedTingkatList(): TingkatKelas[] {
  return cachedTingkat && cachedTingkat.length > 0 ? cachedTingkat : DEFAULT_TINGKAT_LIST;
}

export function setCachedTingkatList(list: TingkatKelas[]): void {
  if (Array.isArray(list) && list.length > 0) {
    cachedTingkat = list.map((t, idx) => ({
      id_tingkat: String(t.id_tingkat || '').trim(),
      nama_tingkat: String(t.nama_tingkat || '').trim() || `Tingkat ${t.id_tingkat}`,
      urutan: Number(t.urutan) || idx + 1,
      status: String(t.status || 'Aktif').toLowerCase() === 'nonaktif' ? 'Nonaktif' : 'Aktif'
    }));
  } else {
    cachedTingkat = DEFAULT_TINGKAT_LIST;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cbt:tingkat-updated', { detail: cachedTingkat }));
  }
}

export function invalidateTingkatCache(): void {
  cachedTingkat = null;
}

export async function fetchMasterTingkat(force = false): Promise<TingkatKelas[]> {
  if (!force && cachedTingkat && cachedTingkat.length > 0) {
    return cachedTingkat;
  }
  if (!force && inflightPromise) {
    return inflightPromise;
  }
  inflightPromise = (async () => {
    try {
      const res = await apiFetch('/api/public/tingkat');
      if (res.ok) {
        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
        if (rows.length > 0) {
          setCachedTingkatList(rows);
          return getCachedTingkatList();
        }
      }
    } catch {
      // Fallback safely to defaults
    } finally {
      inflightPromise = null;
    }
    return getCachedTingkatList();
  })();
  return inflightPromise;
}

export function subscribeTingkatUpdates(listener: (list: TingkatKelas[]) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<TingkatKelas[]>;
    listener(Array.isArray(custom.detail) && custom.detail.length > 0 ? custom.detail : getCachedTingkatList());
  };
  window.addEventListener('cbt:tingkat-updated', handler);
  return () => window.removeEventListener('cbt:tingkat-updated', handler);
}

/**
 * Menggabungkan daftar Master Tingkat dengan kode tingkat lain yang terdeteksi
 * pada data siswa / mapel / soal agar filter & dropdown tidak pernah kehilangan data lama.
 */
export function buildTingkatOptions(
  masterList: TingkatKelas[],
  extraCodes: string[] = [],
  onlyActiveForForm = false
): Array<{ value: string; label: string; active: boolean }> {
  const base = (masterList && masterList.length > 0 ? masterList : DEFAULT_TINGKAT_LIST)
    .slice()
    .sort((a, b) => a.urutan - b.urutan || a.id_tingkat.localeCompare(b.id_tingkat, 'id', { numeric: true }));

  const map = new Map<string, { value: string; label: string; active: boolean }>();
  for (const item of base) {
    const isAct = String(item.status || 'Aktif').toLowerCase() !== 'nonaktif';
    if (onlyActiveForForm && !isAct) continue;
    map.set(item.id_tingkat, {
      value: item.id_tingkat,
      label: item.nama_tingkat || `Tingkat ${item.id_tingkat}`,
      active: isAct
    });
  }

  for (const raw of extraCodes) {
    const code = String(raw || '').trim();
    if (!code || map.has(code)) continue;
    const matchedMaster = base.find((t) => t.id_tingkat.toLowerCase() === code.toLowerCase());
    if (matchedMaster) continue;
    map.set(code, {
      value: code,
      label: `Tingkat ${code}`,
      active: true
    });
  }

  const res = Array.from(map.values());
  if (res.length === 0 && base.length > 0) {
    return base.map((item) => ({
      value: item.id_tingkat,
      label: item.nama_tingkat || `Tingkat ${item.id_tingkat}`,
      active: String(item.status || 'Aktif').toLowerCase() !== 'nonaktif'
    }));
  }
  return res;
}

export function getTingkatDisplayLabel(code: string, masterList?: TingkatKelas[]): string {
  const clean = String(code || '').trim();
  if (!clean) return '-';
  const list = masterList && masterList.length > 0 ? masterList : getCachedTingkatList();
  const found = list.find((t) => t.id_tingkat === clean || t.id_tingkat.toLowerCase() === clean.toLowerCase());
  return found ? found.nama_tingkat : `Tingkat ${clean}`;
}
