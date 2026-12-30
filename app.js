// app.js - PKKM SPA main router & views
// Hash routing: #/, #/kamad, #/kamad/:id, #/penilaian, #/penilaian/:kamadId/:periodeId,
//               #/rekap, #/cetak, #/cetak/:penilaianId, #/instrumen, #/backup, #/pengaturan

const APP_VERSION = window.PKKM_VERSION || '1.0.0';

// === Util ======================================================
function $(sel, root) { return (root||document).querySelector(sel); }
function $$(sel, root) { return Array.from((root||document).querySelectorAll(sel)); }

function escapeHTML(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNilai(n) {
  if (n == null || isNaN(n)) return '-';
  return Number(n).toFixed(2);
}

function toast(msg, type='success') {
  const host = $('#toastHost');
  const el = document.createElement('div');
  el.className = `toast-fixed alert alert-${type === 'error' ? 'danger' : type === 'info' ? 'info' : 'success'} shadow-sm`;
  el.style.position = 'fixed';
  el.style.top = '1rem';
  el.style.right = '1rem';
  el.style.zIndex = 1080;
  el.innerHTML = escapeHTML(msg);
  host.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 2200);
  setTimeout(() => el.remove(), 2700);
}

function confirmAction(msg) { return window.confirm(msg); }

// === Bukti dukung helpers ======================================
const MAX_IMG_DIM = 1200;       // resize max width/height (px)
const MAX_IMG_QUALITY = 0.78;
const MAX_BUKTI_BYTES = 1.5 * 1024 * 1024; // 1.5 MB warn threshold per bukti

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('read failed'));
    r.readAsDataURL(file);
  });
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > MAX_IMG_DIM || height > MAX_IMG_DIM) {
        const scale = Math.min(MAX_IMG_DIM / width, MAX_IMG_DIM / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL('image/jpeg', MAX_IMG_QUALITY);
      resolve({ dataUrl, width, height });
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(new Error('image decode failed')); };
    img.src = url;
  });
}

async function fileToBukti(file) {
  const isImage = file.type.startsWith('image/');
  let dataUrl, mime;
  if (isImage) {
    try {
      const c = await compressImage(file);
      dataUrl = c.dataUrl;
      mime = 'image/jpeg';
    } catch (e) {
      // fallback to raw
      dataUrl = await readFileAsDataURL(file);
      mime = file.type || 'image/*';
    }
  } else {
    dataUrl = await readFileAsDataURL(file);
    mime = file.type || 'application/octet-stream';
  }
  return {
    name: file.name,
    mime,
    size: dataUrl.length,        // approx
    dataUrl,
    added_at: nowLocal(),
  };
}

function buktiBadgeHTML(b, index, isFinal) {
  const isImg = (b.mime || '').startsWith('image/');
  const sizeKB = b.size ? Math.round(b.size / 1024) : 0;
  const safeName = escapeHTML(b.name || `bukti-${index+1}`);
  const thumb = isImg
    ? `<img class="bukti-thumb" src="${b.dataUrl}" alt="${safeName}" data-action="open-bukti" data-bukti-idx="${index}" style="cursor:pointer;">`
    : `<a class="btn btn-sm btn-outline-secondary" href="${b.dataUrl}" target="_blank" download="${safeName}"><i class="bi bi-file-earmark-pdf"></i> ${safeName}</a>`;
  const removeBtn = isFinal ? '' : `<button type="button" class="btn btn-sm btn-link text-danger p-0 ms-1" data-action="remove-bukti" data-bukti-idx="${index}" title="Hapus bukti"><i class="bi bi-x-circle"></i></button>`;
  return `<span class="d-inline-flex align-items-center gap-1 me-1" data-bukti-wrapper="${index}" title="${safeName} (${sizeKB} KB)">${thumb}${removeBtn}</span>`;
}

function openPenggalianModal(indikator_id) {
  const info = window.getIndikatorById?.(indikator_id);
  if (!info) {
    // Fallback for legacy aspek_id
    const legacy = window.getAspekById?.(indikator_id);
    if (legacy) return openPenggalianModalLegacy(legacy);
    toast('Indikator tidak ditemukan.', 'error');
    return;
  }
  const k = info.komponen, a = info.aspek, ind = info.indikator;
  // Varian redaksi RA: cek jenjang dari penilaian aktif (kamus via router global)
  let jenjangAktif = window.PKKM_JENJANG_AKTIF || null;
  const redaksi = window.getIndikatorTampil ? window.getIndikatorTampil(ind, indikator_id, jenjangAktif) : ind;
  const buktiText = (redaksi.bukti||'').trim();
  const dataText = (redaksi.data||'').trim();
  const penggalianText = (redaksi.penggalian||'').trim();
  const rub = redaksi.rubrik || ind.rubrik || null;
  const rubrikHtml = (rub && (rub[4] || rub[3] || rub[2] || rub[1]))
    ? `<div class="mb-3">
          <div class="fw-semibold mb-1"><i class="bi bi-award text-primary"></i> Rubrik Skor</div>
          <div class="row g-2">
            ${[4,3,2,1].map(v => { const lbl=['','Kurang','Cukup','Baik','Sangat Baik'][v];
              const warna = v===4?'success':v===3?'primary':v===2?'warning':'danger';
              return `<div class="col-12">
                <div class="border rounded p-2 bg-light">
                  <span class="badge bg-${warna} me-2">Skor ${v} — ${lbl}</span>
                  <span class="text-tiny">${escapeHTML(rub[v]||'-')}</span>
                </div>
              </div>`; }).join('')}
          </div>
        </div>`
    : `<div class="mb-3 text-muted text-tiny"><i class="bi bi-award"></i> Rubrik skor belum tersedia untuk indikator ini.</div>`;
  const buktiHtml = buktiText
    ? `<pre class="bukti-fisik mb-0 p-2 bg-light rounded" style="white-space:pre-wrap;font-family:inherit;font-size:0.9rem">${escapeHTML(buktiText)}</pre>`
    : `<div class="text-muted text-tiny"><i class="bi bi-info-circle"></i> Belum ada panduan bukti fisik untuk indikator ini.</div>`;
  const penggalianHtml = penggalianText
    ? `<div class="mb-3">
        <div class="fw-semibold mb-1"><i class="bi bi-search text-primary"></i> Fokus yang Digali</div>
        <div class="text-tiny">${escapeHTML(penggalianText)}</div>
      </div>`
    : '';
  const html = `
    <div class="modal fade" id="penggalianModal" tabindex="-1">
      <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header bg-light">
            <div>
              <div class="text-tiny text-muted">${k.no}. ${escapeHTML(k.label)}</div>
              <div class="text-tiny text-muted">${escapeHTML(a.kode)} · ${escapeHTML(a.unsur||'')}</div>
              <h5 class="modal-title mb-0 mt-1"><i class="bi bi-search text-primary"></i> Indikator ${ind.no}</h5>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body">
            <div class="alert alert-primary py-2 mb-3">
              <strong>Indikator Kinerja:</strong><br>${escapeHTML(redaksi.indikator||'-')}
            </div>
            ${penggalianHtml}
            <div class="mb-3">
              <div class="fw-semibold mb-1"><i class="bi bi-clipboard-data text-success"></i> Data Yang Diharapkan</div>
              <div class="text-tiny">${escapeHTML(dataText) || '<span class="text-muted">-</span>'}</div>
            </div>
            <div class="mb-3">
              <div class="fw-semibold mb-1"><i class="bi bi-folder2-open text-warning"></i> Bukti Fisik / Cara Penggalian Data</div>
              ${buktiHtml}
            </div>
            ${rubrikHtml}
            <div class="alert alert-secondary py-2 mb-0 text-tiny">
              <i class="bi bi-info-circle"></i> <strong>Catatan:</strong> Bukti tidak harus seluruhnya tersedia. Penilai menggunakan sumber bukti yang relevan dan melakukan triangulasi melalui dokumen, observasi, wawancara/konfirmasi serta data hasil. Kelengkapan dokumen bukan satu-satunya dasar pemberian skor.
            </div>
          </div>
          <div class="modal-footer">
            <span class="text-tiny text-muted me-auto"><i class="bi bi-lightbulb"></i> Skor: 1=Kurang, 2=Cukup, 3=Baik, 4=Amat Baik</span>
            <button type="button" class="btn btn-light" data-bs-dismiss="modal">Tutup</button>
          </div>
        </div>
      </div>
    </div>`;
  let host = document.getElementById('penggalianModalHost');
  if (!host) { host = document.createElement('div'); host.id = 'penggalianModalHost'; document.body.appendChild(host); }
  host.innerHTML = html;
  const m = new bootstrap.Modal(document.getElementById('penggalianModal'));
  m.show();
}

// Legacy fallback (v1 aspek_id) - kept for backward compat
function openPenggalianModalLegacy(info) {
  const k = info.komponen, a = info.aspek, p = info.penggalian;
  const renderList = (label, icon, items) => {
    if (!items || !items.length) return '';
    return `<div class="mb-3"><div class="fw-semibold mb-1"><i class="bi ${icon} text-primary"></i> ${label}</div><ul class="mb-0 ps-3 text-tiny">${items.map(t => `<li>${escapeHTML(t)}</li>`).join('')}</ul></div>`;
  };
  const body = p ? `${renderList('Dokumen', 'bi-folder2-open', p.dokumen)}${renderList('Observasi', 'bi-eye', p.observasi)}${renderList('Wawancara', 'bi-chat-dots', p.wawancara)}` : '<div class="text-muted">Tidak ada panduan.</div>';
  const html = `<div class="modal fade" id="penggalianModal" tabindex="-1"><div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h5 class="modal-title">${escapeHTML(a.judul||'')}</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div><div class="modal-body">${body}</div></div></div></div>`;
  let host = document.getElementById('penggalianModalHost');
  if (!host) { host = document.createElement('div'); host.id = 'penggalianModalHost'; document.body.appendChild(host); }
  host.innerHTML = html;
  new bootstrap.Modal(document.getElementById('penggalianModal')).show();
}

function openBuktiPreview(bukti) {
  const isImg = (bukti.mime || '').startsWith('image/');
  const html = `
    <div class="modal fade" id="buktiPreviewModal" tabindex="-1">
      <div class="modal-dialog modal-lg modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title">${escapeHTML(bukti.name||'Bukti')}</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body text-center">
            ${isImg
              ? `<img src="${bukti.dataUrl}" class="img-fluid" style="max-height:75vh;">`
              : `<embed src="${bukti.dataUrl}" type="${bukti.mime}" style="width:100%; height:75vh;">`}
          </div>
          <div class="modal-footer">
            <a class="btn btn-outline-primary" href="${bukti.dataUrl}" download="${escapeHTML(bukti.name||'bukti')}"><i class="bi bi-download"></i> Download</a>
            <button type="button" class="btn btn-light" data-bs-dismiss="modal">Tutup</button>
          </div>
        </div>
      </div>
    </div>`;
  let host = document.getElementById('buktiPreviewHost');
  if (!host) { host = document.createElement('div'); host.id = 'buktiPreviewHost'; document.body.appendChild(host); }
  host.innerHTML = html;
  const m = new bootstrap.Modal(document.getElementById('buktiPreviewModal'));
  m.show();
}


function setActiveNav(hash) {
  // Strip query string untuk matching
  const routeHash = hash.split('?')[0];
  // Parse query params untuk active menu matching
  const queryString = hash.includes('?') ? hash.split('?').slice(1).join('?') : '';
  const queryParams = new URLSearchParams(queryString);
  const jenis = queryParams.get('jenis');

  $$('#mainNav .nav-link, #mainNav .dropdown-item').forEach(a => {
    a.classList.remove('active');
    const href = a.getAttribute('href') || '';
    // Match exact route
    if (href === routeHash || (href === '#/pkb' && routeHash.startsWith('#/pkb/'))) {
      a.classList.add('active');
    }
    // Match dengan query param untuk dropdown items
    if (jenis && href.includes('jenis=' + jenis)) {
      a.classList.add('active');
      // Juga activate parent dropdown toggle
      const parentDropdown = a.closest('.nav-item.dropdown');
      if (parentDropdown) {
        const toggle = parentDropdown.querySelector('.nav-link.dropdown-toggle');
        if (toggle) toggle.classList.add('active');
      }
    }
  });
}

// === Auth UI Sync ==============================================
// Pastikan tombol logout selalu tampil saat user login, tersembunyi saat belum login
function syncAuthUI() {
  const btn = document.getElementById('btnNavLogout');
  if (!btn) return;
  const loggedIn = (window.PKKMuth && typeof window.PKKMuth.isLoggedIn === 'function')
    ? window.PKKMuth.isLoggedIn()
    : (sessionStorage.getItem('pkkm_v1_logged_in') === 'true');
  btn.style.display = loggedIn ? '' : 'none';
  if (loggedIn && !btn.dataset.bound) {
    btn.dataset.bound = '1';
    btn.addEventListener('click', function () {
      if (confirm('Apakah Anda yakin ingin keluar dari aplikasi?')) {
        if (window.PKKMuth && typeof window.PKKMuth.logout === 'function') {
          window.PKKMuth.logout();
        }
      }
    });
  }
  // Menu Aktivasi & Lisensi = khusus admin (berdasarkan Admin Key di sessionStorage).
  // Non-admin beraktivasi lewat layar "Aktivasi & Registrasi Akun" otomatis.
  const isAdmin = !!sessionStorage.getItem('pkkm_admin_key');
  const adminNav = document.getElementById('navAdminAktivasi');
  if (adminNav) adminNav.style.display = isAdmin ? '' : 'none';
  const lisensiNav = document.getElementById('navLisensi');
  if (lisensiNav) lisensiNav.style.display = isAdmin ? '' : 'none';

  // Update navbar region label dari setting kabupaten/kota
  const navRegion = document.getElementById('navRegionLabel');
  // Nama kabupaten/kota mengikuti Pengaturan (fleksibel, tidak hardcode Jember).
  // Bila belum diisi, tampilkan label netral tanpa nama daerah.
  const _kabKota = (window.Meta && typeof Meta.kab === 'function') ? Meta.kab('') : '';
  if (navRegion) navRegion.textContent = _kabKota ? ('Pokjawasmad Kab. ' + _kabKota) : 'Pokjawasmad';
  // Catatan: kredit pembuat di footer sengaja tetap "Kab. Jember" (identitas
  // pembuat aplikasi), tidak ikut berubah walau Pengaturan diubah ke kabupaten lain.
}

// === Router ====================================================
const routes = [];
function route(pattern, handler) {
  // pattern: '#/kamad/:id'
  const re = new RegExp('^' + pattern.replace(/:[^/]+/g, '([^/]+)') + '$');
  const params = (pattern.match(/:[^/]+/g) || []).map(s => s.slice(1));
  routes.push({ pattern, re, params, handler });
}

function navigate(hash) {
  if (location.hash !== hash) location.hash = hash;
  else render();
}

async function render() {
  if (window.PKKMAggregate) await window.PKKMAggregate.ready;
  if (window.pkkmClearReadCache) window.pkkmClearReadCache();
  const hash = location.hash || '#/';
  const routeHash = hash.split('?')[0];
  const root = $('#appRoot');
  // Mode data server (read-only) hanya berlaku di Rekap Kabupaten & detail agregat.
  // Pindah ke halaman lain -> kembali ke data perangkat supaya tidak bingung.
  if (window.__PKKM_VIEW && !/^#\/(rekap-kabupaten|agregat\/)/.test(routeHash)) window.__PKKM_VIEW = null;
  setActiveNav(routeHash);
  syncAuthUI();
  if (window.PKKMAggregate && window.PKKMAggregate.active()
      && !/^#\/(?:$|kamad$|backup$|rekap[^/]*(?:\/|$)|agregat\/|riwayat\/|cetak(?:\/|$))/.test(routeHash)) {
    root.innerHTML = '<div class="alert alert-info">Rekap Gabungan bersifat baca saja untuk menjaga data tetap utuh. <a href="#/backup">Buka Backup</a> untuk kembali ke Data Lokal, atau <a href="#/rekap-kkma?p=all">lihat Rekap KKM</a>.</div>';
    return;
  }
  for (const r of routes) {
    const m = routeHash.match(r.re);
    if (m) {
      const params = {};
      r.params.forEach((p, i) => params[p] = decodeURIComponent(m[i+1]));
      try {
        await r.handler(root, params);
        if (window.PKKMAggregate && window.PKKMAggregate.active()) {
          const banner = document.createElement('div');
          banner.className = 'alert alert-info d-flex justify-content-between align-items-center no-print';
          banner.innerHTML = '<span><strong>Rekap Gabungan aktif</strong> — salinan perangkat (IndexedDB), baca saja. Untuk cadangan server, buka Backup → Simpan Gabungan ke Server. Data lokal asli tetap aman.</span><button class="btn btn-sm btn-outline-primary">Kembali ke Data Lokal</button>';
          banner.querySelector('button').onclick = async () => {
            try { await window.PKKMAggregate.exit(); navigate('#/'); }
            catch (e) { toast(e.message, 'error'); }
          };
          root.prepend(banner);
        }
      } catch (e) {
        console.error(e);
        root.innerHTML = `<div class="alert alert-danger">Error: ${escapeHTML(e.message)}</div>`;
      }
      window.scrollTo(0, 0);
      return;
    }
  }
  root.innerHTML = `<div class="alert alert-warning">Halaman tidak ditemukan: ${escapeHTML(hash)} <a href="#/">Kembali ke Beranda</a></div>`;
}

window.addEventListener('hashchange', render);
window.render = render;
window.navigate = navigate;

// === Routes ====================================================

// --- Beranda ---------------------------------------------------
route('#/', (root) => {
  const kamadList = Kamad.list();
  const periodeList = Periode.list();
  const allP = Penilaian.list();
  const totalPenilaian = allP.length;
  const finalCount = allP.filter(p => p.status === 'final').length;
  const licBanner = (typeof LIC !== 'undefined' && LIC.bannerHtml) ? LIC.bannerHtml() : '';

  root.innerHTML = licBanner + `
    <div class="dash-hero">
      <i class="bi bi-mortarboard-fill dash-hero-icon"></i>
      <h2>Aplikasi PKKM</h2>
      <p>Penilaian Kinerja Kepala Madrasah / Kepala RA</p>
    </div>

    <div class="dash-stats">
      <a href="#/kamad" class="dash-stat-card">
        <i class="bi bi-people dash-stat-icon"></i>
        <div class="dash-stat-label">Kepala Madrasah</div>
        <div class="dash-stat-value">${kamadList.length}</div>
        <div class="dash-stat-sub"><i class="bi bi-person-badge"></i> Data terdaftar</div>
      </a>
      <a href="#/penilaian" class="dash-stat-card">
        <i class="bi bi-calendar3 dash-stat-icon"></i>
        <div class="dash-stat-label">Periode</div>
        <div class="dash-stat-value">${periodeList.length}</div>
        <div class="dash-stat-sub"><i class="bi bi-calendar3"></i> Periode penilaian</div>
      </a>
      <a href="#/penilaian" class="dash-stat-card">
        <i class="bi bi-clipboard-check dash-stat-icon"></i>
        <div class="dash-stat-label">Total Penilaian</div>
        <div class="dash-stat-value">${totalPenilaian}</div>
        <div class="dash-stat-sub"><i class="bi bi-clipboard-check"></i> Tersimpan</div>
      </a>
      <a href="#/rekap" class="dash-stat-card">
        <i class="bi bi-check2-circle dash-stat-icon"></i>
        <div class="dash-stat-label">Sudah Final</div>
        <div class="dash-stat-value">${finalCount}</div>
        <div class="dash-stat-sub"><i class="bi bi-check2-circle"></i> Disahkan</div>
      </a>
    </div>

    <section class="dash-intro">
      <div class="dash-intro-accent"></div>
      <div class="dash-intro-head">
        <span class="dash-intro-badge"><i class="bi bi-award-fill"></i></span>
        <h3 class="dash-intro-title">Penilaian Kinerja Kepala Madrasah (PKKM)</h3>
      </div>
      <div class="dash-intro-body">
        <p><strong>Penilaian Kinerja Kepala Madrasah (PKKM)</strong> merupakan bagian dari upaya pembinaan, evaluasi, dan peningkatan mutu kepemimpinan serta pengelolaan madrasah secara berkelanjutan.</p>
        <p>Melalui kegiatan PKKM, diharapkan kepala madrasah dapat meningkatkan profesionalisme, akuntabilitas, dan inovasi dalam mewujudkan tata kelola madrasah yang efektif, berkualitas, dan berorientasi pada peningkatan mutu pendidikan.</p>
        <blockquote class="dash-intro-quote">
          <i class="bi bi-quote dash-intro-quote-mark"></i>
          <span>PKKM bukan sekadar penilaian, tetapi momentum refleksi, pembinaan, dan perbaikan berkelanjutan menuju <em>Madrasah Maju, Bermutu, dan Mendunia</em>.</span>
        </blockquote>
      </div>
    </section>

    <div class="row g-3">
      <div class="col-md-7">
        <div class="dash-panel">
          <div class="dash-panel-header"><i class="bi bi-lightning-charge"></i> Aksi Cepat</div>
          <div class="dash-panel-body">
            <div class="dash-quick-grid">
              <a href="#/kamad" class="dash-quick-btn"><i class="bi bi-person-plus"></i> Kelola Kepala Madrasah</a>
              <a href="#/import" class="dash-quick-btn"><i class="bi bi-file-earmark-arrow-up"></i> Import Excel + PKG</a>
              <a href="#/penilaian" class="dash-quick-btn"><i class="bi bi-clipboard-data"></i> Mulai / Lanjutkan Penilaian</a>
              <a href="#/rekap" class="dash-quick-btn"><i class="bi bi-bar-chart"></i> Lihat Rekap Nilai</a>
              <a href="#/rekap-kkma" class="dash-quick-btn"><i class="bi bi-diagram-3"></i> Rekap per KKM</a>
              <a href="#/cetak" class="dash-quick-btn"><i class="bi bi-printer"></i> Cetak Laporan</a>
              <a href="#/laporan-lengkap" class="dash-quick-btn btn-success-soft"><i class="bi bi-file-earmark-richtext"></i> Laporan Lengkap (KKM)</a>
              <a href="#/backup" class="dash-quick-btn btn-secondary-soft"><i class="bi bi-cloud-arrow-down"></i> Backup / Restore</a>
            </div>
          </div>
        </div>
      </div>

      <div class="col-md-5">
        <div class="dash-panel">
          <div class="dash-panel-header"><i class="bi bi-info-circle"></i> Komponen Penilaian</div>
          <div class="dash-panel-body">
            <ul class="dash-komponen-list">
              ${window.PKKM_KOMPONEN.map(k => {
                const meta = (window.PKKM_KOMPONEN_META || []).find(m => m.code === k.code);
                const bobot = (k.bobot_default !== undefined && k.bobot_default !== null)
                  ? k.bobot_default
                  : (meta && meta.bobot_default !== undefined ? meta.bobot_default : null);
                return `
                <li>
                  <strong>${escapeHTML(k.label)}</strong>
                  <span class="text-muted"> (${k.aspek.length} aspek${bobot !== null ? `, bobot ${bobot}%` : ''})</span>
                </li>
              `;
              }).join('')}
            </ul>
            <div class="text-tiny text-muted mt-2" style="border-top:1px solid #f0f3f0; padding-top:.6rem;">
              Skor 1-4 per aspek. Nilai komponen = (Σskor / Σmaks) × 100.
              Nilai akhir = Σ(nilai komponen × bobot) / Σbobot.
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
});

// --- Daftar Kamad ----------------------------------------------
route('#/kamad', (root) => {
  const list = Kamad.list();
  root.innerHTML = `
    <div class="page-header">
      <h5><i class="bi bi-people"></i> Data Kepala Madrasah</h5>
      <div class="d-flex gap-2 flex-wrap">
        <button class="btn btn-sm btn-outline-light" id="btnTemplateKamad"><i class="bi bi-file-earmark-excel"></i> Template Excel</button>
        <button class="btn btn-sm btn-outline-light" id="btnOpenImportKamad"><i class="bi bi-file-earmark-arrow-up"></i> Import Excel</button>
        <button class="btn btn-sm btn-outline-warning" id="btnWipeMadrasah"><i class="bi bi-trash3"></i> Hapus Semua Data Madrasah</button>
        <button class="btn btn-primary btn-sm" id="btnAddKamad"><i class="bi bi-plus-lg"></i> Tambah</button>
      </div>
    </div>
    <div class="card">
      <div class="card-body p-0">
        ${list.length === 0
          ? `<div class="text-center text-muted py-4">Belum ada data. Klik <strong>Tambah</strong> untuk menambah kepala madrasah.</div>`
          : `<div class="table-responsive"><table class="table table-hover mb-0 align-middle">
              <thead class="table-light">
                <tr>
                  <th width="40">#</th>
                  <th>Nama / NIP</th>
                  <th>Madrasah</th>
                  <th width="80">Jenjang</th>
                  <th width="150">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((k, i) => `
                  <tr>
                    <td>${i+1}</td>
                    <td>
                      <div class="fw-semibold">${escapeHTML(k.nama)}</div>
                      <div class="text-tiny text-muted">${escapeHTML(k.nip || '-')}</div>
                    </td>
                    <td>
                      <div>${escapeHTML(k.nama_madrasah || '-')}</div>
                      <div class="text-tiny text-muted">${escapeHTML(k.nsm || '')}</div>
                    </td>
                    <td><span class="badge bg-secondary">${escapeHTML(k.jenjang || '-')}</span></td>
                    <td>
                      <div class="aksi-baris">
                        <a href="#/kamad/${k.id}" class="btn btn-sm btn-outline-primary" title="Edit"><i class="bi bi-pencil"></i></a>
                        <a href="#/riwayat/${k.id}" class="btn btn-sm btn-outline-secondary" title="Riwayat"><i class="bi bi-clock-history"></i></a>
                        <button class="btn btn-sm btn-outline-success" data-action="print-kamad" data-id="${k.id}" title="Cetak lembar identitas"><i class="bi bi-printer"></i></button>
                        <button class="btn btn-sm btn-outline-danger" data-action="del-kamad" data-id="${k.id}" title="Hapus"><i class="bi bi-trash"></i></button>
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table></div>`}
      </div>
    </div>
    ${kamadImportModalHTML(list.length)}
  `;
  $('#btnAddKamad').addEventListener('click', () => navigate('#/kamad/new'));
  $('#btnWipeMadrasah').addEventListener('click', () => {
    if (!confirmAction('Hapus SEMUA data madrasah pada perangkat ini? Data kepala madrasah, periode, penilaian, skor, dan bukti dukung akan dihapus. Pengaturan aplikasi tetap dipertahankan.')) return;
    if (!confirmAction('Konfirmasi terakhir: tindakan ini tidak dapat diurungkan. Pastikan sudah mengunduh Backup JSON. Lanjutkan?')) return;
    wipeMadrasahData();
    toast('Semua data madrasah berhasil dihapus.');
    render();
  });
  $$('[data-action="print-kamad"]').forEach(b => b.addEventListener('click', () => {
    const kamad = Kamad.get(Number(b.dataset.id));
    if (kamad) cetakIdentitasKamad(kamad);
  }));
  $$('[data-action="del-kamad"]').forEach(b => b.addEventListener('click', () => {
    const id = Number(b.dataset.id);
    const kamad = Kamad.get(id);
    const memilikiRiwayat = Penilaian.forKamad(id).length > 0;
    const prompt = memilikiRiwayat
      ? `Hapus data ${kamad?.nama || 'kepala madrasah'}? Semua penilaian dan skor milik orang ini akan ikut dihapus permanen. Jika hanya terjadi pergantian jabatan, jangan hapus data; biarkan sebagai riwayat.`
      : 'Hapus data kepala madrasah ini?';
    if (confirmAction(prompt)) {
      Kamad.remove(id);
      toast('Data dihapus.');
      render();
    }
  }));
  wireKamadImport();
  if (window.PKKMAggregate && window.PKKMAggregate.active()) {
    // Display all merged identities, but do not offer mutation actions.
    for (const selector of ['#btnOpenImportKamad', '#btnWipeMadrasah', '#btnAddKamad', '[data-action="del-kamad"]', 'a[title="Edit"]']) {
      root.querySelectorAll(selector).forEach(el => el.remove());
    }
    root.querySelector('#kamadImportModal')?.remove();
  }
});

function cetakIdentitasKamad(k) {
  const w = window.open('', '_blank');
  if (!w) { toast('Pop-up diblokir. Izinkan pop-up untuk mencetak.', 'error'); return; }
  const pengawas = (typeof Meta.pengawas === 'function') ? Meta.pengawas() : (Meta.get('identitas_pengawas', {}) || {});
  const tglPenilaian = nowLocal().slice(0, 10);
  const fields = [
    ['Nama Kepala Madrasah', k.nama], ['NIP', k.nip], ['Jabatan', k.jabatan],
    ['Masa Kerja (berdasarkan TMT)', hitungMasaKerja(k.masa_jabatan_mulai) || '-'],
    ['Nama Madrasah', k.nama_madrasah], ['NSM', k.nsm], ['NPSN', k.npsn],
    ['Jenjang', k.jenjang], ['Status Madrasah', k.status], ['Alamat Madrasah', k.alamat],
    ['Nomor Telepon', k.telp || k.telepon], ['Email', k.email], ['KKM', k.kkma],
    ['Tanggal Penilaian', new Date(`${tglPenilaian}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })],
  ].filter(([, value]) => value != null && String(value).trim() !== '');
  w.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Lembar Identitas Kepala Madrasah</title>
    <style>
      body{font:14px Arial,sans-serif;color:#111;margin:28mm 24mm}h2{text-align:center;font-size:18px;margin:0 0 6px;text-transform:uppercase}p.sub{text-align:center;margin:0 0 24px;font-size:13px}.rule{border:0;border-top:2px solid #111;margin:12px 0 22px}table{width:100%;border-collapse:collapse}td{padding:8px 6px;vertical-align:top}td:first-child{width:34%;font-weight:bold}td:nth-child(2){width:15px}.signature{margin:45px 0 0 auto;width:260px;text-align:center;line-height:1.7}@media print{body{margin:20mm}}
    </style></head><body>
    <h2>Lembar Identitas Kepala Madrasah</h2><p class="sub">Data Kepala Madrasah — PKKM</p><hr class="rule">
    <table>${fields.map(([label,value]) => `<tr><td>${escapeHTML(label)}</td><td>:</td><td>${escapeHTML(value)}</td></tr>`).join('')}</table>
    <div class="signature">Mengetahui,<br>Pengawas Madrasah<br><br><br><strong>${escapeHTML(pengawas.nama || '........................................')}</strong><br>NIP. ${escapeHTML(pengawas.nip || '................................')}</div>
    <script>window.onload=()=>{window.print()}</script></body></html>`);
  w.document.close();
}

// --- Modal Template & Import Excel untuk halaman Kamad ----------
function kamadImportModalHTML(jumlahData) {
  return `
    <div class="modal fade" id="kamadImportModal" tabindex="-1">
      <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title"><i class="bi bi-file-earmark-arrow-up"></i> Import Data dari Excel</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body">
            <div class="alert alert-info py-2 mb-3 text-tiny">
              <i class="bi bi-info-circle"></i> Belum punya berkasnya? Klik <strong>Template Excel</strong> untuk mengunduh
              contoh format, isi datanya, lalu unggah kembali di sini.
            </div>

            <div class="mb-3">
              <label class="form-label">Berkas Excel <span class="text-danger">*</span></label>
              <input type="file" class="form-control form-control-sm" id="kamadImportFile" accept=".xlsx,.xlsm,.xls">
              <div class="form-text text-tiny">Format didukung: <code>.xlsx</code> / <code>.xlsm</code>. Sheet pertama akan dibaca.</div>
            </div>

            <div class="mb-3">
              <label class="form-label">Cara menangani data yang sudah ada</label>
              <select class="form-select form-select-sm" id="kamadImportMode">
                <option value="create">Tambah baru saja (lewati duplikat)</option>
                <option value="update">Tambah baru + perbarui yang sudah ada</option>
              </select>
              <div class="form-text text-tiny">
                Pencocokan memakai <strong>NIP</strong>; bila NIP kosong dipakai <strong>Nama + Madrasah</strong>.
              </div>
            </div>

            <div id="kamadImportResult"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-light btn-sm" data-bs-dismiss="modal">Tutup</button>
            <button type="button" class="btn btn-primary btn-sm" id="btnRunImportKamad">
              <i class="bi bi-upload"></i> Proses Import
            </button>
          </div>
        </div>
      </div>
    </div>`;
}

function wireKamadImport() {
  const modalEl = $('#kamadImportModal');
  if (!modalEl) return;
  const modal = new bootstrap.Modal(modalEl);

  $('#btnTemplateKamad')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try { await window.PKKMTools.downloadTemplateKamad(); toast('Template Excel diunduh.'); }
    catch (e) { toast('Gagal mengunduh template: ' + e.message, 'error'); }
    finally { btn.disabled = false; }
  });

  $('#btnOpenImportKamad')?.addEventListener('click', () => {
    $('#kamadImportFile').value = '';
    $('#kamadImportResult').innerHTML = '';
    modal.show();
  });

  $('#btnRunImportKamad')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const file = $('#kamadImportFile').files[0];
    const out = $('#kamadImportResult');
    if (!file) { out.innerHTML = `<div class="alert alert-warning py-2 mb-0 text-tiny">Pilih berkas Excel terlebih dahulu.</div>`; return; }

    btn.disabled = true;
    out.innerHTML = `<div class="text-muted text-tiny"><i class="bi bi-arrow-repeat"></i> Memproses berkas...</div>`;
    try {
      const rows = await window.PKKMTools.parseImportKamad(file);
      if (!rows.length) {
        out.innerHTML = `<div class="alert alert-warning py-2 mb-0 text-tiny">
          Tidak ada data terbaca. Pastikan baris judul kolom memuat <strong>Nama</strong>, <strong>NIP</strong>, dan <strong>Madrasah</strong>.
        </div>`;
        return;
      }
      const mode = $('#kamadImportMode').value;
      const res = window.PKKMTools.applyImportKamad(rows, { mode });
      const adaError = res.errors.length > 0;
      out.innerHTML = `
        <div class="alert ${adaError ? 'alert-warning' : 'alert-success'} py-2 mb-2 text-tiny">
          <strong>Selesai.</strong> Data baru: <strong>${res.created}</strong>,
          diperbarui: <strong>${res.updated}</strong>, dilewati: <strong>${res.skipped}</strong>.
          ${adaError ? `<div class="text-danger mt-1">${res.errors.length} baris bermasalah.</div>` : ''}
        </div>
        ${res.errors.length ? `<details class="text-tiny"><summary class="text-danger" style="cursor:pointer;">Lihat rincian error</summary>
          <ul class="mb-0 mt-1">${res.errors.slice(0, 15).map(e => `<li>${escapeHTML(e.row?.nama || '(tanpa nama)')}: ${escapeHTML(e.message)}</li>`).join('')}</ul>
        </details>` : ''}
      `;
      toast(`Import selesai: +${res.created} baru, ${res.updated} diperbarui, ${res.skipped} dilewati.`);
      if (res.created || res.updated) setTimeout(() => { modal.hide(); render(); }, 1400);
    } catch (e) {
      out.innerHTML = `<div class="alert alert-danger py-2 mb-0 text-tiny">Gagal memproses: ${escapeHTML(e.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
}

// --- Form Kamad (new/edit) -------------------------------------
route('#/kamad/:id', (root, params) => {
  const isNew = params.id === 'new';
  const k = isNew ? { jenjang: 'MA', jabatan: 'Kepala Madrasah' } : Kamad.get(Number(params.id));
  if (!k) { root.innerHTML = `<div class="alert alert-warning">Kepala madrasah tidak ditemukan.</div>`; return; }
  const rekanUnit = isNew ? null : Kamad.unitMembersOf(k).filter(x => x.id !== k.id);

  root.innerHTML = `
    <div class="page-header">
      <h5><i class="bi bi-person-badge"></i> ${isNew ? 'Tambah' : 'Edit'} Kepala Madrasah</h5>
      <a href="#/kamad" class="btn btn-sm btn-outline-light"><i class="bi bi-arrow-left"></i> Kembali</a>
    </div>
    <form id="kamadForm" class="card">
      <div class="card-body">
        ${isNew ? `<div class="alert alert-info py-2"><strong>Jika terjadi pergantian kepala madrasah:</strong> tambahkan sebagai data baru, jangan mengedit atau menghapus data kepala sebelumnya. Pilih nama madrasah yang sama agar riwayat penilaian tetap terhubung ke unit madrasah.</div>` : ''}
        ${rekanUnit?.length ? `<div class="alert alert-info py-2"><strong>Riwayat unit madrasah:</strong> tercatat ${rekanUnit.length + 1} kepala madrasah pada unit ini. Penghapusan data kepala yang lama juga akan menghapus penilaian terkait.</div>` : ''}
        <div class="row g-3">
          <div class="col-md-6">
            <label class="form-label">Nama Lengkap (dengan gelar)*</label>
            <input class="form-control" name="nama" value="${escapeHTML(k.nama||'')}" required>
          </div>
          <div class="col-md-6">
            <label class="form-label">NIP</label>
            <input class="form-control" name="nip" value="${escapeHTML(k.nip||'')}">
          </div>
          <div class="col-md-4">
            <label class="form-label">Jabatan</label>
            <input class="form-control" name="jabatan" value="${escapeHTML(k.jabatan||'Kepala Madrasah')}">
          </div>
          <div class="col-md-4">
            <label class="form-label">Jenjang*</label>
            <select class="form-select" name="jenjang" required>
              ${window.PKKM_JENJANG.map(j => `<option value="${j}" ${k.jenjang===j?'selected':''}>${j}</option>`).join('')}
            </select>
          </div>
          <div class="col-md-4">
            <label class="form-label">Masa Jabatan Mulai</label>
            <input class="form-control" type="date" name="masa_jabatan_mulai" value="${escapeHTML(k.masa_jabatan_mulai||'')}">
          </div>
          <div class="col-md-4">
            <label class="form-label">Masa Kerja</label>
            <input class="form-control" type="text" id="kamadMasaKerja" value="${escapeHTML(hitungMasaKerja(k.masa_jabatan_mulai))}" readonly placeholder="Otomatis dari TMT">
            <div class="form-text">Dihitung otomatis dari Tanggal Mulai Tugas (TMT) sampai hari ini.</div>
          </div>
          <div class="col-md-4">
            <label class="form-label">Masa Jabatan Selesai <span class="text-muted">(opsional)</span></label>
            <input class="form-control" type="date" name="masa_jabatan_selesai" value="${escapeHTML(k.masa_jabatan_selesai||'')}">
            <div class="form-text">Diisi bila sudah berakhir/pindah.</div>
          </div>
          <div class="col-md-8">
            <label class="form-label">Nama Madrasah*</label>
            <input class="form-control" name="nama_madrasah" value="${escapeHTML(k.nama_madrasah||'')}" required list="madrasahList" id="inputNamaMadrasah">
            <datalist id="madrasahList">
              ${[...new Set(Kamad.list().map(x => x.nama_madrasah).filter(Boolean))]
                 .filter(n => !k.id || n !== k.nama_madrasah)
                 .map(n => `<option value="${escapeHTML(n)}"></option>`).join('')}
            </datalist>
            <div class="form-text">Pilih dari daftar bila madrasahnya sudah ada — record otomatis terkait ke unit madrasah tersebut.</div>
          </div>
          <div class="col-md-4">
            <label class="form-label">NSM</label>
            <input class="form-control" name="nsm" value="${escapeHTML(k.nsm||'')}">
          </div>
          <div class="col-md-4">
            <label class="form-label">NPSN</label>
            <input class="form-control" name="npsn" value="${escapeHTML(k.npsn||'')}" placeholder="8 digit">
          </div>
          <div class="col-md-4">
            <label class="form-label">Kecamatan</label>
            <input class="form-control" name="kecamatan" value="${escapeHTML(k.kecamatan||'')}" placeholder="contoh: Sukowono" list="kecamatanList">
            <datalist id="kecamatanList">
              ${[...new Set(Kamad.list().map(x => x.kecamatan).filter(Boolean))]
                 .map(n => `<option value="${escapeHTML(n)}"></option>`).join('')}
            </datalist>
            <div class="form-text">Dipakai di kop dan identitas berita acara.</div>
          </div>
          <div class="col-md-4">
            <label class="form-label">KKM / Wilayah Binaan</label>
            <input class="form-control" name="kkma" value="${escapeHTML(k.kkma||'')}" placeholder="contoh: KKM 04 Sukowono">
          </div>
          <div class="col-12">
            <label class="form-label">Alamat Madrasah</label>
            <textarea class="form-control" name="alamat" rows="2">${escapeHTML(k.alamat||'')}</textarea>
          </div>
          <div class="col-md-6">
            <label class="form-label">Telp / HP</label>
            <input class="form-control" name="telp" value="${escapeHTML(k.telp||'')}">
          </div>
          <div class="col-md-6">
            <label class="form-label">Email</label>
            <input class="form-control" type="email" name="email" value="${escapeHTML(k.email||'')}">
          </div>
        </div>
      </div>
      <div class="card-footer text-end">
        <button type="submit" class="btn btn-primary"><i class="bi bi-save"></i> Simpan</button>
      </div>
    </form>
  `;

  const tmtInput = $('#kamadForm [name="masa_jabatan_mulai"]');
  const masaKerjaInput = $('#kamadMasaKerja');
  tmtInput?.addEventListener('input', () => { masaKerjaInput.value = hitungMasaKerja(tmtInput.value); });

  $('#kamadForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const data = {};
    for (const [key, val] of fd.entries()) data[key] = val;
    if (isNew) {
      const obj = Kamad.create(data);
      toast('Data tersimpan.');
      navigate(`#/kamad/${obj.id}`);
    } else {
      Kamad.update(k.id, data);
      toast('Data diperbarui.');
    }
  });
});

