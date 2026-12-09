/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export interface ClipboardImageResult {
  handled: boolean;
  dataUrl?: string;
  error?: string;
}

/**
 * Extracts an image file/screenshot from a paste event and converts it to Base64 Data URL.
 * Validates file size (default 2 MB limit).
 */
export function extractImageFromClipboardEvent(
  e: React.ClipboardEvent,
  maxBytes = 2 * 1024 * 1024
): Promise<ClipboardImageResult> {
  const items = e.clipboardData?.items;
  if (!items || items.length === 0) {
    return Promise.resolve({ handled: false });
  }

  let imageFile: File | null = null;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      imageFile = item.getAsFile();
      if (imageFile) break;
    }
  }

  if (!imageFile) {
    return Promise.resolve({ handled: false });
  }

  e.preventDefault();

  if (imageFile.size > maxBytes) {
    return Promise.resolve({
      handled: true,
      error: 'Gambar dari clipboard terlalu besar! Maksimal ukuran gambar adalah 2 MB.'
    });
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve({ handled: true, dataUrl: reader.result });
      } else {
        resolve({ handled: true, error: 'Gagal membaca data gambar dari clipboard.' });
      }
    };
    reader.onerror = () => {
      resolve({ handled: true, error: 'Gagal memproses gambar dari clipboard.' });
    };
    reader.readAsDataURL(imageFile!);
  });
}
