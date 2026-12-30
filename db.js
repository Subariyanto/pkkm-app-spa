// db.js - localStorage data layer for PKKM SPA (v2.0 - per-indikator)
// Schema:
//   kamad:     { id, nama, nip, jabatan, jenjang, nsm, nama_madrasah, alamat, masa_jabatan_mulai, telp, email, foto, created_at }
//   periode:   { id, tahun, tahun_ke (1|2|3|4), label, type, tanggal_penilaian }
//   penilaian: { id, kamad_id, periode_id, role ('pengawas_1'|'pengawas_2'|'guru_1'|'guru_2'|'komite'), status, tanggal, catatan_umum, rekomendasi }
//   skor:      { penilaian_id, indikator_id ('PM_1.1_1'), skor (1-4), catatan, bukti: [...] }
//                Legacy aspek_id (v1) entries di-migrasi otomatis (tidak di-load).
//   meta:      { next_kamad, next_periode, next_penilaian, bobot_overrides, identitas_pengawas, identitas_ketua_pokjawas, app_settings }

const PKKM_KEYS = {
  kamad: 'pkkm_v1_kamad',
  periode: 'pkkm_v1_periode',
  penilaian: 'pkkm_v1_penilaian',
  skor: 'pkkm_v1_skor',
  meta: 'pkkm_v1_meta',
  instrumen_overrides: 'pkkm_v1_instrumen_overrides',
  pkb: 'pkkm_v2_pkb',
};

// Mode lihat server (read-only): ketua pokjawas/admin melihat data semua
// pengawas dari VPS tanpa menyimpannya ke browser. Saat aktif, pLoad membaca
// dari window.__PKKM_VIEW dan pSave ditolak supaya data perangkat aman.
const PKKM_VIEW_SCOPE = {
  pkkm_v1_kamad: 'kamad', pkkm_v1_periode: 'periode', pkkm_v1_penilaian: 'penilaian',
  pkkm_v1_skor: 'skor', pkkm_v1_meta: 'meta', pkkm_v2_pkb: 'pkb',
};
function pkkmViewActive() { return !!(window.__PKKM_VIEW && window.__PKKM_VIEW.data); }

const pkkmLoadCache = new Map();
window.pkkmClearReadCache = () => { pkkmLoadCache.clear(); if (window.resetPKKMCalculationIndexes) window.resetPKKMCalculationIndexes(); };
window.addEventListener('storage', () => window.pkkmClearReadCache());
function pLoad(key, def) {
  if (pkkmViewActive() && PKKM_VIEW_SCOPE[key]) {
    const v = window.__PKKM_VIEW.data[PKKM_VIEW_SCOPE[key]];
    return v == null ? def : v;
  }
  if (window.PKKMAggregate && window.PKKMAggregate.active()) {
    const scope = Object.keys(PKKM_KEYS).find(s => PKKM_KEYS[s] === key);
    if (scope) return window.__PKKM_AGGREGATE.data[scope] == null ? def : window.__PKKM_AGGREGATE.data[scope];
  }
  try {
    if (pkkmLoadCache.has(key)) return pkkmLoadCache.get(key);
    const raw = localStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : def;
    pkkmLoadCache.set(key, value);
    return value;
  } catch (e) {
    console.error('localStorage load error:', key, e);
    return def;
  }
}

function pSave(key, val) {
  if (window.PKKMAggregate && window.PKKMAggregate.active()) {
    throw new Error('Rekap gabungan bersifat baca saja. Kembali ke Data Lokal untuk mengubah penilaian.');
  }
  pkkmLoadCache.delete(key);
  if (window.resetPKKMCalculationIndexes) window.resetPKKMCalculationIndexes();
  if (pkkmViewActive() && PKKM_VIEW_SCOPE[key]) {
    console.warn('Mode lihat server: perubahan tidak disimpan', key);
    return false;
  }
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    console.error('localStorage save error:', key, e);
    if (e.name === 'QuotaExceededError') {
      alert('Penyimpanan browser penuh. Lakukan Backup → Export, lalu hapus penilaian/bukti lama.');
    }
    return false;
  }
  // Setiap data kerja yang berubah ikut dikirim ke server (VPS) sebagai cadangan.
  // Tidak pernah memblokir: kalau offline, masuk antrean dan dikirim nanti.
  try {
    if (window.CloudSyncPkkm && CloudSyncPkkm.onSet) CloudSyncPkkm.onSet(key, val);
  } catch (e) {}
  return true;
}

function pNextId(table) {
  const meta = pLoad(PKKM_KEYS.meta, {});
  const cur = meta[`next_${table}`] || 1;
  meta[`next_${table}`] = cur + 1;
  pSave(PKKM_KEYS.meta, meta);
  return cur;
}