function hitungMasaKerja(tmt) {
  if (!tmt) return '';
  const [year, month, day] = tmt.split('-').map(Number);
  const start = new Date(year, month - 1, day);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (Number.isNaN(start.getTime()) || start > today) return 'TMT belum tiba';
  let years = today.getFullYear() - start.getFullYear();
  let months = today.getMonth() - start.getMonth();
  let days = today.getDate() - start.getDate();
  if (days < 0) {
    months--;
    days += new Date(today.getFullYear(), today.getMonth(), 0).getDate();
  }
  if (months < 0) { years--; months += 12; }
  return [years ? `${years} tahun` : '', months ? `${months} bulan` : '', days ? `${days} hari` : '']
    .filter(Boolean).join(' ') || '0 hari';
}

// --- Import / Export Excel kamad + Integrasi PKG --------------
route('#/import', (root) => {
  const ringkas = window.PKKMTools.getRingkasanPkg();
  root.innerHTML = `
    <div class="page-header"><h5><i class="bi bi-file-earmark-arrow-up"></i> Import Data &amp; Integrasi PKG</h5></div>
    <div class="row g-3">
      <div class="col-md-6">
        <div class="card h-100">
          <div class="card-header"><i class="bi bi-people"></i> Import Kepala Madrasah (Excel)</div>
          <div class="card-body">
            <p class="text-tiny text-muted mb-2">
              Unduh template, isi datanya, lalu upload kembali. Format yang didukung: <code>.xlsx</code> / <code>.xlsm</code>.
            </p>
            <div class="d-flex gap-2 flex-wrap mb-2">
              <button class="btn btn-sm btn-outline-primary" id="btnTemplateKamad"><i class="bi bi-download"></i> Download Template</button>
            </div>
            <hr>
            <div class="mb-2">
              <label class="form-label text-tiny mb-1">File Excel</label>
              <input type="file" class="form-control form-control-sm" id="importKamadFile" accept=".xlsx,.xlsm,.xls">
            </div>
            <div class="mb-2">
              <label class="form-label text-tiny mb-1">Mode</label>
              <select class="form-select form-select-sm" id="importKamadMode">
                <option value="create">Tambah baru saja (skip duplikat)</option>
                <option value="update">Tambah baru + update yang sudah ada (match NIP/Nama+Madrasah)</option>
              </select>
            </div>
            <button class="btn btn-sm btn-primary" id="btnImportKamad"><i class="bi bi-upload"></i> Proses Import</button>
            <div id="importKamadResult" class="mt-2 text-tiny"></div>
          </div>
        </div>
      </div>

      <div class="col-md-6">
        <div class="card h-100">
          <div class="card-header"><i class="bi bi-link-45deg"></i> Integrasi Rata-rata PKG Madrasah</div>
          <div class="card-body">
            <p class="text-tiny text-muted mb-2">
              Upload file <strong>backup JSON</strong> dari PKG App SPA. Aplikasi akan menghitung rata-rata nilai PKG
              per madrasah dan menyimpannya untuk digunakan sebagai saran skor pada komponen <em>Hasil Kinerja</em>.
            </p>
            <div class="mb-2">
              <label class="form-label text-tiny mb-1">File backup PKG (.json)</label>
              <input type="file" class="form-control form-control-sm" id="pkgFile" accept=".json,application/json">
            </div>
            <button class="btn btn-sm btn-primary" id="btnPkgImport"><i class="bi bi-cloud-arrow-up"></i> Proses</button>
            <div id="pkgResult" class="mt-2 text-tiny"></div>
            ${ringkas ? `
              <hr>
              <div class="text-tiny text-muted">Ringkasan PKG terakhir di-update: ${escapeHTML(ringkas.generated_at||'-')}</div>
              <div class="table-responsive mt-2" style="max-height: 300px; overflow:auto;">
                <table class="table table-sm mb-0">
                  <thead class="table-light"><tr><th>Madrasah</th><th class="text-end">Guru</th><th class="text-end">Dinilai</th><th class="text-end">Rata PKG</th><th class="text-end">Saran Skor</th></tr></thead>
                  <tbody>
                    ${(ringkas.rows||[]).map(r => `
                      <tr>
                        <td>${escapeHTML(r.madrasah)}</td>
                        <td class="text-end">${r.jumlah_guru}</td>
                        <td class="text-end">${r.guru_dinilai}</td>
                        <td class="text-end">${r.rata_pkg!=null?fmtNilai(r.rata_pkg):'-'}</td>
                        <td class="text-end">${window.PKKMTools.suggestSkorFromPkg(r.rata_pkg) ?? '-'}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
              <button class="btn btn-sm btn-outline-danger mt-2" id="btnClearPkg"><i class="bi bi-x-circle"></i> Hapus Ringkasan PKG</button>
            ` : `<div class="text-tiny text-muted mt-2"><i class="bi bi-info-circle"></i> Belum ada data PKG terhubung.</div>`}
          </div>
        </div>
      </div>

      <div class="col-12">
        <div class="card">
          <div class="card-header"><i class="bi bi-info-circle"></i> Catatan</div>
          <div class="card-body text-tiny text-muted">
            <ul class="mb-0">
              <li>Saran skor PKG hanya digunakan sebagai <strong>referensi</strong> untuk aspek <em>Capaian Mutu Pembelajaran</em>; pengawas tetap memberi skor final.</li>
              <li>Skala saran: rata PKG &gt; 90 → skor 4, &gt; 75 → 3, &gt; 60 → 2, selainnya 1.</li>
              <li>Pencocokan madrasah dilakukan berdasarkan field <code>nama_madrasah</code> di PKG App.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  `;

  $('#btnTemplateKamad')?.addEventListener('click', () => window.PKKMTools.downloadTemplateKamad());

  $('#btnImportKamad')?.addEventListener('click', async () => {
    const f = $('#importKamadFile').files[0];
    if (!f) { toast('Pilih file Excel dulu.', 'error'); return; }
    const mode = $('#importKamadMode').value;
    const out = $('#importKamadResult');
    out.innerHTML = '<div class="text-muted"><i class="bi bi-arrow-repeat"></i> Memproses...</div>';
    try {
      const rows = await window.PKKMTools.parseImportKamad(f);
      if (!rows.length) { out.innerHTML = '<div class="alert alert-warning">Tidak ada data terbaca.</div>'; return; }
      const result = window.PKKMTools.applyImportKamad(rows, { mode });
      out.innerHTML = `
        <div class="alert alert-success py-2">
          <strong>Selesai.</strong> Tambah baru: ${result.created}, update: ${result.updated}, dilewati: ${result.skipped}.
          ${result.errors.length ? `<div class="text-danger mt-1">Error: ${result.errors.length} baris</div>` : ''}
        </div>`;
      toast(`Import selesai: +${result.created} baru, ${result.updated} update.`);
    } catch (e) {
      out.innerHTML = `<div class="alert alert-danger py-2">Gagal: ${escapeHTML(e.message)}</div>`;
    }
  });

  $('#btnPkgImport')?.addEventListener('click', async () => {
    const f = $('#pkgFile').files[0];
    if (!f) { toast('Pilih file backup PKG dulu.', 'error'); return; }
    const out = $('#pkgResult');
    out.innerHTML = '<div class="text-muted"><i class="bi bi-arrow-repeat"></i> Memproses...</div>';
    try {
      const json = await window.PKKMTools.importPkgBackupJson(f);
      const rows = window.PKKMTools.ringkasanPkgPerMadrasah(json);
      if (!rows.length) { out.innerHTML = '<div class="alert alert-warning">Tidak ada data guru terbaca.</div>'; return; }
      window.PKKMTools.saveRingkasanPkg(rows);
      out.innerHTML = `<div class="alert alert-success py-2">Berhasil: ${rows.length} madrasah ter-ringkas.</div>`;
      toast('Ringkasan PKG tersimpan.');
      setTimeout(() => render(), 600);
    } catch (e) {
      out.innerHTML = `<div class="alert alert-danger py-2">Gagal: ${escapeHTML(e.message)}</div>`;
    }
  });

  $('#btnClearPkg')?.addEventListener('click', () => {
    if (!confirmAction('Hapus ringkasan PKG?')) return;
    window.Meta.set('ringkasan_pkg', null);
    toast('Ringkasan PKG dihapus.');
    render();
  });
});

// --- Penilaian: pilih kamad + periode --------------------------
route('#/penilaian', (root) => {
  // Parse query param jenis (tahunan / 4tahunan)
  const hash = location.hash || '#/penilaian';
  const queryString = hash.includes('?') ? hash.split('?').slice(1).join('?') : '';
  const params = new URLSearchParams(queryString);
  const jenis = params.get('jenis') || 'tahunan';
  const isFourYear = jenis === '4tahunan';

  const kamadList = Kamad.list();
  const requestedKamadId = Number(params.get('k'));
  const selectedKamadId = kamadList.some(k => k.id === requestedKamadId) ? requestedKamadId : (kamadList[0]?.id || null);
  const selectedKamad = Kamad.get(selectedKamadId);
  const allPeriode = selectedKamadId ? Periode.listForKamad(selectedKamadId) : [];

  // Periode lama tanpa kamad_id tetap tampil sebagai periode bersama.
  const periodeList = isFourYear
    ? allPeriode.filter(p => p.type === 'tahun_4')
    : allPeriode.filter(p => p.type !== 'tahun_4');

  const judulHalaman = isFourYear
    ? 'Penilaian Kinerja Kepala Madrasah/RA 4 Tahunan'
    : 'Penilaian Kinerja Kepala Madrasah/RA Tahunan';

  const judulIcon = isFourYear ? 'bi-calendar4-week' : 'bi-calendar3';

  root.innerHTML = `
    <div class="page-header flex-wrap gap-2">
      <h5><i class="bi ${judulIcon}"></i> ${escapeHTML(judulHalaman)}</h5>
      <div class="d-flex gap-2 align-items-center">
        <label class="text-tiny text-white mb-0" for="pilihKamadPeriode">Madrasah:</label>
        <select class="form-select form-select-sm" id="pilihKamadPeriode" style="min-width:240px" ${kamadList.length ? '' : 'disabled'}>
          ${kamadList.map(k => `<option value="${k.id}" ${k.id === selectedKamadId ? 'selected' : ''}>${escapeHTML(k.nama_madrasah || k.nama || '-')}</option>`).join('')}
        </select>
        <button class="btn btn-sm btn-outline-light" id="btnAddPeriode" ${selectedKamadId ? '' : 'disabled'}><i class="bi bi-calendar-plus"></i> ${isFourYear ? '+ Buat Penilaian 4 Tahunan' : 'Periode Baru'}</button>
      </div>
    </div>

    <div class="row g-3">
      <div class="col-md-3">
        <div class="card h-100">
          <div class="card-header py-2"><i class="bi ${judulIcon}"></i> Periode ${isFourYear ? '(4 Tahunan)' : '(Tahunan)'}${selectedKamad ? ` — ${escapeHTML(selectedKamad.nama_madrasah || selectedKamad.nama)}` : ''}</div>
          <div class="card-body p-0">
            ${periodeList.length === 0
              ? `<div class="text-center text-muted py-4 px-2"><span class="text-tiny">${selectedKamad ? (isFourYear ? 'Belum ada periode 4 Tahunan untuk madrasah ini.' : 'Belum ada periode untuk madrasah ini.') : 'Tambahkan data kepala madrasah terlebih dahulu.'}</span><br>${selectedKamad ? `<button class="btn btn-sm btn-primary mt-2" id="btnAddPeriode2"><i class="bi bi-plus"></i> ${isFourYear ? 'Buat Penilaian 4 Tahunan' : 'Buat Periode'}</button>` : ''}</div>`
              : `<ul class="list-group list-group-flush" id="periodeList">
                  ${periodeList.map(p => `
                    <li class="list-group-item d-flex justify-content-between align-items-start cursor-pointer py-2" data-periode="${p.id}">
                      <div class="flex-grow-1" style="min-width:0">
                        <div class="fw-semibold text-truncate" title="${escapeHTML(p.label)}">${escapeHTML(p.label)}</div>
                        <div class="text-tiny text-muted text-truncate">${escapeHTML(p.tanggal_penilaian||'-')} · ${escapeHTML(p.type)}</div>
                      </div>
                      <div class="d-flex flex-shrink-0 ms-1">
                        ${p.kamad_id == null ? `<span class="badge bg-light text-secondary me-1" title="Periode lama bersama; dipakai semua madrasah">Bersama</span>
                        <button class="btn btn-sm btn-link text-primary p-0 me-2" data-action="split-periode" data-id="${p.id}" title="Pecah periode bersama menjadi periode milik tiap madrasah (data dipindahkan, tidak hilang)"><i class="bi bi-diagram-3"></i></button>
                        <button class="btn btn-sm btn-link text-danger p-0" data-action="del-periode" data-id="${p.id}" title="Hapus periode bersama (hanya bila belum ada penilaian)"><i class="bi bi-x-circle"></i></button>` : `
                        <button class="btn btn-sm btn-link text-primary p-0 me-2" data-action="edit-periode" data-id="${p.id}" title="Edit periode"><i class="bi bi-pencil"></i></button>
                        <button class="btn btn-sm btn-link text-danger p-0" data-action="del-periode" data-id="${p.id}" title="Hapus periode"><i class="bi bi-x-circle"></i></button>`}
                      </div>
                    </li>`).join('')}
                </ul>`}
          </div>
        </div>
      </div>

      <div class="col-md-9">
        <div class="card h-100">
          <div class="card-header"><i class="bi bi-people"></i> Kepala Madrasah</div>
          <div class="card-body p-0">
            ${kamadList.length === 0
              ? `<div class="text-center text-muted py-4">Belum ada kepala madrasah. <a href="#/kamad">Tambah dulu di sini</a>.</div>`
              : `<div class="table-responsive"><table class="table table-hover mb-0 align-middle" id="kamadPenilaianTable">
                  <thead class="table-light">
                    <tr><th>Nama / Madrasah</th><th width="120">Status</th><th width="100">Aksi</th></tr>
                  </thead>
                  <tbody>
                    ${kamadList.filter(k => k.id === selectedKamadId).map(k => `
                      <tr>
                        <td>
                          <div class="fw-semibold">${escapeHTML(k.nama)}</div>
                          <div class="text-tiny text-muted">${k.jenjang === 'RA' ? 'Kepala RA' : 'Kepala Madrasah'} &middot; ${escapeHTML(k.nama_madrasah||'-')}${k.jenjang === 'RA' ? ' <span class="badge bg-success">RA</span>' : ' &middot; ' + escapeHTML(k.jenjang||'-')}</div>
                        </td>
                        <td><span class="text-tiny text-muted" data-status-for="${k.id}">-</span></td>
                        <td><button class="btn btn-sm btn-primary" data-action="open-penilaian" data-kamad="${k.id}"><i class="bi bi-pencil-square"></i> Nilai</button></td>
                      </tr>`).join('')}
                  </tbody>
                </table></div>`}
          </div>
        </div>
      </div>
    </div>
  `;

  function selectedPeriodeId() {
    const item = $('#periodeList .active');
    return item ? Number(item.dataset.periode) : (periodeList[0]?.id || null);
  }

  $('#pilihKamadPeriode')?.addEventListener('change', ev => {
    location.hash = `#/penilaian?jenis=${jenis}&k=${ev.target.value}`;
  });

  // pilih periode pertama by default
  const first = $('#periodeList li');
  if (first) first.classList.add('active');

  $$('#periodeList li').forEach(li => {
    li.addEventListener('click', (e) => {
      if (e.target.closest('[data-action="del-periode"]')) return;
      if (e.target.closest('[data-action="split-periode"]')) return;
      if (e.target.closest('[data-action="edit-periode"]')) return;
      $$('#periodeList li').forEach(x => x.classList.remove('active'));
      li.classList.add('active');
      refreshKamadStatus();
    });
  });

  function refreshKamadStatus() {
    const pid = selectedPeriodeId();
    $$('[data-status-for]').forEach(el => {
      const kid = Number(el.dataset.statusFor);
      if (!pid) { el.innerHTML = '<span class="text-muted">Pilih periode</span>'; return; }
      const sessions = Penilaian.forKamadPeriode(kid, pid);
      if (!sessions.length) { el.innerHTML = '<span class="badge badge-status-belum">Belum mulai</span>'; return; }
      const groupCount = { pengawas: 0, gtk: 0, komite: 0 };
      let allFinal = true;
      let totalProg = 0;
      for (const s of sessions) {
        const r = s.role || 'pengawas_1';
        if (r.startsWith('pengawas')) groupCount.pengawas++;
        else if (r.startsWith('guru')) groupCount.gtk++;
        else if (r === 'komite') groupCount.komite++;
        if (s.status !== 'final') allFinal = false;
        const prog = progressPenilaian(s.id);
        totalProg += prog.persen;
      }
      const avgProg = totalProg / sessions.length;
      const sb = statusBadge(avgProg);
      const finalTag = allFinal ? ' <span class="badge bg-success">FINAL</span>' : '';
      el.innerHTML = `<span class="badge ${sb.cls}">${sb.text}</span>` +
        ` <span class="text-tiny text-muted">${sessions.length} penilai</span>${finalTag}`;
    });
  }

  refreshKamadStatus();

  $$('[data-action="open-penilaian"]').forEach(b => b.addEventListener('click', () => {
    const pid = selectedPeriodeId();
    if (!pid) { toast(isFourYear ? 'Buat periode 4 Tahunan dulu.' : 'Buat periode dulu.', 'error'); return; }
    const kid = Number(b.dataset.kamad);
    openPilihRoleModal(kid, pid);
  }));

  $$('[data-action="del-periode"]').forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const id = Number(b.dataset.id);
    const usage = Periode.usage(id);
    if (!usage.penilaian && !usage.pkb) {
      if (confirmAction('Hapus periode ini? Periode belum dipakai penilaian apa pun.')) {
        Periode.remove(id);
        toast('Periode dihapus.');
        render();
      }
      return;
    }
    // Periode masih dipakai: beri opsi pindahkan data (Pecah) atau hapus total.
    const pesan = `Periode ini masih dipakai:\n`
      + `• ${usage.penilaian} penilaian (${usage.skor} skor/indikator)\n`
      + `• ${usage.pkb} data PKB\n`
      + `• ${usage.kamadIds.length} kepala madrasah\n\n`
      + `Pilih OK = HAPUS TOTAL (semua penilaian, skor, dan PKB pada periode ini ikut terhapus, tidak bisa dikembalikan).\n`
      + `Pilih Batal = batalkan, lalu gunakan ikon Pecah (diagram) bila ingin memindahkan data ke periode tiap madrasah.`;
    if (!confirmAction(pesan)) { toast('Dibatalkan. Data periode tetap aman.', 'info'); return; }
    const res = Periode.removeForce(id);
    if (!res.ok) { toast('Periode tidak ditemukan.', 'error'); return; }
    toast(`Periode dihapus. ${res.penilaian} penilaian, ${res.skor} skor, dan ${res.pkb} PKB ikut terhapus.`);
    render();
  }));

  // Periode bersama -> dipecah menjadi periode milik tiap madrasah.
  // Penilaian dan PKB dipindahkan, bukan dihapus, sehingga riwayat tetap utuh.
  $$('[data-action="split-periode"]').forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const id = Number(b.dataset.id);
    if (!confirmAction('Pecah periode bersama ini menjadi periode milik masing-masing madrasah? Semua penilaian dan PKB yang sudah ada dipindahkan ke periode baru, jadi tidak ada data yang hilang.')) return;
    const res = Periode.splitShared(id);
    if (!res.ok) { toast('Periode ini bukan periode bersama.', 'error'); return; }
    if (!res.created) { toast('Periode bersama kosong dan sudah dihapus.'); render(); return; }
    toast(`Periode dipecah ke ${res.created} madrasah. ${res.moved} penilaian dan ${res.pkbMoved} PKB dipindahkan.`);
    render();
  }));

  $$('[data-action="edit-periode"]').forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const id = Number(b.dataset.id);
    openPeriodeModal(id, null, selectedKamadId);
  }));

  function bindAdd(btn) {
    if (!btn) return;
    btn.addEventListener('click', () => {
      // Untuk 4 tahunan, pre-set type=tahun_4
      if (isFourYear) {
        openPeriodeModal(null, { type: 'tahun_4' }, selectedKamadId);
      } else {
        openPeriodeModal(null, null, selectedKamadId);
      }
    });
  }
  bindAdd($('#btnAddPeriode'));
  bindAdd($('#btnAddPeriode2'));
});

// Generator catatan umum & rekomendasi pembinaan otomatis
// Berdasarkan hasil penilaian: nilai akhir, sebutan, komponen tertinggi/terendah, sub-aspek terendah
// Periode tahunan (tahun_1/2/3/formatif/sumatif): komponen HK (Hasil Kinerja) di-skip karena hanya dinilai di Tahun 4
function generateCatatanRekomendasi(penilaian_id, kamad, periode) {
  const akhir = hitungNilaiAkhir(penilaian_id);
  const sebutan = window.getPKKMSebutan(akhir.nilaiAkhir);
  const sebutanLabel = sebutan ? sebutan.label : '-';
  const nilai = fmtNilai(akhir.nilaiAkhir);
  const isFourYear = periode?.type === 'tahun_4';

  // Komponen tertinggi & terendah — untuk penilaian tahunan, skip HK (Hasil Kinerja Kepala Madrasah)
  const detailFiltered = isFourYear ? [...akhir.detail] : akhir.detail.filter(d => d.code !== 'HK');
  const detailSorted = [...detailFiltered].sort((a, b) => b.nilai - a.nilai);
  const tertinggi = detailSorted[0];
  const terendah = detailSorted[detailSorted.length - 1];

  // Sub-aspek nilai terendah top 3 — juga skip komponen HK kalau bukan 4-tahunan
  const subAspeks = [];
  for (const k of (window.PKKM_INSTRUMEN_PENGAWAS || window.PKKM_KOMPONEN || [])) {
    if (!isFourYear && k.code === 'HK') continue;
    for (const a of k.aspek) {
      const ha = hitungNilaiAspek(penilaian_id, k.code, a.kode);
      if (ha.terisi > 0) {
        subAspeks.push({
          komponen: k.label,
          kode: a.kode,
          unsur: a.unsur,
          nilai: ha.nilai,
        });
      }
    }
  }
  subAspeks.sort((a, b) => a.nilai - b.nilai);
  const top3Rendah = subAspeks.slice(0, 3);

  // Catatan Umum
  const namaKamad = kamad?.nama || 'Kepala Madrasah';
  const namaMadrasah = kamad?.nama_madrasah || 'madrasah binaan';
  let catatan = `Berdasarkan hasil Penilaian Kinerja Kepala Madrasah, Saudara ${namaKamad} selaku Kepala ${namaMadrasah} memperoleh nilai akhir ${nilai} dengan sebutan "${sebutanLabel}". `;
  if (tertinggi) {
    catatan += `Komponen dengan capaian tertinggi adalah ${tertinggi.label} (nilai ${fmtNilai(tertinggi.nilai)}), menunjukkan kekuatan yang perlu dipertahankan dan dijadikan praktik baik. `;
  }
  if (terendah && tertinggi && terendah.code !== tertinggi.code) {
    catatan += `Sementara itu, komponen ${terendah.label} (nilai ${fmtNilai(terendah.nilai)}) menjadi area yang memerlukan perhatian dan pengembangan lebih lanjut. `;
  }
  catatan += `Secara keseluruhan, kinerja yang bersangkutan menunjukkan dedikasi dan komitmen dalam menjalankan tugas sebagai Kepala Madrasah.`;

  // Rekomendasi Pembinaan
  let rekomendasi = '';
  if (akhir.nilaiAkhir > 90) {
    rekomendasi = `Mempertahankan kinerja yang sudah amat baik dan menjadi mentor bagi kepala madrasah lain. `;
  } else if (akhir.nilaiAkhir > 75) {
    rekomendasi = `Meningkatkan kinerja dari kategori "Baik" menuju "Amat Baik" melalui pengembangan keprofesian berkelanjutan. `;
  } else if (akhir.nilaiAkhir > 60) {
    rekomendasi = `Diperlukan pembinaan terstruktur untuk meningkatkan kinerja dari kategori "Cukup" menuju "Baik". `;
  } else {
    rekomendasi = `Diperlukan pendampingan intensif dan pembinaan menyeluruh untuk meningkatkan kinerja kepala madrasah. `;
  }
  rekomendasi += `Fokus pengembangan diarahkan pada:\n`;
  if (top3Rendah.length) {
    top3Rendah.forEach((sa, i) => {
      rekomendasi += `${i + 1}. ${sa.unsur} (${sa.komponen}) — nilai ${fmtNilai(sa.nilai)}.\n`;
    });
  } else {
    rekomendasi += `1. Pengembangan kompetensi manajerial dan kepemimpinan.\n2. Peningkatan kualitas supervisi guru dan tenaga kependidikan.\n3. Inovasi dalam pengelolaan madrasah.\n`;
  }
  rekomendasi += `\nDirekomendasikan mengikuti kegiatan PKB (Pengembangan Keprofesian Berkelanjutan) sesuai prioritas yang telah ditetapkan, serta aktif dalam forum KKM/MGMP untuk pertukaran praktik baik.`;

  return { catatan, rekomendasi };
}

function openPilihRoleModal(kamad_id, periode_id) {
  const kamad = Kamad.get(kamad_id);
  const periode = Periode.get(periode_id);
  if (!kamad || !periode) { toast('Data tidak lengkap.', 'error'); return; }
  const sessions = Penilaian.forKamadPeriode(kamad_id, periode_id);
  const sessByRole = {};
  for (const s of sessions) sessByRole[s.role || 'pengawas_1'] = s;
  const roles = (window.getRolesForPeriode ? window.getRolesForPeriode(periode.type) : (window.PKKM_ROLES || []));
  const isFourYear = periode.type === 'tahun_4';
  const groupTitle = { pengawas: 'Pengawas Madrasah', gtk: 'Guru &amp; Tendik', km_kb_ks: 'Komite, Kasi/Yayasan, Kabid' };
  const grouped = {};
  for (const r of roles) {
    const g = r.group || 'pengawas';
    if (!grouped[g]) grouped[g] = [];
    grouped[g].push(r);
  }
  const groupOrder = ['pengawas', 'gtk', 'km_kb_ks'].filter(g => grouped[g] && grouped[g].length);

  const html = `
    <div class="modal fade" id="pilihRoleModal" tabindex="-1">
      <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header bg-light">
            <div>
              <div class="text-tiny text-muted">${escapeHTML(kamad.nama_madrasah||'')} · ${escapeHTML(periode.label||'')}</div>
              <h5 class="modal-title mb-0"><i class="bi bi-person-check"></i> Pilih Penilai untuk ${escapeHTML(kamad.nama)}</h5>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body">
            <div class="alert ${isFourYear ? 'alert-warning' : 'alert-info'} py-2 text-tiny mb-3">
              <i class="bi bi-info-circle"></i>
              ${isFourYear
                ? '<strong>Penilaian 4 Tahunan</strong> — melibatkan 10 penilai (Pengawas I/II, Guru I/II, Tendik I/II, Komite I/II, Kasi/Yayasan, Kabid). Hasil akan diagregat berdasarkan kelompok dengan bobot Pengawas 50% · GTK 30% · Komite/KKKS 20%.'
                : '<strong>Penilaian Tahunan</strong> — hanya Pengawas I &amp; II yang menilai. Untuk 4 Tahunan (Tahun 4), buat periode dengan jenis “Tahun Keempat” agar 10 penilai aktif.'}
            </div>
            ${groupOrder.map(g => `
              <h6 class="text-uppercase text-muted text-tiny fw-bold mt-3 mb-2">${groupTitle[g] || g}</h6>
              <div class="list-group mb-2">
                ${grouped[g].map(r => {
                  const s = sessByRole[r.code];
                  const prog = s ? progressPenilaian(s.id) : null;
                  const sbCls = !s ? 'badge-status-belum' : (prog.persen >= 100 ? 'badge-status-selesai' : (prog.persen > 0 ? 'badge-status-sebagian' : 'badge-status-belum'));
                  const sbTxt = !s ? 'Belum dimulai' : (prog.persen >= 100 ? 'Selesai' : (prog.persen > 0 ? `${Math.round(prog.persen)}%` : 'Belum dimulai'));
                  const finalTag = s && s.status === 'final' ? ' <span class="badge bg-success ms-1">FINAL</span>' : '';
                  return `
                    <button type="button" class="list-group-item list-group-item-action d-flex justify-content-between align-items-center" data-role="${r.code}">
                      <div>
                        <div class="fw-semibold">${escapeHTML(r.label)}</div>
                        <div class="text-tiny text-muted">Instrumen: ${r.instrumen === 'gtk' ? 'Guru/Tendik &amp; Komite' : 'Pengawas'}</div>
                      </div>
                      <div class="text-end">
                        <span class="badge ${sbCls}">${sbTxt}</span>${finalTag}
                        <i class="bi bi-chevron-right ms-2"></i>
                      </div>
                    </button>`;
                }).join('')}
              </div>`).join('')}
            <div class="mt-3 text-end">
              <a href="#/agregat/${kamad_id}/${periode_id}" class="btn btn-sm btn-outline-primary"><i class="bi bi-graph-up"></i> Lihat Rekap Agregat</a>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-light" data-bs-dismiss="modal">Tutup</button>
          </div>
        </div>
      </div>
    </div>`;
  let host = document.getElementById('pilihRoleModalHost');
  if (!host) { host = document.createElement('div'); host.id = 'pilihRoleModalHost'; document.body.appendChild(host); }
  host.innerHTML = html;
  const m = new bootstrap.Modal(document.getElementById('pilihRoleModal'));
  m.show();
  document.querySelectorAll('#pilihRoleModal [data-role]').forEach(btn => {
    btn.addEventListener('click', () => {
      const role = btn.dataset.role;
      Penilaian.ensureRole(kamad_id, periode_id, role);
      m.hide();
      navigate(`#/penilaian/${kamad_id}/${periode_id}/${role}`);
    });
  });
}

function openPeriodeModal(id, preset, kamadId) {
  const editMode = id != null;
  const existing = editMode ? Periode.get(id) : null;
  if (editMode && !existing) { toast('Periode tidak ditemukan.', 'error'); return; }
  const def = existing || { tahun: new Date().getFullYear(), semester: '1', type: (preset?.type || 'sumatif'), label: '', tanggal_penilaian: nowLocal().slice(0,10) };

  const html = `
    <div class="modal fade" id="periodeModal" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <form id="periodeForm">
            <div class="modal-header">
              <h5 class="modal-title">${editMode ? 'Edit Periode Penilaian' : 'Periode Penilaian Baru'}</h5>
              <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
            </div>
            <div class="modal-body">
              <div class="row g-2">
                <div class="col-md-4">
                  <label class="form-label">Tahun</label>
                  <input class="form-control" name="tahun" type="number" value="${escapeHTML(String(def.tahun||''))}" required>
                </div>
                <div class="col-md-4">
                  <label class="form-label">Semester</label>
                  <select class="form-select" name="semester">
                    <option value="1" ${String(def.semester)==='1'?'selected':''}>1 (Ganjil)</option>
                    <option value="2" ${String(def.semester)==='2'?'selected':''}>2 (Genap)</option>
                  </select>
                </div>
                <div class="col-md-4">
                  <label class="form-label">Jenis</label>
                  <select class="form-select" name="type">
                    ${window.PKKM_PERIODE_TYPES.map(t => `<option value="${t.code}" ${def.type===t.code?'selected':''}>${escapeHTML(t.label)}</option>`).join('')}
                  </select>
                </div>
                <div class="col-md-8">
                  <label class="form-label">Label</label>
                  <input class="form-control" name="label" placeholder="Contoh: Sumatif TP 2025/2026" value="${escapeHTML(def.label||'')}">
                </div>
                <div class="col-md-4">
                  <label class="form-label">Tgl Penilaian</label>
                  <input class="form-control" type="date" name="tanggal_penilaian" value="${escapeHTML((def.tanggal_penilaian||'').slice(0,10))}">
                </div>
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-light" data-bs-dismiss="modal">Batal</button>
              <button type="submit" class="btn btn-primary">${editMode ? 'Simpan Perubahan' : 'Simpan'}</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;
  let host = $('#periodeModalHost');
  if (!host) { host = document.createElement('div'); host.id = 'periodeModalHost'; document.body.appendChild(host); }
  host.innerHTML = html;
  const m = new bootstrap.Modal($('#periodeModal'));
  m.show();
  $('#periodeForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const data = Object.fromEntries(fd.entries());
    data.kamad_id = editMode ? existing.kamad_id : (kamadId || null);
    data.tahun = Number(data.tahun);
    data.tanggal_penilaian = (data.tanggal_penilaian || '').trim() || nowLocal().slice(0, 10);
    if (!data.label) {
      const t = window.PKKM_PERIODE_TYPES.find(x => x.code === data.type);
      const tlabel = t ? t.label : data.type;
      data.label = `${tlabel} ${data.tahun} Sem ${data.semester}`;
    }
    if (editMode) {
      if (existing.kamad_id == null) {
        toast('Periode lama bersama tidak dapat diedit agar riwayat madrasah lain tetap aman.', 'error');
        return;
      }
      Periode.update(id, data);
      // Sinkronkan tanggal setiap penilaian pada periode ini agar
      // laporan menampilkan tanggal pelaksanaan yang benar per madrasah.
      if (data.tanggal_penilaian) {
        Penilaian.list()
          .filter(p => p.periode_id === Number(id))
          .forEach(p => Penilaian.update(p.id, { tanggal: data.tanggal_penilaian }));
      }
      toast('Periode diperbarui.');
    } else {
      Periode.create(data);
      toast('Periode dibuat.');
    }
    m.hide();
    // Periode Tahun Keempat ditampilkan di halaman 4 Tahunan, bukan daftar
    // Tahunan. Arahkan pengguna ke daftar yang sesuai setelah menyimpan agar
    // periode yang baru dibuat tidak tampak seperti hilang.
    const targetJenis = data.type === 'tahun_4' ? '4tahunan' : 'tahunan';
    // Dua perbaikan di sini:
    // 1. navigate() dipakai (bukan `location.hash = ...`) karena menyetel hash
    //    ke nilai yang sama tidak memicu hashchange -> daftar tidak ter-render
    //    dan periode baru baru muncul setelah refresh manual.
    // 2. render ditunda sampai modal benar-benar tertutup, agar backdrop
    //    Bootstrap tidak tertinggal menutupi halaman.
    const targetHash = `#/penilaian?jenis=${targetJenis}${kamadId ? `&k=${kamadId}` : ''}`;
    const go = () => navigate(targetHash);
    const modalEl = $('#periodeModal');
    let moved = false;
    const onceGo = () => { if (moved) return; moved = true; go(); };
    if (modalEl) modalEl.addEventListener('hidden.bs.modal', onceGo, { once: true });
    setTimeout(onceGo, 450);
  });
}

