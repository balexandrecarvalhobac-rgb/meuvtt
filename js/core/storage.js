/**
 * Persistência local em IndexedDB (estado + blobs binários WebP)
 * e exportação/importação de backup completo em .json.
 */

import { blobToDataURL, dataURLToBlob } from './media.js';

const DB_NAME = 'ModularVTT_DB';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_MEDIA = 'media';

let dbInstance = null;

export function initStorage() {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
    };

    req.onsuccess = () => {
      dbInstance = req.result;
      resolve(dbInstance);
    };

    req.onerror = () => reject(req.error);
  });
}

function runTx(storeName, mode, operation) {
  return new Promise(async (resolve, reject) => {
    const db = await initStorage();
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = operation(store);

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProjectState(projectData) {
  if (document.body?.dataset?.netRole === 'guest') return;
  await runTx(STORE_KV, 'readwrite', (store) => store.put(projectData, 'project'));
}

export async function loadProjectState() {
  return await runTx(STORE_KV, 'readonly', (store) => store.get('project'));
}

export async function saveMediaRecord(record) {
  await runTx(STORE_MEDIA, 'readwrite', (store) => store.put(record));
}

export async function getMediaRecord(id) {
  if (!id) return null;
  return await runTx(STORE_MEDIA, 'readonly', (store) => store.get(id));
}

export async function deleteMediaRecord(id) {
  if (!id) return;
  await runTx(STORE_MEDIA, 'readwrite', (store) => store.delete(id));
}

export async function exportBundleJSON(projectData) {
  const mediaIds = new Set();
  for (const scene of projectData.scenes || []) {
    if (scene.imageId) mediaIds.add(scene.imageId);
      for (const pin of scene.pins || []) {
      if (pin.imageId) mediaIds.add(pin.imageId);
      if (pin.dialogueImageId) mediaIds.add(pin.dialogueImageId);
      if (pin.sprites) {
        for (const sid of Object.values(pin.sprites)) {
          if (sid) mediaIds.add(sid);
        }
      }
    }
  }

  const mediaBundle = {};
  for (const id of mediaIds) {
    const rec = await getMediaRecord(id);
    if (rec?.blob) {
      mediaBundle[id] = {
        width: rec.width,
        height: rec.height,
        mime: rec.mime,
        dataUrl: await blobToDataURL(rec.blob)
      };
    }
  }

  const payload = {
    format: 'modular-vtt-bundle',
    exportedAt: new Date().toISOString(),
    project: projectData,
    media: mediaBundle
  };

  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vtt-campanha-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function importBundleJSON(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);

  if (!parsed || parsed.format !== 'modular-vtt-bundle' || !parsed.project) {
    throw new Error('Arquivo .json inválido para este VTT.');
  }

  if (parsed.media && typeof parsed.media === 'object') {
    for (const [id, entry] of Object.entries(parsed.media)) {
      if (entry?.dataUrl) {
        const blob = await dataURLToBlob(entry.dataUrl);
        await saveMediaRecord({
          id,
          blob,
          width: entry.width || 0,
          height: entry.height || 0,
          mime: entry.mime || blob.type,
          compressedSize: blob.size
        });
      }
    }
  }

  await saveProjectState(parsed.project);
  return parsed.project;
}
