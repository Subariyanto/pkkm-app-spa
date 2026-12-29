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
  async function serverRequest(path, payload) {
    const S = window.SupabaseSync || {};
    const adminToken = sessionStorage.getItem('pkkm_admin_token') || '';
    const userToken = S.vpsGetToken ? S.vpsGetToken() : '';
    if (!adminToken && !userToken) throw new Error('Sesi server belum aktif. Keluar lalu login kembali dengan akun yang sama.');
    const headers = { 'Content-Type': 'application/json', apikey: S.VPS_ANON_KEY || '' };
    if (adminToken) headers['X-Admin-Token'] = adminToken;
    if (userToken) headers.Authorization = 'Bearer ' + userToken;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180000);
    try {
      const res = await fetch((S.VPS_URL || 'https://api.pokjawasjember.com') + '/functions/v1/pkkm-api/aggregate/' + path, {
        method: payload ? 'POST' : 'GET', headers,
        body: payload ? JSON.stringify(payload) : undefined, signal: ctrl.signal,
      });
      const out = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) throw new Error('Sesi tidak valid atau tidak berhak. Login ulang dengan akun pemilik gabungan.');
      if (res.status === 404) throw new Error('Belum ada arsip gabungan di server untuk akun ini. Simpan gabungan terlebih dahulu.');
      if (res.status === 413) throw new Error('Ukuran gabungan melampaui batas unggahan server. Salinan perangkat tetap aman.');
      if (!res.ok || !out || !out.ok) throw new Error((out && (out.message || out.error)) || ('Server gagal: HTTP ' + res.status));
      return out;
    } finally { clearTimeout(timer); }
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
    async saveServer() {
      const value = this.active() ? window.__PKKM_AGGREGATE : await read();
      if (!value || !value.data) throw new Error('Belum ada gabungan untuk dikirim. Gabungkan atau buka gabungan tersimpan dahulu.');
      const out = await serverRequest('save', { schema: 'pkkm_v1', data: value.data });
      value.server_saved_at = out.saved_at || new Date().toISOString();
      await write(value);
      if (this.active()) window.__PKKM_AGGREGATE = value;
      return out;
    },
    async loadServer() {
      const out = await serverRequest('load');
      const payload = out.payload;
      if (!payload || payload.schema !== 'pkkm_v1' || !payload.data) throw new Error('Format gabungan dari server tidak valid. Data perangkat tidak diubah.');
      await this.save(payload.data);
      window.__PKKM_AGGREGATE.server_saved_at = out.saved_at;
      await write(window.__PKKM_AGGREGATE);
      if (window.pkkmClearReadCache) window.pkkmClearReadCache();
      return out;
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