// --- Penilaian: form ------------------------------------------
route('#/penilaian/:kamadId/:periodeId', (root, params) => {
  // No role provided: redirect to the selected school's assessment list, then open its role chooser.
  navigate(`#/penilaian?k=${Number(params.kamadId)}`);
  setTimeout(() => openPilihRoleModal(Number(params.kamadId), Number(params.periodeId)), 100);
});
route('#/penilaian/:kamadId/:periodeId/:role', (root, params) => {
  const kamad = Kamad.get(Number(params.kamadId));
  const periode = Periode.get(Number(params.periodeId));
  const role = params.role || 'pengawas_1';
  if (!kamad || !periode) {
    root.innerHTML = `<div class="alert alert-warning">Data kepala madrasah / periode tidak ditemukan. <a href="#/penilaian">Kembali</a></div>`;
    return;
  }
  // Switch instrumen sesuai role
  const roleInfo = (window.PKKM_ROLES||[]).find(x => x.code === role) || { instrumen: 'pengawas', label: role };
  // Simpan jenjang kamad aktif, lalu pilih instrumen sesuai jenjang + role (RA vs regular)
  window.PKKM_JENJANG_AKTIF = kamad.jenjang || null;
  if (typeof window.setInstrumenRole === 'function') window.setInstrumenRole(roleInfo.instrumen, kamad.jenjang);
  const pen = Penilaian.ensureRole(kamad.id, periode.id, role);
  // Prefill identitas Pengawas dari Pengaturan, tetapi simpan salinannya
  // pada sesi agar setiap penilai/periode memiliki identitas sendiri.
  if (role.startsWith('pengawas') && !pen.penilai_nama && !pen.penilai_nip && !pen.penilai_jabatan && !pen.penilai_unit) {
    const idPengawas = Meta.get('identitas_pengawas', {});
    const patchPengawas = {
      penilai_nama: idPengawas.nama || '',
      penilai_nip: idPengawas.nip || '',
      penilai_jabatan: idPengawas.jabatan || 'Pengawas Madrasah',
      penilai_unit: idPengawas.unit || `Kemenag Kabupaten ${Meta.kab()}`,
    };
    Penilaian.update(pen.id, patchPengawas);
    Object.assign(pen, patchPengawas);
  }
  const isFinal = pen.status === 'final';

  function renderKomponenAccordion() {
    const skorRows = Skor.forPenilaian(pen.id);
    const skorMap = {};
    for (const s of skorRows) if (s.indikator_id) skorMap[s.indikator_id] = s;
    // Skip komponen HK utk penilaian tahunan (Tahun 1/2/3/formatif/sumatif)
    const isFourYear = periode.type === 'tahun_4';
    const komponenList = isFourYear
      ? window.PKKM_KOMPONEN
      : window.PKKM_KOMPONEN.filter(k => k.code !== 'HK');

    return komponenList.map((k, idx) => {
      const h = hitungNilaiKomponen(pen.id, k.code);
      return `
        <div class="accordion-item">
          <h2 class="accordion-header">
            <button class="accordion-button ${idx===0?'':'collapsed'}" type="button" data-bs-toggle="collapse" data-bs-target="#k_${k.code}">
              <strong class="me-2">${k.no}.</strong> ${escapeHTML(k.label)}
              <span class="ms-auto me-3 text-tiny">
                <span class="badge bg-light text-dark">${h.terisi}/${h.totalIndikator} ind</span>
                <span class="badge bg-primary">Nilai: ${fmtNilai(h.nilai)}</span>
              </span>
            </button>
          </h2>
          <div id="k_${k.code}" class="accordion-collapse collapse ${idx===0?'show':''}">
            <div class="accordion-body p-0">
              ${k.aspek.map((a, ai) => {
                const ha = hitungNilaiAspek(pen.id, k.code, a.kode);
                // Mode datar: tiap sub-aspek hanya 1 indikator (instrumen RA) →
                // header sub-aspek disembunyikan, indikator langsung bernomor 1.1, 1.2, ...
                const flat = k.aspek.every(x => (x.indikator || []).length === 1);
                return `
                  <div class="sub-aspek-block border-bottom">
                    ${flat ? '' : `<div class="sub-aspek-header bg-light px-3 py-2">
                      <div class="d-flex justify-content-between align-items-center">
                        <div class="flex-grow-1">
                          <strong>${escapeHTML(a.kode)} · ${escapeHTML(a.unsur||'')}</strong>
                        </div>
                        <span class="text-tiny">
                          <span class="badge bg-light text-dark border">${ha.terisi}/${ha.total} ind</span>
                          <span class="badge bg-secondary">Nilai: ${fmtNilai(ha.nilai)}</span>
                        </span>
                      </div>
                    </div>`}
                    ${a.indikator.map(ind => {
                      const id = `${k.code}_${a.kode}_${ind.no}`;
                      const cur = skorMap[id] || {};
                      const skor = cur.skor;
                      const buktiList = Array.isArray(cur.bukti) ? cur.bukti : [];
                      // Redaksi indikator (varian RA jika kamad berjenjang RA)
                      const redaksi = window.getIndikatorTampil
                        ? window.getIndikatorTampil(ind, id, kamad.jenjang)
                        : ind;
                      // Indikator tidak wajib utk jenjang RA (mis. laboratorium)
                      const raSkip = kamad.jenjang === 'RA' && (window.PKKM_RA_SKIP||[]).indexOf(id) !== -1;
                      // PKG suggestion (only on aspek 5.4 ind 1 = HK Capaian Mutu)
                      let suggestionHtml = '';
                      if (k.code === 'HK' && a.kode === '5.4' && ind.no === 1) {
                        const ringkas = window.PKKMTools?.getRingkasanPkg?.();
                        const rec = ringkas?.rows?.find(rr => (rr.madrasah||'').toLowerCase().trim() === (kamad.nama_madrasah||'').toLowerCase().trim());
                        if (rec && rec.rata_pkg != null) {
                          const sug = window.PKKMTools.suggestSkorFromPkg(rec.rata_pkg);
                          suggestionHtml = `<div class="text-tiny mt-1"><i class="bi bi-magic text-primary"></i> Rata PKG: <strong>${fmtNilai(rec.rata_pkg)}</strong> → saran <strong>${sug}</strong>. <a href="#" data-action="apply-pkg-suggest" data-indikator-id="${id}" data-skor="${sug}">Terapkan</a></div>`;
                        }
                      }
                      return `
                        <div class="aspek-row" data-indikator-id="${id}">
                          <div class="flex-grow-1">
                            <div class="d-flex align-items-start gap-2">
                              <span class="text-muted text-tiny pt-1" style="min-width:${flat?'32':'24'}px">${flat ? escapeHTML(a.kode) : ind.no + '.'}</span>
                              <span class="flex-grow-1">
                                ${escapeHTML(redaksi.indikator||'')}
                                ${raSkip ? `<div class="text-tiny text-muted mt-1"><i class="bi bi-slash-circle"></i> <em>Tidak wajib untuk jenjang RA — boleh dikosongkan, tidak dihitung dalam nilai.</em></div>` : ''}
                              </span>
                              <button type="button" class="btn btn-sm btn-link p-0 text-primary" data-action="open-penggalian" data-indikator-id="${id}" title="Catatan penggalian data"><i class="bi bi-info-circle"></i></button>
                            </div>
                            ${suggestionHtml}
                          </div>
                          <div class="skor-pill" role="group" aria-label="Skor">
                            ${[1,2,3,4].map(v => `
                              <input type="radio" name="skor_${id}" id="skor_${id}_${v}" value="${v}" ${skor===v?'checked':''} ${isFinal?'disabled':''}>
                              <label for="skor_${id}_${v}" class="lbl-${v}" title="${['','Kurang','Cukup','Baik','Amat Baik'][v]}">${v}</label>
                            `).join('')}
                          </div>
                        </div>`;
                    }).join('')}
                  </div>`;
              }).join('')}
            </div>
          </div>
        </div>`;
    }).join('');
  }

  function renderRingkasan() {
    const final = hitungNilaiAkhir(pen.id);
    const sebutan = window.getPKKMSebutan(final.nilaiAkhir);
    return `
      <div class="card sticky-top" style="top: 70px;">
        <div class="card-header"><i class="bi bi-graph-up"></i> Ringkasan Nilai</div>
        <div class="card-body">
          <div class="nilai-akhir-box p-3 mb-3 text-center">
            <div class="text-tiny opacity-75">NILAI AKHIR</div>
            <div class="display-5 fw-bold">${fmtNilai(final.nilaiAkhir)}</div>
            <div class="${sebutan?sebutan.cssClass:''} bg-white rounded px-2 py-1 d-inline-block mt-1">${sebutan?sebutan.label:'-'}</div>
          </div>
          <table class="table table-sm mb-2">
            <thead><tr><th>Komponen</th><th class="text-end">Nilai</th><th class="text-end">Bobot</th></tr></thead>
            <tbody>
              ${final.detail.map(d => `
                <tr>
                  <td><span class="text-tiny">${escapeHTML(d.label)}</span></td>
                  <td class="text-end">${fmtNilai(d.nilai)}</td>
                  <td class="text-end">${d.bobot}%</td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr><th colspan="2" class="text-end">Total bobot</th><th class="text-end">${final.totalBobot}%</th></tr>
            </tfoot>
          </table>
          <div class="text-tiny text-muted">
            Skor 1=Kurang, 2=Cukup, 3=Baik, 4=Amat Baik. Atur bobot di <a href="#/pengaturan">Pengaturan</a>.
          </div>
        </div>
      </div>`;
  }

  function fullRender() {
    root.innerHTML = `
      <div class="page-header">
        <div>
          <h5><i class="bi bi-pencil-square"></i> Penilaian: ${escapeHTML(kamad.nama)} ${kamad.jenjang === 'RA' ? '<span class="badge bg-success">Kepala RA</span>' : ''}</h5>
          <div class="page-header-sub">${escapeHTML(kamad.nama_madrasah)} (${escapeHTML(kamad.jenjang||'-')}) &middot; ${escapeHTML(periode.label)}</div>
          <div class="mt-1"><span class="badge bg-light text-dark"><i class="bi bi-person-badge"></i> Penilai: ${escapeHTML(roleInfo.label||role)}</span> <span class="badge bg-light text-dark border ms-1">Instrumen: ${roleInfo.instrumen === 'gtk' ? 'Guru/Tendik &amp; Komite' : 'Pengawas'}</span></div>
        </div>
        <div class="btn-group">
          <a href="#/penilaian" class="btn btn-sm btn-outline-secondary"><i class="bi bi-arrow-left"></i></a>
          <a href="#/cetak/${pen.id}" class="btn btn-sm btn-outline-primary"><i class="bi bi-printer"></i> Cetak</a>
          ${isFinal
            ? `<button class="btn btn-sm btn-warning" id="btnUnfinal"><i class="bi bi-unlock"></i> Buka Final</button>`
            : `<button class="btn btn-sm btn-success" id="btnFinal"><i class="bi bi-check2-circle"></i> Tandai Final</button>`}
        </div>
      </div>

      ${isFinal ? `<div class="alert alert-success py-2 text-tiny"><i class="bi bi-shield-check"></i> Penilaian sudah <strong>FINAL</strong>. Edit dikunci. Buka kembali untuk merevisi.</div>` : ''}

      <div class="row g-3">
        <div class="col-lg-8">
          <div class="card mb-3 border-primary">
            <div class="card-header bg-primary text-white"><i class="bi bi-person-vcard"></i> Identitas Penilai</div>
            <div class="card-body">
              <div class="row g-2">
                <div class="col-md-6">
                  <label class="form-label text-tiny mb-1">Nama Penilai</label>
                  <input type="text" class="form-control form-control-sm" id="penilaiNama" value="${escapeHTML(pen.penilai_nama||'')}" placeholder="Nama lengkap penilai">
                </div>
                <div class="col-md-6">
                  <label class="form-label text-tiny mb-1">NIP / NIY / NIK</label>
                  <input type="text" class="form-control form-control-sm" id="penilaiNip" value="${escapeHTML(pen.penilai_nip||'')}" placeholder="Nomor identitas">
                </div>
                <div class="col-md-6">
                  <label class="form-label text-tiny mb-1">Jabatan</label>
                  <input type="text" class="form-control form-control-sm" id="penilaiJabatan" value="${escapeHTML(pen.penilai_jabatan||'')}" placeholder="Jabatan penilai">
                </div>
                <div class="col-md-6">
                  <label class="form-label text-tiny mb-1">Unit Kerja / Madrasah</label>
                  <input type="text" class="form-control form-control-sm" id="penilaiUnit" value="${escapeHTML(pen.penilai_unit||'')}" placeholder="Unit kerja atau madrasah">
                </div>
                <div class="col-md-6">
                  <label class="form-label text-tiny mb-1"><i class="bi bi-calendar-event"></i> Tanggal Penilaian</label>
                  <input type="date" class="form-control form-control-sm" id="penilaiTanggal" value="${escapeHTML((pen.tanggal||nowLocal().slice(0,10)).slice(0,10))}">
                </div>
              </div>
              <div class="text-tiny text-muted mt-2"><i class="bi bi-info-circle"></i> Identitas ini tersimpan khusus untuk sesi <strong>${escapeHTML(roleInfo.label||role)}</strong> dan akan dicantumkan pada laporan serta Export Excel.</div>
            </div>
          </div>
          ${!isFinal ? `<div class="d-flex justify-content-end mb-2"><button type="button" class="btn btn-sm btn-outline-primary" id="btnIsiSkor3"><i class="bi bi-magic"></i> Isi Skor 3 Otomatis</button></div>` : ''}
          <div class="accordion" id="komponenAcc">
            ${renderKomponenAccordion()}
          </div>

          <div class="card mt-3">
            <div class="card-header d-flex justify-content-between align-items-center">
              <span><i class="bi bi-chat-left-text"></i> Catatan &amp; Rekomendasi Pengawas</span>
              ${isFinal ? '' : '<button type="button" class="btn btn-sm btn-outline-success" id="btnAutoCatatan" title="Isi otomatis berdasarkan hasil penilaian"><i class="bi bi-magic"></i> Isi Otomatis</button>'}
            </div>
            <div class="card-body">
              <div class="mb-2">
                <label class="form-label text-tiny mb-1">Catatan Umum</label>
                <textarea id="catatanUmum" class="form-control" rows="4" ${isFinal?'disabled':''}>${escapeHTML(pen.catatan_umum||'')}</textarea>
              </div>
              <div>
                <label class="form-label text-tiny mb-1">Rekomendasi Pembinaan</label>
                <textarea id="rekomendasi" class="form-control" rows="4" ${isFinal?'disabled':''}>${escapeHTML(pen.rekomendasi||'')}</textarea>
              </div>
            </div>
          </div>
        </div>
        <div class="col-lg-4">
          <div id="ringkasanHost">${renderRingkasan()}</div>
        </div>
      </div>
    `;

    $('#btnIsiSkor3')?.addEventListener('click', () => {
      const rows = $$('.aspek-row');
      const belumDinilai = rows.filter(row => !row.querySelector('input[type=radio]:checked')).length;
      const pesan = belumDinilai
        ? `Isi skor 3 untuk ${rows.length} indikator? Skor yang sudah diisi tidak akan diubah.`
        : 'Semua indikator sudah memiliki skor. Isi skor 3 untuk seluruh indikator dan timpa skor yang ada?';
      if (!confirmAction(pesan)) return;
      rows.forEach(row => {
        const indikator_id = row.dataset.indikatorId;
        const radio = row.querySelector('input[type=radio][value="3"]');
        if (!indikator_id || !radio || (belumDinilai && row.querySelector('input[type=radio]:checked'))) return;
        const cur = Skor.get(pen.id, indikator_id) || {};
        Skor.set(pen.id, indikator_id, { skor: 3, catatan: cur.catatan || '', bukti: cur.bukti || [] });
      });
      toast('Skor 3 otomatis diterapkan. Silakan sesuaikan indikator yang perlu diubah.');
      fullRender();
    });

    // Skor pill change
    $$('.aspek-row').forEach(row => {
      const indikator_id = row.dataset.indikatorId;
      if (!indikator_id) return;
      row.querySelectorAll('input[type=radio]').forEach(r => {
        r.addEventListener('change', () => {
          const v = Number(r.value);
          const cur = Skor.get(pen.id, indikator_id) || {};
          Skor.set(pen.id, indikator_id, { skor: v, catatan: cur.catatan || '', bukti: cur.bukti || [] });
          $('#ringkasanHost').innerHTML = renderRingkasan();
          // refresh badges di header komponen + sub-aspek
          updateAccordionBadges(indikator_id);
        });
      });
    });

    function updateAccordionBadges(indikator_id) {
      // indikator_id format: PM_1.1_1 → komponenCode = first underscore split
      const code = indikator_id.split('_')[0];
      const aspekKode = indikator_id.split('_')[1];
      const h = hitungNilaiKomponen(pen.id, code);
      const headerBtn = document.querySelector(`#komponenAcc [data-bs-target="#k_${code}"]`);
      if (headerBtn) {
        const badges = headerBtn.querySelectorAll('.badge');
        if (badges[0]) badges[0].textContent = `${h.terisi}/${h.totalIndikator} ind`;
        if (badges[1]) badges[1].textContent = `Nilai: ${fmtNilai(h.nilai)}`;
      }
      // sub-aspek badges
      const ha = hitungNilaiAspek(pen.id, code, aspekKode);
      const subBlocks = document.querySelectorAll('.sub-aspek-block');
      subBlocks.forEach(sb => {
        const head = sb.querySelector('.sub-aspek-header strong');
        if (head) {
          const headText = head.textContent.trim();
          // Match kalau text dimulai dengan aspekKode (header sekarang gabung kode + unsur)
          if (headText === aspekKode || headText.startsWith(aspekKode + ' ')) {
            const subBadges = sb.querySelectorAll('.sub-aspek-header .badge');
            if (subBadges[0]) subBadges[0].textContent = `${ha.terisi}/${ha.total} ind`;
            if (subBadges[1]) subBadges[1].textContent = `Nilai: ${fmtNilai(ha.nilai)}`;
          }
        }
      });
    }

    // Bukti dukung handlers
    function rerenderBuktiHost(indikator_id) {
      const host = root.querySelector(`[data-bukti-host="${indikator_id}"]`);
      if (!host) return;
      const cur = Skor.get(pen.id, indikator_id) || {};
      const list = Array.isArray(cur.bukti) ? cur.bukti : [];
      const badges = list.map((b, bi) => buktiBadgeHTML(b, bi, isFinal)).join('');
      const addBtn = isFinal ? '' : `
        <label class="btn btn-sm btn-outline-secondary mb-0" title="Upload bukti dukung">
          <i class="bi bi-paperclip"></i> Bukti
          <input type="file" class="d-none" data-action="upload-bukti" data-indikator-id="${indikator_id}" accept="image/*,application/pdf" multiple>
        </label>`;
      host.innerHTML = badges + addBtn;
    }

    root.addEventListener('change', async (ev) => {
      const inp = ev.target.closest('[data-action="upload-bukti"]');
      if (!inp) return;
      const indikator_id = inp.dataset.indikatorId;
      const files = Array.from(inp.files || []);
      if (!files.length) return;
      const cur = Skor.get(pen.id, indikator_id) || {};
      const arr = Array.isArray(cur.bukti) ? cur.bukti.slice() : [];
      let totalNew = 0;
      for (const f of files) {
        try {
          const b = await fileToBukti(f);
          arr.push(b);
          totalNew += b.size || 0;
          if (b.size > MAX_BUKTI_BYTES) toast(`Bukti "${f.name}" cukup besar (${Math.round(b.size/1024)} KB).`, 'info');
        } catch (e) {
          toast(`Gagal memproses ${f.name}: ${e.message}`, 'error');
        }
      }
      Skor.set(pen.id, indikator_id, { skor: cur.skor ?? null, catatan: cur.catatan || '', bukti: arr });
      inp.value = '';
      rerenderBuktiHost(indikator_id);
      if (totalNew > 0) toast(`Bukti tersimpan (${files.length} file).`);
    });

    root.addEventListener('click', (ev) => {
      const pengBtn = ev.target.closest('[data-action="open-penggalian"]');
      if (pengBtn) {
        ev.preventDefault();
        // support both old (aspek-id) and new (indikator-id)
        const id = pengBtn.dataset.indikatorId || pengBtn.dataset.aspekId;
        openPenggalianModal(id);
        return;
      }
      const remBtn = ev.target.closest('[data-action="remove-bukti"]');
      if (remBtn) {
        const wrapper = remBtn.closest('.aspek-row');
        const indikator_id = wrapper?.dataset.indikatorId;
        const idx = Number(remBtn.dataset.buktiIdx);
        if (!indikator_id || isNaN(idx)) return;
        if (!confirmAction('Hapus bukti ini?')) return;
        const cur = Skor.get(pen.id, indikator_id) || {};
        const arr = Array.isArray(cur.bukti) ? cur.bukti.slice() : [];
        arr.splice(idx, 1);
        Skor.set(pen.id, indikator_id, { skor: cur.skor ?? null, catatan: cur.catatan || '', bukti: arr });
        rerenderBuktiHost(indikator_id);
        return;
      }
      const openImg = ev.target.closest('[data-action="open-bukti"]');
      if (openImg) {
        const wrapper = openImg.closest('.aspek-row');
        const indikator_id = wrapper?.dataset.indikatorId;
        const idx = Number(openImg.dataset.buktiIdx);
        if (!indikator_id || isNaN(idx)) return;
        const cur = Skor.get(pen.id, indikator_id) || {};
        const b = (cur.bukti || [])[idx];
        if (b) openBuktiPreview(b);
      }
      const applySug = ev.target.closest('[data-action="apply-pkg-suggest"]');
      if (applySug) {
        ev.preventDefault();
        if (isFinal) { toast('Penilaian sudah final.', 'error'); return; }
        const indikator_id = applySug.dataset.indikatorId || applySug.dataset.aspekId;
        const v = Number(applySug.dataset.skor);
        if (!indikator_id || !v) return;
        const cur = Skor.get(pen.id, indikator_id) || {};
        Skor.set(pen.id, indikator_id, { skor: v, catatan: cur.catatan || '', bukti: cur.bukti || [] });
        const radio = root.querySelector(`#skor_${indikator_id}_${v}`);
        if (radio) radio.checked = true;
        $('#ringkasanHost').innerHTML = renderRingkasan();
        updateAccordionBadges(indikator_id);
        toast(`Saran skor ${v} diterapkan.`);
      }
    });

    // catatan & rekomendasi
    let t1, t2;
    let tPenilai;
    const saveIdentitasPenilai = () => {
      clearTimeout(tPenilai);
      tPenilai = setTimeout(() => Penilaian.update(pen.id, {
        penilai_nama: $('#penilaiNama')?.value || '',
        penilai_nip: $('#penilaiNip')?.value || '',
        penilai_jabatan: $('#penilaiJabatan')?.value || '',
        penilai_unit: $('#penilaiUnit')?.value || '',
      }), 250);
    };
    ['#penilaiNama', '#penilaiNip', '#penilaiJabatan', '#penilaiUnit'].forEach(sel => $(sel)?.addEventListener('input', saveIdentitasPenilai));
    $('#penilaiTanggal')?.addEventListener('change', (e) => {
      const v = (e.target.value || '').trim();
      if (!v) return;
      Penilaian.update(pen.id, { tanggal: v });
      pen.tanggal = v;
      toast('Tanggal penilaian disimpan.');
    });
    $('#catatanUmum')?.addEventListener('input', e => {
      clearTimeout(t1); t1 = setTimeout(() => Penilaian.update(pen.id, { catatan_umum: e.target.value }), 350);
    });
    $('#rekomendasi')?.addEventListener('input', e => {
      clearTimeout(t2); t2 = setTimeout(() => Penilaian.update(pen.id, { rekomendasi: e.target.value }), 350);
    });

    // Auto-generate catatan umum & rekomendasi dari hasil penilaian
    $('#btnAutoCatatan')?.addEventListener('click', () => {
      const ta1 = $('#catatanUmum');
      const ta2 = $('#rekomendasi');
      if (!ta1 || !ta2) return;
      const hasIsi = (ta1.value || '').trim() || (ta2.value || '').trim();
      if (hasIsi && !confirmAction('Catatan/rekomendasi yang sudah ada akan diganti. Lanjutkan?')) return;
      const generated = generateCatatanRekomendasi(pen.id, kamad, periode);
      ta1.value = generated.catatan;
      ta2.value = generated.rekomendasi;
      Penilaian.update(pen.id, { catatan_umum: generated.catatan, rekomendasi: generated.rekomendasi });
      toast('Catatan dan rekomendasi terisi otomatis.');
    });

    // final / unfinal
    $('#btnFinal')?.addEventListener('click', () => {
      const prog = progressPenilaian(pen.id);
      if (prog.terisi < prog.total) {
        if (!confirmAction(`Masih ada ${prog.total - prog.terisi} aspek yang belum diisi. Tetap tandai FINAL?`)) return;
      }
      Penilaian.update(pen.id, { status: 'final' });
      toast('Penilaian ditandai final.');
      render();
    });
    $('#btnUnfinal')?.addEventListener('click', () => {
      if (confirmAction('Buka kunci final dan ijinkan revisi?')) {
        Penilaian.update(pen.id, { status: 'draft' });
        toast('Final dibuka. Edit diaktifkan.');
        render();
      }
    });
  }

  fullRender();
});

// --- Rekap -----------------------------------------------------
route('#/rekap', (root) => {
  const kamadList = Kamad.list();
  const periodeList = Periode.list();
  if (periodeList.length === 0) {
    root.innerHTML = `<div class="alert alert-info">Belum ada periode. <a href="#/penilaian">Pilih madrasah lalu buat periode</a>.</div>`;
    return;
  }
  const selectedPeriod = location.hash.match(/[?&]p=([^&]+)/)?.[1] || String(periodeList[0].id);
  const allPeriods = selectedPeriod === 'all';
  const selPid = allPeriods ? null : Number(selectedPeriod);
  const periode = allPeriods ? null : Periode.get(selPid);
  const activePeriodeList = periodeList.filter(p => p.kamad_id == null || kamadList.some(k =>
    Number(p.kamad_id) === k.id && Periode.listForKamad(k.id).some(x => x.id === p.id)));

  const rows = kamadList.map(k => {
    const kamadPeriods = Periode.listForKamad(k.id);
    const sessions = allPeriods
      ? kamadPeriods.flatMap(p => Penilaian.forKamadPeriode(k.id, p.id))
      : (kamadPeriods.some(p => p.id === selPid) ? Penilaian.forKamadPeriode(k.id, selPid) : []);
    if (!sessions.length) return { k, pen: null, sessions: [], prog: null, akhir: null, sebutan: null, agg: null };
    // Semua periode: hitung satu hasil per periode, lalu rata-ratakan nilai akhir dan komponen.
    if (allPeriods) {
      const periodIds = [...new Set(sessions.map(s => s.periode_id))];
      const periodResults = periodIds.map(pid => {
        const perSessions = sessions.filter(s => s.periode_id === pid);
        const nilaiAkhir = perSessions.length > 1
          ? hitungNilaiAgregat(k.id, pid).nilaiAgregat
          : hitungNilaiAkhir(perSessions[0].id).nilaiAkhir;
        const detailMap = new Map();
        for (const km of (window.PKKM_KOMPONEN_META||window.PKKM_KOMPONEN)) {
          const nilaiPerSesi = perSessions.map(s => hitungNilaiKomponen(s.id, km.code).nilai).filter(v => v != null);
          detailMap.set(km.code, nilaiPerSesi.length ? nilaiPerSesi.reduce((a,b)=>a+b,0)/nilaiPerSesi.length : null);
        }
        return { nilaiAkhir, detailMap };
      }).filter(x => x.nilaiAkhir != null);
      if (!periodResults.length) return { k, pen: null, sessions: [], prog: null, akhir: null, sebutan: null, agg: null };
      const avg = nums => { const valid = nums.filter(v => v != null); return valid.length ? valid.reduce((a,b)=>a+b,0)/valid.length : null; };
      const detail = (window.PKKM_KOMPONEN_META||window.PKKM_KOMPONEN).map(km => ({
        code: km.code, label: km.label,
        nilai: avg(periodResults.map(x => x.detailMap.get(km.code))), bobot: 0, kontribusi: 0,
      }));
      const nilaiAkhir = avg(periodResults.map(x => x.nilaiAkhir));
      return { k, pen: sessions[0], sessions, prog: null, akhir: { nilaiAkhir, detail, totalBobot: 0 }, sebutan: window.getPKKMSebutan(nilaiAkhir), agg: null };
    }
    // Agregat multi-role kalau >1 session, single kalau cuma 1
    let akhir = null;
    let agg = null;
    if (sessions.length > 1) {
      agg = hitungNilaiAgregat(k.id, selPid);
      akhir = { nilaiAkhir: agg.nilaiAgregat, detail: (window.PKKM_KOMPONEN_META||window.PKKM_KOMPONEN).map(km => {
        const vals = sessions.map(s => hitungNilaiKomponen(s.id, km.code).nilai);
        return { code: km.code, label: km.label, nilai: vals.reduce((a,b)=>a+b,0)/vals.length, bobot: 0, kontribusi: 0 };
      }) };
    } else {
      akhir = hitungNilaiAkhir(sessions[0].id);
    }
    const prog = progressPenilaian(sessions[0].id);
    const sebutan = window.getPKKMSebutan(akhir.nilaiAkhir);
    return { k, pen: sessions[0], sessions, prog, akhir, sebutan, agg };
  });

  root.innerHTML = `
    <div class="page-header flex-wrap gap-2 no-print">
      <h5><i class="bi bi-bar-chart"></i> Rekap Nilai</h5>
      <div class="d-flex gap-2 align-items-center">
        <label class="text-tiny text-white mb-0">Periode:</label>
        <select class="form-select form-select-sm" id="periodeSelect" style="min-width: 200px;">
          ${activePeriodeList.map(p => `<option value="${p.id}" ${p.id===selPid?'selected':''}>${escapeHTML(p.label)}${p.kamad_id != null ? ` — ${escapeHTML(Kamad.get(Number(p.kamad_id))?.nama_madrasah || '')}` : ' — Bersama'}</option>`).join('')}
          <option value="all" ${allPeriods?'selected':''}>Semua Periode (rata-rata)</option>
        </select>
        <button class="btn btn-sm btn-gradient-excel" id="btnExportRekap"><i class="bi bi-file-earmark-excel"></i> Export Excel</button>
        <button class="btn btn-sm btn-gradient-print" id="btnPrintRekap"><i class="bi bi-printer"></i> Cetak Laporan</button>
      </div>
    </div>
    <div class="print-only print-header text-center mb-3" style="display:none;">
      <h5 class="mb-1">REKAP NILAI PKKM</h5>
      <div>${escapeHTML(allPeriods ? 'Rata-rata semua periode' : periode.label)}</div>
    </div>
    <div class="card">
      <div class="card-body p-0">
        <div class="table-responsive"><table class="table table-hover table-sm mb-0 align-middle rekap-compact">
          <thead class="table-light">
            <tr>
              <th width="40">#</th>
              <th>Kepala Madrasah / Madrasah</th>
              ${window.PKKM_KOMPONEN.map(k => `<th class="text-center text-tiny" title="${escapeHTML(k.label)}">${k.code}</th>`).join('')}
              <th class="text-center">Nilai Akhir</th>
              <th class="text-center">Sebutan</th>
              <th class="text-center no-print" width="100">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r, i) => {
              const detail = r.akhir ? r.akhir.detail : null;
              return `<tr>
                <td>${i+1}</td>
                <td>
                  <div class="fw-semibold">${escapeHTML(r.k.nama)}</div>
                  <div class="text-tiny text-muted">${escapeHTML(r.k.nama_madrasah||'-')} &middot; ${escapeHTML(r.k.jenjang||'-')}</div>
                </td>
                ${window.PKKM_KOMPONEN.map(k => {
                  const d = detail?.find(x => x.code === k.code);
                  return `<td class="text-center">${d ? fmtNilai(d.nilai) : '-'}</td>`;
                }).join('')}
                <td class="text-center fw-bold">${r.akhir ? fmtNilai(r.akhir.nilaiAkhir) : '-'}
                  ${r.sessions.length > 1 ? `<div class="text-tiny text-muted">${r.sessions.length} penilai</div>` : ''}
                </td>
                <td class="text-center">${r.sebutan ? `<span class="${r.sebutan.cssClass}">${r.sebutan.label}</span>` : '-'}</td>
                <td class="text-center no-print">
                  ${r.pen
                    ? `<a href="#/agregat/${r.k.id}/${allPeriods ? r.sessions[0].periode_id : selPid}" class="btn btn-sm btn-outline-primary" title="Detail Agregat"><i class="bi bi-graph-up"></i></a>
                       <a href="#/cetak/${r.pen.id}" class="btn btn-sm btn-outline-secondary" title="Cetak"><i class="bi bi-printer"></i></a>`
                    : `<a class="btn btn-sm btn-primary" href="#/penilaian?k=${r.k.id}"><i class="bi bi-play-fill"></i> Pilih Periode</a>`}
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>
      </div>
    </div>
    <div class="rekap-signature print-only">
      <div class="rekap-signature-date">${escapeHTML((Meta.tempat ? Meta.tempat('Jember') : 'Jember'))}, ${escapeHTML(new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }))}</div>
      <div class="rekap-signature-block">
        <div>Penilai I,</div><div class="rekap-signature-space"></div>
        <strong>${escapeHTML((Meta.pengawas ? Meta.pengawas().nama : '') || '........................................')}</strong>
        <div>NIP. ${escapeHTML((Meta.pengawas ? Meta.pengawas().nip : '') || '-')}</div>
      </div>
    </div>
  `;

  $('#periodeSelect').addEventListener('change', e => {
    location.hash = `#/rekap?p=${encodeURIComponent(e.target.value)}`;
  });

  $('#btnExportRekap').addEventListener('click', () => exportRekapExcel(periode || { label: 'Semua_Periode_Rata-rata' }, rows));
  $('#btnPrintRekap').addEventListener('click', () => window.print());
});

async function exportRekapExcel(periode, rows) {
  if (window.LIC && window.LIC.getStatus){const s=window.LIC.getStatus();if(s&&s.isTrial){toast('Export Excel hanya tersedia untuk akun FULL. Cetak Preview (Ctrl+P) tetap bisa dengan watermark TRIAL.','error');return;}}
  if (typeof ExcelJS === 'undefined') { toast('ExcelJS belum siap, coba lagi.', 'error'); return; }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rekap PKKM');
  const headers = ['No', 'Nama Kepala Madrasah', 'NIP', 'Madrasah', 'Jenjang',
    ...window.PKKM_KOMPONEN.map(k => k.label),
    'Nilai Akhir', 'Sebutan', 'Status'];
  ws.addRow(['Rekap Nilai PKKM']).font = { bold: true, size: 14 };
  ws.addRow([periode.label]);
  ws.addRow([]);
  const headerRow = ws.addRow(headers);
  headerRow.font = { bold: true };
  headerRow.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FF047A3A' } };
  headerRow.eachCell(c => { c.font = { bold: true, color: { argb:'FFFFFFFF' } }; c.alignment = { horizontal: 'center' }; });

  rows.forEach((r, i) => {
    const detail = r.akhir ? r.akhir.detail : null;
    const compNilai = window.PKKM_KOMPONEN.map(k => {
      const d = detail?.find(x => x.code === k.code);
      return d ? Number(d.nilai.toFixed(2)) : '';
    });
    ws.addRow([
      i+1, r.k.nama, r.k.nip||'', r.k.nama_madrasah||'', r.k.jenjang||'',
      ...compNilai,
      r.akhir ? Number(r.akhir.nilaiAkhir.toFixed(2)) : '',
      r.sebutan ? r.sebutan.label : '',
      r.pen ? r.pen.status : 'belum',
    ]);
  });
  ws.columns.forEach(col => { col.width = 15; });
  ws.getColumn(2).width = 28;
  ws.getColumn(4).width = 28;

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `Rekap_PKKM_${periode.label.replace(/\s+/g,'_')}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- Cetak: pilih penilaian ------------------------------------
route('#/cetak', (root) => {
  const periodeList = Periode.list();
  const allPen = Penilaian.list();
  const kamadById = Object.fromEntries(Kamad.list().map(k => [k.id, k]));
  const periodeById = Object.fromEntries(periodeList.map(p => [p.id, p]));

  root.innerHTML = `
    <div class="page-header"><h5><i class="bi bi-printer"></i> Cetak Laporan PKKM</h5></div>
    <div class="card">
      <div class="card-body p-0">
        ${allPen.length === 0
          ? `<div class="text-center text-muted py-4">Belum ada penilaian.</div>`
          : `<div class="table-responsive"><table class="table table-hover mb-0 align-middle">
              <thead class="table-light">
                <tr><th>Kepala Madrasah</th><th>Periode</th><th>Status</th><th width="120">Aksi</th></tr>
              </thead>
              <tbody>
                ${allPen.map(p => {
                  const k = kamadById[p.kamad_id];
                  const per = periodeById[p.periode_id];
                  const roleInfo = (window.PKKM_ROLES || []).find(r => r.code === (p.role || 'pengawas_1'));
                  const roleBadge = roleInfo ? `<span class="badge bg-light text-dark border ms-1">${escapeHTML(roleInfo.label)}</span>` : '';
                  return `<tr>
                    <td>${escapeHTML(k?.nama||'?')}<div class="text-tiny text-muted">${escapeHTML(k?.nama_madrasah||'')}</div></td>
                    <td>${escapeHTML(per?.label||'?')} ${roleBadge}${p.penilai_nama ? `<div class="text-tiny text-muted"><i class="bi bi-person"></i> ${escapeHTML(p.penilai_nama)}</div>` : ''}</td>
                    <td>${p.status === 'final' ? '<span class="badge bg-success">FINAL</span>' : '<span class="badge bg-secondary">Draft</span>'}</td>
                    <td><a class="btn btn-sm btn-primary" href="#/cetak/${p.id}"><i class="bi bi-eye"></i> Lihat</a></td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table></div>`}
      </div>
    </div>
  `;
});

