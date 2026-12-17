// 기록 저장소: 휴대폰 브라우저 안의 IndexedDB에 하루 하나씩 저장한다.
// 하루 기록 = { date: 'YYYY-MM-DD', text, color, photo, items: [...], featured, updatedAt }

const DB_NAME = 'daybo';
const STORE = 'days';
const VERSION = 1;

let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'date' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run(mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const result = fn(store);
    tx.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const getAllDays = () => run('readonly', s => s.getAll());
export const putDay = day => run('readwrite', s => s.put(day));
export const deleteDay = date => run('readwrite', s => s.delete(date));
export const putDays = days => run('readwrite', s => { days.forEach(d => s.put(d)); });
