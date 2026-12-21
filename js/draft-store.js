const DB_NAME = 'phigros_proto_db';
const STORE_NAME = 'sessions';
const EDITOR_KEY = 'editor_test';
const PLAYER_KEY = 'player_last';
const IDB_TIMEOUT_MS = 1500;

function withTimeout(promise, fallbackValue = null) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallbackValue), IDB_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

async function saveSession(key, payload) {
  return withTimeout(
    (async () => {
      try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          store.put(
            {
              ...payload,
              audioAsset: payload.audioAsset
                ? {
                    bytes: payload.audioAsset.bytes,
                    mime: payload.audioAsset.mime,
                    name: payload.audioAsset.name,
                  }
                : null,
              jacketAsset: payload.jacketAsset
                ? {
                    bytes: payload.jacketAsset.bytes,
                    mime: payload.jacketAsset.mime,
                    name: payload.jacketAsset.name,
                  }
                : null,
              savedAt: Date.now(),
            },
            key
          );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      } catch {
        // Ignore IndexedDB errors
      }
    })(),
    undefined
  );
}

async function loadSession(key) {
  return withTimeout(
    (async () => {
      try {
        const db = await openDb();
        const data = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
        db.close();
        return data;
      } catch {
        return null;
      }
    })(),
    null
  );
}

async function clearSession(key) {
  return withTimeout(
    (async () => {
      try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          store.delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      } catch {
        // Ignore IndexedDB errors
      }
    })(),
    undefined
  );
}

export function saveEditorSession(payload) {
  return saveSession(EDITOR_KEY, payload);
}

export function loadEditorSession() {
  return loadSession(EDITOR_KEY);
}

export function savePlayerSession(payload) {
  return saveSession(PLAYER_KEY, payload);
}

export function loadPlayerSession() {
  return loadSession(PLAYER_KEY);
}

export function clearPlayerSession() {
  return clearSession(PLAYER_KEY);
}