// --- Cetak: detail laporan -------------------------------------
route('#/cetak/:id', (root, params) => {
  const pen = Penilaian.get(Number(params.id));
  if (!pen) { root.innerHTML = `<div class="alert alert-warning">Penilaian tidak ditemukan.</div>`; return; }
  const kamad = Kamad.get(pen.kamad_id);
  const periode = Periode.get(pen.periode_id);
  const akhir = hitungNilaiAkhir(pen.id);
  const sebutan = window.getPKKMSebutan(akhir.nilaiAkhir);
  const skorRows = Skor.forPenilaian(pen.id);
  const skorMap = {}; for (const s of skorRows) if (s.indikator_id) skorMap[s.indikator_id] = s;

  const pengawas = (typeof Meta.pengawas === 'function') ? Meta.pengawas() : Meta.get('identitas_pengawas', { nama: '', nip: '' });
  const roleInfoCetak = (window.PKKM_ROLES || []).find(r => r.code === (pen.role || 'pengawas_1'));
  const penilaiNama = pen.penilai_nama || ((pen.role || '').startsWith('pengawas') ? pengawas.nama : '');
  const penilaiNip = pen.penilai_nip || ((pen.role || '').startsWith('pengawas') ? pengawas.nip : '');
  // Label penilai pada kolom tanda tangan: Penilai I / Penilai II (mengikuti urutan pengawas)
  const penRole = pen.role || 'pengawas_1';
  const penilaiLabel = penRole === 'pengawas_1' ? 'Penilai I'
    : penRole === 'pengawas_2' ? 'Penilai II'
    : (roleInfoCetak?.label || 'Penilai');
  const isRA = kamad?.jenjang === 'RA';
  const jabatanKamad = isRA ? 'Kepala RA' : (kamad?.jabatan || 'Kepala Madrasah');
  const judulCetak = isRA ? 'LAPORAN PENILAIAN KINERJA KEPALA RA' : 'LAPORAN PENILAIAN KINERJA KEPALA MADRASAH';
  const tempat = (typeof Meta.tempat === 'function') ? Meta.tempat('') : Meta.get('lokasi_ttd', '');
  const printKompList = window.PKKM_KOMPONEN;

  root.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3 no-print">
      <a href="#/cetak" class="btn btn-sm btn-outline-secondary"><i class="bi bi-arrow-left"></i> Kembali</a>
      <div class="d-flex gap-2">
        <a href="#/laporan-lengkap" class="btn btn-sm btn-success" title="Cetak Laporan Lengkap per KKM"><i class="bi bi-file-earmark-richtext"></i> Laporan Lengkap (per KKM)</a>
        <button class="btn btn-sm btn-primary" onclick="window.print()"><i class="bi bi-printer"></i> Cetak / Save PDF</button>
      </div>
    </div>

    <div class="card shadow-sm mb-3 no-print"><div class="card-body">
      <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div>
          <div class="fw-semibold"><i class="bi bi-calendar-event"></i> Tanggal Penilaian <span class="text-tiny text-muted">(periode terpilih)</span></div>
          <div class="text-tiny text-muted">Ubah tanggal pelaksanaan sesuai jadwal masing-masing madrasah. Tanggal ini tersimpan per madrasah dan tampil di laporan.</div>
        </div>
        <div class="d-flex gap-2 align-items-center">
          <input class="form-control form-control-sm" type="date" id="tglPenilaianKamad" style="max-width:170px;" value="">
          <button class="btn btn-sm btn-primary" id="btnSaveTglPenilaian"><i class="bi bi-check2"></i> Simpan Tanggal</button>
        </div>
      </div>
    </div></div>

    <div class="card">
      <div class="card-body" id="printArea">
        <div class="print-header text-center">
          <h5 class="mb-1">${judulCetak}</h5>
          <div>${escapeHTML(periode?.label||'-')}</div>
          <hr>
        </div>

        <table class="print-table mb-3" style="width:100%;">
          <tr><td width="180">Nama</td><td>: ${escapeHTML(kamad?.nama||'-')}</td></tr>
          <tr><td>NIP</td><td>: ${escapeHTML(kamad?.nip||'-')}</td></tr>
          <tr><td>Jabatan</td><td>: ${escapeHTML(kamad?.jabatan||'-')}</td></tr>
          <tr><td>Madrasah</td><td>: ${escapeHTML(kamad?.nama_madrasah||'-')} (${escapeHTML(kamad?.jenjang||'-')})</td></tr>
          <tr><td>NSM</td><td>: ${escapeHTML(kamad?.nsm||'-')}</td></tr>
          <tr><td>Alamat</td><td>: ${escapeHTML(kamad?.alamat||'-')}</td></tr>
          <tr><td>Tanggal Penilaian</td><td>: ${escapeHTML(pkbTanggalIndonesia(pen.tanggal))}</td></tr>
        </table>

        <h6>Hasil Penilaian</h6>
        <table class="print-table mb-3" style="width:100%;">
          <thead>
            <tr>
              <th width="50">No</th>
              <th>Komponen</th>
              <th width="80" class="text-center">Bobot</th>
              <th width="80" class="text-center">Nilai</th>
              <th width="100" class="text-center">Kontribusi</th>
            </tr>
          </thead>
          <tbody>
            ${akhir.detail.map((d, i) => `
              <tr>
                <td class="text-center">${i+1}</td>
                <td>${escapeHTML(d.label)}</td>
                <td class="text-center">${d.bobot}%</td>
                <td class="text-center">${fmtNilai(d.nilai)}</td>
                <td class="text-center">${fmtNilai(d.kontribusi)}</td>
              </tr>`).join('')}
            <tr>
              <th colspan="4" class="text-end">Nilai Akhir</th>
              <th class="text-center">${fmtNilai(akhir.nilaiAkhir)}</th>
            </tr>
            <tr>
              <th colspan="4" class="text-end">Sebutan</th>
              <th class="text-center">${sebutan ? sebutan.label : '-'}</th>
            </tr>
          </tbody>
        </table>

        <h6>Detail Skor per Sub-Aspek &amp; Indikator</h6>
        <table class="print-table mb-3" style="width:100%;">
          <thead>
            <tr>
              <th width="50">No</th>
              <th>Sub-Aspek / Indikator</th>
              <th width="60" class="text-center">Skor</th>
              <th>Catatan</th>
            </tr>
          </thead>
          <tbody>
            ${printKompList.map(k => `
              <tr><td colspan="4" style="background:#f4faf5;"><strong>${k.no}. ${escapeHTML(k.label)}</strong></td></tr>
              ${k.aspek.map(a => {
                const ha = hitungNilaiAspek(pen.id, k.code, a.kode);
                return `
                  <tr><td colspan="4" style="background:#fafafa;"><em>${escapeHTML(a.kode)} ${escapeHTML(a.unsur||'')} — Nilai: ${fmtNilai(ha.nilai)}</em></td></tr>
                  ${a.indikator.map(ind => {
                    const id = `${k.code}_${a.kode}_${ind.no}`;
                    const s = skorMap[id];
                    const redaksiCetak = window.getIndikatorTampil
                      ? window.getIndikatorTampil(ind, id, kamad?.jenjang)
                      : ind;
                    return `<tr>
                      <td class="text-center">${a.kode}.${ind.no}</td>
                      <td class="text-tiny">${escapeHTML(redaksiCetak.indikator||'')}</td>
                      <td class="text-center">${s && s.skor != null ? s.skor : '-'}</td>
                      <td class="text-tiny">${escapeHTML(s?.catatan||'')}</td>
                    </tr>`;
                  }).join('')}`;
              }).join('')}
            `).join('')}
          </tbody>
        </table>

        ${pen.catatan_umum ? `<h6>Catatan Umum</h6><p>${escapeHTML(pen.catatan_umum)}</p>` : ''}
        ${pen.rekomendasi ? `<h6>Rekomendasi Pembinaan</h6><p>${escapeHTML(pen.rekomendasi)}</p>` : ''}

        <div class="ttd-grid">
          <div class="ttd-box">
            <div class="ttd-tempat">&nbsp;</div>
            <div class="ttd-tempat">&nbsp;</div>
            <div class="ttd-jabatan">Mengetahui,<br>${escapeHTML(jabatanKamad)} ${escapeHTML(kamad?.nama_madrasah||'')}</div>
            <div class="ttd-spacer"></div>
            <div class="ttd-name">${escapeHTML(kamad?.nama||'..............................')}</div>
            <div class="ttd-nip">NIP. ${escapeHTML(kamad?.nip||'..............................')}</div>
          </div>
          <div class="ttd-box">
            <div class="ttd-tempat">&nbsp;</div>
            <div class="ttd-tempat">${escapeHTML(tempat)}, ${escapeHTML(pkbTanggalIndonesia(pen.tanggal || nowLocal().slice(0,10)))}</div>
            <div class="ttd-jabatan">${escapeHTML(penilaiLabel)},</div>
            <div class="ttd-spacer"></div>
            <div class="ttd-name">${escapeHTML(penilaiNama||'..............................')}</div>
            <div class="ttd-nip">NIP. ${escapeHTML(penilaiNip||'..............................')}</div>
          </div>
        </div>
      </div>
    </div>
  `;

  // --- Tanggal Penilaian per madrasah (bisa berbeda tiap madrasah) ---
  const tglInput = root.querySelector('#tglPenilaianKamad');
  const btnTgl = root.querySelector('#btnSaveTglPenilaian');
  if (tglInput) tglInput.value = (pen.tanggal || nowLocal().slice(0, 10)).slice(0, 10);
  if (btnTgl) {
    btnTgl.addEventListener('click', () => {
      const v = (tglInput && tglInput.value ? tglInput.value : '').trim();
      if (!v) { toast('Pilih tanggal terlebih dahulu.', 'error'); return; }
      // Update sesi penilaian ini + semua sesi lain pada periode yang sama
      // untuk madrasah ini, agar konsisten di seluruh laporan.
      Penilaian.list()
        .filter(x => x.kamad_id === pen.kamad_id && x.periode_id === pen.periode_id)
        .forEach(x => Penilaian.update(x.id, { tanggal: v }));
      toast('Tanggal penilaian disimpan.');
      render();
    });
  }
});

// --- Laporan Lengkap KKM (Cover, Pengesahan, Kata Pengantar, BAB I-V, Lampiran) ---
route('#/laporan-lengkap', (root) => {
  const kamadList = Kamad.list();
  const periodeList = Periode.list();
  const kkmaSet = new Set();
  for (const k of kamadList) {
    const v = (k.kkma || '').trim();
    if (v) kkmaSet.add(v);
  }
  const kkmaArr = [...kkmaSet].sort();
  const kamadByKkma = new Map();
  for (const k of kamadList) {
    const key = (k.kkma || '').trim();
    if (!key) continue;
    if (!kamadByKkma.has(key)) kamadByKkma.set(key, []);
    kamadByKkma.get(key).push(k);
  }

  if (kkmaArr.length === 0) {
    root.innerHTML = `<div class="alert alert-warning">Belum ada Kepala Madrasah dengan field <strong>KKM</strong> terisi. Silakan lengkapi field KKM pada data Kepala Madrasah terlebih dahulu di menu <a href="#/kamad">Kepala Madrasah</a>.</div>`;
    return;
  }
  if (periodeList.length === 0) {
    root.innerHTML = `<div class="alert alert-info">Belum ada periode penilaian. Buat dulu di menu <a href="#/penilaian">Penilaian</a>.</div>`;
    return;
  }

  root.innerHTML = `
    <div class="page-header"><h5><i class="bi bi-file-earmark-richtext"></i> Cetak Laporan Lengkap PKKM (per KKM)</h5></div>
    <div class="alert alert-info text-tiny">
      Laporan lengkap dibuat oleh Pengawas Bina dan mencakup seluruh Kepala Madrasah pada satu KKM dalam satu periode penilaian.
      Pilih KKM dan periode di bawah ini.
    </div>
    <div class="card">
      <div class="card-body">
        <form id="frmLapLengkap" class="row g-2 align-items-end">
          <div class="col-md-6">
            <label class="form-label">KKM / Wilayah Binaan</label>
            <select class="form-select" name="kkma" required>
              <option value="">-- pilih --</option>
              ${kkmaArr.map(v => `<option value="${escapeHTML(v)}">${escapeHTML(v)}</option>`).join('')}
            </select>
          </div>
          <div class="col-md-6">
            <label class="form-label">Periode</label>
            <select class="form-select" name="periode_id" id="lapLengkapPeriode" required>
              <option value="">Pilih KKM terlebih dahulu</option>
            </select>
          </div>
          <div class="col-12">
            <button type="submit" class="btn btn-success"><i class="bi bi-file-earmark-richtext"></i> Buka Laporan Lengkap</button>
          </div>
        </form>
      </div>
    </div>
  `;
  const periodeSelect = $('#lapLengkapPeriode');
  $('select[name="kkma"]')?.addEventListener('change', e => {
    const matches = kamadByKkma.get(e.target.value) || [];
    const ids = new Set(matches.flatMap(k => Periode.listForKamad(k.id).map(p => p.id)));
    const relevant = periodeList.filter(p => ids.has(p.id) &&
      (p.kamad_id == null || matches.some(k => Periode.listForKamad(k.id).some(x => x.id === p.id))));
    periodeSelect.innerHTML = `<option value="">-- pilih --</option>${relevant.map(p => {
      const owner = p.kamad_id == null ? 'Bersama' : (Kamad.get(Number(p.kamad_id))?.nama_madrasah || 'Madrasah');
      return `<option value="${p.id}">${escapeHTML(p.label)} — ${escapeHTML(owner)}</option>`;
    }).join('')}<option value="all">Semua Periode (rata-rata)</option>
      ${[...new Set(relevant.map(p => Number(p.tahun)).filter(Number.isFinite))].sort((a,b) => b-a).map(y => `<option value="tahun:${y}">Semua Madrasah — Tahun ${y} (rata-rata periode)</option>`).join('')}`;
  });
  $('#frmLapLengkap').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const kkma = fd.get('kkma');
    const pid = fd.get('periode_id');
    if (!kkma || !pid) return;
    location.hash = `#/laporan-lengkap/${encodeURIComponent(kkma)}/${encodeURIComponent(pid)}`;
  });
});

route('#/laporan-lengkap/:kkma/:periodeId', (root, params) => {
  const kkma = decodeURIComponent(params.kkma || '');
  const multiPeriod = params.periodeId === 'all' || /^tahun:\d{4}$/.test(params.periodeId);
  const pid = multiPeriod ? params.periodeId : Number(params.periodeId);
  if (typeof window.renderLaporanLengkapKKM !== 'function') {
    root.innerHTML = `<div class="alert alert-danger">Modul Laporan Lengkap belum termuat. Hard refresh (Ctrl+Shift+R) lalu coba lagi.</div>`;
    return;
  }
  root.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3 no-print">
      <a href="#/laporan-lengkap" class="btn btn-sm btn-outline-secondary"><i class="bi bi-arrow-left"></i> Pilih KKM Lain</a>
      <button class="btn btn-sm btn-primary" onclick="window.print()"><i class="bi bi-printer"></i> Cetak / Save PDF</button>
    </div>
    ${(() => {
      // Peringatan bila identitas belum lengkap, supaya tidak tercetak kop
      // dengan nama/NIP kosong tanpa penjelasan.
      const pw = (window.Meta && typeof Meta.pengawas === 'function') ? Meta.pengawas() : {};
      const kb = (window.Meta && typeof Meta.kab === 'function') ? Meta.kab('') : '';
      const kurang = [];
      if (!kb) kurang.push('nama kabupaten/kota');
      if (!(pw.nama || '').trim()) kurang.push('nama pengawas bina');
      if (!kurang.length) return '';
      return `<div class="alert alert-warning py-2 no-print text-tiny"><i class="bi bi-exclamation-triangle"></i> ${kurang.join(' dan ')} belum terisi, sehingga kop dokumen menampilkan bagian kosong. Lengkapi di <a href="#/pengaturan" class="alert-link">Pengaturan &rarr; Identitas Tanda Tangan</a>.</div>`;
    })()}
    ${window.renderLaporanLengkapKKM(kkma, pid)}
  `;
});

// === Cetak Rata-rata Penilaian Pengawas Madrasah I & II =======
// Merangkum nilai Pengawas Madrasah I, II, dan rata-ratanya — nilai akhir
// maupun nilai per komponen — dalam satu dokumen siap cetak (A4 portrait).
function aggPengawasSessions(agg) {
  const roles = window.PKKM_ROLES || [];
  const groupOf = (code) => ((roles.find(r => r.code === code) || {}).group || 'pengawas');
  return (agg.sessions || [])
    .filter(s => groupOf(s.role || 'pengawas_1') === 'pengawas')
    .sort((a, b) => String(a.role || '').localeCompare(String(b.role || '')));
}

function buildAggPrintHTML(kamad, periode, agg, tanggalCetak) {
  const kab = (window.Meta && typeof Meta.kab === 'function') ? Meta.kab('') : '';
  const kabTampil = kab || '____________';
  const pengawas = (typeof Meta.pengawas === 'function') ? Meta.pengawas() : (Meta.get('identitas_pengawas', {}) || {});
  const pokjawas = (typeof Meta.pokjawas === 'function') ? Meta.pokjawas() : (Meta.get('identitas_ketua_pokjawas', {}) || {});
  const tempat = (typeof Meta.tempat === 'function') ? Meta.tempat('') : (Meta.get('lokasi_ttd', '') || kabTampil);
  const hariIni = pkbTanggalIndonesia(tanggalCetak || nowLocal().slice(0, 10));
  const roleLabel = (code) => ((window.PKKM_ROLES || []).find(r => r.code === code) || {}).label || code;

  const sessions = aggPengawasSessions(agg);
  const akhirList = sessions.map(s => hitungNilaiAkhir(s.id).nilaiAkhir);
  const rataAkhir = akhirList.length ? akhirList.reduce((a, b) => a + b, 0) / akhirList.length : 0;
  const sebutan = window.getPKKMSebutan(rataAkhir);
  const kompList = window.PKKM_KOMPONEN_META || window.PKKM_KOMPONEN || [];

  const headerKolom = sessions.length
    ? sessions.map(s => `<th>${escapeHTML(roleLabel(s.role || 'pengawas_1'))}</th>`).join('')
    : '<th>Pengawas Madrasah</th>';

  const selNilaiAkhir = sessions.length
    ? sessions.map(s => {
        const a = hitungNilaiAkhir(s.id);
        const sb = window.getPKKMSebutan(a.nilaiAkhir);
        return `<td class="agg-c"><strong>${fmtNilai(a.nilaiAkhir)}</strong>${sb ? `<div class="agg-tiny">${escapeHTML(sb.label)}</div>` : ''}</td>`;
      }).join('')
    : '<td class="agg-c">-</td>';

  const barisKomponen = kompList.map(km => {
    const vals = sessions.map(s => hitungNilaiKomponen(s.id, km.code).nilai);
    const rata = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    const sel = vals.length
      ? vals.map(v => `<td class="agg-c">${fmtNilai(v)}</td>`).join('')
      : '<td class="agg-c">-</td>';
    return `<tr>
      <td class="agg-c">${km.no}</td>
      <td>${escapeHTML(km.label)}</td>
      ${sel}
      <td class="agg-c"><strong>${fmtNilai(rata)}</strong></td>
    </tr>`;
  }).join('');

  // Blok tanda tangan diisi para pengawas penilai (I & II) dari data sesi;
  // bila nama penilai belum tersimpan, jatuh ke identitas Pengawas di Pengaturan.
  // Label kolom memakai "Penilai I", "Penilai II", ... sesuai urutan penilai.
  const romawi = ['I', 'II', 'III', 'IV', 'V'];
  const ttdList = (sessions.length ? sessions : [null]).map((s, idx) => ({
    label: 'Penilai ' + (romawi[idx] || String(idx + 1)),
    nama: ((s && s.penilai_nama) || '').trim() || (pengawas.nama || ''),
    nip: ((s && s.penilai_nip) || '').trim() || (pengawas.nip || ''),
  }));

  return `<div class="agg-print-doc">
    <div class="agg-kop">
      <div class="k1">KEMENTERIAN AGAMA REPUBLIK INDONESIA</div>
      <div class="k2">KANTOR KEMENTERIAN AGAMA KABUPATEN ${escapeHTML(String(kabTampil).toUpperCase())}</div>
      <div class="k3">POKJAWAS MADRASAH</div>
    </div>

    <h4>Laporan Hasil Penilaian Kinerja Kepala Madrasah</h4>
    <div class="agg-sub">Rata-rata Penilaian Pengawas Madrasah I dan II</div>

    <table class="agg-id">
      <tr>
        <td width="21%">Nama Kepala Madrasah</td><td width="29%">: ${escapeHTML(kamad.nama || '-')}</td>
        <td width="18%">Periode</td><td>: ${escapeHTML(periode.label || '-')}</td>
      </tr>
      <tr>
        <td>NIP</td><td>: ${escapeHTML(kamad.nip || '-')}</td>
        <td>Tanggal Penilaian</td><td>: ${escapeHTML(pkbTanggalIndonesia(periode.tanggal_penilaian || ''))}</td>
      </tr>
      <tr>
        <td>Madrasah</td><td>: ${escapeHTML(kamad.nama_madrasah || '-')} (${escapeHTML(kamad.jenjang || '-')})</td>
        <td>KKM / Wilayah</td><td>: ${escapeHTML(kamad.kkma || '-')}</td>
      </tr>
      <tr>
        <td>NSM</td><td>: ${escapeHTML(kamad.nsm || '-')}</td>
        <td>Jumlah Penilai</td><td>: ${sessions.length} pengawas</td>
      </tr>
    </table>

    <table class="agg-t">
      <thead>
        <tr>
          <th width="5%">No</th>
          <th>Komponen Penilaian</th>
          ${headerKolom}
          <th width="15%">Rata-rata</th>
        </tr>
      </thead>
      <tbody>
        ${barisKomponen}
        <tr class="agg-total">
          <td colspan="2" class="agg-r"><strong>Nilai Akhir (tertimbang)</strong></td>
          ${selNilaiAkhir}
          <td class="agg-c"><strong>${fmtNilai(rataAkhir)}</strong></td>
        </tr>
      </tbody>
    </table>

    <div class="agg-sebutan">Sebutan: <strong>${sebutan ? escapeHTML(sebutan.label) : '-'}</strong> &mdash; nilai rata-rata ${fmtNilai(rataAkhir)}</div>

    <table class="agg-ttd">
      <tr>
        ${ttdList.slice().reverse().map((t, i) => i === ttdList.length - 1
          ? `<td class="agg-ttd-tgl">${escapeHTML(tempat)}, ${escapeHTML(hariIni)}</td>`
          : `<td></td>`).join('')}
      </tr>
      <tr>
        ${ttdList.slice().reverse().map(t => `<td>
          <div>${escapeHTML(t.label)},</div>
          <div class="nm">${escapeHTML(t.nama || '..............................')}</div>
          <div>NIP. ${escapeHTML(t.nip || '-')}</div>
        </td>`).join('')}
      </tr>
    </table>

    <div class="agg-note">Catatan: Nilai rata-rata merupakan gabungan penilaian Pengawas Madrasah I dan II pada periode yang sama, dihitung dari nilai akhir tertimbang dan nilai tiap komponen. Dokumen ini menjadi lampiran resmi Rekap Agregat Multi-Penilai.</div>
  </div>`;
}

// Cetak dokumen rata-rata pengawas. Ukuran kertas dipasang lewat <style>
// dinamis agar tidak memengaruhi cetakan modul lain (PKB, Rekap, Laporan).
function cetakAggPrint(html) {
  const lama = document.querySelector('.agg-print-doc');
  if (lama) lama.remove();
  const wrap = document.createElement('div');
  wrap.innerHTML = html;
  document.body.appendChild(wrap.firstElementChild);

  const st = document.createElement('style');
  st.id = 'aggPrintPageRule';
  st.textContent = '@media print { @page { size: A4 portrait; margin: 1.6cm 1.4cm; } }';
  document.head.appendChild(st);

  document.body.classList.add('agg-printing');

  const bersih = () => {
    document.body.classList.remove('agg-printing');
    const el = document.querySelector('.agg-print-doc');
    if (el) el.remove();
    const s = document.getElementById('aggPrintPageRule');
    if (s) s.remove();
    window.removeEventListener('afterprint', bersih);
  };
  window.addEventListener('afterprint', bersih);
  setTimeout(() => {
    window.print();
    setTimeout(bersih, 1500);
  }, 60);
}

window.buildAggPrintHTML = buildAggPrintHTML;
window.cetakAggPrint = cetakAggPrint;

function cetakRekap4Tahunan(html) {
  document.querySelector('.rekap4-print-doc')?.remove();
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host.firstElementChild);
  const style = document.createElement('style');
  style.id = 'rekap4PrintPageRule';
  style.textContent = '@media print { @page { size: A4 portrait; margin: 1.5cm 1.4cm; } }';
  document.head.appendChild(style);
  document.body.classList.add('rekap4-printing');
  const cleanup = () => {
    document.body.classList.remove('rekap4-printing');
    document.querySelector('.rekap4-print-doc')?.remove();
    document.getElementById('rekap4PrintPageRule')?.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => { window.print(); setTimeout(cleanup, 1500); }, 60);
}

// --- Rekap Agregat (multi-assessor) ----------------------------
route('#/rekap-agregat', (root) => {
  const kamadAll = Kamad.list();
  const periodeList = Periode.list().filter(p => p.kamad_id == null || kamadAll.some(k => Number(p.kamad_id) === k.id));
  if (!periodeList.length) {
    root.innerHTML = '<div class="alert alert-info">Belum ada periode penilaian. <a href="#/penilaian">Buat periode dulu</a>.</div>';
    return;
  }
  const token = (location.hash.match(/[?&]p=([^&]+)/) || [])[1];
  const allPeriods = !token || token === 'all';
  const selectedId = allPeriods ? null : (Number(token) || periodeList[0].id);
  const periode = allPeriods ? null : (Periode.get(selectedId) || periodeList[0]);
  const rows = Kamad.list().map(k => ({
    kamad: k,
    sessions: allPeriods ? Penilaian.forKamad(k.id) : Penilaian.forKamadPeriode(k.id, periode.id),
  }));
  root.innerHTML = `
    <div class="page-header flex-wrap gap-2">
      <h5><i class="bi bi-graph-up"></i> Detail Agregat</h5>
      <div class="d-flex gap-2 align-items-center">
        <label class="text-tiny text-white mb-0" for="rekapAgregatPeriode">Periode:</label>
        <select class="form-select form-select-sm" id="rekapAgregatPeriode">
          <option value="all" ${allPeriods ? 'selected' : ''}>Semua Periode (rata-rata)</option>
          ${periodeList.map(p => `<option value="${p.id}" ${p.id === periode?.id ? 'selected' : ''}>${escapeHTML(p.label)}${p.kamad_id != null ? ` — ${escapeHTML(Kamad.get(Number(p.kamad_id))?.nama_madrasah || '')}` : ' — Bersama'}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="alert alert-info py-2 text-tiny">${allPeriods ? "Semua periode: nilai adalah rata-rata agregat tiap periode. Jumlah penilai adalah jumlah sesi lintas periode. Pilih tombol periode untuk melihat rinciannya." : "Pilih kepala madrasah untuk melihat rincian agregat penilaian multi-penilai."}</div>
    <div class="card"><div class="card-body p-0"><div class="table-responsive">
      <table class="table table-sm table-hover mb-0 align-middle">
        <thead class="table-light"><tr><th>#</th><th>Kepala Madrasah / Madrasah</th><th class="text-center">Jumlah Penilai</th><th class="text-center">Nilai Agregat</th><th class="text-center">Aksi</th></tr></thead>
        <tbody>${rows.map((r,i) => {
          const periodIds = allPeriods ? [...new Set(r.sessions.map(s => s.periode_id))] : [periode.id];
          const results = periodIds.map(pid => ({ pid, agg: hitungNilaiAgregat(r.kamad.id, pid) })).filter(x => x.agg);
          const agg = results.length ? { nilaiAgregat: results.reduce((sum,x) => sum + x.agg.nilaiAgregat, 0) / results.length } : null;
          return `<tr><td>${i+1}</td>
            <td><div class="fw-semibold">${escapeHTML(r.kamad.nama || '-')}</div><div class="text-tiny text-muted">${escapeHTML(r.kamad.nama_madrasah || '-')}</div></td>
            <td class="text-center">${r.sessions.length || '-'}</td>
            <td class="text-center fw-semibold">${agg ? fmtNilai(agg.nilaiAgregat) : '-'}</td>
            <td class="text-center">${r.sessions.length ? `${results.map(x => `<a class="btn btn-sm btn-outline-primary mb-1" href="#/agregat/${r.kamad.id}/${x.pid}"><i class="bi bi-eye"></i> ${allPeriods ? escapeHTML(Periode.get(x.pid)?.label || 'Periode ' + x.pid) : 'Detail'}</a>`).join(' ')}` : '<span class="text-muted text-tiny">Belum ada penilaian</span>'}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>
    </div></div></div>`;
  document.getElementById('rekapAgregatPeriode').addEventListener('change', ev => {
    location.hash = `#/rekap-agregat?p=${ev.target.value}`;
  });
});