function nowLocal() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// === Nama berkas backup =======================================
// Berkas backup diberi nama madrasah supaya berkas dari madrasah berbeda
// mudah dibedakan saat dikirim ke ketua pokjawas untuk direkap.
function slugBerkas(s) {
  let t = String(s || '');
  try { t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
  t = t.replace(/[\\/:*?"<>|]+/g, ' ')
       .replace(/['\u2019`]+/g, '')
       .replace(/\s+/g, '-')
       .replace(/-{2,}/g, '-')
       .replace(/^[.\-\s]+|[.\-\s]+$/g, '');
  if (t.length > 60) t = t.slice(0, 60).replace(/[.\-\s]+$/, '');
  return t;
}

function namaMadrasahBackup() {
  try {
    // Prioritas 1: nama KKM/KKMA dari isian data kepala madrasah, karena
    // berkas backup biasanya direkap per KKM (mis. "KKMA 04 Jember").
    const kkmas = [];
    (pLoad(PKKM_KEYS.kamad, []) || []).forEach(k => {
      const v = String((k && k.kkma) || '').trim();
      if (v && !kkmas.some(x => x.toLowerCase() === v.toLowerCase())) kkmas.push(v);
    });
    if (kkmas.length === 1) return kkmas[0];
    if (kkmas.length > 1) return kkmas[0] + ' dan ' + (kkmas.length - 1) + ' lainnya';

    // Prioritas 2: nama madrasah bila KKM belum diisi.
    const names = [];
    (pLoad(PKKM_KEYS.kamad, []) || []).forEach(k => {
      const n = String((k && k.nama_madrasah) || '').trim();
      if (n && !names.some(x => x.toLowerCase() === n.toLowerCase())) names.push(n);
    });
    if (names.length === 1) return names[0];
    if (names.length > 1) return names[0] + ' dan ' + (names.length - 1) + ' lainnya';

    // Prioritas 3: belum ada data kamad -> pakai wilayah kerja / madrasah akun
    const kab = (window.Meta && typeof window.Meta.kab === 'function') ? window.Meta.kab() : '';
    if (kab) return /^pokjawas/i.test(kab) ? kab : ('Pokjawas ' + kab);
    const info = (window.PKKMAuth && typeof window.PKKMAuth.getUserInfo === 'function')
      ? window.PKKMAuth.getUserInfo() : null;
    if (info && info.madrasah) return info.madrasah;
  } catch (e) {}
  return '';
}

function backupFileName() {
  const slug = slugBerkas(namaMadrasahBackup());
  const tgl = nowLocal().slice(0, 10);
  return 'pkkm_backup' + (slug ? '_' + slug : '') + '_' + tgl + '.json';
}

// === Kepala Madrasah ===========================================
const Kamad = {
  list() {
    return pLoad(PKKM_KEYS.kamad, []).slice().sort((a,b)=> (a.nama||'').localeCompare(b.nama||''));
  },
  get(id) {
    return pLoad(PKKM_KEYS.kamad, []).find(x => x.id === id) || null;
  },
  create(data) {
    const all = pLoad(PKKM_KEYS.kamad, []);
    let madrasah_induk = data.madrasah_induk != null && data.madrasah_induk !== '' ? Number(data.madrasah_induk) : null;
    // Bila record pertama untuk madrasah tersebut, jadikan induk otomatis
    if (madrasah_induk == null && data.nama_madrasah) {
      const sama = all.filter(x => x.nama_madrasah === data.nama_madrasah);
      if (sama.length) {
        const induk = sama.find(x => x.is_induk) || sama.slice().sort((a,b)=>a.id-b.id)[0];
        madrasah_induk = induk.id;
      }
      // Bila belum ada record sama sekali untuk madrasah ini, record baru
      // otomatis jadi induk (is_induk=true) lewat penugasan di obj di bawah.
    }
    const obj = {
      id: pNextId('kamad'),
      nama: data.nama || '',
      nip: data.nip || '',
      jabatan: data.jabatan || 'Kepala Madrasah',
      jenjang: data.jenjang || 'MA',
      kkma: data.kkma || '',
      nsm: data.nsm || '',
      npsn: data.npsn || '',
      kecamatan: data.kecamatan || '',
      nama_madrasah: data.nama_madrasah || '',
      alamat: data.alamat || '',
      masa_jabatan_mulai: data.masa_jabatan_mulai || '',
      masa_jabatan_selesai: data.masa_jabatan_selesai || '',
      telp: data.telp || '',
      email: data.email || '',
      // Kaitan ke unit madrasah (induk). Dipakai saat ada pergantian kepala
      // madrasah: record kamad baru tetap menunjuk madrasah yang sama supaya
      // riwayat bisa direkap per unit, bukan hanya per orang.
      madrasah_induk: madrasah_induk,
      is_induk: data.is_induk === true || data.is_induk === 'true' || data.is_induk === 'on' || (madrasah_induk == null && !!data.nama_madrasah),
      foto: data.foto || null,
      created_at: nowLocal(),
    };
    all.push(obj);
    pSave(PKKM_KEYS.kamad, all);
    return obj;
  },
  update(id, patch) {
    const all = pLoad(PKKM_KEYS.kamad, []);
    const i = all.findIndex(x => x.id === id);
    if (i < 0) return null;
    all[i] = { ...all[i], ...patch, id };
    pSave(PKKM_KEYS.kamad, all);
    return all[i];
  },
  // Unit madrasah (induk): record kamad dengan is_induk=true, atau record
  // pertama pada madrasah yang sama bila belum ada yang ditandai.
  unitIndukOf(kamad) {
    if (!kamad) return null;
    const all = pLoad(PKKM_KEYS.kamad, []);
    if (kamad.madrasah_induk) {
      const induk = all.find(x => x.id === kamad.madrasah_induk);
      if (induk) return induk;
    }
    if (kamad.is_induk) return kamad;
    const same = all.filter(x => x.is_induk && x.nama_madrasah && x.nama_madrasah === kamad.nama_madrasah);
    if (same.length) return same.sort((a,b)=>a.id-b.id)[0];
    const peers = all.filter(x => x.nama_madrasah && x.nama_madrasah === kamad.nama_madrasah);
    if (peers.length) return peers.sort((a,b)=>a.id-b.id)[0];
    return kamad;
  },
  // Semua camad yang terqait madrasah yang sama (termasuk induk)
  unitMembersOf(kamad) {
    if (!kamad) return [];
    const induk = this.unitIndukOf(kamad);
    if (!induk) return [kamad];
    const all = pLoad(PKKM_KEYS.kamad, []);
    const ids = new Set([induk.id]);
    all.forEach(x => {
      if (x.madrasah_induk === induk.id) ids.add(x.id);
      if (x.id === induk.id) return;
      if (!x.madrasah_induk && x.nama_madrasah && x.nama_madrasah === induk.nama_madrasah) ids.add(x.id);
    });
    return all.filter(x => ids.has(x.id)).sort((a,b) => {
      const am = a.masa_jabatan_mulai || '', bm = b.masa_jabatan_mulai || '';
      if (am !== bm) return am.localeCompare(bm);
      return a.id - b.id;
    });
  },
  remove(id) {
    const all = pLoad(PKKM_KEYS.kamad, []).filter(x => x.id !== id);
    pSave(PKKM_KEYS.kamad, all);
    // cascade: hapus penilaian + skor terkait
    const penilaians = pLoad(PKKM_KEYS.penilaian, []);
    const targetIds = penilaians.filter(p => p.kamad_id === id).map(p => p.id);
    pSave(PKKM_KEYS.penilaian, penilaians.filter(p => p.kamad_id !== id));
    if (targetIds.length) {
      const skor = pLoad(PKKM_KEYS.skor, []).filter(s => !targetIds.includes(s.penilaian_id));
      pSave(PKKM_KEYS.skor, skor);
    }
    return true;
  },
};

// === Periode ===================================================
const Periode = {
  list() {
    return pLoad(PKKM_KEYS.periode, []).slice().sort((a,b)=>{
      if (a.tahun !== b.tahun) return b.tahun - a.tahun;
      return (b.semester||'').localeCompare(a.semester||'');
    });
  },
  listForKamad(kamadId) {
    const id = Number(kamadId);
    // Legacy merged backups can retain a source-device kamad_id on shared
    // periods. Assessment foreign keys are authoritative for existing results.
    const used = new Set(pLoad(PKKM_KEYS.penilaian, [])
      .filter(p => Number(p.kamad_id) === id).map(p => p.periode_id));
    return this.list().filter(p => p.kamad_id == null || Number(p.kamad_id) === id || used.has(p.id));
  },
  get(id) { return pLoad(PKKM_KEYS.periode, []).find(x => x.id === id) || null; },
  create(data) {
    const all = pLoad(PKKM_KEYS.periode, []);
    const obj = {
      id: pNextId('periode'),
      kamad_id: data.kamad_id != null && data.kamad_id !== '' ? Number(data.kamad_id) : null,
      tahun: data.tahun || new Date().getFullYear(),
      semester: data.semester || '1',
      type: data.type || 'sumatif',
      label: data.label || `${data.type === 'formatif' ? 'Formatif' : 'Sumatif'} ${data.tahun || new Date().getFullYear()}`,
      tanggal_penilaian: data.tanggal_penilaian || nowLocal().slice(0,10),
    };
    all.push(obj);
    pSave(PKKM_KEYS.periode, all);
    return obj;
  },
  update(id, patch) {
    const all = pLoad(PKKM_KEYS.periode, []);
    const i = all.findIndex(x => x.id === id);
    if (i < 0) return null;
    all[i] = { ...all[i], ...patch, id };
    pSave(PKKM_KEYS.periode, all);
    return all[i];
  },
  remove(id) {
    const all = pLoad(PKKM_KEYS.periode, []);
    const periode = all.find(x => x.id === id);
    if (!periode) return false;
    const penilaians = pLoad(PKKM_KEYS.penilaian, []);
    // Prevent orphaning any assessment that still points to this period.
    if (penilaians.some(p => p.periode_id === id)) return false;
    pSave(PKKM_KEYS.periode, all.filter(x => x.id !== id));
    return true;
  },
  // Ringkasan pemakaian periode: berapa penilaian, skor, PKB, dan madrasah
  // yang datanya menempel pada periode ini. Dipakai UI sebelum menghapus.
  usage(id) {
    const pid = Number(id);
    const pens = pLoad(PKKM_KEYS.penilaian, []).filter(p => Number(p.periode_id) === pid);
    const penIds = new Set(pens.map(p => p.id));
    const skorCount = pLoad(PKKM_KEYS.skor, []).filter(s => penIds.has(s.penilaian_id)).length;
    const pkbCount = pLoad(PKKM_KEYS.pkb, []).filter(x => Number(x.periode_id) === pid).length;
    const kamadIds = [...new Set(pens.map(p => Number(p.kamad_id)).filter(v => !isNaN(v)))];
    return { penilaian: pens.length, skor: skorCount, pkb: pkbCount, kamadIds };
  },
  // Hapus periode secara paksa: periode + seluruh penilaian, skor, dan PKB
  // yang menempel. Dipakai hanya setelah pengguna menyetujui peringatan.
  removeForce(id) {
    const pid = Number(id);
    const all = pLoad(PKKM_KEYS.periode, []);
    if (!all.some(x => x.id === pid)) return { ok: false, reason: 'not-found' };
    const pens = pLoad(PKKM_KEYS.penilaian, []);
    const penIds = new Set(pens.filter(p => Number(p.periode_id) === pid).map(p => p.id));
    const removedPen = pens.filter(p => penIds.has(p.id)).length;
    if (penIds.size) pSave(PKKM_KEYS.penilaian, pens.filter(p => !penIds.has(p.id)));
    const skorAll = pLoad(PKKM_KEYS.skor, []);
    const removedSkor = skorAll.filter(s => penIds.has(s.penilaian_id)).length;
    if (removedSkor) pSave(PKKM_KEYS.skor, skorAll.filter(s => !penIds.has(s.penilaian_id)));
    const pkbAll = pLoad(PKKM_KEYS.pkb, []);
    const removedPkb = pkbAll.filter(x => Number(x.periode_id) === pid).length;
    if (removedPkb) pSave(PKKM_KEYS.pkb, pkbAll.filter(x => Number(x.periode_id) !== pid));
    pSave(PKKM_KEYS.periode, all.filter(x => x.id !== pid));
    return { ok: true, penilaian: removedPen, skor: removedSkor, pkb: removedPkb };
  },
  // Pecah periode bersama (kamad_id == null) menjadi periode milik tiap madrasah.
  // Penilaian & PKB dipindahkan ke periode baru sesuai kamad-nya, jadi riwayat
  // tidak hilang; periode bersama hanya dihapus bila sudah tidak dipakai lagi.
  splitShared(sharedId) {
    const id = Number(sharedId);
    const all = pLoad(PKKM_KEYS.periode, []);
    const src = all.find(x => x.id === id);
    if (!src || src.kamad_id != null) return { ok: false, reason: 'not-shared' };

    const penilaians = pLoad(PKKM_KEYS.penilaian, []);
    const used = penilaians.filter(p => p.periode_id === id);
    const pkbAll = pLoad(PKKM_KEYS.pkb, []);
    const pkbUsed = pkbAll.filter(x => x.periode_id === id);
    const kamadIds = [...new Set([...used, ...pkbUsed].map(x => Number(x.kamad_id)).filter(v => !isNaN(v)))];

    if (!kamadIds.length) {
      pSave(PKKM_KEYS.periode, all.filter(x => x.id !== id));
      return { ok: true, created: 0, moved: 0, pkbMoved: 0, deleted: true };
    }

    const map = new Map();
    for (const kid of kamadIds) {
      const obj = { ...src, id: pNextId('periode'), kamad_id: kid };
      all.push(obj);
      map.set(kid, obj.id);
    }
    pSave(PKKM_KEYS.periode, all);

    let moved = 0;
    penilaians.forEach(p => {
      if (p.periode_id === id && map.has(Number(p.kamad_id))) { p.periode_id = map.get(Number(p.kamad_id)); moved++; }
    });
    if (moved) pSave(PKKM_KEYS.penilaian, penilaians);

    let pkbMoved = 0;
    pkbAll.forEach(x => {
      if (x.periode_id === id && map.has(Number(x.kamad_id))) { x.periode_id = map.get(Number(x.kamad_id)); pkbMoved++; }
    });
    if (pkbMoved) pSave(PKKM_KEYS.pkb, pkbAll);

    const stillUsed = pLoad(PKKM_KEYS.penilaian, []).some(p => p.periode_id === id)
      || pLoad(PKKM_KEYS.pkb, []).some(x => x.periode_id === id);
    if (!stillUsed) pSave(PKKM_KEYS.periode, pLoad(PKKM_KEYS.periode, []).filter(x => x.id !== id));
    return { ok: true, created: map.size, moved, pkbMoved, deleted: !stillUsed };
  },
};

// === Penilaian (header) ========================================
const Penilaian = {
  list() { return pLoad(PKKM_KEYS.penilaian, []); },
  forKamad(kamad_id) { return this.list().filter(p => p.kamad_id === kamad_id); },
  // All sessions for a (kamad, periode) - one per role
  forKamadPeriode(kamad_id, periode_id) {
    return this.list().filter(p => p.kamad_id === kamad_id && p.periode_id === periode_id);
  },
  // Single session by (kamad, periode, role) - returns null if not found
  byKamadPeriodeRole(kamad_id, periode_id, role) {
    return this.list().find(p => p.kamad_id === kamad_id && p.periode_id === periode_id && (p.role||'pengawas_1') === role) || null;
  },
  // Legacy alias (returns first session for backward compat in older callers)
  byKamadPeriode(kamad_id, periode_id) {
    return this.list().find(p => p.kamad_id === kamad_id && p.periode_id === periode_id) || null;
  },
  get(id) { return this.list().find(p => p.id === id) || null; },
  // Ensure a session exists for (kamad, periode, role); default role = pengawas_1
  ensureRole(kamad_id, periode_id, role) {
    role = role || 'pengawas_1';
    let p = this.byKamadPeriodeRole(kamad_id, periode_id, role);
    if (p) return p;
    const all = this.list();
    p = {
      id: pNextId('penilaian'),
      kamad_id,
      periode_id,
      role,
      status: 'draft',
      tanggal: nowLocal().slice(0,10),
      catatan_umum: '',
      rekomendasi: '',
    };
    all.push(p);
    pSave(PKKM_KEYS.penilaian, all);
    return p;
  },
  // Legacy ensure (default pengawas_1)
  ensure(kamad_id, periode_id, role) { return this.ensureRole(kamad_id, periode_id, role || 'pengawas_1'); },
  update(id, patch) {
    const all = this.list();
    const i = all.findIndex(x => x.id === id);
    if (i < 0) return null;
    all[i] = { ...all[i], ...patch, id };
    pSave(PKKM_KEYS.penilaian, all);
    return all[i];
  },
  remove(id) {
    pSave(PKKM_KEYS.penilaian, this.list().filter(p => p.id !== id));
    pSave(PKKM_KEYS.skor, pLoad(PKKM_KEYS.skor, []).filter(s => s.penilaian_id !== id));
  },
};

// === Skor (per indikator) ======================================
// indikator_id format: "PM_1.1_1" (komponen_code + aspek_kode + ind_no)
// Storage keeps dataset references stable between writes. Index each dataset once;
// pSave/restore must call this hook even when the same array was mutated in place.
let pkkmScoreIndexes = new WeakMap();
let pkkmCalculationIndexes = new WeakMap();
window.resetPKKMCalculationIndexes = function () {
  pkkmScoreIndexes = new WeakMap();
  pkkmCalculationIndexes = new WeakMap();
};

function scoreIndexForPenilaian(penilaian_id) {
  const rows = pLoad(PKKM_KEYS.skor, []);
  let index = pkkmScoreIndexes.get(rows);
  if (!index) {
    index = new Map();
    for (const row of rows) {
      // Map considers NaN equal to itself, whereas the old strict comparisons do not.
      if (row.penilaian_id !== row.penilaian_id) continue;
      let assessment = index.get(row.penilaian_id);
      if (!assessment) {
        assessment = { rows: [], indikator: new Map(), aspek: new Map() };
        index.set(row.penilaian_id, assessment);
      }
      assessment.rows.push(row);
      // Preserve Array.find's first-match semantics, including legacy duplicates.
      if (row.indikator_id === row.indikator_id && !assessment.indikator.has(row.indikator_id)) {
        assessment.indikator.set(row.indikator_id, row);
      }
      if (row.aspek_id === row.aspek_id && !assessment.aspek.has(row.aspek_id)) {
        assessment.aspek.set(row.aspek_id, row);
      }
    }
    pkkmScoreIndexes.set(rows, index);
  }
  return penilaian_id === penilaian_id ? index.get(penilaian_id) : undefined;
}

// Header lookups used repeatedly by recap calculations, without sorting kamad rows.
function calculationRecord(key, id) {
  const rows = pLoad(key, []);
  let index = pkkmCalculationIndexes.get(rows);
  if (!index) {
    index = new Map();
    for (const row of rows) {
      if (row.id === row.id && !index.has(row.id)) index.set(row.id, row);
    }
    pkkmCalculationIndexes.set(rows, index);
  }
  return id === id ? (index.get(id) || null) : null;
}

const Skor = {
  forPenilaian(penilaian_id) {
    const assessment = scoreIndexForPenilaian(penilaian_id);
    // Keep the public API's independent array (rows themselves remain shared).
    return assessment ? assessment.rows.slice() : [];
  },
  set(penilaian_id, indikator_id, fields) {
    const all = pLoad(PKKM_KEYS.skor, []);
    const i = all.findIndex(s => s.penilaian_id === penilaian_id && s.indikator_id === indikator_id);
    if (i >= 0) all[i] = { ...all[i], ...fields, penilaian_id, indikator_id };
    else all.push({ penilaian_id, indikator_id, skor: null, catatan: '', bukti: [], ...fields });
    pSave(PKKM_KEYS.skor, all);
  },
  get(penilaian_id, indikator_id) {
    const assessment = scoreIndexForPenilaian(penilaian_id);
    return assessment && indikator_id === indikator_id ? (assessment.indikator.get(indikator_id) || null) : null;
  },
  // Legacy compat: lookup by aspek_id (skor lama v1)
  getLegacyByAspek(penilaian_id, aspek_id) {
    const assessment = scoreIndexForPenilaian(penilaian_id);
    return assessment && aspek_id === aspek_id ? (assessment.aspek.get(aspek_id) || null) : null;
  },
};

// === Meta / settings ===========================================
const Meta = {
  getAll() { return pLoad(PKKM_KEYS.meta, {}); },
  get(key, def) { return (pLoad(PKKM_KEYS.meta, {})[key]) ?? def; },
  set(key, val) {
    const m = pLoad(PKKM_KEYS.meta, {});
    m[key] = val;
    pSave(PKKM_KEYS.meta, m);
  },
  bobot() {
    const overrides = this.get('bobot_overrides', {});
    const out = {};
    const meta = window.PKKM_KOMPONEN_META || window.PKKM_KOMPONEN;
    for (const k of meta) {
      out[k.code] = (overrides[k.code] != null) ? Number(overrides[k.code]) : (k.bobot_default ?? 20);
    }
    return out;
  },
  setBobot(map) { this.set('bobot_overrides', map); },
  // Nama kabupaten/kota wilayah binaan — fleksibel, BUKAN hardcode Jember.
  // Sumber berurutan: Pengaturan → nama akun ("Pokjawas <Kab>") → data kamad
  // (field kabupaten / nama KKMA) → unit penilai → parameter def.
  // Fallback 'Jember' hanya dipakai bila pemanggil memintanya secara eksplisit.
  kab(def) {
    const v = (this.get('kabupaten_kota', '') || '').toString().trim();
    if (v) return v;
    // 1. Dari nama akun/madrasah pengawas yang disimpan saat registrasi,
    //    formatnya "Pokjawas <Kabupaten>".
    try {
      const madrasah = (localStorage.getItem('pkkm_v1_user_madrasah') || '').trim();
      const m = madrasah.match(/^pokjawas\s+(.+)$/i);
      if (m && m[1].trim()) return m[1].trim();
    } catch (e) {}
    // 2. Dari data kepala madrasah: field kabupaten, atau nama KKM/KKMA yang
    //    lazim ditulis "KKMA 04 Bondowoso".
    try {
      const kamads = (window.Kamad && typeof window.Kamad.list === 'function') ? window.Kamad.list() : [];
      for (const k of kamads) {
        const kb = (k.kabupaten || '').toString().trim();
        if (kb) return kb;
      }
      for (const k of kamads) {
        const kk = (k.kkma || '').toString().trim();
        const m2 = kk.match(/^kkm*[a]?\s*\d+\s+(.+)$/i);
        if (m2 && m2[1].trim()) return m2[1].trim();
      }
    } catch (e) {}
    // 3. Dari unit penilai yang tersimpan di sesi penilaian ("Kemenag Kabupaten X").
    try {
      const pens = (window.Penilaian && typeof window.Penilaian.list === 'function') ? window.Penilaian.list() : [];
      for (const p of pens) {
        const m3 = String(p.penilai_unit || '').match(/kabupaten\s+(.+)$/i);
        if (m3 && m3[1].trim()) return m3[1].trim();
      }
    } catch (e) {}
    return def != null ? def : '';
  },
  setKab(nama) { this.set('kabupaten_kota', (nama || '').toString().trim()); },
  // Identitas pengawas bina. Prioritas: Pengaturan → akun login → sesi penilaian.
  // Dipakai kop sampul/laporan/pengesahan agar tidak lagi tampil nama kosong.
  pengawas() {
    const id = this.get('identitas_pengawas', {}) || {};
    let nama = (id.nama || '').toString().trim();
    let nip = (id.nip || '').toString().trim();
    if (!nama) {
      try { nama = (localStorage.getItem('pkkm_v1_user_fullname') || '').trim(); } catch (e) {}
    }
    if (!nama) {
      try {
        const pens = (window.Penilaian && typeof window.Penilaian.list === 'function') ? window.Penilaian.list() : [];
        for (const p of pens) {
          if (p.penilai_nama) {
            nama = String(p.penilai_nama).trim();
            if (!nip && p.penilai_nip) nip = String(p.penilai_nip).trim();
            break;
          }
        }
      } catch (e) {}
    }
    return { nama, nip };
  },
  // Identitas Ketua Pokjawas. Bila belum diisi di Pengaturan, jatuh ke identitas
  // pengawas (umumnya pengawas sekaligus ketua pokjawas di wilayah kecil),
  // supaya blok tanda tangan tidak tampil titik-titik kosong.
  pokjawas() {
    const pk = this.get('identitas_ketua_pokjawas', {}) || {};
    const nama = (pk.nama || '').toString().trim();
    const nip = (pk.nip || '').toString().trim();
    if (nama) return { nama, nip };
    const pg = this.pengawas();
    return { nama: pg.nama || '', nip: nip || pg.nip || '' };
  },
  // Lokasi tanda tangan. Bila belum diisi, ikuti nama kabupaten/kota.
  tempat(def) {
    const v = (this.get('lokasi_ttd', '') || '').toString().trim();
    if (v) return v;
    const k = this.kab('');
    return k || (def != null ? def : '');
  },
  // True bila nama Pengawas Bina sama dengan nama Ketua Pokjawas (umumnya
  // pengawas merangkap ketua pokjawas). Dalam kondisi ini blok tanda tangan
  // cukup ditampilkan satu kali agar tidak terjadi tanda tangan ganda.
  penyusunSama() {
    const norm = (v) => (v || '').toString().trim().toLowerCase()
      .replace(/[.,]/g, '').replace(/\s+/g, ' ');
    const a = norm(this.pengawas().nama);
    const b = norm(this.pokjawas().nama);
    return !!a && a === b;
  },
};

// === Helper RA: cek apakah penilaian ini untuk kepala madrasah jenjang RA ===
// Indikator yang tidak relevan untuk RA (mis. laboratorium) tidak dihitung di penyebut.
function isRAPenilaian(penilaian_id) {
  try {
    const pen = calculationRecord(PKKM_KEYS.penilaian, penilaian_id);
    if (!pen) return false;
    const kamad = calculationRecord(PKKM_KEYS.kamad, pen.kamad_id);
    return !!(kamad && kamad.jenjang === 'RA');
  } catch (e) { return false; }
}

function isRAIndikatorSkip(indikator_id) {
  const skip = window.PKKM_RA_SKIP || [];
  return skip.indexOf(indikator_id) !== -1;
}

// === Hitung Nilai (per sub-aspek dari indikator, lalu rata komponen) ===
function hitungNilaiAspek(penilaian_id, komponenCode, aspekKode) {
  // Sadar-jenjang: untuk penilaian RA pakai definisi komponen/aspek RA.
  const k = (window._findKomponenByPenilaian && window._findKomponenByPenilaian(penilaian_id, komponenCode))
    || window.PKKM_KOMPONEN.find(x => x.code === komponenCode);
  if (!k) return { nilai: 0, total: 0, terisi: 0, sumSkor: 0 };
  const a = k.aspek.find(x => x.kode === aspekKode);
  if (!a) return { nilai: 0, total: 0, terisi: 0, sumSkor: 0 };
  const raSkip = isRAPenilaian(penilaian_id);
  const assessment = scoreIndexForPenilaian(penilaian_id);
  let sum = 0, terisi = 0, totalEff = 0;
  for (const ind of a.indikator) {
    const id = `${k.code}_${a.kode}_${ind.no}`;
    if (raSkip && isRAIndikatorSkip(id)) continue; // indikator RA-skip tidak masuk penyebut
    totalEff++;
    const row = assessment && assessment.indikator.get(id);
    if (row && typeof row.skor === 'number' && row.skor > 0) {
      sum += row.skor;
      terisi++;
    }
  }
  const max = totalEff * 4;
  const nilai = max > 0 ? (sum / max) * 100 : 0;
  return { nilai, total: totalEff, totalAsli: a.indikator.length, terisi, sumSkor: sum, max };
}

function hitungNilaiKomponen(penilaian_id, komponenCode) {
  const k = (window._findKomponenByPenilaian && window._findKomponenByPenilaian(penilaian_id, komponenCode))
    || window.PKKM_KOMPONEN.find(x => x.code === komponenCode);
  if (!k) return { nilai: 0, totalAspek: 0, aspekTerisi: 0, totalIndikator: 0, terisi: 0 };
  let sumNilaiAspek = 0;
  let aspekTerisi = 0;
  let totalIndikator = 0;
  let indTerisi = 0;
  for (const a of k.aspek) {
    const h = hitungNilaiAspek(penilaian_id, komponenCode, a.kode);
    sumNilaiAspek += h.nilai;
    if (h.terisi > 0) aspekTerisi++;
    totalIndikator += h.total;
    indTerisi += h.terisi;
  }
  // Nilai komponen = rata-rata nilai sub-aspek (Excel pakai pola yang sama)
  const nilai = k.aspek.length > 0 ? (sumNilaiAspek / k.aspek.length) : 0;
  return {
    nilai,
    totalAspek: k.aspek.length,
    aspekTerisi,
    totalIndikator,
    terisi: indTerisi,
  };
}

function hitungNilaiAkhir(penilaian_id) {
  const bobot = Meta.bobot();
  // Cek apakah periode ini tahunan (Tahun 1/2/3/formatif/sumatif) — jika ya, komponen HK tidak dinilai
  let skipHK = false;
  try {
    const pen = calculationRecord(PKKM_KEYS.penilaian, penilaian_id);
    if (pen) {
      const periode = calculationRecord(PKKM_KEYS.periode, pen.periode_id);
      if (periode && periode.type !== 'tahun_4') skipHK = true;
    }
  } catch (e) { /* fallback: include semua komponen */ }

  let totalBobot = 0;
  let nilaiTertimbang = 0;
  const detail = [];
  // Sadar-jenjang: daftar komponen mengikuti instrumen penilaian ini (RA/regular)
  let kompList = window.PKKM_KOMPONEN;
  if (window._findKomponenByPenilaian) {
    try {
      const p = calculationRecord(PKKM_KEYS.penilaian, penilaian_id);
      if (p) {
        const km = calculationRecord(PKKM_KEYS.kamad, p.kamad_id);
        const list = window.getInstrumenByJenjang && window.getInstrumenByJenjang(km && km.jenjang);
        if (list && list.length) kompList = list;
      }
    } catch (e) { /* fallback ke instrumen aktif */ }
  }
  for (const k of kompList) {
    if (skipHK && k.code === 'HK') continue; // skip HK utk penilaian tahunan
    const h = hitungNilaiKomponen(penilaian_id, k.code);
    const w = Number(bobot[k.code] || 0);
    const kontrib = (h.nilai * w) / 100;
    nilaiTertimbang += kontrib;
    totalBobot += w;
    detail.push({ code: k.code, label: k.label, nilai: h.nilai, bobot: w, kontribusi: kontrib, terisi: h.terisi, total: h.totalAspek });
  }
  // normalisasi jika totalBobot != 100 (termasuk kasus HK di-skip)
  const nilaiAkhir = totalBobot > 0 ? (nilaiTertimbang * 100) / totalBobot : 0;
  return { nilaiAkhir, detail, totalBobot, skipHK };
}

function progressPenilaian(penilaian_id) {
  // Untuk penilaian tahunan, indikator komponen HK tidak masuk hitungan progress
  let skipHK = false;
  try {
    const pen = calculationRecord(PKKM_KEYS.penilaian, penilaian_id);
    if (pen) {
      const periode = calculationRecord(PKKM_KEYS.periode, pen.periode_id);
      if (periode && periode.type !== 'tahun_4') skipHK = true;
    }
  } catch (e) { /* fallback */ }

  const raSkip = isRAPenilaian(penilaian_id);

  // Total indikator sadar-jenjang: pakai instrumen sesuai jenjang kamad penilaian ini
  let kompList = window.PKKM_KOMPONEN || [];
  try {
    const p = calculationRecord(PKKM_KEYS.penilaian, penilaian_id);
    if (p) {
      const km = calculationRecord(PKKM_KEYS.kamad, p.kamad_id);
      const list = window.getInstrumenByJenjang && window.getInstrumenByJenjang(km && km.jenjang);
      if (list && list.length) kompList = list;
    }
  } catch (e) { /* fallback */ }

  let total = 0;
  for (const k of kompList) {
    if (skipHK && k.code === 'HK') continue;
    total += k.aspek.reduce((s, a) => s + ((a.indikator && a.indikator.length) || 0), 0);
  }
  if (raSkip) {
    // Kurangi total indikator yang tidak relevan untuk jenjang RA
    const raSkipIds = window.PKKM_RA_SKIP || [];
    total = Math.max(0, total - raSkipIds.length);
  }
  const skorRows = Skor.forPenilaian(penilaian_id);
  const terisi = skorRows.filter(s => {
    if (!s.indikator_id || typeof s.skor !== 'number' || s.skor <= 0) return false;
    if (skipHK && s.indikator_id.startsWith('HK_')) return false;
    if (raSkip && isRAIndikatorSkip(s.indikator_id)) return false;
    return true;
  }).length;
  return { terisi, total, persen: total > 0 ? (terisi/total)*100 : 0 };
}

// === Multi-assessor agregat (1 kamad + 1 periode = beberapa role assessor) ===
// Bobot rata-rata default per role group (3 grup sesuai instrumen Excel resmi):
//   pengawas_1 + pengawas_2          → 50% (group 'pengawas')
//   guru_1 + guru_2 + tendik_1/2     → 30% (group 'gtk')
//   komite_1/2 + kasi_yayasan + kabid → 20% (group 'km_kb_ks')
// Bobot ini bisa dioverride lewat Meta key 'bobot_role'.
function getBobotRole() {
  const def = { pengawas: 50, gtk: 30, km_kb_ks: 20 };
  const overrides = Meta.get('bobot_role', {});
  // Backward-compat: kalau override masih pakai key 'komite' dari versi lama, map ke km_kb_ks
  if (overrides.komite != null && overrides.km_kb_ks == null) overrides.km_kb_ks = overrides.komite;
  return { ...def, ...overrides };
}

function hitungNilaiAgregat(kamad_id, periode_id) {
  const sessions = Penilaian.forKamadPeriode(kamad_id, periode_id);
  if (!sessions.length) return null;
  const bobotRole = getBobotRole();
  // Build group map dari PKKM_ROLES (ambil field group)
  const groupMap = {};
  for (const r of (window.PKKM_ROLES || [])) groupMap[r.code] = r.group || 'pengawas';
  // group sessions by group
  const groups = { pengawas: [], gtk: [], km_kb_ks: [] };
  for (const s of sessions) {
    const g = groupMap[s.role || 'pengawas_1'] || 'pengawas';
    if (!groups[g]) groups[g] = [];
    const akhir = hitungNilaiAkhir(s.id);
    groups[g].push({ session: s, nilai: akhir.nilaiAkhir, detail: akhir.detail });
  }
  // For each group, average the role members' final scores
  const groupAvg = {};
  for (const g of Object.keys(groups)) {
    const arr = groups[g];
    if (!arr.length) { groupAvg[g] = null; continue; }
    const sum = arr.reduce((s,x) => s + (x.nilai||0), 0);
    groupAvg[g] = sum / arr.length;
  }
  // Weighted final using bobotRole
  let totalW = 0, weighted = 0;
  const breakdown = [];
  for (const g of ['pengawas','gtk','km_kb_ks']) {
    const w = Number(bobotRole[g] || 0);
    const v = groupAvg[g];
    if (v != null && w > 0) {
      weighted += v * w;
      totalW += w;
    }
    breakdown.push({ group: g, bobot: w, nilai: v, jumlahPenilai: groups[g].length });
  }
  const nilaiAgregat = totalW > 0 ? weighted / totalW : 0;
  return {
    nilaiAgregat,
    breakdown,
    sessions,
    groups,
    totalBobotRole: totalW,
  };
}

function statusBadge(persen) {
  if (persen >= 100) return { cls: 'badge-status-selesai', text: 'Selesai' };
  if (persen > 0)    return { cls: 'badge-status-sebagian', text: 'Sebagian' };
  return { cls: 'badge-status-belum', text: 'Belum' };
}

// === Backup / Restore =========================================
function backupAll() {
  const out = {
    schema: 'pkkm_v1',
    version: window.PKKM_VERSION,
    exported_at: nowLocal(),
    data: {
      kamad: pLoad(PKKM_KEYS.kamad, []),
      periode: pLoad(PKKM_KEYS.periode, []),
      penilaian: pLoad(PKKM_KEYS.penilaian, []),
      skor: pLoad(PKKM_KEYS.skor, []),
      meta: pLoad(PKKM_KEYS.meta, {}),
      instrumen_overrides: pLoad(PKKM_KEYS.instrumen_overrides, {}),
      pkb: pLoad(PKKM_KEYS.pkb, []),
    },
  };
  return out;
}

async function restoreAll(payload) {
  if (!payload || payload.schema !== 'pkkm_v1') throw new Error('Format backup tidak valid (schema mismatch).');
  const d = payload.data || {};
  if (JSON.stringify(d).length > 3 * 1048576 || (window.PKKMAggregate && window.PKKMAggregate.active())) {
    if (!window.PKKMAggregate) throw new Error('Modul penyimpanan besar belum dimuat. Muat ulang aplikasi.');
    await window.PKKMAggregate.save(d);
    window.pkkmClearReadCache();
    return true;
  }
  // Pre-serialize all values; roll back every key if localStorage quota fails.
  const writes = Object.keys(PKKM_KEYS).filter(scope => d[scope] != null)
    .map(scope => [PKKM_KEYS[scope], JSON.stringify(d[scope])]);
  const previous = writes.map(([key]) => [key, localStorage.getItem(key)]);
  try {
    for (const [key, value] of writes) localStorage.setItem(key, value);
  } catch (error) {
    for (const [key, value] of previous) {
      if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
    }
    window.pkkmClearReadCache();
    throw new Error('Data belum disimpan: penyimpanan browser penuh. Data lama dipertahankan.');
  }
  window.pkkmClearReadCache();
  for (const scope of Object.keys(PKKM_KEYS)) {
    if (d[scope] != null && window.CloudSyncPkkm && window.CloudSyncPkkm.onSet) {
      try { window.CloudSyncPkkm.onSet(PKKM_KEYS[scope], d[scope]); } catch (e) { console.warn(e); }
    }
  }
  return true;
}

async function wipeAll() {
  if (window.PKKMAggregate) await window.PKKMAggregate.clear();
  window.pkkmClearReadCache();
  for (const k of Object.values(PKKM_KEYS)) localStorage.removeItem(k);
}

// Menghapus data kerja madrasah, tetapi mempertahankan pengaturan aplikasi.
function wipeMadrasahData() {
  [PKKM_KEYS.kamad, PKKM_KEYS.periode, PKKM_KEYS.penilaian, PKKM_KEYS.skor, PKKM_KEYS.pkb].forEach(k => {
    pSave(k, Array.isArray(pLoad(k, [])) ? [] : {});
  });
}

// === Expose ====================================================
// === Override Instrumen (editing halaman Instrumen) ===========
// Menyimpan perubahan redaksi indikator (indikator/penggalian/data/bukti/rubrik)
// yang di-edit lewat halaman Instrumen. Key: `${komponenCode}_${aspekKode}_${no}`.
// Hanya berlaku untuk jenjang MI/MTs/MA (jenjang RA memakai dataset terpisah).
const InstrumenOverride = {
  all() { return pLoad(PKKM_KEYS.instrumen_overrides, {}); },
  get(id) { return this.all()[id] || null; },
  set(id, fields) {
    const all = this.all();
    all[id] = Object.assign({}, all[id] || {}, fields);
    pSave(PKKM_KEYS.instrumen_overrides, all);
  },
  remove(id) {
    const all = this.all();
    delete all[id];
    pSave(PKKM_KEYS.instrumen_overrides, all);
  },
  clear() { pSave(PKKM_KEYS.instrumen_overrides, {}); },
  count() { return Object.keys(this.all()).length; },
};

// === PKB (Pengembangan Keprofesian Berkelanjutan) =============
// Schema: { id, kamad_id, periode_id, sub_aspek_kode, prioritas (1-5),
//           unsur_pkb, jenis_pkb, kegiatan_pkb, catatan }
const PKB = {
  list() { return pLoad(PKKM_KEYS.pkb, []); },
  forKamadPeriode(kamad_id, periode_id) {
    return this.list().filter(p => p.kamad_id === kamad_id && p.periode_id === periode_id)
      .sort((a,b) => (a.prioritas||99) - (b.prioritas||99));
  },
  upsert(kamad_id, periode_id, sub_aspek_kode, fields) {
    if (pkkmViewActive()) return false;
    const all = this.list().slice();
    const i = all.findIndex(p => p.kamad_id === kamad_id && p.periode_id === periode_id && p.sub_aspek_kode === sub_aspek_kode);
    if (i >= 0) {
      all[i] = { ...all[i], ...fields, kamad_id, periode_id, sub_aspek_kode };
    } else {
      all.push({ id: pNextId('pkb'), kamad_id, periode_id, sub_aspek_kode, ...fields });
    }
    return pSave(PKKM_KEYS.pkb, all);
  },
  remove(id) {
    pSave(PKKM_KEYS.pkb, this.list().filter(p => p.id !== id));
  },
  removeAll(kamad_id, periode_id) {
    pSave(PKKM_KEYS.pkb, this.list().filter(p => !(p.kamad_id === kamad_id && p.periode_id === periode_id)));
  },
};

// Identifikasi 3 sub-aspek dengan nilai terendah untuk dijadikan prioritas PKB
// Kalau ada >1 penilaian assessor (multi-role), pakai rata-rata komponen agregat
// Untuk penilaian tahunan (Tahun 1/2/3/formatif/sumatif), komponen HK di-skip karena tidak dinilai
function identifikasiPrioritasPKB(kamad_id, periode_id, topN) {
  topN = topN || 3;
  const sessions = Penilaian.forKamadPeriode(kamad_id, periode_id);
  if (!sessions.length) return [];
  // Cek jenis periode
  let skipHK = false;
  try {
    const periode = Periode.get(periode_id);
    if (periode && periode.type !== 'tahun_4') skipHK = true;
  } catch (e) { /* fallback */ }

  // Build daftar sub-aspek dari instrumen aktif (komponen × aspek), sadar-jenjang
  const subKompList = (window._findKomponenByPenilaian && sessions[0]
    ? (function () {
        try {
          const km = Kamad.get(Penilaian.get(sessions[0].id).kamad_id);
          return window.getInstrumenByJenjang(km && km.jenjang);
        } catch (e) { return null; }
      })()
    : null) || window.PKKM_INSTRUMEN_PENGAWAS || window.PKKM_KOMPONEN || [];
  const subAspeks = [];
  for (const k of subKompList) {
    if (skipHK && k.code === 'HK') continue;
    for (const a of k.aspek) {
      // Hitung nilai rata-rata sub-aspek dari semua sessions
      const vals = sessions.map(s => hitungNilaiAspek(s.id, k.code, a.kode));
      const filled = vals.filter(v => v.terisi > 0);
      if (!filled.length) continue;
      const avgNilai = filled.reduce((acc,v) => acc + v.nilai, 0) / filled.length;
      subAspeks.push({
        komponen_code: k.code,
        komponen_label: k.label,
        komponen_no: k.no,
        sub_aspek_kode: a.kode,
        sub_aspek_unsur: a.unsur,
        nilai: avgNilai,
        jumlahPenilaian: filled.length,
      });
    }
  }

  // Sort ascending by nilai (terendah dulu) dan ambil topN
  subAspeks.sort((a,b) => a.nilai - b.nilai);
  return subAspeks.slice(0, topN).map((sa, i) => ({ ...sa, prioritas: i+1 }));
}

window.PKB = PKB;
window.identifikasiPrioritasPKB = identifikasiPrioritasPKB;


window.PKKM_KEYS = PKKM_KEYS;
window.InstrumenOverride = InstrumenOverride;
window.Kamad = Kamad;
window.Periode = Periode;
window.Penilaian = Penilaian;
window.Skor = Skor;
window.Meta = Meta;
window.hitungNilaiAspek = hitungNilaiAspek;
window.hitungNilaiKomponen = hitungNilaiKomponen;
window.hitungNilaiAkhir = hitungNilaiAkhir;
window.progressPenilaian = progressPenilaian;
window.statusBadge = statusBadge;
window.hitungNilaiAgregat = hitungNilaiAgregat;
window.getBobotRole = getBobotRole;
window.pkkmViewActive = pkkmViewActive;
window.backupAll = backupAll;
window.restoreAll = restoreAll;
window.wipeAll = wipeAll;
window.wipeMadrasahData = wipeMadrasahData;
window.nowLocal = nowLocal;
window.backupFileName = backupFileName;
window.namaMadrasahBackup = namaMadrasahBackup;
window.slugBerkas = slugBerkas;
