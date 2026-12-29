// Large district recap workspace. Original localStorage data is never overwritten.
(function () {
  'use strict';
  let dbPromise;
  const owner = () => localStorage.getItem('pkkm_v1_user_username') || '';
  function db() {
    if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('pkkm_rekap_gabungan_v1', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('workspace');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Tutup tab PKKM lain lalu coba kembali.'));
    });
    return dbPromise;
  }
  async function read() {
    const conn = await db();
    return new Promise((resolve, reject) => {
      const tx = conn.transaction('workspace', 'readonly');
      const req = tx.objectStore('workspace').get(owner());
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function write(value) {
    const conn = await db();
    const key = owner();
    await new Promise((resolve, reject) => {
      const tx = conn.transaction('workspace', 'readwrite');
      const store = tx.objectStore('workspace');
      if (value === null) store.delete(key); else store.put(value, key);
      tx.oncomplete = resolve;
      tx.onabort = tx.onerror = () => reject(tx.error || new Error('Penyimpanan gabungan gagal; data sebelumnya tidak diubah.'));
    });
  }
  window.PKKMAggregate = {
    owner,
    active() { return !!(window.__PKKM_AGGREGATE && window.__PKKM_AGGREGATE.owner === owner()); },
    async save(data) {
      const value = { owner: owner(), enabled: true, data, saved_at: new Date().toISOString() };
      await write(value); // commit first: failure must never activate unpersisted data
      window.__PKKM_AGGREGATE = value;
      return true;
    },
    async exit() {
      const value = await read();
      if (value) await write(Object.assign({}, value, { enabled: false }));
      window.__PKKM_AGGREGATE = null;
    },
    async resume() {
      const value = await read();
      if (!value) throw new Error('Belum ada rekap gabungan tersimpan. Pilih file JSON dan gabungkan dahulu.');
      value.enabled = true;
      await write(value);
      window.__PKKM_AGGREGATE = value;
    },
    async clear() { await write(null); window.__PKKM_AGGREGATE = null; },
    ready: null,
  };
  window.PKKMAggregate.ready = read().then(value => {
    if (value && value.enabled !== false && value.owner === owner()) window.__PKKM_AGGREGATE = value;
  }).catch(error => {
    window.__PKKM_AGGREGATE_ERROR = error;
    console.error('Penyimpanan rekap gabungan tidak dapat dibuka:', error);
  });
})();