route('#/agregat/:kamadId/:periodeId', (root, params) => {
  const kamad = Kamad.get(Number(params.kamadId));
  const periode = Periode.get(Number(params.periodeId));
  if (!kamad || !periode) {
    root.innerHTML = `<div class="alert alert-warning">Data tidak ditemukan. <a href="#/penilaian">Kembali</a></div>`;
    return;
  }
  const agg = hitungNilaiAgregat(kamad.id, periode.id);
  if (!agg || !agg.sessions.length) {
    root.innerHTML = `
      <div class="page-header"><h5><i class="bi bi-graph-up"></i> Rekap Agregat</h5></div>
      <div class="alert alert-info">Belum ada penilaian untuk ${escapeHTML(kamad.nama)} di periode ${escapeHTML(periode.label)}.
        <a href="#/penilaian" class="btn btn-sm btn-primary ms-2">Mulai Penilaian</a>
      </div>`;
    return;
  }
  const sebutan = window.getPKKMSebutan(agg.nilaiAgregat);
  const groupLabel = { pengawas: 'Pengawas Madrasah', gtk: 'Guru / Tendik', km_kb_ks: 'Komite / Kasi-Yayasan / Kabid' };

  // Build per-session rows for detail table
  const ROLES = window.PKKM_ROLES || [];
  const roleLabel = (code) => (ROLES.find(r => r.code === code)?.label || code);

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h5><i class="bi bi-graph-up"></i> Rekap Agregat Multi-Penilai</h5>
        <div class="page-header-sub">${escapeHTML(kamad.nama)} · ${escapeHTML(kamad.nama_madrasah||'-')} · ${escapeHTML(periode.label)}</div>
      </div>
      <a href="#/penilaian" class="btn btn-sm btn-outline-secondary"><i class="bi bi-arrow-left"></i> Kembali</a>
    </div>

    <div class="mb-3">
      <a href="#/rekap-tahunan?k=${kamad.id}" class="btn btn-sm btn-outline-primary"><i class="bi bi-calendar3-range"></i> Rekap 4 Tahunan</a>
      <a href="#/pkb/${kamad.id}/${periode.id}" class="btn btn-sm btn-outline-warning"><i class="bi bi-mortarboard"></i> Analisis PKB</a>
      <button class="btn btn-sm btn-gradient-print btn-agg-cetak"><i class="bi bi-printer"></i> Cetak Rata-rata Pengawas I &amp; II</button>
      <button class="btn btn-sm btn-outline-primary btn-agg-cetak-atur"><i class="bi bi-calendar2-check"></i> Ubah Tanggal &amp; Cetak</button>
      <button class="btn btn-sm btn-success" id="btnAggExportXlsx"><i class="bi bi-file-earmark-excel"></i> Export Excel Resmi</button>
    </div>

    <div class="row g-3">
      <div class="col-lg-5">
        <div class="card">
          <div class="card-body">
            <div class="nilai-akhir-box p-3 mb-3 text-center">
              <div class="text-tiny opacity-75">NILAI AGREGAT</div>
              <div class="display-4 fw-bold">${fmtNilai(agg.nilaiAgregat)}</div>
              <div class="${sebutan?sebutan.cssClass:''} bg-white rounded px-2 py-1 d-inline-block mt-1">${sebutan?sebutan.label:'-'}</div>
            </div>
            <table class="table table-sm mb-0">
              <thead><tr><th>Kelompok</th><th class="text-end">Nilai</th><th class="text-end">Bobot</th><th class="text-end">Penilai</th></tr></thead>
              <tbody>
                ${agg.breakdown.map(b => `
                  <tr>
                    <td>${escapeHTML(groupLabel[b.group]||b.group)}</td>
                    <td class="text-end">${b.nilai != null ? fmtNilai(b.nilai) : '<span class="text-muted">-</span>'}</td>
                    <td class="text-end">${b.bobot}%</td>
                    <td class="text-end">${b.jumlahPenilai}</td>
                  </tr>`).join('')}
              </tbody>
              <tfoot>
                <tr><th colspan="2" class="text-end">Total bobot aktif</th><th class="text-end">${agg.totalBobotRole}%</th><th></th></tr>
              </tfoot>
            </table>
            <div class="text-tiny text-muted mt-2">Bobot kelompok bisa diubah di <a href="#/pengaturan">Pengaturan</a>.</div>
          </div>
        </div>
      </div>

      <div class="col-lg-7">
        <div class="card">
          <div class="card-header"><i class="bi bi-list-ul"></i> Detail per Penilai</div>
          <div class="card-body p-0">
            <div class="table-responsive">
              <table class="table table-hover table-sm mb-0 align-middle rekap-compact">
                <thead class="table-light">
                  <tr><th>Penilai</th><th class="text-end">Nilai Akhir</th><th class="text-center">Status</th><th class="text-end">Aksi</th></tr>
                </thead>
                <tbody>
                  ${agg.sessions.sort((a,b) => (a.role||'').localeCompare(b.role||'')).map(s => {
                    const akhir = hitungNilaiAkhir(s.id);
                    const prog = progressPenilaian(s.id);
                    const sb = statusBadge(prog.persen);
                    return `
                      <tr>
                        <td>
                          <div class="fw-semibold">${escapeHTML(roleLabel(s.role||'pengawas_1'))}</div>
                          <div class="text-tiny text-muted">${escapeHTML(pkbTanggalIndonesia(s.tanggal) || '-')}</div>
                        </td>
                        <td class="text-end"><strong>${fmtNilai(akhir.nilaiAkhir)}</strong></td>
                        <td class="text-center">
                          <span class="badge ${sb.cls}">${sb.text}</span>
                          ${s.status === 'final' ? '<span class="badge bg-success ms-1">FINAL</span>' : ''}
                        </td>
                        <td class="text-end">
                          <a href="#/penilaian/${kamad.id}/${periode.id}/${s.role||'pengawas_1'}" class="btn btn-sm btn-outline-primary" title="Buka"><i class="bi bi-pencil-square"></i></a>
                          <a href="#/cetak/${s.id}" class="btn btn-sm btn-outline-secondary" title="Cetak"><i class="bi bi-printer"></i></a>
                          <button type="button" class="btn btn-sm btn-outline-danger" data-del-sesi="${s.id}" title="Hapus hasil penilaian ini"><i class="bi bi-trash"></i></button>
                        </td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <div class="col-12">
        <div class="card">
          <div class="card-header d-flex justify-content-between align-items-center">
            <span><i class="bi bi-bar-chart"></i> Nilai Komponen per Penilai</span>
            <div class="d-flex gap-2"><button type="button" class="btn btn-sm btn-gradient-print btn-agg-cetak"><i class="bi bi-printer"></i> Cetak Rata-rata</button>
            <button type="button" class="btn btn-sm btn-outline-primary btn-agg-cetak-atur"><i class="bi bi-calendar2-check"></i> Ubah Tanggal &amp; Cetak</button></div>
          </div>
          <div class="card-body p-0">
            <div class="table-responsive">
              <table class="table mb-0">
                <thead class="table-light">
                  <tr>
                    <th>Komponen</th>
                    ${agg.sessions.map(s => `<th class="text-center text-tiny">${escapeHTML(roleLabel(s.role||'pengawas_1'))}</th>`).join('')}
                    <th class="text-center">Rata-rata</th>
                  </tr>
                </thead>
                <tbody>
                  ${(window.PKKM_KOMPONEN_META || []).map(km => {
                    const vals = agg.sessions.map(s => hitungNilaiKomponen(s.id, km.code).nilai);
                    const rata = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : 0;
                    return `
                      <tr>
                        <td><strong>${km.no}.</strong> ${escapeHTML(km.label)}</td>
                        ${vals.map(v => `<td class="text-center">${fmtNilai(v)}</td>`).join('')}
                        <td class="text-center"><strong>${fmtNilai(rata)}</strong></td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('btnAggExportXlsx')?.addEventListener('click', async () => {
    if (typeof window.exportPKKMExcel !== 'function') { toast('Modul export belum siap.', 'error'); return; }
    await window.exportPKKMExcel(kamad.id);
  });

  // Hapus hasil penilaian per penilai (beserta seluruh skor & buktinya).
  // PKB tidak ikut terhapus karena PKB menempel pada madrasah + periode.
  $$('[data-del-sesi]').forEach(btn => btn.addEventListener('click', () => {
    const sid = Number(btn.dataset.delSesi);
    const sesi = Penilaian.get(sid);
    const label = roleLabel(sesi?.role || 'pengawas_1');
    if (!confirmAction(`Hapus hasil penilaian ${label} untuk ${kamad.nama} pada periode ${periode.label}?\n\nSeluruh skor, catatan, dan bukti dukung pada penilaian ini akan terhapus dan tidak bisa dikembalikan.`)) return;
    Penilaian.remove(sid);
    toast(`Hasil penilaian ${label} dihapus.`);
    navigate(`#/agregat/${kamad.id}/${periode.id}`);
  }));

  // Cetak laporan rata-rata Pengawas Madrasah I & II
  $$('.btn-agg-cetak-atur').forEach(btn => {
    btn.addEventListener('click', () => {
      const sesi = aggPengawasSessions(agg);
      if (!sesi.length) { toast('Belum ada penilaian pengawas untuk dicetak.', 'error'); return; }
      const modalId = 'aggPrintDateModal';
      document.getElementById(modalId)?.remove();
      const host = document.createElement('div');
      host.innerHTML = `<div class="modal fade" id="${modalId}" tabindex="-1"><div class="modal-dialog modal-dialog-centered"><div class="modal-content">
        <form id="aggPrintDateForm"><div class="modal-header"><h5 class="modal-title">Tanggal Cetak</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
        <div class="modal-body">
          <div class="mb-3"><label class="form-label" for="aggPrintDate">Tanggal Cetak</label><input class="form-control" type="date" id="aggPrintDate" name="tanggal_cetak" value="${escapeHTML(nowLocal().slice(0,10))}" required><div class="form-text">Tanggal ini hanya untuk tanda tangan dokumen.</div></div>
          <div><label class="form-label" for="aggAssessmentDate">Tanggal Penilaian</label><input class="form-control" type="date" id="aggAssessmentDate" name="tanggal_penilaian" value="${escapeHTML((periode.tanggal_penilaian || nowLocal().slice(0,10)).slice(0,10))}" required><div class="form-text">Disimpan pada periode ini dan ditampilkan sebagai tanggal pelaksanaan di laporan.</div></div>
        </div>
        <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Batal</button><button type="submit" class="btn btn-primary"><i class="bi bi-printer"></i> Cetak</button></div></form></div></div></div>`;
      document.body.appendChild(host.firstElementChild);
      const modalEl = document.getElementById(modalId);
      const modal = new bootstrap.Modal(modalEl);
      modal.show();
      // Tanggal cetak & tanggal penilaian ditautkan: ubah salah satu, ikut yang lain.
      // Pengguna tetap bisa memisahkan bila perlu (mis. cetak ulang dokumen lama).
      const cetakInput = modalEl.querySelector('#aggPrintDate');
      const nilaiInput = modalEl.querySelector('#aggAssessmentDate');
      cetakInput.addEventListener('change', () => { if (cetakInput.value) nilaiInput.value = cetakInput.value; });
      nilaiInput.addEventListener('change', () => { if (nilaiInput.value) cetakInput.value = nilaiInput.value; });
      modalEl.querySelector('#aggPrintDateForm').addEventListener('submit', ev => {
        ev.preventDefault();
        const tanggalCetak = modalEl.querySelector('#aggPrintDate').value;
        const tanggalPenilaian = modalEl.querySelector('#aggAssessmentDate').value;
        if (!tanggalCetak || !tanggalPenilaian) return;
        const assessmentSessions = Penilaian.forKamadPeriode(kamad.id, periode.id);
        const updatedPeriod = Periode.update(periode.id, { tanggal_penilaian: tanggalPenilaian });
        assessmentSessions.forEach(s => Penilaian.update(s.id, { tanggal: tanggalPenilaian }));
        if (updatedPeriod) periode.tanggal_penilaian = tanggalPenilaian;
        modal.hide();
        cetakAggPrint(buildAggPrintHTML(kamad, periode, agg, tanggalCetak));
        modalEl.addEventListener('hidden.bs.modal', () => modalEl.remove(), { once: true });
      });
    });
  });
  $$('.btn-agg-cetak').forEach(btn => {
    btn.addEventListener('click', () => {
      const sesi = aggPengawasSessions(agg);
      if (!sesi.length) { toast('Belum ada penilaian pengawas untuk dicetak.', 'error'); return; }
      cetakAggPrint(buildAggPrintHTML(kamad, periode, agg));
    });
  });
});

// --- Riwayat Penilaian per Kamad (multi-periode) --------------
route('#/riwayat/:kamadId', (root, params) => {
  const kamad = Kamad.get(Number(params.kamadId));
  if (!kamad) { root.innerHTML = `<div class="alert alert-warning">Kepala madrasah tidak ditemukan.</div>`; return; }
  const periodeAll = Periode.list();
  const penList = Penilaian.forKamad(kamad.id);
  const rows = penList.map(p => {
    const periode = periodeAll.find(x => x.id === p.periode_id);
    const akhir = hitungNilaiAkhir(p.id);
    const sebutan = window.getPKKMSebutan(akhir.nilaiAkhir);
    const prog = progressPenilaian(p.id);
    return { p, periode, akhir, sebutan, prog };
  }).sort((a,b) => {
    const at = a.periode?.tahun || 0, bt = b.periode?.tahun || 0;
    if (bt !== at) return bt - at;
    return (b.periode?.semester||'').localeCompare(a.periode?.semester||'');
  });

  // Tren per komponen (untuk grafik sederhana)
  const tren = window.PKKM_KOMPONEN.map(k => ({
    code: k.code,
    label: k.label,
    series: rows.slice().reverse().map(r => {
      const d = r.akhir.detail.find(x => x.code === k.code);
      return { period: r.periode?.label || '?', nilai: d?.nilai ?? null };
    }),
  }));

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h5><i class="bi bi-clock-history"></i> Riwayat Penilaian</h5>
        <div class="page-header-sub">${escapeHTML(kamad.nama)} — ${escapeHTML(kamad.nama_madrasah||'-')} (${escapeHTML(kamad.jenjang||'-')})${kamad.kkma ? ' · ' + escapeHTML(kamad.kkma) : ''}</div>
      </div>
      <div class="btn-group">
        <a href="#/kamad/${kamad.id}" class="btn btn-sm btn-outline-secondary"><i class="bi bi-pencil"></i> Edit</a>
        <a href="#/kamad" class="btn btn-sm btn-outline-secondary"><i class="bi bi-arrow-left"></i> Daftar</a>
      </div>
    </div>

    <div class="card mb-3">
      <div class="card-header"><i class="bi bi-list-ul"></i> Daftar Penilaian (${rows.length})</div>
      <div class="card-body p-0">
        ${rows.length === 0
          ? `<div class="text-center text-muted py-4">Belum ada riwayat. <a href="#/penilaian">Mulai penilaian</a>.</div>`
          : `<div class="table-responsive"><table class="table table-hover table-sm mb-0 align-middle rekap-compact">
              <thead class="table-light">
                <tr>
                  <th>Periode</th>
                  <th class="text-center">Tanggal</th>
                  <th class="text-center">Progres</th>
                  ${window.PKKM_KOMPONEN.map(k => `<th class="text-center text-tiny" title="${escapeHTML(k.label)}">${k.code}</th>`).join('')}
                  <th class="text-center">Nilai</th>
                  <th class="text-center">Sebutan</th>
                  <th class="text-center">Status</th>
                  <th class="text-center" width="110">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map(r => `
                  <tr>
                    <td>${escapeHTML(r.periode?.label||'?')}<div class="text-tiny text-muted">${escapeHTML(r.periode?.type||'-')}</div></td>
                    <td class="text-center text-tiny">${escapeHTML(r.p.tanggal||'-')}</td>
                    <td class="text-center text-tiny">${r.prog.terisi}/${r.prog.total}</td>
                    ${window.PKKM_KOMPONEN.map(k => {
                      const d = r.akhir.detail.find(x => x.code === k.code);
                      return `<td class="text-center">${d ? fmtNilai(d.nilai) : '-'}</td>`;
                    }).join('')}
                    <td class="text-center fw-bold">${fmtNilai(r.akhir.nilaiAkhir)}</td>
                    <td class="text-center">${r.sebutan ? `<span class="${r.sebutan.cssClass}">${r.sebutan.label}</span>` : '-'}</td>
                    <td class="text-center">${r.p.status === 'final' ? '<span class="badge bg-success">FINAL</span>' : '<span class="badge bg-secondary">Draft</span>'}</td>
                    <td class="text-center">
                      <a href="#/penilaian/${kamad.id}/${r.periode?.id}" class="btn btn-sm btn-outline-primary" title="Buka"><i class="bi bi-pencil-square"></i></a>
                      <a href="#/cetak/${r.p.id}" class="btn btn-sm btn-outline-secondary" title="Cetak"><i class="bi bi-printer"></i></a>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table></div>`}
      </div>
    </div>

    ${rows.length >= 2 ? `
      <div class="card">
        <div class="card-header"><i class="bi bi-graph-up-arrow"></i> Tren Nilai per Komponen (kronologis)</div>
        <div class="card-body p-0">
          <div class="table-responsive"><table class="table table-sm mb-0">
            <thead class="table-light">
              <tr><th>Komponen</th>${rows.slice().reverse().map(r => `<th class="text-center text-tiny">${escapeHTML(r.periode?.label||'?')}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${tren.map(t => `
                <tr>
                  <td><span class="text-tiny">${escapeHTML(t.label)}</span></td>
                  ${t.series.map(s => `<td class="text-center">${s.nilai!=null?fmtNilai(s.nilai):'-'}</td>`).join('')}
                </tr>`).join('')}
              <tr class="table-light fw-bold">
                <td>Nilai Akhir</td>
                ${rows.slice().reverse().map(r => `<td class="text-center">${fmtNilai(r.akhir.nilaiAkhir)}</td>`).join('')}
              </tr>
            </tbody>
          </table></div>
        </div>
      </div>
    ` : ''}
  `;
});

// --- Rekap KKM -------------------------------------------------
route('#/rekap-kkma', (root) => {
  const kamadList = Kamad.list();
  const periodeList = Periode.list().filter(p => p.kamad_id == null || kamadList.some(k => Number(p.kamad_id) === k.id));
  if (periodeList.length === 0) {
    root.innerHTML = `<div class="alert alert-info">Belum ada periode. <a href="#/penilaian">Buat periode dulu</a>.</div>`;
    return;
  }
  const selectedPeriod = location.hash.match(/[?&]p=([^&]+)/)?.[1] || String(periodeList[0].id);
  const allPeriods = selectedPeriod === 'all';
  const selPid = allPeriods ? null : Number(selectedPeriod);
  const periode = allPeriods ? { id: 'all', label: 'Semua Periode (rata-rata)' } : Periode.get(selPid);

  // group by kkma
  const groups = {};
  for (const k of kamadList) {
    const key = (k.kkma || '(Tanpa KKM)').trim();
    if (!groups[key]) groups[key] = { kkma: key, kamad: [] };
    const periodsForKamad = Periode.listForKamad(k.id);
    const sessions = allPeriods
      ? periodsForKamad.flatMap(p => Penilaian.forKamadPeriode(k.id, p.id))
      : (periodsForKamad.some(p => p.id === selPid) ? Penilaian.forKamadPeriode(k.id, selPid) : []);
    let akhir = null, sebutan = null, detail = [];
    if (sessions.length) {
      if (allPeriods) {
        const periodIds = [...new Set(sessions.map(s => s.periode_id))];
        const perResults = periodIds.map(pid => {
          const ss = sessions.filter(s => s.periode_id === pid);
          const final = ss.length > 1 ? hitungNilaiAgregat(k.id, pid)?.nilaiAgregat : hitungNilaiAkhir(ss[0].id).nilaiAkhir;
          const components = (window.PKKM_KOMPONEN_META||window.PKKM_KOMPONEN).map(km => {
            const vals = ss.map(s => hitungNilaiKomponen(s.id, km.code).nilai).filter(v => v != null);
            return { code: km.code, label: km.label, nilai: vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null };
          });
          return { final, components };
        }).filter(x => x.final != null);
        const average = vals => { const valid = vals.filter(v => v != null); return valid.length ? valid.reduce((a,b)=>a+b,0)/valid.length : null; };
        akhir = average(perResults.map(x => x.final));
        detail = (window.PKKM_KOMPONEN_META||window.PKKM_KOMPONEN).map(km => ({
          code: km.code, label: km.label, nilai: average(perResults.map(x => x.components.find(c => c.code === km.code)?.nilai)),
        }));
      } else {
        const a = sessions.length === 1 ? hitungNilaiAkhir(sessions[0].id) : null;
        akhir = a ? a.nilaiAkhir : hitungNilaiAgregat(k.id, selPid)?.nilaiAgregat;
        detail = a ? a.detail : (window.PKKM_KOMPONEN_META||window.PKKM_KOMPONEN).map(km => {
          const vals = sessions.map(s => hitungNilaiKomponen(s.id, km.code).nilai).filter(v => v != null);
          return { code: km.code, label: km.label, nilai: vals.length ? vals.reduce((x,y)=>x+y,0)/vals.length : null };
        });
      }
      if (akhir != null) sebutan = window.getPKKMSebutan(akhir);
    }
    groups[key].kamad.push({ k, pen: sessions[0] || null, sessions, detail, akhir, sebutan });
  }
  const groupRows = Object.values(groups).map(g => {
    const dinilai = g.kamad.filter(x => x.akhir != null).map(x => x.akhir);
    const rata = dinilai.length ? dinilai.reduce((a,b)=>a+b,0)/dinilai.length : null;
    const tertinggi = dinilai.length ? Math.max(...dinilai) : null;
    const terendah = dinilai.length ? Math.min(...dinilai) : null;
    return { ...g, rata, tertinggi, terendah, dinilai: dinilai.length };
  }).sort((a,b) => a.kkma.localeCompare(b.kkma));

  root.innerHTML = `
    <div class="page-header flex-wrap gap-2 no-print">
      <h5><i class="bi bi-diagram-3"></i> Rekap KKM</h5>
      <div class="d-flex gap-2 align-items-center">
        <label class="text-tiny text-white mb-0">Periode:</label>
        <select class="form-select form-select-sm" id="periodeSelectKkma" style="min-width: 220px;">
          ${periodeList.map(p => `<option value="${p.id}" ${p.id===selPid?'selected':''}>${escapeHTML(p.label)}${p.kamad_id != null ? ` — ${escapeHTML(Kamad.get(Number(p.kamad_id))?.nama_madrasah || '')}` : ' — Bersama'}</option>`).join('')}
          <option value="all" ${allPeriods?'selected':''}>Semua Periode (rata-rata)</option>
        </select>
        <button class="btn btn-sm btn-gradient-excel" id="btnExportKkma"><i class="bi bi-file-earmark-excel"></i> Export Excel</button>
        <button class="btn btn-sm btn-gradient-print" id="btnPrintKkma"><i class="bi bi-printer"></i> Cetak Laporan</button>
        <button class="btn btn-sm btn-success" id="btnLapLengkapKkma"><i class="bi bi-file-earmark-richtext"></i> Laporan Lengkap</button>
      </div>
    </div>
    <div class="print-only print-header text-center mb-3" style="display:none;">
      <h5 class="mb-1">REKAP NILAI PKKM PER KKM</h5>
      <div>${escapeHTML(periode.label)}</div>
    </div>

    <div class="card mb-3">
      <div class="card-header"><i class="bi bi-collection"></i> Ringkasan per KKM — ${escapeHTML(periode.label)}</div>
      <div class="card-body p-0">
        <div class="table-responsive"><table class="table table-hover table-sm mb-0 align-middle rekap-compact">
          <thead class="table-light">
            <tr>
              <th>KKM / Wilayah</th>
              <th class="text-end">Jumlah Kamad</th>
              <th class="text-end">Sudah Dinilai</th>
              <th class="text-end">Rata-rata</th>
              <th class="text-end">Tertinggi</th>
              <th class="text-end">Terendah</th>
              <th class="text-center">Sebutan Rata</th>
            </tr>
          </thead>
          <tbody>
            ${groupRows.map(g => {
              const sb = g.rata != null ? window.getPKKMSebutan(g.rata) : null;
              return `<tr>
                <td><strong>${escapeHTML(g.kkma)}</strong></td>
                <td class="text-end">${g.kamad.length}</td>
                <td class="text-end">${g.dinilai}</td>
                <td class="text-end fw-bold">${g.rata!=null?fmtNilai(g.rata):'-'}</td>
                <td class="text-end">${g.tertinggi!=null?fmtNilai(g.tertinggi):'-'}</td>
                <td class="text-end">${g.terendah!=null?fmtNilai(g.terendah):'-'}</td>
                <td class="text-center">${sb?`<span class="${sb.cssClass}">${sb.label}</span>`:'-'}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table></div>
      </div>
    </div>

    ${groupRows.map(g => `
      <div class="card mb-3">
        <div class="card-header bg-primary text-white">
          <i class="bi bi-folder2-open"></i> ${escapeHTML(g.kkma)}
          <span class="badge bg-light text-dark ms-2">${g.kamad.length} kamad</span>
          ${g.rata!=null?`<span class="badge bg-warning text-dark ms-1">Rata: ${fmtNilai(g.rata)}</span>`:''}
        </div>
        <div class="card-body p-0">
          <div class="table-responsive"><table class="table table-sm table-hover mb-0 align-middle rekap-compact">
            <thead class="table-light">
              <tr>
                <th width="40">#</th>
                <th>Kepala Madrasah</th>
                <th>Madrasah</th>
                <th class="text-center">Jenjang</th>
                <th class="text-end">Nilai</th>
                <th class="text-center">Sebutan</th>
                <th class="text-center no-print" width="110">Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${g.kamad.map((row, i) => `
                <tr>
                  <td>${i+1}</td>
                  <td>${escapeHTML(row.k.nama)}<div class="text-tiny text-muted">${escapeHTML(row.k.nip||'-')}</div></td>
                  <td>${escapeHTML(row.k.nama_madrasah||'-')}</td>
                  <td class="text-center"><span class="badge bg-secondary">${escapeHTML(row.k.jenjang||'-')}</span></td>
                  <td class="text-end fw-bold">${row.akhir!=null?fmtNilai(row.akhir):'-'}</td>
                  <td class="text-center">${row.sebutan?`<span class="${row.sebutan.cssClass}">${row.sebutan.label}</span>`:'-'}</td>
                  <td class="text-center no-print">
                    ${row.sessions.length ? `<a href="#/penilaian/${row.k.id}/${row.sessions[0].periode_id}" class="btn btn-sm btn-outline-primary" title="Buka penilaian"><i class="bi bi-pencil"></i></a>` : `<a href="#/penilaian?k=${row.k.id}" class="btn btn-sm btn-outline-primary" title="Pilih periode"><i class="bi bi-calendar-plus"></i></a>`}
                    <a href="#/riwayat/${row.k.id}" class="btn btn-sm btn-outline-secondary"><i class="bi bi-clock-history"></i></a>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table></div>
        </div>
      </div>
    `).join('')}
  `;

  $('#periodeSelectKkma').addEventListener('change', e => {
    location.hash = `#/rekap-kkma?p=${encodeURIComponent(e.target.value)}`;
  });

  $('#btnExportKkma').addEventListener('click', async () => {
    if (window.LIC && window.LIC.getStatus){const s=window.LIC.getStatus();if(s&&s.isTrial){toast('Export Excel KKM hanya tersedia untuk akun FULL. Cetak Preview (Ctrl+P) tetap bisa dengan watermark TRIAL.','error');return;}}
    if (typeof ExcelJS === 'undefined') { toast('ExcelJS belum siap.', 'error'); return; }
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Rekap KKM');
    ws.addRow(['Rekap PKKM per KKM']).font = { bold: true, size: 14 };
    ws.addRow([periode.label]);
    ws.addRow([]);
    const hdr = ws.addRow(['KKM','Jumlah Kamad','Dinilai','Rata-rata','Tertinggi','Terendah']);
    hdr.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FF047A3A' } }; });
    groupRows.forEach(g => ws.addRow([
      g.kkma, g.kamad.length, g.dinilai,
      g.rata!=null?Number(g.rata.toFixed(2)):'',
      g.tertinggi!=null?Number(g.tertinggi.toFixed(2)):'',
      g.terendah!=null?Number(g.terendah.toFixed(2)):'',
    ]));
    ws.addRow([]);
    ws.addRow(['Detail per Kamad']).font = { bold: true };
    const hdr2 = ws.addRow(['KKM','Nama','NIP','Madrasah','Jenjang','Nilai Akhir','Sebutan','Status']);
    hdr2.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type:'pattern', pattern:'solid', fgColor:{ argb:'FF047A3A' } }; });
    groupRows.forEach(g => g.kamad.forEach(row => ws.addRow([
      g.kkma, row.k.nama, row.k.nip||'', row.k.nama_madrasah||'', row.k.jenjang||'',
      row.akhir!=null?Number(row.akhir.toFixed(2)):'',
      row.sebutan?row.sebutan.label:'',
      row.pen?row.pen.status:'belum',
    ])));
    ws.columns.forEach(c => c.width = 18);
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `Rekap_KKM_${periode.label.replace(/\s+/g,'_')}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Rekap KKM diunduh.');
  });

  $('#btnPrintKkma').addEventListener('click', () => window.print());

  $('#btnLapLengkapKkma').addEventListener('click', () => {
    // Cek apakah ada KKM yang terisi pada kamad list di periode ini
    const kkmaSet = new Set();
    for (const k of Kamad.list()) { const v = (k.kkma||'').trim(); if (v) kkmaSet.add(v); }
    const kkmaArr = [...kkmaSet].sort();
    if (kkmaArr.length === 0) {
      toast('Belum ada KKM terisi di data Kepala Madrasah.', 'warning');
      return;
    }
    if (kkmaArr.length === 1) {
      location.hash = `#/laporan-lengkap/${encodeURIComponent(kkmaArr[0])}/${selPid}`;
      return;
    }
    location.hash = `#/laporan-lengkap`;
  });
});

// --- Instrumen viewer ------------------------------------------
// --- Instrumen viewer + editor ---------------------------------
// Halaman Instrumen: menampilkan instrumen per jenjang (MI/MTs/MA/RA) dan
// menyediakan mode Edit + tombol Simpan untuk menyesuaikan redaksi indikator
// (indikator/fokus penggalian/data/bukti/rubrik). Perubahan disimpan lokal
// (localStorage: pkkm_v1_instrumen_overrides) dan otomatis dipakai di form
// penilaian, cetak, excel, dan laporan. Jenjang RA memakai dataset terpisah
// (read-only di sini).
window.__instrumenJenjang = window.__instrumenJenjang || null;
window.__instrumenEdit = window.__instrumenEdit || false;

// --- Instrumen viewer + editor ---------------------------------
// Halaman Instrumen: menampilkan instrumen per jenjang (MI/MTs/MA/RA) dan
// menyediakan mode Edit + tombol Simpan untuk menyesuaikan redaksi indikator
// (indikator/fokus penggalian/data/bukti/rubrik). Perubahan disimpan lokal
// (localStorage: pkkm_v1_instrumen_overrides) dan otomatis dipakai di form
// penilaian, cetak, excel, dan laporan. Jenjang RA memakai dataset terpisah
// (read-only di halaman ini).
window.__instrumenJenjang = window.__instrumenJenjang || null;
window.__instrumenEdit = window.__instrumenEdit || false;

route('#/instrumen', (root) => {
  const JENJANG = (window.PKKM_JENJANG || ['MI', 'MTs', 'MA', 'RA']);
  if (!window.__instrumenJenjang || JENJANG.indexOf(window.__instrumenJenjang) < 0) {
    window.__instrumenJenjang = JENJANG[0];
  }
  let dirty = false;

  const editField = (id, field, label, value, opts) => {
    opts = opts || {};
    const val = escapeHTML(value || '');
    const common = `class="form-control form-control-sm" data-edit-id="${id}" data-edit-field="${field}"`;
    if (opts.textarea) return `<textarea ${common} rows="${opts.rows || 2}" placeholder="${escapeHTML(label)}">${val}</textarea>`;
    return `<input type="text" ${common} value="${val}" placeholder="${escapeHTML(label)}">`;
  };

  const readCell = (id, ind, jenjang) => {
    const r = (window.getIndikatorTampil ? window.getIndikatorTampil(ind, id, jenjang) : ind);
    const rub = r.rubrik || null;
    const rubHtml = (rub && (rub[1] || rub[2] || rub[3] || rub[4]))
      ? `<div class="text-tiny mt-1">${[4, 3, 2, 1].map(v => `<div><span class="badge bg-${v === 4 ? 'success' : v === 3 ? 'primary' : v === 2 ? 'warning' : 'danger'} me-1">${v}</span> ${escapeHTML(rub[v] || '')}</div>`).join('')}</div>`
      : '';
    const pg = (r.penggalian || '').trim();
    return `
      <td>
        ${escapeHTML(r.indikator || '')}
        <button type="button" class="btn btn-sm btn-link p-0 ms-1 text-primary" data-action="open-penggalian" data-indikator-id="${id}" title="Panduan penggalian data"><i class="bi bi-info-circle"></i></button>
        <div class="text-tiny text-muted mt-1"><i class="bi bi-clipboard-data"></i> ${escapeHTML(r.data || '-')}</div>
        ${pg ? `<div class="text-tiny text-muted"><i class="bi bi-search"></i> ${escapeHTML(pg)}</div>` : ''}
        ${rubHtml}
      </td>`;
  };

  const editCell = (id, ind, jenjang) => {
    const ov = window.InstrumenOverride ? window.InstrumenOverride.get(jenjang + ':' + id) : null;
    const r = (window.getIndikatorTampil ? window.getIndikatorTampil(ind, id, jenjang) : ind);
    const rub = r.rubrik || {};
    return `
      <td>
        <label class="form-label text-tiny mb-0">Indikator</label>
        ${editField(id, 'indikator', 'Redaksi indikator', r.indikator, { textarea: true, rows: 2 })}
        <label class="form-label text-tiny mb-0 mt-2">Fokus Penggalian</label>
        ${editField(id, 'penggalian', 'Fokus penggalian', r.penggalian, { textarea: true, rows: 2 })}
        <label class="form-label text-tiny mb-0 mt-2">Data Yang Diharapkan</label>
        ${editField(id, 'data', 'Data yang diharapkan', r.data, { textarea: true, rows: 2 })}
        <label class="form-label text-tiny mb-0 mt-2">Bukti / Cara Penggalian</label>
        ${editField(id, 'bukti', 'Bukti / cara penggalian', r.bukti, { textarea: true, rows: 3 })}
        <label class="form-label text-tiny mb-0 mt-2">Rubrik Skor</label>
        <div class="row g-1">
          ${[1, 2, 3, 4].map(v => `<div class="col-12"><div class="input-group input-group-sm">
            <span class="input-group-text" style="width:72px">Skor ${v}</span>
            ${editField(id, 'rubrik.' + v, 'Deskriptor skor ' + v, rub[v] || '', {})}
          </div></div>`).join('')}
        </div>
        ${ov ? `<button type="button" class="btn btn-sm btn-outline-danger mt-2" data-action="reset-override" data-indikator-id="${id}"><i class="bi bi-arrow-counterclockwise"></i> Reset ke bawaan</button>` : ''}
      </td>`;
  };

  function draw() {
    const jenjang = window.__instrumenJenjang;
    const isRA = jenjang === 'RA';
    const editMode = !!window.__instrumenEdit;

    const list = (window.getInstrumenByJenjang ? window.getInstrumenByJenjang(jenjang) : null) || window.PKKM_KOMPONEN || [];
    const totalInd = list.reduce((s, k) => s + k.aspek.reduce((x, a) => x + a.indikator.length, 0), 0);
    const totalAspek = list.reduce((s, k) => s + k.aspek.length, 0);
    const overrideCount = window.InstrumenOverride ? Object.keys(window.InstrumenOverride.all()).filter(x => x.indexOf(jenjang + ':') === 0).length : 0;

    root.innerHTML = `
    <div class="page-header">
      <div>
        <h5><i class="bi bi-list-check"></i> Instrumen PKKM</h5>
        <span class="page-header-sub">${totalAspek} sub-aspek · ${totalInd} indikator</span>
      </div>
      <div class="d-flex gap-2 align-items-center">
        <div class="input-group input-group-sm" style="width:auto">
          <span class="input-group-text"><i class="bi bi-mortarboard"></i> Jenjang</span>
          <select class="form-select form-select-sm" id="instrumenJenjang">
            ${JENJANG.map(j => `<option value="${j}" ${j === jenjang ? 'selected' : ''}>${j}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-sm ${editMode ? 'btn-secondary' : 'btn-outline-primary'}" id="btnEditInstrumen">
          <i class="bi ${editMode ? 'bi-x-lg' : 'bi-pencil-square'}"></i> ${editMode ? 'Selesai Edit' : 'Edit'}
        </button>
        <button class="btn btn-sm btn-primary" id="btnSimpanInstrumen" ${editMode ? '' : 'disabled'}>
          <i class="bi bi-save"></i> Simpan
        </button>
        <button class="btn btn-sm btn-success" id="btnFormulirInstrumen" title="Unduh formulir penilaian manual (kotak skor untuk dicentang)">
          <i class="bi bi-check2-square"></i> Formulir Penilaian
        </button>
        <button class="btn btn-sm btn-outline-success" id="btnDownloadInstrumenPdf" title="Unduh instrumen lengkap + rubrik sebagai PDF">
          <i class="bi bi-file-earmark-pdf"></i> Instrumen PDF
        </button>
      </div>
    </div>
    ${editMode
      ? `<div class="alert alert-warning py-2 text-tiny"><i class="bi bi-pencil-square"></i> <strong>Mode Edit.</strong> Ubah redaksi indikator / fokus penggalian / data / bukti / rubrik lalu klik <strong>Simpan</strong>. Perubahan tersimpan per perangkat (localStorage) dan langsung dipakai di form penilaian, cetak, serta laporan.${overrideCount ? ` Saat ini ada <strong>${overrideCount}</strong> indikator ter-override.` : ''}</div>`
      : `<div class="alert alert-info py-2 text-tiny"><i class="bi bi-info-circle"></i> Klik <strong>Edit</strong> untuk menyesuaikan redaksi indikator jenjang ${jenjang}. Klik ℹ️ untuk panduan penggalian data.${overrideCount ? ` <span class="badge bg-warning text-dark">${overrideCount} override aktif</span>` : ''}</div>`}
    <div id="instrumenBody">
    ${list.map(k => {
      const totalIndK = k.aspek.reduce((s, a) => s + a.indikator.length, 0);
      const meta = (window.PKKM_KOMPONEN_META || []).find(x => x.code === k.code);
      return `
      <div class="card mb-3 komponen-card">
        <div class="card-header">
          <strong>${k.no}. ${escapeHTML(k.label)}</strong>
          <span class="text-tiny text-muted ms-2">(${k.aspek.length} sub-aspek · ${totalIndK} indikator${editMode ? '' : ` · bobot default ${meta?.bobot_default ?? 20}%`})</span>
        </div>
        <div class="card-body p-0">
          ${k.aspek.map(a => `
            <div class="border-bottom">
              <div class="bg-light px-3 py-2">
                <strong>${escapeHTML(a.kode)}</strong> · ${escapeHTML(a.unsur || '')}
                <span class="text-tiny text-muted ms-2">(${a.indikator.length} indikator)</span>
              </div>
              <table class="table mb-0 table-sm">
                <tbody>
                  ${a.indikator.map(ind => {
                    const id = `${k.code}_${a.kode}_${ind.no}`;
                    return `<tr>
                      <td class="text-center text-muted" width="60" style="vertical-align:top">${a.kode}.${ind.no}</td>
                      ${editMode ? editCell(id, ind, jenjang) : readCell(id, ind, jenjang)}
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>`).join('')}
        </div>
      </div>`;
    }).join('')}
    </div>
    <div class="text-tiny text-muted">
      Sumber: Aplikasi PKKM Excel v.110820 (Sarjono &amp; Ida Syam, Pengawas Kemenag Lamongan). Skor 1=Kurang, 2=Cukup, 3=Baik, 4=Amat Baik. Bobot komponen dapat diubah di <a href="#/pengaturan">Pengaturan</a>.
    </div>`;

    // Listener ditempel ke elemen yang dibuat ulang tiap draw (tidak menumpuk).
    $('#instrumenBody', root).addEventListener('input', () => { dirty = true; });
    $('#instrumenJenjang', root)?.addEventListener('change', (ev) => {
      if (dirty && editMode && !confirmAction('Perubahan yang belum disimpan akan hilang. Lanjutkan pindah jenjang?')) {
        ev.target.value = jenjang; return;
      }
      window.__instrumenJenjang = ev.target.value;
      window.__instrumenEdit = false;
      dirty = false;
      draw();
    });
    $('#btnEditInstrumen', root)?.addEventListener('click', () => {
      if (editMode && dirty && !confirmAction('Keluar dari mode edit tanpa menyimpan?')) return;
      window.__instrumenEdit = !editMode;
      dirty = false;
      draw();
    });
    $('#btnFormulirInstrumen', root)?.addEventListener('click', () => {
      if (!window.InstrumenPDF) { toast('Modul PDF belum termuat. Hard refresh (Ctrl+Shift+R) lalu coba lagi.', 'error'); return; }
      try {
        window.InstrumenPDF.download(jenjang, { mode: 'formulir' });
        toast('Formulir penilaian jenjang ' + jenjang + ' sedang diunduh...');
      } catch (e) {
        toast('Gagal membuat PDF: ' + (e.message || e), 'error');
      }
    });
    $('#btnDownloadInstrumenPdf', root)?.addEventListener('click', () => {
      if (!window.InstrumenPDF) { toast('Modul PDF belum termuat. Hard refresh (Ctrl+Shift+R) lalu coba lagi.', 'error'); return; }
      try {
        window.InstrumenPDF.download(jenjang, {});
        toast('PDF instrumen jenjang ' + jenjang + ' sedang diunduh...');
      } catch (e) {
        toast('Gagal membuat PDF: ' + (e.message || e), 'error');
      }
    });
    $('#btnSimpanInstrumen', root)?.addEventListener('click', () => {
      if (!window.InstrumenOverride) { toast('Modul penyimpanan belum siap. Refresh halaman.', 'error'); return; }
      if (!editMode) { toast('Klik Edit terlebih dahulu untuk mengubah instrumen.', 'info'); return; }
      const map = {};
      root.querySelectorAll('#instrumenBody [data-edit-id]').forEach(el => {
        const id = el.dataset.editId, field = el.dataset.editField;
        if (!id || !field) return;
        map[id] = map[id] || {};
        if (field.indexOf('rubrik.') === 0) {
          const v = field.split('.')[1];
          map[id].rubrik = map[id].rubrik || {};
          map[id].rubrik[v] = el.value;
        } else {
          map[id][field] = el.value;
        }
      });
      const n = Object.keys(map).length;
      for (const id of Object.keys(map)) window.InstrumenOverride.set(jenjang + ':' + id, map[id]);
      dirty = false;
      toast(`Tersimpan: ${n} indikator (jenjang ${jenjang}).`);
      draw();
    });
    $('#instrumenBody', root).addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-action="open-penggalian"]');
      if (b) { ev.preventDefault(); openPenggalianModal(b.dataset.indikatorId || b.dataset.aspekId); return; }
      const rst = ev.target.closest('[data-action="reset-override"]');
      if (rst) {
        ev.preventDefault();
        const id = rst.dataset.indikatorId;
        if (window.InstrumenOverride && confirmAction('Kembalikan indikator ini ke redaksi bawaan?')) {
          window.InstrumenOverride.remove(jenjang + ':' + id);
          toast('Override indikator dihapus.');
          draw();
        }
      }
    });
  }

  draw();
});

// --- Instrumen PDF: unduh instrumen / formulir penilaian per jenjang -------
route('#/instrumen-pdf', (root) => {
  const JENJANG = (window.PKKM_JENJANG || ['MI', 'MTs', 'MA', 'RA']);
  const KAMAD = (window.Kamad ? Kamad.list() : []);
  const TYPES = (window.PKKM_PERIODE_TYPES || []);

  const rows = JENJANG.map(j => {
    const c = (window.InstrumenPDF ? window.InstrumenPDF.countsFor(j, null) : { komponen: '-', aspek: '-', indikator: '-' });
    const cGtk = (window.InstrumenPDF ? window.InstrumenPDF.countsFor(j, 'gtk') : c);
    return `
      <tr>
        <td><strong>${j}</strong><div class="text-tiny text-muted">${escapeHTML((window.InstrumenPDF?.JENJANG_LABEL || {})[j] || j)}</div></td>
        <td class="text-tiny">${c.aspek} sub-aspek<br>${c.indikator} indikator</td>
        <td class="text-tiny">${cGtk.indikator} indikator</td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-success" data-pdf-jenjang="${j}" data-pdf-role="" data-pdf-mode="instrumen"><i class="bi bi-file-earmark-pdf"></i> Pengawas</button>
          <button class="btn btn-sm btn-outline-primary" data-pdf-jenjang="${j}" data-pdf-role="gtk" data-pdf-mode="instrumen"><i class="bi bi-file-earmark-pdf"></i> Guru/Tendik</button>
        </td>
      </tr>`;
  }).join('');

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h5><i class="bi bi-file-earmark-pdf"></i> Download PDF Instrumen PKKM</h5>
        <span class="page-header-sub">Formulir penilaian manual (kotak centang) + instrumen lengkap per jenjang</span>
      </div>
      <div class="d-flex gap-2 align-items-center">
        <button class="btn btn-sm btn-outline-primary" id="btnEditInstrumenDariSini">
          <i class="bi bi-pencil-square"></i> Edit Instrumen
        </button>
      </div>
    </div>

    <div class="card mb-3 border-success">
      <div class="card-header bg-success-subtle"><strong><i class="bi bi-check2-square"></i> Formulir Penilaian Manual (untuk dicentang)</strong></div>
      <div class="card-body">
        <p class="text-tiny text-muted mb-3">
          Cetak formulir ini untuk penilaian di lapangan. Pengawas memberi <strong>tanda centang (\u2713)</strong> pada kotak skor 1 / 2 / 3 / 4,
          lalu hasilnya diinput ke aplikasi PKKM. Kolom skor <strong>sengaja dikosongkan</strong>.
        </p>
        <form id="frmFormulirPdf" class="row g-2 align-items-end">
          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Jenjang</label>
            <select class="form-select form-select-sm" name="jenjang">
              ${JENJANG.map(j => `<option value="${j}">${j}</option>`).join('')}
            </select>
          </div>
          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Penilai</label>
            <select class="form-select form-select-sm" name="role_code">
              ${(window.PKKM_ROLES || []).map(r => `<option value="${r.code}" data-instrumen="${r.instrumen}">${escapeHTML(r.label)}</option>`).join('')}
            </select>
          </div>
          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Kepala Madrasah (opsional)</label>
            <select class="form-select form-select-sm" name="kamad_id">
              <option value="">-- kosongkan (diisi tangan) --</option>
              ${KAMAD.map(k => `<option value="${k.id}">${escapeHTML(k.nama || '')} - ${escapeHTML(k.nama_madrasah || '')}</option>`).join('')}
            </select>
          </div>
          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Periode (opsional)</label>
            <select class="form-select form-select-sm" name="periode_label">
              <option value="">-- kosongkan --</option>
              ${TYPES.map(t => `<option value="${escapeHTML(t.label)}">${escapeHTML(t.label)}</option>`).join('')}
            </select>
          </div>
          <div class="col-md-6">
            <label class="form-label text-tiny mb-1">Nama Penilai</label>
            <input type="text" class="form-control form-control-sm" name="penilai_nama"
              value="${escapeHTML((Meta.get('identitas_pengawas', {}) || {}).nama || '')}"
              placeholder="Nama lengkap penilai">
          </div>
          <div class="col-md-6">
            <label class="form-label text-tiny mb-1">NIP / NIY / NIK Penilai</label>
            <input type="text" class="form-control form-control-sm" name="penilai_nip"
              value="${escapeHTML((Meta.get('identitas_pengawas', {}) || {}).nip || '')}"
              placeholder="NIP / NIY / NIK penilai">
          </div>
          <div class="col-12">
            <div class="form-check form-check-inline">
              <input class="form-check-input" type="checkbox" id="chkCatatan" name="withNotes">
              <label class="form-check-label text-tiny" for="chkCatatan">Sertakan catatan kecil: data yang diharapkan &amp; fokus penggalian</label>
            </div>
          </div>
          <div class="col-12 mt-2">
            <button type="submit" class="btn btn-success"><i class="bi bi-file-earmark-pdf"></i> Download Formulir Penilaian</button>
          </div>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><strong><i class="bi bi-journal-text"></i> Instrumen Lengkap (indikator + data + bukti + rubrik)</strong></div>
      <div class="card-body p-0">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr><th width="140">Jenjang</th><th>Instrumen Pengawas</th><th>Instrumen Guru/Tendik</th><th class="text-end" width="300">Unduh PDF</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="text-tiny text-muted mt-2">
      Redaksi yang tercetak mengikuti hasil <strong>Edit Instrumen</strong> pada jenjang terkait (termasuk varian RA).
      Jika PDF gagal dibuat, lakukan hard refresh (Ctrl+Shift+R) agar pustaka jsPDF termuat.
    </div>`;

  $('#btnEditInstrumenDariSini', root)?.addEventListener('click', () => {
    window.location.hash = '#/instrumen';
  });

  $('#frmFormulirPdf', root)?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!window.InstrumenPDF) { toast('Modul PDF belum termuat. Hard refresh (Ctrl+Shift+R) lalu coba lagi.', 'error'); return; }
    const fd = new FormData(ev.target);
    const jenjang = fd.get('jenjang');
    const roleCode = fd.get('role_code');
    const roleInfo = (window.PKKM_ROLES || []).find(r => r.code === roleCode) || {};
    const withNotes = !!fd.get('withNotes');
    const kamadId = fd.get('kamad_id');
    const kamad = kamadId ? Kamad.get(Number(kamadId)) : null;
    const identity = {
      role_code: roleCode,
      role_label: roleInfo.label || '',
      penilai_nama: fd.get('penilai_nama') || '',
      penilai_nip: fd.get('penilai_nip') || '',
      penilai_jabatan: roleInfo.label || 'Pengawas Madrasah',
      kamad_nama: kamad ? (kamad.nama || '') : '',
      kamad_nip: kamad ? (kamad.nip || '') : '',
      kamad_madrasah: kamad ? (kamad.nama_madrasah || '') : '',
      kamad_nsm: kamad ? (kamad.nsm || '') : '',
      periode: fd.get('periode_label') || '',
    };
    try {
      window.InstrumenPDF.download(jenjang, { role: roleInfo.instrumen || null, mode: 'formulir', identity, withNotes });
      toast(`Formulir penilaian ${jenjang} (${roleInfo.label || roleCode}) sedang diunduh...`);
    } catch (e) {
      toast('Gagal membuat PDF: ' + (e.message || e), 'error');
    }
  });

  root.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-pdf-jenjang]');
    if (!btn) return;
    const jenjang = btn.dataset.pdfJenjang;
    const role = btn.dataset.pdfRole || null;
    if (!window.InstrumenPDF) { toast('Modul PDF belum termuat. Hard refresh (Ctrl+Shift+R) lalu coba lagi.', 'error'); return; }
    const label = role === 'gtk' ? 'Guru/Tendik' : 'Pengawas';
    btn.disabled = true;
    const oldHtml = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Menyiapkan...';
    setTimeout(() => {
      try {
        window.InstrumenPDF.download(jenjang, { role, mode: 'instrumen' });
        toast(`PDF instrumen ${jenjang} (${label}) sedang diunduh...`);
      } catch (e) {
        toast('Gagal membuat PDF: ' + (e.message || e), 'error');
      }
      btn.disabled = false;
      btn.innerHTML = oldHtml;
    }, 30);
  });
});

// --- Berita Acara & Daftar Hadir -------------------------------
route('#/berita-acara', (root) => {
  const periodeList = Periode.list();
  const kamadList = Kamad.list();

  if (kamadList.length === 0) {
    root.innerHTML = `<div class="alert alert-warning">Belum ada data Kepala Madrasah. Lengkapi dulu di menu <a href="#/kamad">Kamad</a>.</div>`;
    return;
  }
  if (periodeList.length === 0) {
    root.innerHTML = `<div class="alert alert-info">Belum ada periode. Buat dulu di menu <a href="#/penilaian">Penilaian</a>.</div>`;
    return;
  }

  const selPid = Number(location.hash.match(/[?&]p=(\d+)/)?.[1]) || periodeList[0].id;
  const selKid = Number(location.hash.match(/[?&]k=(\d+)/)?.[1]) || kamadList[0].id;
  const metaST = Meta.get('berita_acara', {}) || {};

  function opsiKamad(pid, kid) {
    return kamadList.map(k => {
      const adaSesi = Penilaian.forKamadPeriode(k.id, pid).length > 0;
      const tanda = adaSesi ? '' : ' (belum dinilai)';
      return `<option value="${k.id}" ${k.id === kid ? 'selected' : ''}>${escapeHTML(k.nama)} - ${escapeHTML(k.nama_madrasah || '-')}${tanda}</option>`;
    }).join('');
  }

  const periodeById = Object.fromEntries(periodeList.map(p => [p.id, p]));
  const perSekarang = periodeById[selPid];
  const jenisDefault = (perSekarang && perSekarang.type === 'tahun_4') ? '4tahunan' : 'tahunan';

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h5><i class="bi bi-file-earmark-text"></i> Berita Acara &amp; Daftar Hadir</h5>
        <span class="page-header-sub">Cetak berita acara pelaksanaan penilaian dan daftar hadir (Tahunan / 4 Tahunan)</span>
      </div>
    </div>

    <div class="alert alert-info text-tiny">
      Data madrasah, penilai, dan tanggal terisi <strong>otomatis</strong> dari aplikasi.
      Kolom yang belum ada datanya tetap bergaris titik agar bisa diisi tangan.
      Nomor dan tanggal surat tugas boleh dikosongkan bila belum ada.
    </div>

    <div class="card mb-3">
      <div class="card-body">
        <form id="frmBA" class="row g-2 align-items-end">
          <div class="col-md-5">
            <label class="form-label text-tiny mb-1">Periode</label>
            <select class="form-select form-select-sm" name="periode_id" id="baPeriode">
              ${periodeList.map(p => `<option value="${p.id}" ${p.id === selPid ? 'selected' : ''}>${escapeHTML(p.label)} (${escapeHTML(p.tahun)})</option>`).join('')}
            </select>
          </div>
          <div class="col-md-7">
            <label class="form-label text-tiny mb-1">Kepala Madrasah / Madrasah</label>
            <select class="form-select form-select-sm" name="kamad_id" id="baKamad">
              ${opsiKamad(selPid, selKid)}
            </select>
          </div>

          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Jenis</label>
            <select class="form-select form-select-sm" name="jenis" id="baJenis">
              <option value="tahunan" ${jenisDefault === 'tahunan' ? 'selected' : ''}>Tahunan</option>
              <option value="4tahunan" ${jenisDefault === '4tahunan' ? 'selected' : ''}>4 Tahunan</option>
            </select>
          </div>
          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Tanggal Pelaksanaan</label>
            <input type="date" class="form-control form-control-sm" name="tanggal" value="${escapeHTML((perSekarang && perSekarang.tanggal_penilaian) || '')}">
          </div>
          <div class="col-md-2">
            <label class="form-label text-tiny mb-1">Pukul Mulai</label>
            <input type="text" class="form-control form-control-sm" name="pukulMulai" placeholder="mis. 08.00" value="${escapeHTML(metaST.pukulMulai || '')}">
          </div>
          <div class="col-md-2">
            <label class="form-label text-tiny mb-1">Pukul Selesai</label>
            <input type="text" class="form-control form-control-sm" name="pukulSelesai" placeholder="mis. 12.00" value="${escapeHTML(metaST.pukulSelesai || '')}">
          </div>
          <div class="col-md-2">
            <label class="form-label text-tiny mb-1">Tahun</label>
            <input type="text" class="form-control form-control-sm" name="tahun" value="${escapeHTML((perSekarang && perSekarang.tahun) || new Date().getFullYear())}">
          </div>

          <div class="col-md-6">
            <label class="form-label text-tiny mb-1">Nomor Surat Tugas <span class="text-muted">(opsional, disimpan)</span></label>
            <input type="text" class="form-control form-control-sm" name="nomorSuratTugas" placeholder="Kosongkan bila belum ada" value="${escapeHTML(metaST.nomorSuratTugas || '')}">
          </div>
          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Tanggal Surat Tugas</label>
            <input type="date" class="form-control form-control-sm" name="tanggalSuratTugas" value="${escapeHTML(metaST.tanggalSuratTugas || '')}">
          </div>
          <div class="col-md-3">
            <label class="form-label text-tiny mb-1">Kabupaten/Kota</label>
            <input type="text" class="form-control form-control-sm" name="kabupaten_override" value="${escapeHTML(Meta.kab())}" title="Kosongkan untuk memakai pengaturan aplikasi">
          </div>

          <div class="col-12"><hr class="my-2"></div>
          <div class="col-md-6">
            <label class="form-label text-tiny mb-1">Penilai 1 <span class="text-muted">(boleh dikosongkan, otomatis dari data penilaian bila ada)</span></label>
            <input type="text" class="form-control form-control-sm" name="penilai1_nama" id="baPen1Nama" placeholder="Nama lengkap dan gelar" value="${escapeHTML(metaST.penilai1_nama || '')}">
          </div>
          <div class="col-md-6">
            <label class="form-label text-tiny mb-1">NIP Penilai 1</label>
            <input type="text" class="form-control form-control-sm" name="penilai1_nip" id="baPen1Nip" placeholder="NIP" value="${escapeHTML(metaST.penilai1_nip || '')}">
          </div>
          <div class="col-md-6 mt-2">
            <label class="form-label text-tiny mb-1">Penilai 2 <span class="text-muted">(boleh dikosongkan)</span></label>
            <input type="text" class="form-control form-control-sm" name="penilai2_nama" id="baPen2Nama" placeholder="Nama lengkap dan gelar" value="${escapeHTML(metaST.penilai2_nama || '')}">
          </div>
          <div class="col-md-6 mt-2">
            <label class="form-label text-tiny mb-1">NIP Penilai 2</label>
            <input type="text" class="form-control form-control-sm" name="penilai2_nip" id="baPen2Nip" placeholder="NIP" value="${escapeHTML(metaST.penilai2_nip || '')}">
          </div>

          <div class="col-12 mt-3">
            <button type="button" class="btn btn-danger btn-sm" id="btnBaPdf"><i class="bi bi-file-earmark-pdf"></i> Unduh PDF</button>
            <button type="button" class="btn btn-primary btn-sm" id="btnBaWord"><i class="bi bi-file-earmark-word"></i> Unduh Word</button>
            <span id="baStatus" class="text-tiny ms-2"></span>
          </div>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><strong><i class="bi bi-eye"></i> Pratinjau Isi</strong></div>
      <div class="card-body" id="baPratinjau"></div>
    </div>

    <div class="text-tiny text-muted mt-2">
      Dokumen terdiri atas <strong>2 halaman</strong>: Berita Acara dan Daftar Hadir.
      Versi Word dibuat dalam format <code>.doc</code> agar bisa langsung diedit dan ditandatangani.
    </div>`;

  function bacaForm() {
    const f = $('#frmBA', root);
    const fd = new FormData(f);
    return {
      periode_id: Number(fd.get('periode_id')),
      kamad_id: Number(fd.get('kamad_id')),
      jenis: fd.get('jenis'),
      tanggal: fd.get('tanggal'),
      pukulMulai: fd.get('pukulMulai'),
      pukulSelesai: fd.get('pukulSelesai'),
      tahun: fd.get('tahun'),
      nomorSuratTugas: fd.get('nomorSuratTugas'),
      tanggalSuratTugas: fd.get('tanggalSuratTugas'),
      kabupaten_override: fd.get('kabupaten_override'),
      penilai1_nama: (fd.get('penilai1_nama') || '').trim(),
      penilai1_nip: (fd.get('penilai1_nip') || '').trim(),
      penilai2_nama: (fd.get('penilai2_nama') || '').trim(),
      penilai2_nip: (fd.get('penilai2_nip') || '').trim(),
    };
  }

  function bangunData(opt) {
    const f = bacaForm();
    const pen = Penilaian.byKamadPeriodeRole(f.kamad_id, f.periode_id, 'pengawas_1')
      || Penilaian.byKamadPeriode(f.kamad_id, f.periode_id);
    const opts = {
      jenis: f.jenis,
      tanggal: f.tanggal,
      nomorSuratTugas: f.nomorSuratTugas,
      tanggalSuratTugas: f.tanggalSuratTugas,
      pukulMulai: f.pukulMulai,
      pukulSelesai: f.pukulSelesai,
      tahun: f.tahun,
      penilai1_nama: f.penilai1_nama,
      penilai1_nip: f.penilai1_nip,
      penilai2_nama: f.penilai2_nama,
      penilai2_nip: f.penilai2_nip,
    };
    // Bila penilaian belum dibuat, dokumen tetap bisa dicetak dengan data
    // madrasah + identitas pengawas dari Pengaturan (sisanya bergaris titik).
    const d = pen
      ? window.BeritaAcara.kumpulkan(pen.id, opts)
      : window.BeritaAcara.kumpulkanKosong(f.kamad_id, f.periode_id, opts);
    // Isian manual Penilai 1 / 2 menimpa hasil otomatis.
    if (f.penilai1_nama) d.penilai1.nama = f.penilai1_nama;
    if (f.penilai1_nip) d.penilai1.nip = f.penilai1_nip;
    if (f.penilai2_nama) d.penilai2.nama = f.penilai2_nama;
    if (f.penilai2_nip) d.penilai2.nip = f.penilai2_nip;
    if (f.tahun) d.tahun = f.tahun;
    if (f.kabupaten_override) d.kamad.kabupaten = f.kabupaten_override;
    // Simpan preferensi yang sifatnya umum (bukan per madrasah).
    if (!opt || !opt.janganSimpan) {
      Meta.set('berita_acara', {
        nomorSuratTugas: f.nomorSuratTugas || '',
        tanggalSuratTugas: f.tanggalSuratTugas || '',
        pukulMulai: f.pukulMulai || '',
        pukulSelesai: f.pukulSelesai || '',
        penilai1_nama: f.penilai1_nama || '',
        penilai1_nip: f.penilai1_nip || '',
        penilai2_nama: f.penilai2_nama || '',
        penilai2_nip: f.penilai2_nip || '',
      });
      if (f.kabupaten_override && f.kabupaten_override.trim()) Meta.setKab(f.kabupaten_override.trim());
    }
    return d;
  }

  function gambarPratinjau() {
    const host = $('#baPratinjau', root);
    if (!host) return;
    let d;
    try {
      d = bangunData({ janganSimpan: true });
    } catch (e) {
      host.innerHTML = `<div class="alert alert-warning mb-0">${escapeHTML(e.message || String(e))}</div>`;
      return;
    }
    const is4 = d.jenis === '4tahunan';
    const ttdNama = [
      { j: 'Kepala Madrasah', n: d.kamad.nama, nip: d.kamad.nip },
      ...(is4
        ? [{ j: 'Wakil Tim Penilai / Penilai 1', n: d.penilai1.nama, nip: d.penilai1.nip }]
        : [
            { j: 'Penilai 1', n: d.penilai1.nama, nip: d.penilai1.nip },
            { j: 'Penilai 2', n: d.penilai2.nama, nip: d.penilai2.nip },
          ]),
    ];
    const minus = (v, n) => escapeHTML(v || '.'.repeat(n));
    host.innerHTML = `
      <div class="text-tiny">
        <div class="mb-2"><span class="badge bg-${is4 ? 'primary' : 'success'}">${is4 ? 'PKKM 4 TAHUNAN' : 'PKKM TAHUNAN'}</span>
          <span class="text-muted ms-2">${escapeHTML(d.periodeLabel || '')}</span></div>
        <table class="table table-sm table-borderless mb-2" style="max-width:640px">
          <tr><td width="180">Nama Madrasah</td><td>: ${minus(d.kamad.madrasah, 40)}</td></tr>
          <tr><td>NSM / NPSN</td><td>: ${minus(d.kamad.nsm, 20)} / ${minus(d.kamad.npsn, 16)}</td></tr>
          <tr><td>Alamat</td><td>: ${minus(d.kamad.alamat, 40)}</td></tr>
          <tr><td>Kecamatan</td><td>: ${minus(d.kamad.kecamatan, 30)}</td></tr>
          <tr><td>Kabupaten</td><td>: ${minus(d.kamad.kabupaten, 30)}</td></tr>
          <tr><td>Nama Kepala Madrasah</td><td>: ${minus(d.kamad.nama, 30)}</td></tr>
          <tr><td>Tanggal Pelaksanaan</td><td>: ${minus(d.tanggal, 24)}</td></tr>
          <tr><td>Nomor Surat Tugas</td><td>: ${minus(d.nomorSuratTugas, 30)}</td></tr>
        </table>
        <div class="fw-semibold mb-1">Penandatangan</div>
        <ul class="mb-0">
          ${ttdNama.map(x => `<li>${escapeHTML(x.j)}: <strong>${minus(x.n, 26)}</strong>${x.nip ? ' (NIP ' + escapeHTML(x.nip) + ')' : ''}</li>`).join('')}
        </ul>
      </div>`;
  }

  $('#baPeriode', root)?.addEventListener('change', (ev) => {
    const pid = Number(ev.target.value);
    const kid = Number($('#baKamad', root).value);
    $('#baKamad', root).innerHTML = opsiKamad(pid, kid);
    const per = periodeById[pid];
    $('#baJenis', root).value = (per && per.type === 'tahun_4') ? '4tahunan' : 'tahunan';
    const inpTanggal = $('input[name="tanggal"]', root);
    if (inpTanggal) inpTanggal.value = (per && per.tanggal_penilaian) || '';
    const inpTahun = $('input[name="tahun"]', root);
    if (inpTahun) inpTahun.value = (per && per.tahun) || new Date().getFullYear();
    gambarPratinjau();
  });
  $('#baKamad', root)?.addEventListener('change', (ev) => {
    // Isi otomatis kolom Penilai dari sesi penilaian madrasah terpilih,
    // tapi jangan timpa isian manual yang sudah diketik pengguna.
    const pid = Number($('#baPeriode', root).value);
    const kid = Number(ev.target.value);
    const sesi = Penilaian.forKamadPeriode(kid, pid) || [];
    const cari = (role) => sesi.find(s => s.role === role);
    const set = (sel, nilai) => {
      const el = $(sel, root);
      if (el && nilai) el.placeholder = nilai;
    };
    const s1 = cari('pengawas_1'), s2 = cari('pengawas_2');
    set('#baPen1Nama', s1 && s1.penilai_nama);
    set('#baPen1Nip', s1 && s1.penilai_nip);
    set('#baPen2Nama', s2 && s2.penilai_nama);
    set('#baPen2Nip', s2 && s2.penilai_nip);
    gambarPratinjau();
  });
  $('#baJenis', root)?.addEventListener('change', gambarPratinjau);
  root.addEventListener('input', (ev) => {
    if (ev.target.closest('#frmBA') && /^penilai[12]_/.test(ev.target.name || '')) gambarPratinjau();
  });
  root.addEventListener('change', (ev) => {
    if (ev.target.closest('#frmBA') && ev.target.type === 'date') gambarPratinjau();
  });

  function buat(ext, mode) {
    const st = $('#baStatus', root);
    if (!window.BeritaAcara) { toast('Modul Berita Acara belum termuat. Hard refresh (Ctrl+Shift+R) lalu coba lagi.', 'error'); return; }
    let d;
    try {
      d = bangunData();
    } catch (e) {
      toast(e.message || String(e), 'error');
      if (st) st.textContent = '';
      return;
    }
    try {
      if (mode === 'word') window.BeritaAcara.unduhWord(d);
      else window.BeritaAcara.unduhPDF(d);
      toast(`Berita Acara ${d.jenis === '4tahunan' ? '4 Tahunan' : 'Tahunan'} (${ext.toUpperCase()}) sedang diunduh...`);
      if (st) st.textContent = 'Berkas ' + ext.toUpperCase() + ' dibuat: ' + window.BeritaAcara.namaBerkas(d, ext);
      gambarPratinjau();
    } catch (e) {
      toast('Gagal membuat berkas: ' + (e.message || e), 'error');
    }
  }

  $('#btnBaPdf', root)?.addEventListener('click', () => buat('pdf', 'pdf'));
  $('#btnBaWord', root)?.addEventListener('click', () => buat('doc', 'word'));

  gambarPratinjau();
});

// --- Analisis PKB (Pengembangan Keprofesian Berkelanjutan) ----
const PKB_UNSUR = [
  { code: 'pengembangan_diri', label: 'Pengembangan Diri', jenis: ['Diklat', 'Good Practice', 'Pengembangan Madrasah', 'Kegiatan Kolektif', 'Kajian dan Penelitian Tindakan', 'Pembelajaran Mandiri', 'Pembimbingan/Mentoring'] },
  { code: 'publikasi_ilmiah',  label: 'Publikasi Ilmiah',  jenis: ['Karya Ilmiah', 'Karya Populer', 'Pemakalah/Narasumber'] },
  { code: 'karya_inovatif',    label: 'Karya Inovatif',    jenis: ['Buku, Bahan Diklat, dan Pedoman KM', 'Standar MSDM (buku pedoman/modul)', 'Metode atau Teknologi Kepemimpinan/Manajemen'] },
];

// Mapping default unsur+jenis+kegiatan PKB berdasarkan komponen + sub-aspek
function suggestPKBForSubAspek(komponen_code, sub_aspek_kode, sub_aspek_unsur) {
  const unsur = (sub_aspek_unsur || '').toLowerCase();
  // Default mapping per komponen
  const presetByKomponen = {
    PM: { unsur: 'pengembangan_diri', jenis: 'Pengembangan Madrasah' },
    MJ: { unsur: 'pengembangan_diri', jenis: 'Diklat' },
    KW: { unsur: 'karya_inovatif',    jenis: 'Metode atau Teknologi Kepemimpinan/Manajemen' },
    SP: { unsur: 'pengembangan_diri', jenis: 'Pembimbingan/Mentoring' },
    HK: { unsur: 'publikasi_ilmiah',  jenis: 'Karya Ilmiah' },
  };
  const preset = presetByKomponen[komponen_code] || { unsur: 'pengembangan_diri', jenis: 'Diklat' };

  // Override khusus berdasarkan kata kunci di unsur sub-aspek
  let overrideJenis = null;
  if (/pembelajaran|kurikulum/.test(unsur)) overrideJenis = 'Diklat';
  else if (/supervisi/.test(unsur)) overrideJenis = 'Pembimbingan/Mentoring';
  else if (/manajemen|administrasi|sim|informasi/.test(unsur)) overrideJenis = 'Diklat';
  else if (/kewirausahaan|inovasi/.test(unsur)) overrideJenis = 'Metode atau Teknologi Kepemimpinan/Manajemen';
  else if (/kepemimpinan|kompetensi/.test(unsur)) overrideJenis = 'Pengembangan Madrasah';
  else if (/penelitian|kajian/.test(unsur)) overrideJenis = 'Kajian dan Penelitian Tindakan';
  else if (/publikasi|karya|tulis/.test(unsur)) overrideJenis = 'Karya Ilmiah';
  else if (/komite|hubungan|masyarakat/.test(unsur)) overrideJenis = 'Kegiatan Kolektif';

  if (overrideJenis) {
    // Adjust unsur kalau jenis baru tidak cocok dengan unsur preset
    const findUnsur = PKB_UNSUR.find(u => u.jenis.includes(overrideJenis));
    if (findUnsur) preset.unsur = findUnsur.code;
    preset.jenis = overrideJenis;
  }

  // Generate kegiatan otomatis
  const kegiatan = `Diklat / Bimtek / Pelatihan tentang ${sub_aspek_unsur || 'aspek terkait'}`;
  return { unsur_pkb: preset.unsur, jenis_pkb: preset.jenis, kegiatan_pkb: kegiatan };
}

function openPilihKamadPKB() {
  const kamadList = Kamad.list();
  const periodeList = Periode.listForKamad(kamadList[0]?.id);
  if (!kamadList.length) { toast('Tambahkan kepala madrasah dulu.', 'error'); return; }
  const html = `
    <div class="modal fade" id="pilihPkbModal" tabindex="-1">
      <div class="modal-dialog">
        <div class="modal-content">
          <form id="pilihPkbForm">
            <div class="modal-header">
              <h5 class="modal-title"><i class="bi bi-mortarboard"></i> Buka Analisis PKB</h5>
              <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
            </div>
            <div class="modal-body">
              <div class="mb-2">
                <label class="form-label text-tiny" for="pilihPkbKamad">Madrasah / Kepala Madrasah</label>
                <select class="form-select" id="pilihPkbKamad" name="kamad_id" required>
                  ${kamadList.map(k => `<option value="${k.id}">${escapeHTML(k.nama)} · ${escapeHTML(k.nama_madrasah||'-')}</option>`).join('')}
                </select>
              </div>
              <div class="mb-2">
                <label class="form-label text-tiny" for="pilihPkbPeriode">Periode</label>
                <select class="form-select" id="pilihPkbPeriode" name="periode_id" required>
                  ${periodeList.map(p => `<option value="${p.id}">${escapeHTML(p.label)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-light" data-bs-dismiss="modal">Batal</button>
              <button type="submit" class="btn btn-primary">Lanjut</button>
            </div>
          </form>
        </div>
      </div>
    </div>`;
  let host = document.getElementById('pilihPkbModalHost');
  if (!host) { host = document.createElement('div'); host.id = 'pilihPkbModalHost'; document.body.appendChild(host); }
  host.innerHTML = html;
  const m = new bootstrap.Modal(document.getElementById('pilihPkbModal'));
  const kamadSelect = document.getElementById('pilihPkbKamad');
  const periodeSelect = document.getElementById('pilihPkbPeriode');
  const updatePeriode = () => {
    const periods = Periode.listForKamad(Number(kamadSelect.value));
    periodeSelect.innerHTML = periods.map(p => `<option value="${p.id}">${escapeHTML(p.label)}${p.kamad_id == null ? ' — Bersama' : ''}</option>`).join('') || '<option value="">Belum ada periode — buat di menu Penilaian</option>';
    document.querySelector('#pilihPkbForm [type="submit"]').disabled = !periods.length;
  };
  kamadSelect.addEventListener('change', updatePeriode);
  updatePeriode();
  m.show();
  document.getElementById('pilihPkbForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    if (!Periode.listForKamad(Number(fd.get('kamad_id'))).some(p => p.id === Number(fd.get('periode_id')))) return;
    m.hide();
    navigate(`#/pkb/${fd.get('kamad_id')}/${fd.get('periode_id')}`);
  });
}

// --- Cetak dokumen Analisis PKB (Pengembangan Keprofesian Berkelanjutan) ---
const PKB_BULAN = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];

function pkbTanggalIndonesia(iso) {
  const s = String(iso || '').slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s || '-';
  return `${Number(m[3])} ${PKB_BULAN[Number(m[2]) - 1]} ${m[1]}`;
}

// Bangun dokumen cetak untuk daftar PKB terpilih.
// groups: [{ kamad, periode, items: [] }]
function buildPKBPrintHTML(groups, options = {}) {
  const kab = (window.Meta && typeof Meta.kab === 'function') ? Meta.kab('') : '';
  const pengawas = (typeof Meta.pengawas === 'function') ? Meta.pengawas() : ((Meta.get('identitas_pengawas', {}) || {}));
  const pokjawas = (typeof Meta.pokjawas === 'function') ? Meta.pokjawas() : (Meta.get('identitas_ketua_pokjawas', { nama: '', nip: '' }) || {});
  const tempat = (typeof Meta.tempat === 'function') ? Meta.tempat('') : (Meta.get('lokasi_ttd', '') || kab);
  // Bila Pengawas Bina merangkap Ketua Pokjawas (nama sama), blok tanda tangan
  // cukup satu kolom agar tidak muncul tanda tangan ganda.
  const penyusunSama = (typeof Meta.penyusunSama === 'function') ? Meta.penyusunSama() : false;
  const hariIni = pkbTanggalIndonesia(nowLocal().slice(0, 10));

  const unsurLabel = (code) => (PKB_UNSUR.find(u => u.code === code)?.label || code || '-');

  const halaman = groups.map(g => {
    const k = g.kamad || {};
    const p = g.periode || {};
    const tgl = pkbTanggalIndonesia(p.tanggal_penilaian || '');
    const items = (g.items || []).slice().sort((a,b) => (a.prioritas||99) - (b.prioritas||99));

    const rows = items.map(it => {
      const sebutan = window.getPKKMSebutan(it.nilai);
      return `<tr>
        <td class="text-center">${it.prioritas || '-'}</td>
        <td>${escapeHTML(it.sub_aspek_kode || '-')}<div style="font-size:8.5pt">${escapeHTML(it.sub_aspek_unsur || '-')}</div></td>
        <td>${escapeHTML(it.komponen_label || '-')}</td>
        <td class="text-center">${fmtNilai(it.nilai)}${sebutan ? `<div style="font-size:8.5pt">${escapeHTML(sebutan.label)}</div>` : ''}</td>
        <td>${escapeHTML(unsurLabel(it.unsur_pkb))}</td>
        <td>${escapeHTML(it.jenis_pkb || '-')}</td>
        <td>${escapeHTML(it.kegiatan_pkb || '-')}</td>
        <td>${escapeHTML(it.catatan || '-')}</td>
      </tr>`;
    }).join('') || `<tr><td colspan="8" class="text-center"><em>Belum ada prioritas PKB.</em></td></tr>`;

    return `<div class="pkb-print-page" style="page-break-after: always;">
      <div class="pkb-kop">
        <div class="k1">KEMENTERIAN AGAMA REPUBLIK INDONESIA</div>
        <div class="k2">KANTOR KEMENTERIAN AGAMA KABUPATEN ${escapeHTML(String(kab).toUpperCase())}</div>
        <div class="k3">POKJAWAS MADRASAH</div>
      </div>
      <h4>${options.kabupaten ? 'Prioritas PKB Kabupaten' : 'Rencana Pengembangan Keprofesian Berkelanjutan (PKB)'}</h4>
      ${options.kabupaten ? `<div class="pkb-sub">Filter: ${escapeHTML(options.label)} · ${groups.length} pasangan madrasah / periode<br>Lingkup: data lokal / akun aktif pada perangkat ini, bukan seluruh pengguna server.</div>` : ''}
      <div class="pkb-sub">Berdasarkan Hasil Penilaian Kinerja Kepala Madrasah (PKKM)</div>
      <table class="pkb-id">
        <tr>
          <td width="18%">Nama Kepala Madrasah</td><td width="32%">: ${escapeHTML(k.nama || '-')}</td>
          <td width="16%">Periode</td><td>: ${escapeHTML(p.label || '-')}</td>
        </tr>
        <tr>
          <td>NIP</td><td>: ${escapeHTML(k.nip || '-')}</td>
          <td>Tanggal Penilaian</td><td>: ${escapeHTML(tgl)}</td>
        </tr>
        <tr>
          <td>Madrasah</td><td>: ${escapeHTML(k.nama_madrasah || '-')} (${escapeHTML(k.jenjang || '-')})</td>
          <td>KKM / Wilayah</td><td>: ${escapeHTML(k.kkma || '-')}</td>
        </tr>
        <tr>
          <td>NSM</td><td>: ${escapeHTML(k.nsm || '-')}</td>
          <td>Kecamatan</td><td>: ${escapeHTML(k.kecamatan || '-')}</td>
        </tr>
      </table>

      <table class="pkb-t">
        <thead>
          ${options.kabupaten ? `<tr><th colspan="8" class="pkb-repeat-context">${escapeHTML(k.kkma || '-')} · ${escapeHTML(k.nama_madrasah || '-')} · Kepala: ${escapeHTML(k.nama || '-')} · ${escapeHTML(p.label || '-')} · ${g.tahunKe ? `Tahun ke ${g.tahunKe}` : 'Tahun siklus belum terpetakan'}</th></tr>` : ''}
          <tr>
            <th width="3%">No</th>
            <th width="14%">Sub-Aspek Prioritas</th>
            <th width="11%">Komponen</th>
            <th width="6%">Nilai</th>
            <th width="11%">Unsur PKB</th>
            <th width="12%">Jenis PKB</th>
            <th width="23%">Kegiatan PKB</th>
            <th width="20%">Catatan / Target</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>

      ${options.kabupaten ? `<div class="pkb-note">${g.legacy ? 'Data lama tanpa nilai penilaian: maksimal 3 rencana tersimpan menurut urutan prioritas, bukan hasil hitung nilai terendah.' : 'Hasil hitung terkini: maksimal 3 sub-aspek terendah per madrasah dan periode; rincian PKB tersimpan digabung hanya untuk sub-aspek yang terpilih.'} Dokumen ini tidak mengubah rencana tersimpan.</div>` : ''}
      ${!options.kabupaten ? `<div class="pkb-note">Catatan: Daftar di atas disusun dari 3 sub-aspek dengan nilai terendah dari seluruh komponen hasil PKKM, sebagai dasar penetapan kegiatan pengembangan keprofesian berkelanjutan sesuai PMA Nomor 38 Tahun 2018.</div>` : ''}
    </div>
`;
  }).join('');

  return `<div class="pkb-print-doc">${halaman}</div>`;
}

// Cetak dokumen PKB. groups opsional; bila kosong dipakai seluruh PKB tersimpan.
function cetakPKB(groups, options = {}) {
  let list = groups;
  if (!list) {
    const all = window.PKB.list();
    const map = {};
    for (const p of all) {
      const key = `${p.kamad_id}_${p.periode_id}`;
      if (!map[key]) map[key] = { kamad_id: p.kamad_id, periode_id: p.periode_id, items: [] };
      map[key].items.push(p);
    }
    list = Object.values(map).map(g => ({
      kamad: Kamad.get(g.kamad_id),
      periode: Periode.get(g.periode_id),
      items: g.items,
    }));
  }
  if (!list.length) { toast('Belum ada data PKB untuk dicetak.', 'error'); return; }

  const lama = document.querySelector('.pkb-print-doc');
  if (lama) lama.remove();
  const wrap = document.createElement('div');
  wrap.innerHTML = buildPKBPrintHTML(list, options);
  document.body.appendChild(wrap.firstElementChild);

  // Ukuran kertas ditetapkan lewat <style> dinamis agar konsisten di semua browser
  // (aturan @page di stylesheet utama tidak boleh mengubah cetakan modul lain).
  const st = document.createElement('style');
  st.id = 'pkbPrintPageRule';
  st.textContent = '@media print { @page { size: A4 landscape; margin: 1cm; } }';
  document.head.appendChild(st);

  document.body.classList.add('pkb-printing');

  const bersih = () => {
    document.body.classList.remove('pkb-printing');
    const el = document.querySelector('.pkb-print-doc');
    if (el) el.remove();
    const s = document.getElementById('pkbPrintPageRule');
    if (s) s.remove();
    window.removeEventListener('afterprint', bersih);
  };
  window.addEventListener('afterprint', bersih);
  setTimeout(() => {
    window.print();
    setTimeout(bersih, 1500);
  }, 60);
}

window.cetakPKB = cetakPKB;
window.buildPKBPrintHTML = buildPKBPrintHTML;

route('#/pkb', (root) => {
  const kamads = Kamad.list();
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const selected = kamads.find(k => k.id === Number(params.get('k'))) || kamads[0];
  const periods = selected ? Periode.listForKamad(selected.id) : [];
  root.innerHTML = `
    <div class="page-header flex-wrap gap-2"><div>
      <h5><i class="bi bi-mortarboard"></i> PKB per Madrasah</h5>
      <div class="page-header-sub">Pengembangan Keprofesian Berkelanjutan</div>
    </div><a href="#/rekap-pkb-kkm" class="btn btn-sm btn-outline-light">Rekap PKB KKM</a></div>
    <div class="alert alert-info py-2">Pilih madrasah dan periode untuk mengisi unsur, jenis, kegiatan PKB, serta catatan / target. Prioritas dapat diambil dari hasil penilaian atau ditambahkan manual dari sub-aspek instrumen.</div>
    ${!selected ? '<div class="alert alert-warning">Belum ada madrasah. Tambahkan data di menu <a href="#/kamad">Kamad</a> terlebih dahulu.</div>' : `
    <div class="card mb-3"><div class="card-body">
      <label for="pkbMadrasah" class="form-label">Madrasah / Kepala Madrasah</label>
      <select id="pkbMadrasah" class="form-select">${kamads.map(k => `<option value="${k.id}" ${k.id === selected.id ? 'selected' : ''}>${escapeHTML(k.nama_madrasah || '-')} — ${escapeHTML(k.nama)}</option>`).join('')}</select>
      <div class="form-text">Data disimpan terpisah untuk setiap kepala madrasah dan periode, termasuk riwayat kepala madrasah sebelumnya.</div>
    </div></div>
    ${!periods.length ? `<div class="alert alert-warning">Belum ada periode untuk madrasah ini. Buat periode di <a href="#/penilaian?k=${selected.id}">menu Penilaian</a>.</div>` : `
    <div class="table-responsive"><table class="table table-hover align-middle"><thead><tr><th>Periode</th><th>Status PKB</th><th>Aksi</th></tr></thead><tbody>
      ${periods.map(p => {
        const items = window.PKB.forKamadPeriode(selected.id, p.id);
        const filled = items.filter(x => (x.kegiatan_pkb || '').trim()).length;
        return `<tr><td>${escapeHTML(p.label)}${p.kamad_id == null ? ' <span class="badge bg-secondary">Bersama</span>' : ''}</td><td>${items.length ? `${filled} dari ${items.length} kegiatan terisi` : 'Belum diisi'}</td><td><a class="btn btn-sm btn-primary" href="#/pkb/${selected.id}/${p.id}"><i class="bi bi-pencil-square"></i> ${items.length ? 'Lanjutkan / Edit PKB' : 'Isi PKB'}</a></td></tr>`;
      }).join('')}
    </tbody></table></div>`}`}`;
  root.querySelector('#pkbMadrasah')?.addEventListener('change', ev => navigate(`#/pkb?k=${ev.target.value}`));
});

route('#/rekap-pkb-kkm', (root) => {
  root.innerHTML = `
    <div class="page-header">
      <h5><i class="bi bi-mortarboard"></i> Analisis PKB</h5>
      <div class="d-flex gap-2">
        <button class="btn btn-sm btn-gradient-print" id="btnCetakPkbSemua"><i class="bi bi-printer"></i> Cetak Semua PKB</button>
        <button class="btn btn-sm btn-outline-light" id="btnPilihPkb"><i class="bi bi-search"></i> Pilih Kamad / Periode</button>
      </div>
    </div>
    <div class="alert alert-info py-2 text-tiny">
      <i class="bi bi-info-circle"></i> Halaman ini menetapkan Pengembangan Keprofesian Berkelanjutan berdasarkan 3 sub-aspek dengan nilai terendah dari seluruh komponen dari hasil penilaian kinerja. Pilih kepala madrasah + periode yang sudah punya penilaian.
    </div>
    <h6 class="mt-3">PKB yang sudah ditetapkan</h6>
    <div id="pkbList"></div>
  `;
  document.getElementById('btnPilihPkb').addEventListener('click', openPilihKamadPKB);
  document.getElementById('btnCetakPkbSemua').addEventListener('click', () => cetakPKB());
  // List existing PKB groups
  const list = window.PKB.list();
  const groups = {};
  for (const p of list) {
    const key = `${p.kamad_id}_${p.periode_id}`;
    if (!groups[key]) groups[key] = { kamad_id: p.kamad_id, periode_id: p.periode_id, items: [] };
    groups[key].items.push(p);
  }
  const grpHtml = Object.values(groups).map(g => {
    const k = Kamad.get(g.kamad_id);
    const p = Periode.get(g.periode_id);
    return `
      <div class="card mb-2">
        <div class="card-body py-2 d-flex justify-content-between align-items-center">
          <div>
            <div class="fw-semibold">${escapeHTML(k?.nama||'-')} · ${escapeHTML(p?.label||'-')}</div>
            <div class="text-tiny text-muted">${g.items.length} prioritas PKB · ${escapeHTML(k?.nama_madrasah||'-')}</div>
          </div>
          <div class="btn-group">
            <button class="btn btn-sm btn-gradient-print" data-cetak-pkb="${g.kamad_id}_${g.periode_id}" title="Cetak rencana PKB"><i class="bi bi-printer"></i> Cetak</button>
            <a href="#/pkb/${g.kamad_id}/${g.periode_id}" class="btn btn-sm btn-outline-primary"><i class="bi bi-pencil-square"></i> Buka</a>
            <button class="btn btn-sm btn-outline-danger" data-hapus-pkb="${g.kamad_id}_${g.periode_id}" title="Hapus semua prioritas PKB"><i class="bi bi-trash"></i> Hapus</button>
          </div>
        </div>
      </div>`;
  }).join('') || '<div class="text-muted text-tiny">Belum ada PKB tersimpan.</div>';
  document.getElementById('pkbList').innerHTML = grpHtml;
  root.querySelectorAll('[data-cetak-pkb]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [kid, pid] = btn.dataset.cetakPkb.split('_').map(Number);
      const items = window.PKB.forKamadPeriode(kid, pid);
      if (!items.length) { toast('Belum ada PKB untuk dicetak.', 'error'); return; }
      cetakPKB([{ kamad: Kamad.get(kid), periode: Periode.get(pid), items }]);
    });
  });
  root.querySelectorAll('[data-hapus-pkb]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [kid, pid] = btn.dataset.hapusPkb.split('_').map(Number);
      const kamad = Kamad.get(kid);
      const periode = Periode.get(pid);
      if (!confirm(`Hapus seluruh prioritas PKB ${kamad?.nama || ''} · ${periode?.label || ''}?`)) return;
      window.PKB.removeAll(kid, pid);
      toast('Seluruh prioritas PKB pada periode ini dihapus.');
      window.render();
    });
  });
});

// Tahun siklus mengikuti konvensi Rekap 4 Tahunan: type eksplisit didahulukan,
// formatif/sumatif mengisi slot kosong menurut kronologi, BUKAN tahun kalender.
// Periode tambahan tetap tersedia di Semua Periode, tanpa menebak siklus baru.
function pkbTahunSiklus(periods) {
  const ordered = periods.slice().sort((a,b) => (a.tahun || 0) - (b.tahun || 0) ||
    String(a.semester || '1').localeCompare(String(b.semester || '1')) || a.id - b.id);
  const result = new Map();
  const occupied = new Set();
  for (const p of ordered) {
    const match = /^tahun_([1-4])$/.exec(p.type || '');
    if (match) { result.set(p.id, Number(match[1])); occupied.add(Number(match[1])); }
  }
  for (const p of ordered) {
    if (result.has(p.id)) continue;
    const slot = [1,2,3,4].find(n => !occupied.has(n));
    if (slot) { result.set(p.id, slot); occupied.add(slot); }
  }
  return result;
}

// Hanya baca: perhitungan tanpa PKB tersimpan tidak pernah melakukan upsert.
function prioritasPKBKabupaten(filter = 'all') {
  const groups = [];
  for (const kamad of Kamad.list()) {
    const saved = window.PKB.list().filter(x => x.kamad_id === kamad.id);
    // Sertakan pasangan PKB lama yang masih memiliki referensi periode.
    const periods = Periode.list().filter(p =>
      ((p.kamad_id == null || Number(p.kamad_id) === kamad.id) && Penilaian.forKamadPeriode(kamad.id, p.id).length) ||
      saved.some(x => x.periode_id === p.id));
    const years = pkbTahunSiklus(periods);
    for (const periode of periods) {
      const tahunKe = years.get(periode.id);
      if (filter !== 'all' && String(tahunKe) !== String(filter)) continue;
      const plans = saved.filter(x => x.periode_id === periode.id);
      const auto = window.identifikasiPrioritasPKB(kamad.id, periode.id, 3);
      const legacy = !auto.length;
      const source = legacy ? plans.slice().sort((a,b) =>
        (Number(a.prioritas) || 99) - (Number(b.prioritas) || 99) ||
        String(a.sub_aspek_kode).localeCompare(String(b.sub_aspek_kode))) : auto;
      const seen = new Set();
      const items = source.filter(x => {
        if (seen.has(x.sub_aspek_kode)) return false;
        seen.add(x.sub_aspek_kode); return true;
      }).slice(0,3).map((item, i) => {
        const plan = plans.find(x => x.sub_aspek_kode === item.sub_aspek_kode) || {};
        return { ...plan, ...item, prioritas: i+1 };
      });
      if (items.length) groups.push({ kamad, periode, tahunKe, legacy, items });
    }
  }
  return groups.sort((a,b) => (a.kamad.kkma || '').localeCompare(b.kamad.kkma || '') ||
    (a.kamad.nama_madrasah || '').localeCompare(b.kamad.nama_madrasah || '') ||
    a.kamad.id - b.kamad.id || (a.tahunKe || 99) - (b.tahunKe || 99) || a.periode.id - b.periode.id);
}
window.prioritasPKBKabupaten = prioritasPKBKabupaten;

route('#/rekap-pkb-kabupaten', (root) => {
  const all = window.PKB.list();
  const grouped = new Map();
  for (const item of all) {
    const key = `${item.kamad_id}_${item.periode_id}`;
    if (!grouped.has(key)) grouped.set(key, { kamad_id: item.kamad_id, periode_id: item.periode_id, items: [] });
    grouped.get(key).items.push(item);
  }
  const rows = [...grouped.values()].map(g => ({
    ...g, kamad: Kamad.get(g.kamad_id), periode: Periode.get(g.periode_id),
  })).filter(g => g.kamad && g.periode).sort((a,b) =>
    (a.kamad.kkma || '').localeCompare(b.kamad.kkma || '') ||
    (a.kamad.nama_madrasah || '').localeCompare(b.kamad.nama_madrasah || '') ||
    (a.periode.label || '').localeCompare(b.periode.label || '')
  );
  root.innerHTML = `
    <div class="page-header"><h5><i class="bi bi-diagram-3"></i> Rekap PKB Kabupaten</h5></div>
    <div class="alert alert-info py-2 text-tiny">Lingkup rekap: data lokal / akun aktif yang tersedia pada perangkat ini, bukan seluruh pengguna server. Tabel di bawah memuat rencana tersimpan; cetak prioritas juga menghitung penilaian yang belum memiliki PKB.</div>
    <div class="card card-body mb-3">
      <label for="pkbKabPeriode" class="form-label">Filter periode prioritas</label>
      <div class="d-flex flex-wrap gap-2">
        <select id="pkbKabPeriode" class="form-select w-auto">${[1,2,3,4].map(n => `<option value="${n}">Tahun ke ${n}</option>`).join('')}<option value="all" selected>Semua Periode</option></select>
        <button id="btnCetakPrioritasPkbKabupaten" class="btn btn-gradient-print"><i class="bi bi-printer"></i> Cetak Prioritas PKB Kabupaten</button>
      </div>
      <div class="form-text">Maksimal 3 sub-aspek terendah untuk setiap madrasah dan periode, bukan 3 se-kabupaten. Tahun siklus mengikuti jenis Tahun 1–4; periode formatif/sumatif mengisi slot kosong menurut kronologi per kepala madrasah. Periode tambahan yang tidak terpetakan hanya masuk Semua Periode. Tanpa nilai, maksimal 3 rencana lama menurut urutan prioritas ditandai sebagai data lama. Rencana tersimpan tidak diubah.</div>
      <div id="pkbKabStatus" role="status" aria-live="polite" class="text-tiny mt-2"></div>
    </div>
    <div class="card"><div class="card-body p-0">
      ${rows.length ? `<div class="table-responsive"><table class="table table-sm table-hover mb-0 align-middle">
        <thead class="table-light"><tr><th>No</th><th>KKM / Wilayah</th><th>Kepala Madrasah</th><th>Madrasah</th><th>Periode</th><th class="text-center">Prioritas PKB</th><th class="text-center no-print">Aksi</th></tr></thead>
        <tbody>${rows.map((r,i) => `<tr data-pkb-pair="${r.kamad_id}_${r.periode_id}">
          <td>${i+1}</td><td>${escapeHTML(r.kamad.kkma || '-')}</td>
          <td>${escapeHTML(r.kamad.nama || '-')}</td><td>${escapeHTML(r.kamad.nama_madrasah || '-')}</td>
          <td>${escapeHTML(r.periode.label || '-')}</td><td class="text-center">${r.items.length}</td>
          <td class="text-center no-print"><button class="btn btn-sm btn-gradient-print" data-cetak-rekap-pkb="${r.kamad_id}_${r.periode_id}"><i class="bi bi-printer"></i> Cetak</button></td>
        </tr>`).join('')}</tbody></table></div>` : '<div class="p-4 text-center text-muted">Belum ada data PKB tersimpan.</div>'}
    </div></div>`;
  const periodFilter = root.querySelector('#pkbKabPeriode');
  const printPriorities = root.querySelector('#btnCetakPrioritasPkbKabupaten');
  const updatePriorityStatus = () => {
    const selectedGroups = prioritasPKBKabupaten(periodFilter.value);
    const count = selectedGroups.length;
    const selectedPairs = new Set(selectedGroups.map(g => `${g.kamad.id}_${g.periode.id}`));
    let visibleCount = 0;
    root.querySelectorAll('[data-pkb-pair]').forEach(row => {
      const visible = periodFilter.value === 'all' || selectedPairs.has(row.dataset.pkbPair);
      row.hidden = !visible;
      if (visible) row.cells[0].textContent = ++visibleCount;
    });
    const tableBody = root.querySelector('tbody');
    if (tableBody) {
      tableBody.querySelector('[data-pkb-filter-empty]')?.remove();
      if (!visibleCount) tableBody.insertAdjacentHTML('beforeend', '<tr data-pkb-filter-empty><td colspan="7" class="text-center text-muted p-4">Belum ada data PKB tersimpan untuk periode yang dipilih.</td></tr>');
    }
    root.querySelector('#pkbKabStatus').textContent = count
      ? `${count} pasangan madrasah / periode siap dicetak.`
      : 'Belum ada nilai penilaian atau rencana PKB untuk filter ini.';
    printPriorities.disabled = !count;
  };
  periodFilter.addEventListener('change', updatePriorityStatus);
  printPriorities.addEventListener('click', () => cetakPKB(prioritasPKBKabupaten(periodFilter.value), {
    kabupaten: true, label: periodFilter.selectedOptions[0].textContent,
  }));
  updatePriorityStatus();
  root.querySelectorAll('[data-cetak-rekap-pkb]').forEach(btn => btn.addEventListener('click', () => {
    const [kid,pid] = btn.dataset.cetakRekapPkb.split('_').map(Number);
    cetakPKB([{ kamad: Kamad.get(kid), periode: Periode.get(pid), items: window.PKB.forKamadPeriode(kid,pid) }]);
  }));
});

route('#/pkb/:kamadId/:periodeId', (root, params) => {
  const kamad = Kamad.get(Number(params.kamadId));
  const periode = Periode.get(Number(params.periodeId));
  if (!kamad || !periode) {
    root.innerHTML = `<div class="alert alert-warning">Data tidak ditemukan. <a href="#/pkb">Kembali</a></div>`;
    return;
  }
  if (!Periode.listForKamad(kamad.id).some(p => p.id === periode.id) && !window.PKB.forKamadPeriode(kamad.id, periode.id).length) {
    root.innerHTML = '<div class="alert alert-warning">Periode ini milik madrasah lain. <a href="#/pkb">Pilih periode yang sesuai</a>.</div>';
    return;
  }
  const subAspeks = (window.getInstrumenByJenjang(kamad.jenjang) || []).flatMap(k =>
    (periode.type !== 'tahun_4' && k.code === 'HK') ? [] : k.aspek.map(a => ({
      komponen_code: k.code, komponen_label: k.label, sub_aspek_kode: a.kode, sub_aspek_unsur: a.unsur,
    })));
  // Auto-detect prioritas (3 sub-aspek terendah dari seluruh komponen) kalau belum ada
  const existing = window.PKB.forKamadPeriode(kamad.id, periode.id);
  if (!existing.length) {
    const auto = window.identifikasiPrioritasPKB(kamad.id, periode.id, 3);
    // Save auto-detected priorities
    auto.forEach(sa => {
      window.PKB.upsert(kamad.id, periode.id, sa.sub_aspek_kode, {
        prioritas: sa.prioritas,
        komponen_code: sa.komponen_code,
        komponen_label: sa.komponen_label,
        sub_aspek_unsur: sa.sub_aspek_unsur,
        nilai: sa.nilai,
        unsur_pkb: '',
        jenis_pkb: '',
        kegiatan_pkb: '',
        catatan: '',
      });
    });
  }
  renderPKBForm();

  function renderPKBForm() {
    const items = window.PKB.forKamadPeriode(kamad.id, periode.id);
    root.innerHTML = `
      <div class="page-header">
        <div>
          <h5><i class="bi bi-mortarboard"></i> Isi PKB per Madrasah</h5>
          <div class="page-header-sub">${escapeHTML(kamad.nama)} · ${escapeHTML(kamad.nama_madrasah||'-')} · ${escapeHTML(periode.label)}</div>
        </div>
        <div class="d-flex flex-wrap gap-1">
          <a href="#/pkb?k=${kamad.id}" class="btn btn-sm btn-outline-secondary" aria-label="Kembali ke PKB madrasah"><i class="bi bi-arrow-left"></i></a>
          <button class="btn btn-sm btn-warning" id="btnRefreshPkb" title="Hitung ulang prioritas dari nilai terkini"><i class="bi bi-arrow-clockwise"></i> Refresh Prioritas</button>
          <button class="btn btn-sm btn-success" id="btnAutoPkb" title="Isi unsur/jenis/kegiatan PKB otomatis"><i class="bi bi-magic"></i> Isi Otomatis</button>
          <button class="btn btn-sm btn-gradient-print" id="btnCetakPkb" title="Cetak rencana PKB"><i class="bi bi-printer"></i> Cetak</button>
          <a href="#/agregat/${kamad.id}/${periode.id}" class="btn btn-sm btn-outline-primary"><i class="bi bi-graph-up"></i> Lihat Nilai</a>
        </div>
      </div>

      <div class="alert alert-success py-2 text-tiny mb-3">
        <i class="bi bi-info-circle"></i> Prioritas awal berasal dari <strong>3 sub-aspek dengan nilai terendah dari seluruh komponen</strong> bila penilaian sudah terisi. Anda juga dapat menambah sub-aspek manual tanpa menunggu penilaian. Isian disimpan otomatis pada madrasah dan periode ini.
      </div>

      <form id="pkbTambahForm" class="card card-body mb-3">
        <label for="pkbSubAspek" class="form-label">Tambah prioritas PKB dari sub-aspek</label>
        <div class="d-flex gap-2 flex-wrap"><select id="pkbSubAspek" class="form-select flex-grow-1 w-auto" required>
          <option value="">-- Pilih sub-aspek --</option>
          ${subAspeks.filter(a => !items.some(p => p.sub_aspek_kode === a.sub_aspek_kode)).map(a => `<option value="${escapeHTML(a.sub_aspek_kode)}">${escapeHTML(a.sub_aspek_kode)} · ${escapeHTML(a.sub_aspek_unsur)}</option>`).join('')}
        </select><button class="btn btn-primary" type="submit">Tambah Prioritas</button></div>
      </form>
      <div id="pkbSaveStatus" role="status" aria-live="polite" class="text-tiny text-muted mb-2">Perubahan disimpan otomatis di perangkat; status pengiriman server ada pada ikon awan.</div>
      ${!items.length ? '<div class="alert alert-warning">Belum ada prioritas / nilai penilaian. Pilih sub-aspek di atas untuk mulai mengisi PKB.</div>' : ''}
      <div class="row g-3">
        ${items.map(p => {
          const sebutan = window.getPKKMSebutan(p.nilai);
          return `
            <div class="col-12">
              <div class="card pkb-card">
                <div class="card-body">
                  <div class="d-flex justify-content-between align-items-start mb-2">
                    <div>
                      <span class="badge bg-danger me-2">Prioritas ${p.prioritas}</span>
                      <strong>${escapeHTML(p.sub_aspek_kode)}</strong> · ${escapeHTML(p.sub_aspek_unsur||'-')}
                      <div class="text-tiny text-muted">${escapeHTML(p.komponen_label||'-')}</div>
                    </div>
                    <div class="text-end">
                      <div class="text-tiny text-muted">Nilai</div>
                      <div class="h5 mb-0 fw-bold">${fmtNilai(p.nilai)}</div>
                      ${sebutan ? `<span class="text-tiny ${sebutan.cssClass}">${sebutan.label}</span>` : ''}
                    </div>
                  </div>
                  <form data-pkb-id="${p.id}" data-sub-aspek="${p.sub_aspek_kode}">
                    <div class="row g-2">
                      <div class="col-md-3">
                        <label class="form-label text-tiny mb-1" for="pkb-unsur_pkb-${p.id}">Unsur PKB</label>
                        <select id="pkb-unsur_pkb-${p.id}" class="form-select form-select-sm" name="unsur_pkb">
                          <option value="">-- Pilih --</option>
                          ${PKB_UNSUR.map(u => `<option value="${u.code}" ${p.unsur_pkb===u.code?'selected':''}>${escapeHTML(u.label)}</option>`).join('')}
                        </select>
                      </div>
                      <div class="col-md-3">
                        <label class="form-label text-tiny mb-1" for="pkb-jenis_pkb-${p.id}">Jenis PKB</label>
                        <select id="pkb-jenis_pkb-${p.id}" class="form-select form-select-sm" name="jenis_pkb" data-jenis-for="${p.id}">
                          <option value="">-- Pilih unsur dulu --</option>
                          ${(() => {
                            const u = PKB_UNSUR.find(x => x.code === p.unsur_pkb);
                            return u ? u.jenis.map(j => `<option value="${escapeHTML(j)}" ${p.jenis_pkb===j?'selected':''}>${escapeHTML(j)}</option>`).join('') : '';
                          })()}
                        </select>
                      </div>
                      <div class="col-md-3">
                        <label class="form-label text-tiny mb-1" for="pkb-kegiatan_pkb-${p.id}">Kegiatan PKB</label>
                        <textarea id="pkb-kegiatan_pkb-${p.id}" class="form-control form-control-sm" name="kegiatan_pkb" rows="3" placeholder="Contoh: Diklat Kepemimpinan Madrasah">${escapeHTML(p.kegiatan_pkb||'')}</textarea>
                      </div>
                      <div class="col-md-3">
                        <label class="form-label text-tiny mb-1" for="pkb-catatan-${p.id}">Catatan / Target</label>
                        <textarea id="pkb-catatan-${p.id}" class="form-control form-control-sm" name="catatan" rows="3" placeholder="Target capaian, jadwal, dsb">${escapeHTML(p.catatan||'')}</textarea>
                      </div>
                    </div>
                  </form>
                </div>
              </div>
            </div>`;
        }).join('')}
      </div>
    `;

    document.getElementById('pkbTambahForm').addEventListener('submit', ev => {
      ev.preventDefault();
      const sa = subAspeks.find(a => a.sub_aspek_kode === document.getElementById('pkbSubAspek').value);
      if (!sa || window.PKB.forKamadPeriode(kamad.id, periode.id).some(p => p.sub_aspek_kode === sa.sub_aspek_kode)) return;
      const ok = window.PKB.upsert(kamad.id, periode.id, sa.sub_aspek_kode, {
        ...sa, prioritas: Math.max(0, ...items.map(p => Number(p.prioritas) || 0)) + 1,
        nilai: null, unsur_pkb: '', jenis_pkb: '', kegiatan_pkb: '', catatan: '',
      });
      if (!ok) { toast('PKB gagal disimpan di perangkat.', 'error'); return; }
      renderPKBForm();
    });

    // Simpan langsung: berpindah halaman, cetak, atau isi otomatis tidak
    // boleh mendahului timer autosave dan menghilangkan isian terakhir.
    root.querySelectorAll('form[data-pkb-id]').forEach(form => {
      form.addEventListener('submit', ev => ev.preventDefault());
      const sUnsur = form.querySelector('[name="unsur_pkb"]');
      const sJenis = form.querySelector('[name="jenis_pkb"]');
      sUnsur.addEventListener('change', () => {
        const u = PKB_UNSUR.find(x => x.code === sUnsur.value);
        sJenis.innerHTML = '<option value="">-- Pilih jenis --</option>' + (u ? u.jenis.map(j => `<option value="${escapeHTML(j)}">${escapeHTML(j)}</option>`).join('') : '');
      });
      const save = () => {
        const fd = new FormData(form);
        const ok = window.PKB.upsert(kamad.id, periode.id, form.dataset.subAspek, {
          unsur_pkb: fd.get('unsur_pkb') || '', jenis_pkb: fd.get('jenis_pkb') || '',
          kegiatan_pkb: fd.get('kegiatan_pkb') || '', catatan: fd.get('catatan') || '',
        });
        document.getElementById('pkbSaveStatus').textContent = ok
          ? 'Tersimpan di perangkat. Pengiriman server mengikuti status ikon awan.'
          : 'Gagal menyimpan di perangkat. Periksa ruang penyimpanan dan coba lagi.';
      };
      form.addEventListener('input', save);
      form.addEventListener('change', save);
    });

    document.getElementById('btnCetakPkb').addEventListener('click', () => {
      const items = window.PKB.forKamadPeriode(kamad.id, periode.id);
      if (!items.length) { toast('Belum ada PKB untuk dicetak.', 'error'); return; }
      cetakPKB([{ kamad, periode, items }]);
    });

    document.getElementById('btnRefreshPkb').addEventListener('click', () => {
      if (!confirmAction('Perbarui 3 prioritas terendah dari seluruh komponen? Seluruh kegiatan dan prioritas lama tetap disimpan; sub-aspek baru akan ditambahkan.')) return;
      const auto = window.identifikasiPrioritasPKB(kamad.id, periode.id, 3);
      if (!auto.length) { toast('Belum ada nilai untuk dianalisis.', 'error'); return; }
      // Save existing user input first
      const old = window.PKB.forKamadPeriode(kamad.id, periode.id);
      const oldMap = {};
      for (const o of old) oldMap[o.sub_aspek_kode] = o;
      // Upsert tanpa menghapus rencana manual / prioritas lama.
      auto.forEach(sa => {
        const prev = oldMap[sa.sub_aspek_kode] || {};
        window.PKB.upsert(kamad.id, periode.id, sa.sub_aspek_kode, {
          prioritas: sa.prioritas,
          komponen_code: sa.komponen_code,
          komponen_label: sa.komponen_label,
          sub_aspek_unsur: sa.sub_aspek_unsur,
          nilai: sa.nilai,
          unsur_pkb: prev.unsur_pkb || '',
          jenis_pkb: prev.jenis_pkb || '',
          kegiatan_pkb: prev.kegiatan_pkb || '',
          catatan: prev.catatan || '',
        });
      });
      toast('Prioritas PKB di-refresh.');
      renderPKBForm();
    });

    document.getElementById('btnAutoPkb').addEventListener('click', () => {
      const items = window.PKB.forKamadPeriode(kamad.id, periode.id);
      if (!items.length) { toast('Belum ada prioritas PKB.', 'error'); return; }
      const sudahTerisi = items.some(p => (p.unsur_pkb || p.jenis_pkb || p.kegiatan_pkb || '').toString().trim());
      if (sudahTerisi && !confirmAction('Beberapa kolom sudah terisi. Isi otomatis akan menimpa. Lanjutkan?')) return;
      items.forEach(p => {
        const sug = suggestPKBForSubAspek(p.komponen_code, p.sub_aspek_kode, p.sub_aspek_unsur);
        const catatan = p.catatan || `Direncanakan agar nilai sub-aspek "${p.sub_aspek_unsur || '-'}" meningkat dari ${p.nilai != null ? Number(p.nilai).toFixed(2) : '-'} menuju kategori Baik/Amat Baik.`;
        window.PKB.upsert(kamad.id, periode.id, p.sub_aspek_kode, {
          unsur_pkb: sug.unsur_pkb,
          jenis_pkb: sug.jenis_pkb,
          kegiatan_pkb: sug.kegiatan_pkb,
          catatan,
        });
      });
      toast('Unsur, jenis, kegiatan, dan catatan PKB terisi otomatis.');
      renderPKBForm();
    });
  }
});

// --- Rekap 4 Tahunan (per kamad) -------------------------------
route('#/rekap-tahunan', (root) => {
  const kamadList = Kamad.list();
  if (!kamadList.length) {
    root.innerHTML = `<div class="alert alert-info">Belum ada kepala madrasah. <a href="#/kamad">Tambah dulu</a>.</div>`;
    return;
  }
  const selKid = Number(location.hash.match(/[?&]k=(\d+)/)?.[1]) || kamadList[0].id;
  const kamad = Kamad.get(selKid);
  if (!kamad) { root.innerHTML = '<div class="alert alert-warning">Kamad tidak ditemukan.</div>'; return; }

  // Mode unit madrasah: bila ada lebih dari satu camad pada madrasah yang sama
  // (kasus pergantian kepala madrasah), tampilkan riwayat berkelanjutan.
  const unitMode = String(location.hash.match(/[?&]mode=([a-z]+)/)?.[1] || 'individu') === 'unit';
  const unitMembers = Kamad.unitMembersOf(kamad);
  const unitInduk = Kamad.unitIndukOf(kamad);
  const hasUnit = unitMembers.length > 1;
  const scopeIds = (unitMode && hasUnit) ? unitMembers.map(x => x.id) : [kamad.id];
  const kamadById = {};
  for (const m of unitMembers) kamadById[m.id] = m;

  // Cari periode tahun_1..tahun_4 yang punya penilaian utk kamad ini.
  // Period e yang punya penilaian pada kamad ini dipetakan ke slot tahun
  // berdasarkan (a) type tahun_1..tahun_4 bila ada, atau (b) urutan tahun
  // penilaian kamad tersebut (tahun ke-1, ke-2, ...), sehingga period e
  // bertipe sumatif/formatif (mis. "Sumatif 2026") juga ikut terhitung.
  const allPeriode = Periode.list();
  const TAHUN_CODES = ['tahun_1', 'tahun_2', 'tahun_3', 'tahun_4'];

  // Kumpulkan semua period e yang punya penilaian untuk kamad ini
  const perKode = {};
  for (const p of allPeriode) {
    const sessions = scopeIds.flatMap(kid => Penilaian.forKamadPeriode(kid, p.id));
    if (!sessions.length) continue;
    perKode[p.id] = { p, sessions };
  }

  // Urutkan secara kronologis (tahun, lalu semester)
  const terisi = Object.values(perKode).sort((a, b) => {
    if ((a.p.tahun || 0) !== (b.p.tahun || 0)) return (a.p.tahun || 0) - (b.p.tahun || 0);
    return String(a.p.semester || '1').localeCompare(String(b.p.semester || '1'));
  });

  // Nilai untuk satu period e pada scope (individu / seluruh camad di unit)
  function nilaiPeriod(entry) {
    if (entry.sessions.length > 1) {
      const kids = [...new Set(entry.sessions.map(s => s.kamad_id))];
      if (kids.length > 1) {
        // Unit mode: agregasi lintas camad pada unit yang sama → rata-rata
        const perKamad = kids.map(kid => {
          const sub = entry.sessions.filter(s => s.kamad_id === kid);
          if (sub.length > 1) return hitungNilaiAgregat(kid, entry.p.id).nilaiAgregat;
          return hitungNilaiAkhir(sub[0].id).nilaiAkhir;
        });
        const val = perKamad.filter(v => v != null);
        return val.length ? val.reduce((a,b)=>a+b,0)/val.length : null;
      }
      const agg = hitungNilaiAgregat(kids[0], entry.p.id);
      return agg.nilaiAgregat;
    }
    return hitungNilaiAkhir(entry.sessions[0].id).nilaiAkhir;
  }

  // Peta period e → camad pemiliknya (untuk menampilkan nama kamad di tiap tahun)
  function pemilikNama(entry) {
    const kids = [...new Set(entry.sessions.map(s => s.kamad_id))];
    if (kids.length === 1) return kamadById[kids[0]] || (kids[0] === kamad.id ? kamad : null);
    return null;
  }

  // Pemetaan slot: tiap periode terisi HANYA dipakai satu kali.
  // Pass 1 — periode yang typenya persis tahun_1..tahun_4 menempati slotnya.
  // Pass 2 — sisanya (sumatif/formatif/2026 dll) mengisi slot kosong secara
  // berurutan sesuai kronologi, sehingga tidak ada periode yang tampil berulang
  // di beberapa slot sekaligus.
  const slotAssignment = new Array(TAHUN_CODES.length).fill(null);
  const sudahDipakai = new Set();

  TAHUN_CODES.forEach((tcode, idx) => {
    const exact = terisi.find(e => e.p.type === tcode && !sudahDipakai.has(e.p.id));
    if (exact) { slotAssignment[idx] = exact; sudahDipakai.add(exact.p.id); }
  });

  for (const entry of terisi) {
    if (sudahDipakai.has(entry.p.id)) continue;
    const kosong = slotAssignment.findIndex(x => x === null);
    if (kosong < 0) break;
    slotAssignment[kosong] = entry;
    sudahDipakai.add(entry.p.id);
  }

  const tahunData = TAHUN_CODES.map((tcode, idx) => {
    const entry = slotAssignment[idx];
    let nilai = null, periode = null, agg = null, pemilik = null;
    if (entry) {
      nilai = nilaiPeriod(entry);
      periode = entry.p;
      pemilik = pemilikNama(entry);
      if (entry.sessions.length > 1) agg = { nilaiAgregat: nilai };
    }
    return { code: tcode, label: window.PKKM_PERIODE_TYPES.find(x => x.code === tcode)?.label || tcode, nilai, periode, agg, pemilik };
  });

  const validNilai = tahunData.filter(t => t.nilai != null).map(t => t.nilai);
  const rataAgregat = validNilai.length ? validNilai.reduce((a,b) => a+b, 0) / validNilai.length : null;
  const sebutanFinal = rataAgregat != null ? window.getPKKMSebutan(rataAgregat) : null;

  function buildRekap4PrintHTML(tanggalRekapCetak) {
    const kab = (typeof Meta.kab === 'function') ? Meta.kab('') : '';
    const pengawas = (typeof Meta.pengawas === 'function') ? Meta.pengawas() : (Meta.get('identitas_pengawas', {}) || {});
    const tempat = (typeof Meta.tempat === 'function') ? Meta.tempat('') : (Meta.get('lokasi_ttd', '') || kab);
    const tglCetak = pkbTanggalIndonesia(tanggalRekapCetak || nowLocal().slice(0, 10));
    const komponen = window.PKKM_KOMPONEN_META || window.PKKM_KOMPONEN || [];
    const detailRows = komponen.map(km => {
      const vals = tahunData.map(t => {
        if (!t.periode) return null;
        const ss = scopeIds.flatMap(kid => Penilaian.forKamadPeriode(kid, t.periode.id));
        const v = ss.map(s => hitungNilaiKomponen(s.id, km.code).nilai).filter(x => x != null);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      });
      const isi = vals.filter(v => v != null);
      const rata = isi.length ? isi.reduce((a, b) => a + b, 0) / isi.length : null;
      return `<tr><td class="r4-left">${km.no}. ${escapeHTML(km.label)}</td>${vals.map(v => `<td>${v == null ? '-' : fmtNilai(v)}</td>`).join('')}<td><strong>${rata == null ? '-' : fmtNilai(rata)}</strong></td></tr>`;
    }).join('');
    const signer = (tahunData.flatMap(t => t.periode ? Penilaian.forKamadPeriode(selKid, t.periode.id) : [])
      .find(s => s.role === 'pengawas_1' && (s.penilai_nama || s.penilai_nip))) || {};
    const namaPenilai = (signer.penilai_nama || pengawas.nama || '').trim();
    const nipPenilai = (signer.penilai_nip || pengawas.nip || '').trim();
    return `<div class="rekap4-print-doc">
      <div class="r4-kop"><div>KEMENTERIAN AGAMA REPUBLIK INDONESIA</div><div>KANTOR KEMENTERIAN AGAMA KABUPATEN ${escapeHTML(String(kab || '____________').toUpperCase())}</div><strong>POKJAWAS MADRASAH</strong></div>
      <h3>REKAPITULASI PENILAIAN KINERJA KEPALA MADRASAH<br>4 TAHUN</h3>
      <table class="r4-ident"><tbody>
        <tr><td>Nama Kepala Madrasah</td><td>: ${escapeHTML(unitMode && hasUnit ? (kamad.nama_madrasah || '-') : (kamad.nama || '-'))}</td><td>NIP</td><td>: ${escapeHTML(unitMode && hasUnit ? '-' : (kamad.nip || '-'))}</td></tr>
        <tr><td>Madrasah</td><td>: ${escapeHTML(kamad.nama_madrasah || '-')} (${escapeHTML(kamad.jenjang || '-')})</td><td>NSM</td><td>: ${escapeHTML(kamad.nsm || '-')}</td></tr>
        <tr><td>KKM / Wilayah</td><td>: ${escapeHTML(kamad.kkma || kab || '-')}</td><td>Tahun Terisi</td><td>: ${validNilai.length} dari 4 tahun</td></tr>
      </tbody></table>
      <table class="r4-table"><thead><tr><th>Komponen Penilaian</th>${tahunData.map(t => `<th>${escapeHTML(t.label)}</th>`).join('')}<th>Rata-rata</th></tr></thead>
        <tbody>${detailRows}<tr class="r4-total"><td class="r4-left"><strong>Nilai Akhir</strong></td>${tahunData.map(t => `<td><strong>${t.nilai == null ? '-' : fmtNilai(t.nilai)}</strong>${t.nilai != null ? `<div>${escapeHTML(window.getPKKMSebutan(t.nilai)?.label || '')}</div>` : ''}</td>`).join('')}<td><strong>${rataAgregat == null ? '-' : fmtNilai(rataAgregat)}</strong>${sebutanFinal ? `<div>${escapeHTML(sebutanFinal.label)}</div>` : ''}</td></tr></tbody>
      </table>
      <div class="r4-sign"><div>${escapeHTML(tempat || kab || 'Jember')}, ${escapeHTML(tglCetak)}</div><div class="r4-spacer"></div><strong>Penilai I,</strong><div class="r4-name">${escapeHTML(namaPenilai || '........................................')}</div><div>NIP. ${escapeHTML(nipPenilai || '-')}</div></div>
    </div>`;
  }

  root.innerHTML = `
    <div class="page-header flex-wrap gap-2">
      <h5><i class="bi bi-calendar3-range"></i> Rekap 4 Tahunan</h5>
      <div class="d-flex gap-2 align-items-center flex-wrap">
        <select class="form-select form-select-sm" id="kamadSelect" style="min-width: 280px;">
          ${kamadList.map(k => `<option value="${k.id}" ${k.id===selKid?'selected':''}>${escapeHTML(k.nama)} · ${escapeHTML(k.nama_madrasah||'-')}</option>`).join('')}
        </select>
        ${hasUnit ? `
        <div class="btn-group btn-group-sm" role="group">
          <a href="#/rekap-tahunan?k=${selKid}&mode=individu" class="btn btn-outline-primary ${!unitMode?'active':''}"><i class="bi bi-person"></i> Per Kepala Madrasah</a>
          <a href="#/rekap-tahunan?k=${selKid}&mode=unit" class="btn btn-outline-primary ${unitMode?'active':''}"><i class="bi bi-buildings"></i> Per Unit Madrasah</a>
        </div>` : ''}
        <button class="btn btn-sm btn-outline-light" id="btnPrintRekap"><i class="bi bi-printer"></i> Cetak</button>
        <button class="btn btn-sm btn-outline-light" id="btnPrintRekapWithDate"><i class="bi bi-calendar2-check"></i> Ubah Tanggal &amp; Cetak</button>
        <button class="btn btn-sm btn-success" id="btnExportXlsx"><i class="bi bi-file-earmark-excel"></i> Export Excel Resmi</button>
      </div>
    </div>

    ${hasUnit ? `<div class="alert ${unitMode?'alert-primary':'alert-info'} py-2 mb-3">
      <i class="bi bi-buildings"></i>
      ${unitMode
        ? `Mode <strong>Per Unit Madrasah</strong> — riwayat digabung dari <strong>${unitMembers.length} kepala madrasah</strong> pada ${escapeHTML(kamad.nama_madrasah||'-')} secara berurutan menurut masa jabatan.`
        : `Madrasah ini pernah dipimpin oleh <strong>${unitMembers.length} kepala madrasah</strong> (pergantian jabatan terdeteksi). Tampilkan <a href="#/rekap-tahunan?k=${selKid}&mode=unit">Rekap Per Unit Madrasah</a> untuk riwayat 4 tahun berkelanjutan.`}
    </div>` : ''}

    <div class="card mb-3">
      <div class="card-body">
        <div class="row g-3 align-items-center">
          <div class="col-md-4">
            <div class="text-tiny text-muted">Kepala Madrasah</div>
            <div class="fw-semibold">${unitMode && hasUnit ? escapeHTML(kamad.nama_madrasah||'-') : escapeHTML(kamad.nama)}</div>
            <div class="text-tiny text-muted">${unitMode && hasUnit
              ? `Unit madrasah · ${unitMembers.length} kamad (${escapeHTML(unitMembers.map(m=>m.nama.split(',')[0]).join(' → '))})`
              : `NIP: ${escapeHTML(kamad.nip||'-')} · ${escapeHTML(kamad.nama_madrasah||'-')}`}</div>
          </div>
          <div class="col-md-4 text-center">
            <div class="text-tiny text-muted">Tahun terisi</div>
            <div class="h4 fw-bold mb-0">${validNilai.length} <span class="text-tiny text-muted">/ 4</span></div>
          </div>
          <div class="col-md-4 text-center">
            <div class="text-tiny text-muted">Nilai Rata-Rata 4 Tahun</div>
            <div class="h2 fw-bold mb-0 text-primary">${rataAgregat != null ? fmtNilai(rataAgregat) : '-'}</div>
            ${sebutanFinal ? `<span class="${sebutanFinal.cssClass}">${sebutanFinal.label}</span>` : ''}
          </div>
        </div>
      </div>
    </div>

    <div class="row g-3">
      ${tahunData.map(t => {
        const sb = t.nilai != null ? window.getPKKMSebutan(t.nilai) : null;
        return `
          <div class="col-md-3 col-sm-6">
            <div class="card h-100 ${t.nilai==null ? 'border-light' : ''}">
              <div class="card-body text-center">
                <div class="text-tiny text-muted">${escapeHTML(t.label)}</div>
                ${t.nilai != null
                  ? `<div class="display-6 fw-bold mb-1">${fmtNilai(t.nilai)}</div>
                     <div class="${sb.cssClass} mb-2">${sb.label}</div>
                     <div class="text-tiny text-muted">${escapeHTML(t.periode.label)}</div>
                     ${t.pemilik && !(!unitMode && t.pemilik.id === kamad.id) ? `<div class="text-tiny text-muted"><i class="bi bi-person"></i> ${escapeHTML(t.pemilik.nama)}</div>` : ''}
                     <a href="#/agregat/${t.pemilik ? t.pemilik.id : kamad.id}/${t.periode.id}" class="btn btn-sm btn-outline-primary mt-2"><i class="bi bi-eye"></i> Detail</a>`
                  : `<div class="display-6 fw-bold mb-1 text-muted">-</div>
                     <div class="text-tiny text-muted mb-2">Belum dinilai</div>
                     <a href="#/penilaian" class="btn btn-sm btn-outline-secondary mt-2"><i class="bi bi-plus"></i> Mulai</a>`
                }
              </div>
            </div>
          </div>`;
      }).join('')}
    </div>

    <div class="card mt-3">
      <div class="card-header"><i class="bi bi-bar-chart"></i> Tren Komponen 4 Tahun</div>
      <div class="card-body p-0">
        <div class="table-responsive">
          <table class="table table-sm mb-0 align-middle rekap-compact">
            <thead class="table-light">
              <tr>
                <th>Komponen</th>
                ${tahunData.map(t => `<th class="text-center text-tiny">${escapeHTML(t.label)}</th>`).join('')}
                <th class="text-center">Rata-rata</th>
              </tr>
            </thead>
            <tbody>
              ${(window.PKKM_KOMPONEN_META || window.PKKM_KOMPONEN).map(km => {
                const vals = tahunData.map(t => {
                  if (!t.periode) return null;
                  const sessions = scopeIds.flatMap(kid => Penilaian.forKamadPeriode(kid, t.periode.id));
                  if (!sessions.length) return null;
                  const v = sessions.map(s => hitungNilaiKomponen(s.id, km.code).nilai).filter(x => x != null);
                  if (!v.length) return null;
                  return v.reduce((a,b)=>a+b,0)/v.length;
                });
                const filled = vals.filter(v => v != null);
                const rata = filled.length ? filled.reduce((a,b)=>a+b,0)/filled.length : null;
                return `
                  <tr>
                    <td><strong>${km.no}.</strong> ${escapeHTML(km.label)}</td>
                    ${vals.map(v => `<td class="text-center">${v != null ? fmtNilai(v) : '<span class="text-muted">-</span>'}</td>`).join('')}
                    <td class="text-center"><strong>${rata != null ? fmtNilai(rata) : '-'}</strong></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  $('#kamadSelect').addEventListener('change', e => {
    location.hash = `#/rekap-tahunan?k=${e.target.value}${unitMode ? '&mode=unit' : ''}`;
  });
  $('#btnPrintRekap').addEventListener('click', () => cetakRekap4Tahunan(buildRekap4PrintHTML()));
  $('#btnPrintRekapWithDate').addEventListener('click', () => {
    const modalId = 'rekap4PrintDateModal';
    document.getElementById(modalId)?.remove();
    const host = document.createElement('div');
    host.innerHTML = `<div class="modal fade" id="${modalId}" tabindex="-1"><div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <form id="rekap4PrintDateForm"><div class="modal-header"><h5 class="modal-title">Tanggal Cetak Rekap 4 Tahun</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>
      <div class="modal-body"><label class="form-label" for="rekap4PrintDate">Pilih tanggal yang akan dicetak</label><input class="form-control" type="date" id="rekap4PrintDate" name="tanggal" value="${escapeHTML(nowLocal().slice(0,10))}" required></div>
      <div class="modal-footer"><button type="button" class="btn btn-light" data-bs-dismiss="modal">Batal</button><button type="submit" class="btn btn-primary"><i class="bi bi-printer"></i> Cetak</button></div></form></div></div></div>`;
    document.body.appendChild(host.firstElementChild);
    const modalEl = document.getElementById(modalId);
    const modal = new bootstrap.Modal(modalEl);
    modal.show();
    modalEl.querySelector('#rekap4PrintDateForm').addEventListener('submit', ev => {
      ev.preventDefault();
      const tanggalRekapCetak = modalEl.querySelector('#rekap4PrintDate').value;
      if (!tanggalRekapCetak) return;
      modalEl.addEventListener('hidden.bs.modal', () => {
        cetakRekap4Tahunan(buildRekap4PrintHTML(tanggalRekapCetak));
        modalEl.remove();
      }, { once: true });
      modal.hide();
    });
  });
  $('#btnExportXlsx').addEventListener('click', async () => {
    if (typeof window.exportPKKMExcel !== 'function') { toast('Modul export belum siap.', 'error'); return; }
    await window.exportPKKMExcel(selKid);
  });
});

// --- Backup / Restore ------------------------------------------
// --- Rekap Kabupaten (gabung berkas dari beberapa pengawas) -----
route('#/rekap-kabupaten', (root) => {
  if (typeof window.renderRekapKabupaten === 'function') {
    window.renderRekapKabupaten(root);
  } else {
    root.innerHTML = '<div class="alert alert-warning">Modul Rekap Kabupaten belum termuat. Refresh halaman.</div>';
  }
});

route('#/backup', (root) => {
  root.innerHTML = `
    <div class="page-header"><h5><i class="bi bi-cloud-arrow-down"></i> Backup &amp; Restore</h5></div><button id="btnResumeAggregate" class="btn btn-outline-info btn-sm mb-3">Buka Rekap Gabungan Tersimpan</button>
    <div class="card mb-3"><div class="card-header">Arsip Gabungan di Server</div><div class="card-body">
      <p class="text-tiny">Simpan hasil gabungan ke akun server ini agar dapat dibuka dari perangkat lain dengan akun yang sama. Terpisah dari data penilaian pengawas. Menyimpan lagi akan mengganti arsip gabungan server milik akun ini.</p>
      <button id="btnSaveAggregateServer" class="btn btn-primary btn-sm">Simpan Gabungan ke Server</button>
      <button id="btnLoadAggregateServer" class="btn btn-outline-primary btn-sm">Buka Gabungan dari Server</button>
      <div id="aggregateServerStatus" class="text-tiny mt-2" aria-live="polite">Belum ada konfirmasi penyimpanan server pada halaman ini.</div>
    </div></div>
    <div class="row g-3">
      <div class="col-md-6">
        <div class="card h-100">
          <div class="card-header"><i class="bi bi-download"></i> Export</div>
          <div class="card-body">
            <p class="text-tiny text-muted">Unduh seluruh data PKKM (kamad, periode, penilaian, skor, pengaturan) sebagai 1 file JSON.</p>
            <button class="btn btn-primary" id="btnExport"><i class="bi bi-download"></i> Download Backup JSON</button>
          </div>
        </div>
      </div>
      <div class="col-md-6">
        <div class="card h-100">
          <div class="card-header"><i class="bi bi-upload"></i> Import</div>
          <div class="card-body">
            <p class="text-tiny text-muted">Restore data dari file backup. Akan menimpa data yang ada.</p>
            <input type="file" class="form-control mb-2" id="restoreFile" accept=".json,application/json">
            <button class="btn btn-warning" id="btnRestore"><i class="bi bi-upload"></i> Restore</button>
          </div>
        </div>
      </div>
      <div class="col-12">
        <div class="card">
          <div class="card-header"><i class="bi bi-collection"></i> Gabung File JSON</div>
          <div class="card-body">
            <p class="text-tiny text-muted mb-2">
              Untuk pengawas dan ketua pokjawas: pilih beberapa file backup JSON sekaligus (misalnya dari beberapa madrasah
              atau beberapa pengawas), lalu satukan menjadi <strong>1 file JSON gabungan</strong>.
              Data dicocokkan berdasarkan <em>NSM madrasah + periode + role penilai</em>, jadi file dari perangkat berbeda tidak saling menimpa.
            </p>
            <div class="row g-2 align-items-end">
              <div class="col-md-6">
                <label class="form-label text-tiny mb-1" for="gbFiles">File backup (.json) — bisa pilih banyak</label>
                <input type="file" class="form-control form-control-sm" id="gbFiles" accept=".json,application/json" multiple>
              </div>
              <div class="col-md-3">
                <label class="form-label text-tiny mb-1" for="gbMode">Bila skor berbeda</label>
                <select class="form-select form-select-sm" id="gbMode">
                  <option value="fill" selected>Pakai file pertama (aman)</option>
                  <option value="overwrite">Pakai file terakhir</option>
                </select>
              </div>
              <div class="col-md-3">
                <button class="btn btn-sm btn-outline-primary w-100" id="gbPreview"><i class="bi bi-search"></i> Pratinjau</button>
              </div>
            </div>
            <div id="gbPreviewBox" class="mt-3" aria-live="polite"></div>
            <div class="d-flex flex-wrap gap-2 mt-2">
              <button class="btn btn-primary btn-sm" id="gbDownload" disabled><i class="bi bi-file-earmark-arrow-down"></i> Download JSON Gabungan</button>
              <button class="btn btn-outline-success btn-sm" id="gbApply" disabled><i class="bi bi-arrow-down-circle"></i> Gabung ke Data Perangkat Ini</button>
            </div>
            <div class="text-tiny text-muted mt-2">
              <strong>Download JSON Gabungan</strong>: hanya menyatukan file yang dipilih, data di perangkat ini tidak berubah. File hasilnya bisa dikirim ke ketua pokjawas atau di-Restore.
              <strong>Gabung ke Data Perangkat Ini</strong>: file yang dipilih ditambahkan ke data yang sudah ada (tidak menimpa skor yang sudah terisi kecuali memilih "Pakai file terakhir").
            </div>
          </div>
        </div>
      </div>
      <div class="col-12">
        <div class="card border-danger">
          <div class="card-header bg-danger text-white"><i class="bi bi-exclamation-triangle"></i> Zona Berbahaya</div>
          <div class="card-body">
            <p class="text-tiny text-muted mb-2">Hapus semua data PKKM dari browser ini. Tidak bisa diurungkan.</p>
            <button class="btn btn-outline-danger" id="btnWipe"><i class="bi bi-trash3"></i> Hapus Semua Data</button>
          </div>
        </div>
      </div>
    </div>
  `;

  async function aggregateServerAction(action) {
    const save = $('#btnSaveAggregateServer'), load = $('#btnLoadAggregateServer');
    const status = $('#aggregateServerStatus');
    save.disabled = load.disabled = true;
    status.textContent = action === 'save' ? 'Mengirim gabungan ke server… Tunggu konfirmasi berhasil.' : 'Mengambil gabungan dari server…';
    try {
      const result = action === 'save' ? await window.PKKMAggregate.saveServer() : await window.PKKMAggregate.loadServer();
      status.textContent = 'Berhasil ' + (action === 'save' ? 'disimpan ke' : 'dibuka dari') + ' server. ' + (result.saved_at || '');
      toast(action === 'save' ? 'Gabungan berhasil tersimpan di server.' : 'Gabungan server berhasil dibuka.');
      if (action === 'load') setTimeout(() => navigate('#/rekap-kkma?p=all'), 600);
    } catch (e) {
      status.textContent = 'Belum berhasil: ' + e.message + ' Data perangkat tetap tersimpan.';
      toast(e.message, 'error');
    } finally { save.disabled = load.disabled = false; }
  }
  $('#btnSaveAggregateServer').onclick = () => {
    if (confirmAction('Simpan gabungan ke server? Arsip gabungan sebelumnya pada akun ini akan diganti.')) aggregateServerAction('save');
  };
  $('#btnLoadAggregateServer').onclick = () => aggregateServerAction('load');
  $('#btnResumeAggregate').addEventListener('click', async () => {
    try { await window.PKKMAggregate.resume(); navigate('#/rekap-kkma?p=all'); }
    catch (e) { toast(e.message, 'error'); }
  });
  $('#btnExport').addEventListener('click', () => {
    const data = backupAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type:'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = (typeof window.backupFileName === 'function') ? window.backupFileName() : `pkkm_backup_${nowLocal().slice(0,10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Backup diunduh.');
  });

  $('#btnRestore').addEventListener('click', async () => {
    const f = $('#restoreFile').files[0];
    if (!f) { toast('Pilih file backup dulu.', 'error'); return; }
    if (!confirmAction('Restore akan menimpa semua data saat ini. Lanjutkan?')) return;
    try {
      const text = await f.text();
      const json = JSON.parse(text);
      await restoreAll(json);
      toast('Data berhasil di-restore.');
      setTimeout(() => navigate('#/'), 600);
    } catch (e) {
      toast('Gagal restore: ' + e.message, 'error');
    }
  });

  // --- Gabung file JSON ---
  const gb = { entries: null, fileOnly: null, toDevice: null };
  const gbBox = $('#gbPreviewBox');
  const gbEsc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const gbReset = () => {
    gb.entries = gb.fileOnly = gb.toDevice = null;
    $('#gbDownload').disabled = true;
    $('#gbApply').disabled = true;
  };
  $('#gbFiles').addEventListener('change', () => { gbReset(); gbBox.innerHTML = ''; });
  $('#gbMode').addEventListener('change', () => { gbReset(); gbBox.innerHTML = ''; });

  $('#gbPreview').addEventListener('click', async () => {
    gbReset();
    const M = window.PKKMMerge;
    if (!M) { toast('Modul gabung belum termuat. Refresh halaman.', 'error'); return; }
    const files = Array.from($('#gbFiles').files || []);
    if (files.length < 2) { toast('Pilih minimal 2 file JSON untuk digabung.', 'error'); return; }
    // Beri tanda proses supaya pengguna tahu file banyak sedang dihitung.
    const btnPrev = $('#gbPreview');
    btnPrev.disabled = true;
    btnPrev.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Memproses…';
    gbBox.innerHTML = `<div class="text-tiny text-muted"><span class="spinner-border spinner-border-sm"></span> Membaca &amp; menggabung ${files.length} file…</div>`;
    await new Promise((r) => setTimeout(r, 30)); // biar browser sempat menggambar spinner
    const entries = [], errors = [];
    try {
      for (const f of files) {
        try { entries.push(M.readPayload(f.name, await f.text())); }
        catch (e) { errors.push(e.message); }
      }
    } finally {
      btnPrev.disabled = false;
      btnPrev.innerHTML = '<i class="bi bi-search"></i> Pratinjau';
    }
    if (errors.length) {
      gbBox.innerHTML = `<div class="alert alert-danger py-2 text-tiny mb-0"><strong>File tidak dapat dibaca:</strong><ul class="mb-0">${errors.map(m => `<li>${gbEsc(m)}</li>`).join('')}</ul></div>`;
      return;
    }
    const mode = $('#gbMode').value;
    try {
      gb.entries = entries;
      gb.fileOnly = M.planMerge(entries, mode, { emptyBase: true });
      gb.toDevice = M.planMerge(entries, mode);
    } catch (e) {
      gbReset();
      toast('Gagal membaca file: ' + e.message, 'error');
      return;
    }
    const rp = gb.fileOnly.report;
    const d = gb.fileOnly.data;
    const mb = (M.planSize(gb.fileOnly) / 1048576).toFixed(2);
    const dev = gb.toDevice.report;
    gbBox.innerHTML = `
      <div class="table-responsive mb-2">
        <table class="table table-sm table-bordered mb-0">
          <thead class="table-light"><tr><th>File</th><th>Pengawas</th><th class="text-center">Kamad</th><th class="text-center">Periode</th><th class="text-center">Penilaian</th><th class="text-center">Skor</th><th class="text-center">PKB</th></tr></thead>
          <tbody>
            ${rp.files.map(f => `<tr class="text-tiny"><td>${gbEsc(f.name)}</td><td>${gbEsc(f.pengawas || '-')}</td>
              <td class="text-center">${f.counts.kamad}</td><td class="text-center">${f.counts.periode}</td>
              <td class="text-center">${f.counts.penilaian}</td><td class="text-center">${f.counts.skor}</td><td class="text-center">${f.counts.pkb || 0}</td></tr>`).join('')}
            <tr class="fw-semibold table-success"><td colspan="2">Hasil gabungan</td>
              <td class="text-center">${d.kamad.length}</td><td class="text-center">${d.periode.length}</td>
              <td class="text-center">${d.penilaian.length}</td><td class="text-center">${d.skor.length}</td><td class="text-center">${d.pkb.length}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="d-flex flex-wrap gap-2 text-tiny">
        <span class="badge bg-secondary">ukuran ${mb} MB</span>
        ${rp.conflicts.length ? `<span class="badge bg-danger">${rp.conflicts.length} skor berbeda antar file (${mode === 'overwrite' ? 'dipakai file terakhir' : 'dipakai file pertama'})</span>` : '<span class="badge bg-success">tidak ada skor yang bentrok</span>'}
        ${rp.replaced.skor ? `<span class="badge bg-warning text-dark">${rp.replaced.skor} skor diganti file terakhir</span>` : ''}
      </div>
      ${rp.warnings.length ? `<div class="alert alert-warning py-2 text-tiny mt-2 mb-0">${rp.warnings.slice(0, 8).map(gbEsc).join('<br>')}${rp.warnings.length > 8 ? '<br>…' : ''}</div>` : ''}
      <div class="text-tiny text-muted mt-2">Jika digabung ke perangkat ini: +${dev.added.kamad} madrasah, +${dev.added.penilaian} penilaian, +${dev.added.skor} skor baru, ${dev.filled.skor} skor dilengkapi.</div>
      ${Number(mb) > 4 ? `<div class="alert alert-warning py-2 text-tiny mt-2 mb-0"><i class="bi bi-exclamation-triangle"></i> Ukuran hasil gabungan <strong>${mb} MB</strong> — menggunakan penyimpanan besar IndexedDB, bukan batas localStorage. Klik <strong>Gabung ke Data Perangkat Ini</strong> untuk menyimpan di penyimpanan besar IndexedDB, lalu buka Rekap KKM/Kabupaten. Data lokal asli tidak ditimpa. Simpan juga Download JSON Gabungan sebagai cadangan.</div>` : ''}
    `;
    $('#gbDownload').disabled = false;
    $('#gbApply').disabled = false;
  });

  $('#gbDownload').addEventListener('click', () => {
    if (!gb.fileOnly) { toast('Lakukan pratinjau dulu.', 'error'); return; }
    const payload = {
      schema: 'pkkm_v1',
      version: window.PKKM_VERSION,
      exported_at: nowLocal(),
      merged_from: gb.fileOnly.report.files.map(f => f.name),
      data: gb.fileOnly.data,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    // Nama berkas gabungan memakai nama KKM dari data isian (bila ada), sama
    // seperti penamaan backup, agar mudah dikenali saat direkap.
    const wilayah = (typeof window.backupFileName === 'function')
      ? window.backupFileName().replace(/^pkkm_backup_/, '').replace(/_\d{4}-\d{2}-\d{2}\.json$/, '')
      : '';
    const a = document.createElement('a');
    a.href = url;
    a.download = `pkkm_gabungan_${gb.entries.length}-file${wilayah ? '_' + wilayah : ''}_${nowLocal().slice(0,10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('File JSON gabungan diunduh.');
  });

  $('#gbApply').addEventListener('click', async () => {
    if (!gb.toDevice) { toast('Lakukan pratinjau dulu.', 'error'); return; }
    const rp = gb.toDevice.report;
    if (!confirmAction(`Gabungkan ${rp.files.length} file ke data perangkat ini?\n\n+${rp.added.kamad} madrasah, +${rp.added.penilaian} penilaian, +${rp.added.skor} skor.\n\nDisarankan Download Backup JSON dulu.`)) return;
    try {
      $('#gbApply').disabled = true;
      await window.PKKMMerge.applyPlan(gb.toDevice);
      toast('File berhasil digabung ke data perangkat ini.');
      gbReset();
      setTimeout(() => navigate('#/'), 600);
    } catch (e) {
      $('#gbApply').disabled = false;
      toast('Gagal menggabung: ' + e.message, 'error');
    }
  });

  $('#btnWipe').addEventListener('click', async () => {
    if (!confirmAction('Hapus SEMUA data PKKM? Tindakan ini tidak bisa diurungkan.')) return;
    if (!confirmAction('Yakin? Pastikan sudah backup.')) return;
    await wipeAll();
    toast('Semua data dihapus.');
    setTimeout(() => navigate('#/'), 600);
  });
});

// --- Hapus Semua Data -----------------------------------------
// Halaman terpisah agar tindakan destruktif tidak mudah terpencet dari daftar data.
route('#/hapus-data', (root) => {
  root.innerHTML = `
    <div class="page-header"><h5><i class="bi bi-trash3"></i> Hapus Semua Data</h5></div>
    <div class="card border-danger">
      <div class="card-body">
        <div class="alert alert-danger mb-3">
          <strong><i class="bi bi-exclamation-triangle-fill"></i> Peringatan!</strong><br>
          Fitur ini akan menghapus seluruh data PKKM pada perangkat ini, termasuk data kepala madrasah,
          periode, penilaian, skor, bukti dukung, dan pengaturan. Tindakan ini tidak dapat diurungkan.
        </div>
        <p>Jumlah data saat ini: <strong>${Kamad.list().length}</strong> kepala madrasah dan <strong>${Penilaian.list().length}</strong> penilaian.</p>
        <div class="d-flex flex-wrap gap-2">
          <a href="#/backup" class="btn btn-outline-primary"><i class="bi bi-download"></i> Backup Data Dahulu</a>
          <button class="btn btn-danger" id="btnWipeDataPage"><i class="bi bi-trash3"></i> Hapus Semua Data</button>
          <a href="#/" class="btn btn-light">Batal</a>
        </div>
      </div>
    </div>`;
  $('#btnWipeDataPage').addEventListener('click', async () => {
    if (!confirmAction('Hapus SEMUA data PKKM pada perangkat ini? Tindakan ini tidak bisa diurungkan.')) return;
    if (!confirmAction('Konfirmasi terakhir: semua data kepala madrasah, penilaian, skor, bukti, dan pengaturan akan dihapus permanen. Lanjutkan?')) return;
    await wipeAll();
    toast('Semua data PKKM berhasil dihapus.');
    setTimeout(() => navigate('#/'), 600);
  });
});

// --- Pengaturan ------------------------------------------------
route('#/pengaturan', (root) => {
  const bobot = Meta.bobot();
  const bobotRole = window.getBobotRole ? window.getBobotRole() : { pengawas: 50, gtk: 30, komite: 20 };
  const pengawas = (typeof Meta.pengawas === 'function') ? Meta.pengawas() : Meta.get('identitas_pengawas', { nama: '', nip: '' });
  const pokjawas = (typeof Meta.pokjawas === 'function') ? Meta.pokjawas() : Meta.get('identitas_ketua_pokjawas', { nama: '', nip: '' });
  const tempat = (typeof Meta.tempat === 'function') ? Meta.tempat('') : Meta.get('lokasi_ttd', '');
  const kabKota = Meta.kab('');
  const kop = Meta.get('identitas_kop', {});
  const alamatKantor = Meta.get('alamat_kantor', '');

  // Use META komponen list (5 komp) supaya tidak terpengaruh role aktif
  const KOMP_META = window.PKKM_KOMPONEN_META || window.PKKM_KOMPONEN.map(k => ({ no: k.no, code: k.code, label: k.label, bobot_default: 20 }));

  root.innerHTML = `
    <div class="page-header"><h5><i class="bi bi-gear"></i> Pengaturan</h5></div>
    <div class="row g-3">
      <div class="col-12">
        <div class="card">
          <div class="card-header"><i class="bi bi-person-vcard"></i> Identitas Tanda Tangan</div>
          <div class="card-body">
            <p class="text-tiny text-muted mb-2">Isian ini dipakai untuk kop, sampul, lembar pengesahan, dan blok tanda tangan pada semua dokumen cetak. Bila dikosongkan, aplikasi mencoba mengisi otomatis dari akun login dan data madrasah.</p>
            <form id="ttdForm">
              <div class="row g-2">
                <div class="col-12"><label class="form-label text-tiny mb-1">Kop Laporan (3 baris)</label><div class="text-tiny text-muted mb-1">Isi tiga baris kop sesuai identitas instansi. Baris kosong akan dilewati. Kosongkan semua untuk memakai kop bawaan.</div></div>
                ${[1,2,3].map(i => `<div class="col-md-4"><label class="form-label text-tiny mb-1">Baris ${i}</label><input class="form-control form-control-sm" name="kop_${i}" value="${escapeHTML(kop[i] || '')}" placeholder="Teks baris ${i} kop"></div>`).join('')}
                <div class="col-md-4"><label class="form-label text-tiny mb-1">Alamat Kantor</label><input class="form-control form-control-sm" name="alamat_kantor" value="${escapeHTML(alamatKantor)}" placeholder="Alamat lengkap kantor"></div>
                <div class="col-md-4">
                  <label class="form-label text-tiny mb-1">Nama Kabupaten / Kota</label>
                  <input class="form-control form-control-sm" name="kabupaten_kota" value="${escapeHTML(kabKota)}" placeholder="Contoh: Jember, Bondowoso, Banyuwangi...">
                  <div class="text-tiny text-muted mt-1">Tanpa awalan "Kabupaten". Dipakai di navbar dan seluruh kop laporan.</div>
                </div>
                <div class="col-md-4">
                  <label class="form-label text-tiny mb-1">Nama Pengawas</label>
                  <input class="form-control form-control-sm" name="pengawas_nama" value="${escapeHTML(pengawas.nama||'')}" placeholder="Nama lengkap beserta gelar">
                </div>
                <div class="col-md-4">
                  <label class="form-label text-tiny mb-1">NIP Pengawas</label>
                  <input class="form-control form-control-sm" name="pengawas_nip" value="${escapeHTML(pengawas.nip||'')}" placeholder="18 digit">
                </div>
                <div class="col-md-4">
                  <label class="form-label text-tiny mb-1">Nama Ketua Pokjawas</label>
                  <input class="form-control form-control-sm" name="pokjawas_nama" value="${escapeHTML(pokjawas.nama||'')}" placeholder="Nama lengkap beserta gelar">
                </div>
                <div class="col-md-4">
                  <label class="form-label text-tiny mb-1">NIP Ketua Pokjawas</label>
                  <input class="form-control form-control-sm" name="pokjawas_nip" value="${escapeHTML(pokjawas.nip||'')}" placeholder="18 digit">
                </div>
                <div class="col-md-4">
                  <label class="form-label text-tiny mb-1">Lokasi TTD</label>
                  <input class="form-control form-control-sm" name="lokasi_ttd" value="${escapeHTML(tempat)}" placeholder="Kosongkan = ikut nama kabupaten">
                </div>
              </div>
              <button class="btn btn-sm btn-primary mt-3"><i class="bi bi-save"></i> Simpan Identitas</button>
            </form>
          </div>
        </div>
      </div>
      <div class="col-md-6">
        <div class="card h-100">
          <div class="card-header">Bobot Komponen (%)</div>
          <div class="card-body">
            <form id="bobotForm">
              ${KOMP_META.map(k => `
                <div class="mb-2 row">
                  <label class="col-sm-8 col-form-label col-form-label-sm">${k.no}. ${escapeHTML(k.label)}</label>
                  <div class="col-sm-4">
                    <input class="form-control form-control-sm" type="number" name="${k.code}" min="0" max="100" step="0.01" value="${bobot[k.code]}">
                  </div>
                </div>
              `).join('')}
              <div class="text-tiny text-muted mb-2" id="totalBobot"></div>
              <button class="btn btn-sm btn-primary"><i class="bi bi-save"></i> Simpan</button>
              <button type="button" class="btn btn-sm btn-outline-secondary" id="btnResetBobot">Reset Default</button>
            </form>
          </div>
        </div>

        <div class="card mt-3">
          <div class="card-header">Bobot Penilai (Multi-Assessor)</div>
          <div class="card-body">
            <p class="text-tiny text-muted mb-2">Bobot rata-rata kelompok penilai untuk halaman <strong>Rekap Agregat</strong> (terutama penilaian 4 Tahunan). Default Pengawas 50% · Guru/Tendik 30% · Komite/KKKS 20%.</p>
            <form id="bobotRoleForm">
              <div class="mb-2 row">
                <label class="col-sm-8 col-form-label col-form-label-sm">Pengawas Madrasah (gabungan I &amp; II)</label>
                <div class="col-sm-4"><input class="form-control form-control-sm" type="number" name="pengawas" min="0" max="100" step="1" value="${bobotRole.pengawas}"></div>
              </div>
              <div class="mb-2 row">
                <label class="col-sm-8 col-form-label col-form-label-sm">Guru &amp; Tendik (Guru I/II + Tendik I/II)</label>
                <div class="col-sm-4"><input class="form-control form-control-sm" type="number" name="gtk" min="0" max="100" step="1" value="${bobotRole.gtk}"></div>
              </div>
              <div class="mb-2 row">
                <label class="col-sm-8 col-form-label col-form-label-sm">Komite / Kasi-Yayasan / Kabid</label>
                <div class="col-sm-4"><input class="form-control form-control-sm" type="number" name="km_kb_ks" min="0" max="100" step="1" value="${bobotRole.km_kb_ks}"></div>
              </div>
              <div class="text-tiny text-muted mb-2" id="totalBobotRole"></div>
              <button class="btn btn-sm btn-primary"><i class="bi bi-save"></i> Simpan</button>
              <button type="button" class="btn btn-sm btn-outline-secondary" id="btnResetBobotRole">Reset Default</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  `;

  function refreshTotal() {
    let total = 0;
    $$('#bobotForm input[type=number]').forEach(i => total += Number(i.value || 0));
    $('#totalBobot').innerHTML = `Total bobot: <strong>${total.toFixed(2)}%</strong> ${total === 100 ? '<span class="text-success">(ideal)</span>' : '<span class="text-warning">(akan dinormalisasi otomatis)</span>'}`;
  }
  refreshTotal();
  $$('#bobotForm input[type=number]').forEach(i => i.addEventListener('input', refreshTotal));

  $('#bobotForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const map = {};
    for (const [k,v] of fd.entries()) map[k] = Number(v);
    Meta.setBobot(map);
    toast('Bobot disimpan.');
  });

  $('#btnResetBobot').addEventListener('click', () => {
    Meta.setBobot({});
    toast('Bobot direset ke default.');
    render();
  });

  // Bobot role handlers
  function refreshTotalRole() {
    let total = 0;
    $$('#bobotRoleForm input[type=number]').forEach(i => total += Number(i.value || 0));
    $('#totalBobotRole').innerHTML = `Total bobot: <strong>${total.toFixed(0)}%</strong> ${total === 100 ? '<span class="text-success">(ideal)</span>' : '<span class="text-warning">(akan dinormalisasi)</span>'}`;
  }
  refreshTotalRole();
  $$('#bobotRoleForm input[type=number]').forEach(i => i.addEventListener('input', refreshTotalRole));

  $('#bobotRoleForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const map = { pengawas: Number(fd.get('pengawas')), gtk: Number(fd.get('gtk')), km_kb_ks: Number(fd.get('km_kb_ks')) };
    Meta.set('bobot_role', map);
    toast('Bobot penilai disimpan.');
  });

  $('#btnResetBobotRole').addEventListener('click', () => {
    Meta.set('bobot_role', null);
    toast('Bobot penilai direset.');
    render();
  });

  $('#ttdForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    Meta.set('kabupaten_kota', fd.get('kabupaten_kota'));
    Meta.set('lokasi_ttd', fd.get('lokasi_ttd'));
    Meta.set('identitas_kop', { 1: fd.get('kop_1'), 2: fd.get('kop_2'), 3: fd.get('kop_3') });
    Meta.set('alamat_kantor', fd.get('alamat_kantor'));
    Meta.set('identitas_pengawas', { nama: fd.get('pengawas_nama'), nip: fd.get('pengawas_nip') });
    Meta.set('identitas_ketua_pokjawas', { nama: fd.get('pokjawas_nama'), nip: fd.get('pokjawas_nip') });
    syncAuthUI(); // langsung perbarui nama kabupaten di navbar & footer
    toast('Identitas tanda tangan disimpan.');
  });
});

// === Boot ======================================================
route('#/lisensi', (root) => {
  if (typeof LIC !== 'undefined' && LIC.renderPage) LIC.renderPage(root);
  else root.innerHTML = '<div class="alert alert-warning">Modul lisensi belum termuat. Refresh halaman.</div>';
});

route('#/admin/aktivasi', (root) => {
  if (typeof AdminLicense !== 'undefined' && AdminLicense.renderPage) AdminLicense.renderPage(root);
  else root.innerHTML = '<div class="alert alert-warning">Modul admin belum termuat. Refresh halaman.</div>';
});

$('#appVersionLabel').textContent = `v${APP_VERSION}`;
if (!location.hash) location.hash = '#/';
render();

// === Sinkronisasi ke server (VPS) ===
// Dijalankan setelah render pertama. Memasang badge status, menarik data
// dari server bila perangkat ini baru, dan mengirim perubahan berikutnya.
try {
  if (window.CloudSyncPkkm && CloudSyncPkkm.start) {
    Promise.resolve(window.PKKMAggregate && window.PKKMAggregate.ready).then(() => {
      if (!(window.PKKMAggregate && window.PKKMAggregate.active())) CloudSyncPkkm.start();
    });
  }
} catch (e) { console.warn('CloudSyncPkkm start gagal:', e && e.message); }

// Service worker register (PWA)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW reg failed:', err));
  });
}
