// admin-license.js - Panel Admin Pengelolaan Kode Aktivasi PKKM (Tahap 3)
// Route: #/admin/aktivasi — HANYA admin yang punya akses
// Semua operasi via Supabase RPC, tidak ada akses langsung ke tabel
(function () {
  'use strict';

  // Nama kabupaten/kota mengikuti Pengaturan (fleksibel, tidak hardcode)
  function getKab() {
    try {
      if (window.Meta && typeof window.Meta.kab === 'function') return window.Meta.kab('');
      var m = JSON.parse(localStorage.getItem('pkkm_v1_meta') || '{}');
      return (m.kabupaten_kota || '');
    } catch (e) { return ''; }
  }

  var ADMIN_KEY_STORAGE = 'pkkm_admin_key'; // sessionStorage only
  var PAGE_SIZE = 25;
  var allCodes = [];
  var filteredCodes = [];
  var currentPage = 1;
  var currentFilter = 'all';
  var currentSearch = '';
  var currentSort = 'newest';
  // Tab Akun (1 kode = 1 akun)
  var currentTab = 'codes';               // codes | accounts
  var allAccounts = [];
  var filteredAccounts = [];
  var accountPage = 1;
  var accountFilter = 'all';
  var accountSearch = '';
  var accStats = {};

  function esc(s) {
    if (s == null) return '';
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtDate(s) {
    if (!s) return '-';
    try { return new Date(s).toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return s; }
  }

  function shortDevice(d) {
    if (!d) return '-';
    var s = String(d);
    if (s.length <= 16) return esc(s);
    return esc(s.substring(0, 8)) + '...' + esc(s.substring(s.length - 4));
  }

  function isAdmin() {
    // Sumber utama: role dari data akun yang sedang login.
    // CATATAN: admin-license.js dimuat SEBELUM auth.js, jadi window.PKKMAuth
    // belum tentu ada saat halaman ini dibuka. Karena itu localStorage dibaca
    // langsung sebagai jalur utama (sama seperti badge "Admin" di navbar),
    // baru PKKMAuth dipakai sebagai pelengkap bila sudah tersedia.
    try {
      if (String(localStorage.getItem('pkkm_v1_user_role') || '').toLowerCase() === 'admin') return true;
    } catch (e) { /* lanjut */ }
    try {
      if (window.PKKMAuth && typeof window.PKKMAuth.getUserInfo === 'function') {
        var info = window.PKKMAuth.getUserInfo() || {};
        if (String(info.role || '').toLowerCase() === 'admin') return true;
      }
    } catch (e) { /* lanjut ke pemeriksaan cadangan */ }
    // Cadangan: sesi admin VPS (token HMAC dari pkkm-api)
    if (window.SupabaseSync && window.SupabaseSync.adminVpsHasSession && window.SupabaseSync.adminVpsHasSession()) return true;
    // Legacy: admin key Supabase (dihapus saat logout)
    return !!sessionStorage.getItem(ADMIN_KEY_STORAGE);
  }

  // Nama admin yang sedang login di aplikasi (info saja, bukan kunci)
  function adminName() {
    try {
      if (window.PKKMAuth && typeof window.PKKMAuth.getUserInfo === 'function') {
        var info = window.PKKMAuth.getUserInfo() || {};
        if (info.fullname || info.username) return info.fullname || info.username;
      }
    } catch (e) { /* lanjut */ }
    try {
      return localStorage.getItem('pkkm_v1_user_fullname')
          || localStorage.getItem('pkkm_v1_user_username') || 'Admin';
    } catch (e) { return 'Admin'; }
  }

  function toast(msg, type) {
    type = type || 'info';
    var bg = type === 'success' ? '#16a34a' : type === 'danger' ? '#dc2626' : '#2563eb';
    var el = document.createElement('div');
    el.className = 'admin-toast';
    el.style.cssText = 'position:fixed;top:20px;right:20px;z-index:9999;background:' + bg + ';color:#fff;padding:12px 20px;border-radius:8px;font-size:.9rem;box-shadow:0 4px 12px rgba(0,0,0,.15);max-width:350px;word-wrap:break-word;';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 300); }, 3000);
  }

  // ================================================================
  // RENDER PAGE
  // ================================================================
  async function renderPage(root) {
    // Tanpa login kedua: hak akses mengikuti sesi login aplikasi (role admin).
    if (!isAdmin()) {
      root.innerHTML = renderNoAccess();
      return;
    }

    await renderPanel(root);
  }

  // Bukan admin → keterangan singkat, tanpa form login
  function renderNoAccess() {
    var html = '<div class="container py-4" style="max-width:520px">';
    html += '<div class="card shadow-sm"><div class="card-body text-center">';
    html += '<div style="font-size:2rem;">🔒</div>';
    html += '<h5 class="mt-2 mb-2">Halaman Khusus Admin</h5>';
    html += '<p class="text-muted small mb-3">Halaman ini hanya dapat dibuka oleh akun dengan peran <b>admin</b>. '
         + 'Silakan keluar lalu masuk kembali memakai akun admin aplikasi — tidak ada login tambahan di halaman ini.</p>';
    html += '<a href="#/" class="btn btn-primary btn-sm"><i class="bi bi-house"></i> Kembali ke Beranda</a>';
    html += '</div></div></div>';
    return html;
  }

  async function renderPanel(root) {
    var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    root.innerHTML = '<div class="container py-3" style="max-width:1200px"><div class="text-center py-4"><div class="spinner-border text-primary"></div><div class="mt-2 text-muted small">Memuat data aktivasi...</div></div></div>';

    try {
      var stats = await window.SupabaseSync.adminGetStats(key);
      var codes = await window.SupabaseSync.adminListCodes(key);
      allCodes = codes || [];
      filteredCodes = allCodes.slice();
      try {
        var accounts = await window.SupabaseSync.adminListAccounts(key);
        allAccounts = accounts || [];
        filteredAccounts = allAccounts.slice();
      } catch (ea) { allAccounts = []; filteredAccounts = []; }
      try {
        var as = await window.SupabaseSync.adminGetAccountStats(key);
        accStats = (as && as.success !== false) ? as : {};
      } catch (es) { accStats = {}; }
    } catch (e) {
      root.innerHTML = '<div class="container py-4"><div class="alert alert-danger">Gagal memuat data: ' + esc(e.message) + '</div></div>';
      return;
    }

    if (!stats || stats.success === false) {
      // Sesi admin tidak valid → bersihkan kredensial cadangan, bukan minta login ulang
      if (window.SupabaseSync && window.SupabaseSync.adminVpsLogout) window.SupabaseSync.adminVpsLogout();
      sessionStorage.removeItem(ADMIN_KEY_STORAGE);
      root.innerHTML = renderNoAccess();
      return;
    }

    var html = '<div class="container py-3" style="max-width:1200px">';

    // Header
    html += '<div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">';
    html += '<div><h4 class="mb-0"><i class="bi bi-shield-lock-fill"></i> Manajemen Lisensi</h4>';
    html += '<p class="text-muted small mb-0">Kelola kode aktivasi & akun pengguna aplikasi PKKM'
         + ' <span class="badge bg-secondary ms-1">Admin: ' + esc(adminName()) + '</span></p></div>';
    html += '<button class="btn btn-sm btn-outline-secondary" id="btnAdminRefreshTop"><i class="bi bi-arrow-clockwise"></i> Muat Ulang</button>';
    html += '</div>';

    // Tab: Kode Aktivasi | Akun
    html += '<ul class="nav nav-tabs mb-3">';
    html += '<li class="nav-item"><button class="nav-link' + (currentTab === 'codes' ? ' active' : '') + '" id="tabCodes"><i class="bi bi-key"></i> Kode Aktivasi</button></li>';
    html += '<li class="nav-item"><button class="nav-link' + (currentTab === 'accounts' ? ' active' : '') + '" id="tabAccounts"><i class="bi bi-people"></i> Akun <span id="accCount" class="badge bg-secondary"></span></button></li>';
    html += '</ul>';

    // ============ TAB KODE ============
    html += '<div id="codesTab"' + (currentTab === 'codes' ? '' : ' style="display:none"') + '>';

    // Dashboard ringkas
    html += '<div class="row g-2 mb-3">';
    html += renderStatCard('Total Kode', stats.total || 0, 'primary');
    html += renderStatCard('Belum Digunakan', stats.unused || 0, 'success');
    html += renderStatCard('Sudah Digunakan', stats.used || 0, 'info');
    html += renderStatCard('Dinonaktifkan', stats.revoked || 0, 'danger');
    html += '</div>';

    // Toolbar
    html += '<div class="card shadow-sm mb-3"><div class="card-body">';
    html += '<div class="d-flex gap-2 flex-wrap mb-2">';
    html += '<button class="btn btn-primary btn-sm" id="btnCreate"><i class="bi bi-plus-circle"></i> Buat Kode Aktivasi</button>';
    html += '<button class="btn btn-outline-success btn-sm" id="btnExportCodes"><i class="bi bi-file-earmark-excel"></i> Export Excel</button>';
    html += '<button class="btn btn-outline-secondary btn-sm" id="btnRefresh"><i class="bi bi-arrow-clockwise"></i> Refresh</button>';
    html += '<button class="btn btn-outline-info btn-sm" id="btnAuditLog"><i class="bi bi-clock-history"></i> Audit Log</button>';
    html += '</div>';

    // Search + Filter
    html += '<div class="row g-2 align-items-center">';
    html += '<div class="col-md-6"><input type="text" id="searchInput" class="form-control form-control-sm" placeholder="Cari kode, catatan, device ID..."></div>';
    html += '<div class="col-md-3"><select id="filterSelect" class="form-select form-select-sm">';
    html += '<option value="all">Semua</option>';
    html += '<option value="unused">Belum Digunakan</option>';
    html += '<option value="used">Sudah Digunakan</option>';
    html += '<option value="revoked">Dinonaktifkan</option>';
    html += '</select></div>';
    html += '<div class="col-md-3"><select id="sortSelect" class="form-select form-select-sm">';
    html += '<option value="newest">Terbaru</option>';
    html += '<option value="oldest">Terlama</option>';
    html += '<option value="code-az">Kode A-Z</option>';
    html += '<option value="status">Status</option>';
    html += '</select></div>';
    html += '</div>'; // row

    html += '</div></div>'; // card

    // Table/card container
    html += '<div id="codesContainer"></div>';

    // Pagination
    html += '<div id="pagination" class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3"></div>';

    html += '</div>'; // codesTab

    // ============ TAB AKUN ============
    html += '<div id="accountsTab"' + (currentTab === 'accounts' ? '' : ' style="display:none"') + '>';
    html += '<div class="row g-2 mb-3">';
    html += renderStatCard('Total Akun', accStats.total_accounts || 0, 'primary');
    html += renderStatCard('Akun Aktif', accStats.active_accounts || 0, 'success');
    html += renderStatCard('Akun Nonaktif', accStats.revoked_accounts || 0, 'danger');
    html += renderStatCard('Kode Terpakai', accStats.codes_with_account || 0, 'info');
    html += '</div>';
    html += '<div class="card shadow-sm mb-3"><div class="card-body">';
    html += '<div class="d-flex gap-2 flex-wrap mb-2">';
    html += '<button class="btn btn-outline-success btn-sm" id="btnExportAccounts"><i class="bi bi-file-earmark-excel"></i> Export Excel</button>';
    html += '<button class="btn btn-outline-secondary btn-sm" id="btnAccRefresh"><i class="bi bi-arrow-clockwise"></i> Refresh</button>';
    html += '</div>';
    html += '<div class="row g-2 align-items-center">';
    html += '<div class="col-md-8"><input type="text" id="accSearchInput" class="form-control form-control-sm" placeholder="Cari username, nama, madrasah, kode..."></div>';
    html += '<div class="col-md-4"><select id="accFilterSelect" class="form-select form-select-sm">';
    html += '<option value="all">Semua</option>';
    html += '<option value="active">Aktif</option>';
    html += '<option value="revoked">Nonaktif</option>';
    html += '</select></div>';
    html += '</div>';
    html += '</div></div>';
    html += '<div id="accountsContainer"></div>';
    html += '<div id="accPagination" class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3"></div>';
    html += '</div>'; // accountsTab

    html += '</div>'; // container

    root.innerHTML = html;
    bindToolbar(root);
    bindTab(root);
    applyFilter();
    renderAccounts();
  }

  function renderStatCard(label, value, color) {
    var colors = { primary: 'primary', success: 'success', info: 'info', danger: 'danger' };
    return '<div class="col-6 col-md-3"><div class="card border-' + (colors[color] || 'primary') + '"><div class="card-body text-center py-2 px-1"><div class="h4 mb-0 text-' + (colors[color] || 'primary') + '">' + value + '</div><div class="small text-muted">' + label + '</div></div></div></div>';
  }

  // ================================================================
  // FILTER + SEARCH + SORT
  // ================================================================
  // Status server adalah sumber utama; perangkat legacy bisa kosong
  // meskipun kode sudah terhubung dengan akun pengguna baru.
  function codeIsUsed(c) {
    if (c.status === 'revoked' || c.status === 'unused') return false;
    return c.status === 'activated' || !!(c.used_by || c.used_at || c.account_username);
  }

  function applyFilter() {
    filteredCodes = allCodes.filter(function (c) {
      // Filter
      if (currentFilter === 'unused' && (c.status === 'revoked' || codeIsUsed(c))) return false;
      if (currentFilter === 'used' && !codeIsUsed(c)) return false;
      if (currentFilter === 'revoked' && c.status !== 'revoked') return false;

      // Search
      if (currentSearch) {
        var q = currentSearch.toLowerCase();
        var haystack = ((c.code || '') + ' ' + (c.recipient || '') + ' ' + (c.used_by || '') + ' ' + (c.note || '')).toLowerCase();
        if (haystack.indexOf(q) === -1) return false;
      }
      return true;
    });

    // Sort
    filteredCodes.sort(function (a, b) {
      switch (currentSort) {
        case 'oldest': return new Date(a.created_at || 0) - new Date(b.created_at || 0);
        case 'code-az': return (a.code || '').localeCompare(b.code || '');
        case 'status': return (a.status || '').localeCompare(b.status || '');
        case 'newest':
        default: return new Date(b.created_at || 0) - new Date(a.created_at || 0);
      }
    });

    currentPage = 1;
    renderCodes();
  }

  // ================================================================
  // RENDER TABLE / CARDS
  // ================================================================
  function renderCodes() {
    var container = document.getElementById('codesContainer');
    if (!container) return;

    var total = filteredCodes.length;
    var pages = Math.ceil(total / PAGE_SIZE);
    if (currentPage > pages) currentPage = pages || 1;
    var start = (currentPage - 1) * PAGE_SIZE;
    var end = Math.min(start + PAGE_SIZE, total);
    var pageData = filteredCodes.slice(start, end);

    if (total === 0) {
      container.innerHTML = '<div class="card shadow-sm"><div class="card-body text-center py-4 text-muted"><i class="bi bi-inbox fs-1"></i><p class="mt-2 mb-3">Belum ada kode aktivasi.</p><button class="btn btn-primary btn-sm" onclick="document.getElementById(\'btnCreate\').click()"><i class="bi bi-plus-circle"></i> Buat Kode Aktivasi</button></div></div>';
      renderPagination();
      return;
    }

    // Deteksi mobile
    var isMobile = window.innerWidth < 768;

    if (isMobile) {
      // Card layout untuk mobile
      var html = '<div class="d-flex flex-column gap-2">';
      pageData.forEach(function (c, idx) {
        var num = start + idx + 1;
        html += renderCard(c, num);
      });
      html += '</div>';
      container.innerHTML = html;
    } else {
      // Table untuk desktop
      var html = '<div class="card shadow-sm"><div class="table-responsive"><table class="table table-sm table-hover mb-0" style="font-size:.85rem">';
      html += '<thead class="table-light"><tr>';
      html += '<th style="width:40px">No</th><th>Kode Aktivasi</th><th>Status</th><th>Perangkat</th><th>Digunakan</th><th>Catatan</th><th style="width:1px" class="text-center">Aksi</th>';
      html += '</tr></thead><tbody>';
      pageData.forEach(function (c, idx) {
        var num = start + idx + 1;
        html += renderRow(c, num);
      });
      html += '</tbody></table></div></div>';
      container.innerHTML = html;
    }

    bindCodeActions(container);
    renderPagination();
  }

  function statusBadge(c) {
    if (c.status === 'revoked') return '<span class="badge bg-danger">Dinonaktifkan</span>';
    if (isInvalidCode(c)) return '<span class="badge bg-warning text-dark">Format Rusak</span>';
    if (codeIsUsed(c)) return '<span class="badge bg-success">Sudah Digunakan</span>';
    return '<span class="badge bg-info text-dark">Belum Digunakan</span>';
  }

  // Kode dianggap rusak bila panjang/format tidak sesuai PKKM-XXXX-XXXX-XXXX (19 char)
  var CODE_PATTERN = /^PKKM-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
  function isInvalidCode(c) {
    if (c.status === 'invalid') return true;
    return !CODE_PATTERN.test(String(c.code || ''));
  }

  function renderRow(c, num) {
    var safeCode = esc(c.code);
    var html = '<tr>';
    html += '<td>' + num + '</td>';
    html += '<td><code class="user-select-all">' + safeCode + '</code></td>';
    html += '<td>' + statusBadge(c) + '</td>';
    html += '<td class="small">' + shortDevice(c.used_by) + '</td>';
    html += '<td class="small">' + (c.used_at ? fmtDate(c.used_at) : '-') + '</td>';
    html += '<td class="small">' + esc(c.recipient || c.note || '-') + '</td>';
    html += '<td class="text-center text-nowrap">' + renderActions(c) + '</td>';
    html += '</tr>';
    return html;
  }

  function renderCard(c, num) {
    var safeCode = esc(c.code);
    var html = '<div class="card shadow-sm"><div class="card-body py-2 px-3">';
    html += '<div class="d-flex justify-content-between align-items-start">';
    html += '<div><code class="user-select-all fw-bold">' + safeCode + '</code></div>';
    html += '<div>' + statusBadge(c) + '</div>';
    html += '</div>';
    html += '<div class="small text-muted mt-1">';
    html += '<div><b>Perangkat:</b> ' + shortDevice(c.used_by) + '</div>';
    html += '<div><b>Digunakan:</b> ' + (c.used_at ? fmtDate(c.used_at) : '-') + '</div>';
    if (c.recipient || c.note) html += '<div><b>Catatan:</b> ' + esc(c.recipient || c.note) + '</div>';
    html += '</div>';
    html += '<div class="d-flex gap-1 mt-2 flex-wrap">' + renderActions(c, true) + '</div>';
    html += '</div></div>';
    return html;
  }

  function renderActions(c, isCard) {
    var safeCode = esc(c.code);
    var btns = '';

    // Copy
    btns += '<button class="btn btn-sm btn-outline-secondary" data-copy="' + safeCode + '" title="Salin"><i class="bi bi-clipboard"></i>' + (isCard ? ' Salin' : '') + '</button>';

    // Detail
    btns += '<button class="btn btn-sm btn-outline-info" data-detail="' + safeCode + '" title="Detail"><i class="bi bi-info-circle"></i>' + (isCard ? ' Detail' : '') + '</button>';

    // Edit catatan/penerima (semua kode)
    btns += '<button class="btn btn-sm btn-outline-primary" data-edit="' + safeCode + '" title="Edit Catatan"><i class="bi bi-pencil"></i>' + (isCard ? ' Edit' : '') + '</button>';

    // Reset device (hanya jika used_by ada dan status active)
    if (c.used_by && c.status === 'active') {
      btns += '<button class="btn btn-sm btn-outline-warning" data-reset="' + safeCode + '" title="Reset Perangkat"><i class="bi bi-unlock"></i>' + (isCard ? ' Reset' : '') + '</button>';
    }

    // Nonaktifkan (hanya jika active)
    if (c.status === 'active' || c.status === 'unused' || c.status === 'activated') {
      btns += '<button class="btn btn-sm btn-outline-danger" data-revoke="' + safeCode + '" title="Nonaktifkan"><i class="bi bi-x-circle"></i>' + (isCard ? ' Nonaktifkan' : '') + '</button>';
    }

    // Aktifkan kembali (hanya jika revoked)
    if (c.status === 'revoked') {
      btns += '<button class="btn btn-sm btn-outline-success" data-reactivate="' + safeCode + '" title="Aktifkan Kembali"><i class="bi bi-arrow-clockwise"></i>' + (isCard ? ' Aktifkan' : '') + '</button>';
    }

    // Hapus (semua kode — konfirmasi ketat untuk yang sudah dipakai)
    btns += '<button class="btn btn-sm btn-outline-danger" data-delete="' + safeCode + '" title="Hapus"><i class="bi bi-trash"></i>' + (isCard ? ' Hapus' : '') + '</button>';

    return btns;
  }

  // ================================================================
  // PAGINATION
  // ================================================================
  function renderPagination() {
    var container = document.getElementById('pagination');
    if (!container) return;
    var total = filteredCodes.length;
    var pages = Math.ceil(total / PAGE_SIZE);
    if (pages <= 1) { container.innerHTML = '<div class="small text-muted">' + total + ' kode</div>'; return; }

    var html = '<div class="small text-muted">Menampilkan ' + ((currentPage - 1) * PAGE_SIZE + 1) + '–' + Math.min(currentPage * PAGE_SIZE, total) + ' dari ' + total + ' kode</div>';
    html += '<div class="d-flex gap-1 align-items-center">';
    if (currentPage > 1) html += '<button class="btn btn-sm btn-outline-secondary" id="prevPage">‹ Sebelumnya</button>';
    html += '<span class="small">Halaman ' + currentPage + ' / ' + pages + '</span>';
    if (currentPage < pages) html += '<button class="btn btn-sm btn-outline-secondary" id="nextPage">Berikutnya ›</button>';
    html += '</div>';
    container.innerHTML = html;

    var prev = document.getElementById('prevPage');
    var next = document.getElementById('nextPage');
    if (prev) prev.addEventListener('click', function () { currentPage--; renderCodes(); });
    if (next) next.addEventListener('click', function () { currentPage++; renderCodes(); });
  }

  // ================================================================
  // TAB AKUN (1 kode = 1 akun)
  // ================================================================
  function bindTab(root) {
    var tabC = root.querySelector('#tabCodes');
    var tabA = root.querySelector('#tabAccounts');
    var elC = root.querySelector('#codesTab');
    var elA = root.querySelector('#accountsTab');
    if (tabC) tabC.addEventListener('click', function () {
      currentTab = 'codes';
      tabC.classList.add('active'); tabA.classList.remove('active');
      elC.style.display = ''; elA.style.display = 'none';
    });
    if (tabA) tabA.addEventListener('click', function () {
      currentTab = 'accounts';
      tabA.classList.add('active'); tabC.classList.remove('active');
      elA.style.display = ''; elC.style.display = 'none';
      renderAccounts();
    });
    var badge = root.querySelector('#accCount');
    if (badge) badge.textContent = allAccounts.length;
  }

  function accountStatusBadge(a) {
    if (a.status === 'revoked') return '<span class="badge bg-danger">Nonaktif</span>';
    if (a.license_active === false) return '<span class="badge bg-warning text-dark">Kode Nonaktif</span>';
    return '<span class="badge bg-success">Aktif</span>';
  }

  function applyAccountFilter() {
    filteredAccounts = allAccounts.filter(function (a) {
      if (accountFilter === 'active' && a.status !== 'active') return false;
      if (accountFilter === 'revoked' && a.status !== 'revoked') return false;
      if (accountSearch) {
        var q = accountSearch.toLowerCase();
        var hay = ((a.username || '') + ' ' + (a.fullname || '') + ' ' + (a.madrasah || '') + ' ' + (a.license_code || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    accountPage = 1;
    renderAccounts();
  }

  function renderAccounts() {
    var container = document.getElementById('accountsContainer');
    if (!container) return;
    filteredAccounts = allAccounts.filter(function (a) {
      if (accountFilter === 'active' && a.status !== 'active') return false;
      if (accountFilter === 'revoked' && a.status !== 'revoked') return false;
      if (accountSearch) {
        var q = accountSearch.toLowerCase();
        var hay = ((a.username || '') + ' ' + (a.fullname || '') + ' ' + (a.madrasah || '') + ' ' + (a.license_code || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var total = filteredAccounts.length;
    var pages = Math.ceil(total / PAGE_SIZE);
    if (accountPage > pages) accountPage = pages || 1;
    var start = (accountPage - 1) * PAGE_SIZE;
    var end = Math.min(start + PAGE_SIZE, total);
    var pageData = filteredAccounts.slice(start, end);

    if (total === 0) {
      container.innerHTML = '<div class="card shadow-sm"><div class="card-body text-center py-4 text-muted"><i class="bi bi-people fs-1"></i><p class="mt-2 mb-0">Belum ada akun terdaftar.</p><p class="small mb-0">Akun muncul setelah pengguna melakukan aktivasi akun.</p></div></div>';
      renderAccPagination();
      return;
    }

    var isMobile = window.innerWidth < 768;
    if (isMobile) {
      var h = '<div class="d-flex flex-column gap-2">';
      pageData.forEach(function (a) { h += renderAccountCard(a); });
      h += '</div>';
      container.innerHTML = h;
    } else {
      var html = '<div class="card shadow-sm"><div class="table-responsive"><table class="table table-sm table-hover mb-0" style="font-size:.85rem">';
      html += '<thead class="table-light"><tr><th style="width:40px">No</th><th>Username</th><th>Nama / Madrasah</th><th>Kode Aktivasi</th><th>Status</th><th>Login Terakhir</th><th style="width:1px" class="text-center">Aksi</th></tr></thead><tbody>';
      pageData.forEach(function (a, idx) { html += renderAccountRow(a, start + idx + 1); });
      html += '</tbody></table></div></div>';
      container.innerHTML = html;
    }

    bindAccountActions(container);
    renderAccPagination();
  }

  function renderAccountRow(a, num) {
    var html = '<tr>';
    html += '<td>' + num + '</td>';
    html += '<td><span class="fw-semibold">' + esc(a.username) + '</span></td>';
    html += '<td class="small">' + esc(a.fullname || '-') + (a.madrasah ? '<div class="text-muted">' + esc(a.madrasah) + '</div>' : '') + '</td>';
    html += '<td><code class="user-select-all">' + esc(a.license_code || '-') + '</code></td>';
    html += '<td>' + accountStatusBadge(a) + '</td>';
    html += '<td class="small">' + (a.last_login_at ? fmtDate(a.last_login_at) : '-') + '</td>';
    html += '<td class="text-center text-nowrap">' + renderAccountActions(a) + '</td>';
    html += '</tr>';
    return html;
  }

  function renderAccountCard(a) {
    return '<div class="card shadow-sm"><div class="card-body py-2 px-3">' +
      '<div class="d-flex justify-content-between align-items-start"><div><span class="fw-bold">' + esc(a.username) + '</span></div><div>' + accountStatusBadge(a) + '</div></div>' +
      '<div class="small text-muted mt-1"><div><b>Nama:</b> ' + esc(a.fullname || '-') + '</div>' +
      '<div><b>Madrasah:</b> ' + esc(a.madrasah || '-') + '</div>' +
      '<div><b>Kode:</b> <code>' + esc(a.license_code || '-') + '</code></div>' +
      '<div><b>Login terakhir:</b> ' + (a.last_login_at ? fmtDate(a.last_login_at) : '-') + '</div></div>' +
      '<div class="d-flex gap-1 mt-2 flex-wrap">' + renderAccountActions(a, true) + '</div></div></div>';
  }

  function renderAccountActions(a, isCard) {
    var id = esc(a.id);
    var btns = '';
    btns += '<button class="btn btn-sm btn-outline-info" data-acc-edit="' + id + '" title="Edit Akun"><i class="bi bi-pencil"></i>' + (isCard ? ' Edit Akun' : '') + '</button>';
    btns += '<button class="btn btn-sm btn-outline-primary" data-acc-reset-pw="' + id + '" title="Reset Password"><i class="bi bi-key"></i>' + (isCard ? ' Reset PW' : '') + '</button>';
    if (a.status === 'active') {
      btns += '<button class="btn btn-sm btn-outline-warning" data-acc-revoke="' + id + '" title="Nonaktifkan Akun"><i class="bi bi-pause-circle"></i>' + (isCard ? ' Nonaktifkan' : '') + '</button>';
    } else {
      btns += '<button class="btn btn-sm btn-outline-success" data-acc-reactivate="' + id + '" title="Aktifkan Akun"><i class="bi bi-play-circle"></i>' + (isCard ? ' Aktifkan' : '') + '</button>';
    }
    btns += '<button class="btn btn-sm btn-outline-danger" data-acc-delete="' + id + '" title="Hapus Akun"><i class="bi bi-trash"></i>' + (isCard ? ' Hapus' : '') + '</button>';
    return btns;
  }

  function renderAccPagination() {
    var container = document.getElementById('accPagination');
    if (!container) return;
    var total = filteredAccounts.length;
    var pages = Math.ceil(total / PAGE_SIZE);
    if (pages <= 1) { container.innerHTML = '<div class="small text-muted">' + total + ' akun</div>'; return; }
    var html = '<div class="small text-muted">Menampilkan ' + ((accountPage - 1) * PAGE_SIZE + 1) + '–' + Math.min(accountPage * PAGE_SIZE, total) + ' dari ' + total + ' akun</div>';
    html += '<div class="d-flex gap-1 align-items-center">';
    if (accountPage > 1) html += '<button class="btn btn-sm btn-outline-secondary" id="accPrevPage">‹ Sebelumnya</button>';
    html += '<span class="small">Halaman ' + accountPage + ' / ' + pages + '</span>';
    if (accountPage < pages) html += '<button class="btn btn-sm btn-outline-secondary" id="accNextPage">Berikutnya ›</button>';
    html += '</div>';
    container.innerHTML = html;
    var prev = document.getElementById('accPrevPage');
    var next = document.getElementById('accNextPage');
    if (prev) prev.addEventListener('click', function () { accountPage--; renderAccounts(); });
    if (next) next.addEventListener('click', function () { accountPage++; renderAccounts(); });
  }

  function bindAccountActions(container) {
    var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);

    container.querySelectorAll('[data-acc-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-acc-edit');
        var a = allAccounts.find(function (x) { return String(x.id) === String(id); });
        if (a) showEditAccountModal(a);
      });
    });

    container.querySelectorAll('[data-acc-revoke]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-acc-revoke');
        var a = allAccounts.find(function (x) { return x.id === id; });
        if (!confirm('Nonaktifkan akun "' + (a ? a.username : id) + '"?\n\nAkun tidak bisa login sampai diaktifkan kembali.')) return;
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var r = await window.SupabaseSync.adminRevokeAccount(id, key);
        if (r.success) { toast('Akun dinonaktifkan.', 'success'); await reloadAccounts(); }
        else { toast('Gagal: ' + (r.reason || 'unknown'), 'danger'); btn.disabled = false; btn.innerHTML = '<i class="bi bi-pause-circle"></i> Nonaktifkan'; }
      });
    });

    container.querySelectorAll('[data-acc-reactivate]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-acc-reactivate');
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var r = await window.SupabaseSync.adminReactivateAccount(id, key);
        if (r.success) { toast('Akun diaktifkan kembali.', 'success'); await reloadAccounts(); }
        else { toast('Gagal: ' + (r.reason || 'unknown'), 'danger'); btn.disabled = false; btn.innerHTML = '<i class="bi bi-play-circle"></i> Aktifkan'; }
      });
    });

    container.querySelectorAll('[data-acc-delete]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-acc-delete');
        var a = allAccounts.find(function (x) { return x.id === id; });
        var msg = 'HAPUS akun "' + (a ? a.username : id) + '"?\n\nSetelah dihapus, kode aktivasi "' + (a ? a.license_code : '') + '" bisa dipakai untuk mendaftarkan akun baru. Tindakan ini TIDAK DAPAT DIBATALKAN.\n\nKetik HAPUS untuk konfirmasi:';
        var input = prompt(msg);
        if (input !== 'HAPUS') { if (input !== null) toast('Penghapusan dibatalkan.', 'info'); return; }
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var r = await window.SupabaseSync.adminDeleteAccount(id, key);
        if (r.success) { toast('Akun berhasil dihapus.', 'success'); await reloadAccounts(); }
        else { toast('Gagal: ' + (r.reason || 'unknown'), 'danger'); btn.disabled = false; btn.innerHTML = '<i class="bi bi-trash"></i> Hapus'; }
      });
    });

    container.querySelectorAll('[data-acc-reset-pw]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-acc-reset-pw');
        var a = allAccounts.find(function (x) { return x.id === id; });
        if (!a) return;
        var newPw = prompt('Reset password untuk akun "' + a.username + '".\n\nMasukkan password baru (min. 6 karakter):');
        if (newPw === null) return;
        if (newPw.length < 6) { toast('Password minimal 6 karakter.', 'danger'); return; }
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var hash = await accountHashLocal(a.username, newPw);
        var r = await window.SupabaseSync.adminResetAccountPassword(id, hash, key);
        if (r.success) { toast('Password akun berhasil direset.', 'success'); btn.disabled = false; btn.innerHTML = '<i class="bi bi-key"></i> Reset PW'; }
        else { toast('Gagal: ' + (r.reason || 'unknown'), 'danger'); btn.disabled = false; btn.innerHTML = '<i class="bi bi-key"></i> Reset PW'; }
      });
    });
  }

  function showEditAccountModal(account) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px;';
    var html = '<div class="card shadow" style="max-width:520px;width:100%;max-height:90vh;overflow-y:auto;">';
    html += '<div class="card-header d-flex justify-content-between align-items-center"><h6 class="mb-0"><i class="bi bi-pencil"></i> Edit Akun</h6><button type="button" class="btn-close" data-edit-account-close></button></div>';
    html += '<form id="editAccountForm" novalidate><div class="card-body">';
    html += '<div class="mb-3"><label class="form-label" for="editAccountUsername">Username <span class="text-danger">*</span></label><input id="editAccountUsername" class="form-control" minlength="4" maxlength="100" required value="' + esc(account.username || '') + '"><div class="form-text">Username dinormalisasi menjadi huruf kecil. Jika username diubah, buat password baru agar hash login tetap sesuai. Perubahan ini tidak menghapus data login atau lisensi.</div></div>';
    html += '<div id="editAccountCredentials" class="border rounded p-3 mb-3" style="display:none"><div class="small fw-semibold mb-2">Password baru untuk username baru</div>';
    html += '<div class="mb-2"><label class="form-label" for="editAccountPassword">Password Baru <span class="text-danger">*</span></label><div class="input-group"><input id="editAccountPassword" type="password" class="form-control" minlength="6" autocomplete="new-password"><button type="button" class="btn btn-outline-secondary" data-account-password-toggle="editAccountPassword" aria-label="Tampilkan password" aria-pressed="false" title="Tampilkan password"><i class="bi bi-eye" aria-hidden="true"></i></button></div><div class="form-text">Minimal 6 karakter.</div></div>';
    html += '<div><label class="form-label" for="editAccountPasswordConfirm">Konfirmasi Password Baru <span class="text-danger">*</span></label><div class="input-group"><input id="editAccountPasswordConfirm" type="password" class="form-control" minlength="6" autocomplete="new-password"><button type="button" class="btn btn-outline-secondary" data-account-password-toggle="editAccountPasswordConfirm" aria-label="Tampilkan password" aria-pressed="false" title="Tampilkan password"><i class="bi bi-eye" aria-hidden="true"></i></button></div></div></div>';
    html += '<div class="mb-3"><label class="form-label">Kode Lisensi</label><input class="form-control" value="' + esc(account.license_code || '') + '" readonly></div>';
    html += '<div class="mb-3"><label class="form-label" for="editAccountFullname">Nama Lengkap <span class="text-danger">*</span></label><input id="editAccountFullname" class="form-control" maxlength="200" required value="' + esc(account.fullname || '') + '"></div>';
    html += '<div class="mb-0"><label class="form-label" for="editAccountMadrasah">Madrasah</label><input id="editAccountMadrasah" class="form-control" maxlength="200" value="' + esc(account.madrasah || '') + '"></div>';
    html += '<div id="editAccountError" class="alert alert-danger py-2 mt-3 mb-0" style="display:none"></div>';
    html += '</div><div class="card-footer d-flex justify-content-end gap-2"><button type="button" class="btn btn-outline-secondary" data-edit-account-close>Batal</button><button type="submit" class="btn btn-primary" id="btnSaveAccount"><i class="bi bi-check-lg"></i> Simpan</button></div></form></div>';
    overlay.innerHTML = html;
    document.body.appendChild(overlay);

    var submitting = false;
    function close() { if (!submitting) overlay.remove(); }
    overlay.querySelectorAll('[data-edit-account-close]').forEach(function (btn) { btn.addEventListener('click', close); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });

    overlay.querySelectorAll('[data-account-password-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var input = overlay.querySelector('#' + btn.getAttribute('data-account-password-toggle'));
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        var label = show ? 'Sembunyikan password' : 'Tampilkan password';
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
        btn.setAttribute('aria-pressed', String(show));
        btn.innerHTML = '<i class="bi ' + (show ? 'bi-eye-slash' : 'bi-eye') + '" aria-hidden="true"></i>';
      });
    });

    var originalUsername = String(account.username || '').trim().toLowerCase();
    var usernameInput = overlay.querySelector('#editAccountUsername');
    var credentialsBox = overlay.querySelector('#editAccountCredentials');
    var passwordInput = overlay.querySelector('#editAccountPassword');
    var passwordConfirmInput = overlay.querySelector('#editAccountPasswordConfirm');
    function normalizedUsername() { return usernameInput.value.trim().toLowerCase(); }
    function syncCredentialFields() {
      var changed = normalizedUsername() !== originalUsername;
      credentialsBox.style.display = changed ? '' : 'none';
      passwordInput.required = changed;
      passwordConfirmInput.required = changed;
      if (!changed) { passwordInput.value = ''; passwordConfirmInput.value = ''; }
    }
    usernameInput.addEventListener('input', syncCredentialFields);
    syncCredentialFields();

    overlay.querySelector('#editAccountForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      if (submitting) return;
      var fullname = overlay.querySelector('#editAccountFullname').value.trim();
      var madrasah = overlay.querySelector('#editAccountMadrasah').value.trim();
      var username = normalizedUsername();
      var usernameChanged = username !== originalUsername;
      var password = passwordInput.value;
      var passwordConfirm = passwordConfirmInput.value;
      var error = overlay.querySelector('#editAccountError');
      error.style.display = 'none'; error.textContent = '';
      if (username.length < 4 || username.length > 100) { error.textContent = 'Username harus 4–100 karakter.'; error.style.display = ''; return; }
      if (usernameChanged && password.length < 6) { error.textContent = 'Password baru minimal 6 karakter untuk mengubah username.'; error.style.display = ''; return; }
      if (usernameChanged && password !== passwordConfirm) { error.textContent = 'Konfirmasi password baru tidak cocok.'; error.style.display = ''; return; }
      if (!fullname) { error.textContent = 'Nama lengkap wajib diisi.'; error.style.display = ''; return; }
      if (fullname.length > 200) { error.textContent = 'Nama lengkap maksimal 200 karakter.'; error.style.display = ''; return; }
      if (madrasah.length > 200) { error.textContent = 'Madrasah maksimal 200 karakter.'; error.style.display = ''; return; }

      submitting = true;
      var saveBtn = overlay.querySelector('#btnSaveAccount');
      saveBtn.disabled = true; saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Menyimpan...';
      try {
        var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
        var credentials = null;
        if (usernameChanged) credentials = { username: username, password_hash: await accountHashLocal(username, password) };
        var r = await window.SupabaseSync.adminEditAccount(account.id, fullname, madrasah, key, null, credentials);
        if (r.success) {
          overlay.remove();
          toast(usernameChanged
            ? (r.message || 'Akun berhasil diperbarui. Gunakan username dan password baru pada login berikutnya.')
            : (r.message || 'Akun berhasil diperbarui.'), 'success');
          await reloadAccounts();
          return;
        }
        error.textContent = r.message || ('Gagal: ' + (r.reason || 'unknown'));
      } catch (err) {
        error.textContent = (err && err.message) || 'Gagal memperbarui akun.';
      }
      error.style.display = '';
      submitting = false;
      saveBtn.disabled = false; saveBtn.innerHTML = '<i class="bi bi-check-lg"></i> Simpan';
    });
  }

  // Hash password akun: SHA-256(username + ':' + password) — harus sama dgn auth.js
  async function accountHashLocal(username, password) {
    var bin = String(username || '').trim().toLowerCase() + ':' + String(password || '');
    if (window.crypto && window.crypto.subtle) {
      try {
        var buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(bin));
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      } catch (e) { /* fallback */ }
    }
    // Fallback pure-JS SHA-256 (sinkron)
    return sha256Sync(bin);
  }

  // Fallback SHA-256 sederhana (sama seperti auth.js)
  function sha256Sync(str) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var maxWord = Math.pow(2, 32), result = '';
    var words = [], asciiBitLength = str.length * 8;
    var hash = sha256Sync.h = sha256Sync.h || [], k = sha256Sync.k = sha256Sync.k || [];
    var primeCounter = k.length;
    if (!hash.length) {
      for (var candidate = 2; primeCounter < 64; candidate++) {
        var isPrime = true;
        for (var factor = 2; factor * factor <= candidate; factor++) if (candidate % factor === 0) isPrime = false;
        if (isPrime) {
          if (primeCounter < 8) hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
          k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
        }
      }
    }
    str += '\x80';
    while (str.length % 64 - 56) str += '\x00';
    for (var i = 0; i < str.length; i++) {
      var j = str.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (var j2 = 0; j2 < words.length;) {
      var w = words.slice(j2, j2 += 16), oldHash = hash.slice(0);
      hash = hash.slice(0, 8);
      for (var i2 = 0; i2 < 64; i2++) {
        var w15 = w[i2 - 15], w2 = w[i2 - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7]
          + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25))
          + ((e & hash[5]) ^ (~e & hash[6]))
          + k[i2]
          + (w[i2] = (i2 < 16) ? w[i2] : (
              w[i2 - 16]
              + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3))
              + w[i2 - 7]
              + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))
            ) | 0);
        var temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (var i3 = 0; i3 < 8; i3++) hash[i3] = (hash[i3] + oldHash[i3]) | 0;
    }
    for (var i4 = 0; i4 < 8; i4++) {
      for (var j4 = 3; j4 + 1; j4--) {
        var b = (hash[i4] >> (j4 * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  async function reloadAccounts() {
    var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    try {
      var accounts = await window.SupabaseSync.adminListAccounts(key);
      allAccounts = accounts || [];
      var as = await window.SupabaseSync.adminGetAccountStats(key);
      accStats = (as && as.success !== false) ? as : {};
      // Update stat cards & badge
      var elA = document.getElementById('accountsTab');
      if (elA) {}
      var badge = document.getElementById('accCount');
      if (badge) badge.textContent = allAccounts.length;
      renderAccounts();
      // Refresh tampilan stat (re-render panel sederhana)
      var appRoot = document.getElementById('appRoot');
      if (appRoot && currentTab === 'accounts') { /* biarkan angka lama, cukup daftar terbaru */ }
    } catch (e) {
      console.warn('[AdminLicense] reloadAccounts error:', e.message);
    }
  }

  // ================================================================
  // BIND TOOLBAR
  // ================================================================
  function bindToolbar(root) {
    var $ = function (s) { return root.querySelector(s); };

    var btnCreate = $('#btnCreate');
    if (btnCreate) btnCreate.addEventListener('click', function () { showCreateModal(root); });

    var btnRefresh = $('#btnRefresh');
    if (btnRefresh) btnRefresh.addEventListener('click', async function () {
      btnRefresh.disabled = true; btnRefresh.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
      await reloadCodes(root);
      btnRefresh.disabled = false; btnRefresh.innerHTML = '<i class="bi bi-arrow-clockwise"></i> Refresh';
      toast('Data berhasil dimuat ulang.', 'success');
    });

    var btnAudit = $('#btnAuditLog');
    if (btnAudit) btnAudit.addEventListener('click', function () { showAuditModal(root); });

    var btnExportCodes = $('#btnExportCodes');
    if (btnExportCodes) btnExportCodes.addEventListener('click', function () { exportCodesExcel(btnExportCodes); });

    var btnExportAccounts = $('#btnExportAccounts');
    if (btnExportAccounts) btnExportAccounts.addEventListener('click', function () { exportAccountsExcel(btnExportAccounts); });

    var btnAccRefresh = $('#btnAccRefresh');
    if (btnAccRefresh) btnAccRefresh.addEventListener('click', async function () {
      btnAccRefresh.disabled = true; btnAccRefresh.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
      await reloadAccounts();
      await reloadCodes(root);
      btnAccRefresh.disabled = false; btnAccRefresh.innerHTML = '<i class="bi bi-arrow-clockwise"></i> Refresh';
      toast('Data berhasil dimuat ulang.', 'success');
    });

    var accSearchInput = $('#accSearchInput');
    if (accSearchInput) accSearchInput.addEventListener('input', function () {
      accountSearch = this.value.trim();
      accountPage = 1;
      renderAccounts();
    });

    var accFilterSelect = $('#accFilterSelect');
    if (accFilterSelect) accFilterSelect.addEventListener('change', function () {
      accountFilter = this.value;
      accountPage = 1;
      renderAccounts();
    });

    var btnTopRefresh = $('#btnAdminRefreshTop');
    if (btnTopRefresh) btnTopRefresh.addEventListener('click', async function () {
      btnTopRefresh.disabled = true; btnTopRefresh.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
      await reloadCodes(root);
      await reloadAccounts();
      btnTopRefresh.disabled = false; btnTopRefresh.innerHTML = '<i class="bi bi-arrow-clockwise"></i> Muat Ulang';
      toast('Data berhasil dimuat ulang.', 'success');
    });

    var searchInput = $('#searchInput');
    if (searchInput) searchInput.addEventListener('input', function () {
      currentSearch = this.value.trim();
      applyFilter();
    });

    var filterSelect = $('#filterSelect');
    if (filterSelect) filterSelect.addEventListener('change', function () {
      currentFilter = this.value;
      applyFilter();
    });

    var sortSelect = $('#sortSelect');
    if (sortSelect) sortSelect.addEventListener('change', function () {
      currentSort = this.value;
      applyFilter();
    });

    // Re-render on resize (mobile/desktop switch)
    var resizeTimer;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { renderCodes(); }, 250);
    });
  }

  // ================================================================
  // BIND CODE ACTIONS (copy, detail, reset, revoke, reactivate, delete)
  // ================================================================
  function bindCodeActions(container) {
    var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);

    container.querySelectorAll('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-copy');
        copyToClipboard(code);
        toast('Kode aktivasi berhasil disalin.', 'success');
      });
    });

    container.querySelectorAll('[data-detail]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-detail');
        var c = allCodes.find(function (x) { return x.code === code; });
        if (c) showDetailModal(c);
      });
    });

    container.querySelectorAll('[data-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var code = btn.getAttribute('data-edit');
        var c = allCodes.find(function (x) { return x.code === code; });
        if (c) showEditModal(c);
      });
    });

    container.querySelectorAll('[data-reset]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var code = btn.getAttribute('data-reset');
        if (!confirm('Reset perangkat untuk kode ' + code + '?\n\nSetelah direset, perangkat lama tidak lagi memiliki hak atas kode ini setelah validasi server berikutnya. Kode dapat digunakan kembali pada perangkat baru.')) return;
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var r = await window.SupabaseSync.adminResetDevice(code, key);
        if (r.success) {
          toast('Perangkat berhasil direset. Kode dapat digunakan kembali.', 'success');
          await reloadCodes(document.getElementById('appRoot') || document.body);
        } else {
          toast('Gagal: ' + (r.reason || 'unknown'), 'danger');
          btn.disabled = false; btn.innerHTML = '<i class="bi bi-unlock"></i> Reset';
        }
      });
    });

    container.querySelectorAll('[data-revoke]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var code = btn.getAttribute('data-revoke');
        if (!confirm('Apakah Anda yakin ingin menonaktifkan kode ' + code + '?\n\nPerangkat yang memakai kode ini akan ditolak pada validasi server berikutnya.')) return;
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var r = await window.SupabaseSync.adminRevokeCode(code, key);
        if (r.success) {
          toast('Kode aktivasi berhasil dinonaktifkan.', 'success');
          await reloadCodes(document.getElementById('appRoot') || document.body);
        } else {
          toast('Gagal: ' + (r.reason || 'unknown'), 'danger');
          btn.disabled = false; btn.innerHTML = '<i class="bi bi-x-circle"></i> Nonaktifkan';
        }
      });
    });

    container.querySelectorAll('[data-reactivate]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var code = btn.getAttribute('data-reactivate');
        if (!confirm('Aktifkan kembali kode ' + code + '?\n\nKode akan kembali berstatus aktif. Jika sebelumnya terikat perangkat, kode tetap untuk perangkat tersebut.')) return;
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var r = await window.SupabaseSync.adminReactivateCode(code, key);
        if (r.success) {
          toast('Kode berhasil diaktifkan kembali.', 'success');
          await reloadCodes(document.getElementById('appRoot') || document.body);
        } else {
          toast('Gagal: ' + (r.reason || 'unknown'), 'danger');
          btn.disabled = false; btn.innerHTML = '<i class="bi bi-arrow-clockwise"></i> Aktifkan';
        }
      });
    });

    container.querySelectorAll('[data-delete]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var code = btn.getAttribute('data-delete');
        var c = allCodes.find(function (x) { return x.code === code; });
        var isUsed = c && codeIsUsed(c);
        var msg = isUsed
          ? 'PERINGATAN: Kode ' + code + ' SUDAH DIGUNAKAN oleh perangkat ' + shortDevice(c.used_by) + '.\n\nMenghapus kode yang sudah terpakai akan mencabut akses permanen. Perangkat tersebut tidak akan bisa validasi lagi. Tindakan ini TIDAK DAPAT DIBATALKAN.\n\nKetik HAPUS untuk konfirmasi:'
          : 'Kode ' + code + ' belum pernah digunakan. Hapus secara permanen?\n\nKetik HAPUS untuk konfirmasi:';
        var input = prompt(msg);
        if (input !== 'HAPUS') { if (input !== null) toast('Penghapusan dibatalkan — input tidak cocok.', 'info'); return; }
        btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
        var r = isUsed
          ? await window.SupabaseSync.adminDeleteCode(code, key)
          : await window.SupabaseSync.adminDeleteUnusedCode(code, key);
        if (r.success) {
          toast('Kode berhasil dihapus.', 'success');
          await reloadCodes(document.getElementById('appRoot') || document.body);
        } else {
          toast('Gagal: ' + (r.reason || 'unknown'), 'danger');
          btn.disabled = false; btn.innerHTML = '<i class="bi bi-trash"></i> Hapus';
        }
      });
    });
  }

  // ================================================================
  // MODAL: CREATE CODES
  // ================================================================
  function showCreateModal(root) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px;';
    var html = '<div class="card shadow" style="max-width:500px;width:100%;max-height:90vh;overflow-y:auto;">';
    html += '<div class="card-header d-flex justify-content-between align-items-center"><h6 class="mb-0"><i class="bi bi-plus-circle"></i> Buat Kode Aktivasi</h6><button class="btn-close" id="closeModal"></button></div>';
    html += '<div class="card-body">';
    html += '<div class="mb-3"><label class="form-label">Jumlah Kode</label>';
    html += '<select id="createCount" class="form-select"><option value="1">1 kode</option><option value="5">5 kode</option><option value="10">10 kode</option><option value="20">20 kode</option><option value="50">50 kode</option><option value="custom">Custom...</option></select>';
    html += '<input type="number" id="createCustom" class="form-control mt-2" placeholder="Masukkan jumlah" min="1" max="100" style="display:none;">';
    html += '</div>';
    html += '<div class="mb-3"><label class="form-label">Catatan (opsional)</label>';
    html += '<input type="text" id="createNote" class="form-control" placeholder="Contoh: Batch Agustus 2026"></div>';
    html += '<button class="btn btn-primary w-100" id="btnDoCreate"><i class="bi bi-magic"></i> Buat Kode</button>';
    html += '<div id="createResult" class="mt-3" style="display:none;"></div>';
    html += '</div></div>';
    overlay.innerHTML = html;
    document.body.appendChild(overlay);

    var closeBtn = overlay.querySelector('#closeModal');
    closeBtn.addEventListener('click', function () { overlay.remove(); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });

    var countSelect = overlay.querySelector('#createCount');
    var customInput = overlay.querySelector('#createCustom');
    countSelect.addEventListener('change', function () {
      customInput.style.display = this.value === 'custom' ? '' : 'none';
    });

    var doBtn = overlay.querySelector('#btnDoCreate');
    doBtn.addEventListener('click', async function () {
      var count = countSelect.value === 'custom' ? parseInt(customInput.value, 10) : parseInt(countSelect.value, 10);
      if (!count || count < 1 || count > 100) { toast('Jumlah tidak valid. Maksimal 100.', 'danger'); return; }
      var note = overlay.querySelector('#createNote').value.trim();
      var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);

      doBtn.disabled = true; doBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Membuat kode...';
      var r = await window.SupabaseSync.adminBatchCreateCodes(count, note, key);
      doBtn.disabled = false; doBtn.innerHTML = '<i class="bi bi-magic"></i> Buat Kode';

      if (r.success && r.codes && r.codes.length) {
        var codes = r.codes;
        var resultHtml = '<div class="alert alert-success py-2"><b>✅ ' + codes.length + ' kode berhasil dibuat.</b></div>';
        resultHtml += '<div class="border rounded p-2 mb-2" style="max-height:200px;overflow-y:auto;font-size:.85rem;">';
        codes.forEach(function (c, i) { resultHtml += '<div class="d-flex justify-content-between align-items-center border-bottom py-1"><code>' + esc(c) + '</code><button class="btn btn-sm btn-outline-secondary py-0" data-copy="' + esc(c) + '"><i class="bi bi-clipboard"></i></button></div>'; });
        resultHtml += '</div>';
        resultHtml += '<button class="btn btn-primary btn-sm w-100" id="btnCopyAll"><i class="bi bi-clipboard-check"></i> Salin Semua</button>';
        var resultDiv = overlay.querySelector('#createResult');
        resultDiv.innerHTML = resultHtml;
        resultDiv.style.display = '';

        // Bind copy buttons
        resultDiv.querySelectorAll('[data-copy]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            copyToClipboard(btn.getAttribute('data-copy'));
            toast('Kode disalin.', 'success');
          });
        });
        // Salin kode SAJA (tanpa nomor urut) supaya bisa ditempel langsung
        // ke kolom Excel. Nomor urut tidak disertakan karena kalau ditempel
        // akan bercampur dengan kolom "NO" yang sudah ada di berkas.
        overlay.querySelector('#btnCopyAll').addEventListener('click', function () {
          copyToClipboard(codes.join('\n'));
          toast(codes.length + ' kode disalin (siap tempel ke Excel).', 'success');
        });

        toast(codes.length + ' kode aktivasi berhasil dibuat.', 'success');
        // Reload data
        await reloadCodes(document.getElementById('appRoot') || document.body);
      } else if (r.reason === 'invalid_format') {
        var badList = (r.badCodes || []).map(function (c) { return '<code>' + esc(c) + '</code>'; }).join(', ');
        var resultDiv2 = overlay.querySelector('#createResult');
        resultDiv2.innerHTML = '<div class="alert alert-warning py-2 mb-0"><b>⚠️ Server mengembalikan kode cacat.</b><br>'
          + '<span class="small">' + badList + '</span><br>'
          + '<span class="small">Jalankan <code>migration_fix_kode_panjang.sql</code> di Supabase lalu buat ulang kode. Cek menu Aktivasi untuk menandai kode rusak.</span></div>';
        resultDiv2.style.display = '';
        toast('Kode yang dihasilkan cacat. Perbaiki generator di Supabase.', 'danger');
        await reloadCodes(document.getElementById('appRoot') || document.body);
      } else {
        toast('Gagal membuat kode: ' + (r.reason || 'unknown'), 'danger');
      }
    });
  }

  // ================================================================
  // MODAL: DETAIL
  // ================================================================
  function showDetailModal(c) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px;';
    var html = '<div class="card shadow" style="max-width:450px;width:100%;">';
    html += '<div class="card-header d-flex justify-content-between align-items-center"><h6 class="mb-0"><i class="bi bi-info-circle"></i> Detail Kode</h6><button class="btn-close" id="closeDetail"></button></div>';
    html += '<div class="card-body" style="font-size:.9rem;">';
    html += '<div class="mb-2"><b>Kode Aktivasi:</b><br><code class="user-select-all">' + esc(c.code) + '</code></div>';
    html += '<div class="mb-2"><b>Status:</b><br>' + statusBadge(c) + '</div>';
    html += '<div class="mb-2"><b>Device ID:</b><br><code style="font-size:.75rem;word-break:break-all;">' + esc(c.used_by || '-') + '</code></div>';
    html += '<div class="mb-2"><b>Tanggal Dibuat:</b><br>' + fmtDate(c.created_at) + '</div>';
    html += '<div class="mb-2"><b>Tanggal Digunakan:</b><br>' + (c.used_at ? fmtDate(c.used_at) : '-') + '</div>';
    html += '<div class="mb-2"><b>Catatan:</b><br>' + esc(c.recipient || c.note || '-') + '</div>';
    if (c.device_info) html += '<div class="mb-2"><b>Info Perangkat:</b><br><span class="small text-muted">' + esc(c.device_info) + '</span></div>';
    html += '</div></div>';
    overlay.innerHTML = html;
    document.body.appendChild(overlay);

    overlay.querySelector('#closeDetail').addEventListener('click', function () { overlay.remove(); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
  }

  // ================================================================
  // MODAL: EDIT CATATAN/PENERIMA
  // ================================================================
  function showEditModal(c) {
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px;';
    var html = '<div class="card shadow" style="max-width:450px;width:100%;">';
    html += '<div class="card-header d-flex justify-content-between align-items-center"><h6 class="mb-0"><i class="bi bi-pencil"></i> Edit Kode Aktivasi</h6><button class="btn-close" id="closeEdit"></button></div>';
    html += '<div class="card-body" style="font-size:.9rem;">';
    html += '<div class="mb-2"><b>Kode:</b><br><code class="user-select-all">' + esc(c.code) + '</code></div>';
    html += '<div class="mb-2"><b>Status:</b><br>' + statusBadge(c) + '</div>';
    html += '<div class="mb-3"><label class="form-label"><b>Catatan / Penerima</b></label>';
    html += '<input type="text" id="editRecipient" class="form-control" value="' + esc(c.recipient || c.note || '') + '" placeholder="Contoh: MTs Negeri 1 Jember">';
    html += '<div class="form-text small">Catatan untuk identifikasi penerima kode (opsional).</div></div>';
    html += '<button class="btn btn-primary w-100" id="btnSaveEdit"><i class="bi bi-check-circle"></i> Simpan Perubahan</button>';
    html += '<div id="editError" class="text-danger mt-2 small" style="display:none;"></div>';
    html += '</div></div>';
    overlay.innerHTML = html;
    document.body.appendChild(overlay);

    var closeBtn = overlay.querySelector('#closeEdit');
    closeBtn.addEventListener('click', function () { overlay.remove(); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });

    var input = overlay.querySelector('#editRecipient');
    input.focus();
    input.select();

    var saveBtn = overlay.querySelector('#btnSaveEdit');
    var errEl = overlay.querySelector('#editError');

    var doSave = async function () {
      var recipient = input.value.trim();
      var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
      saveBtn.disabled = true; saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Menyimpan...';
      try {
        var r = await window.SupabaseSync.adminUpdateRecipient(c.code, recipient, key);
        if (r.success) {
          toast('Catatan berhasil diperbarui.', 'success');
          overlay.remove();
          await reloadCodes(document.getElementById('appRoot') || document.body);
        } else {
          errEl.textContent = 'Gagal: ' + (r.reason || 'unknown');
          errEl.style.display = '';
          saveBtn.disabled = false; saveBtn.innerHTML = '<i class="bi bi-check-circle"></i> Simpan Perubahan';
        }
      } catch (e) {
        errEl.textContent = 'Terjadi kesalahan: ' + e.message;
        errEl.style.display = '';
        saveBtn.disabled = false; saveBtn.innerHTML = '<i class="bi bi-check-circle"></i> Simpan Perubahan';
      }
    };

    saveBtn.addEventListener('click', doSave);
    input.addEventListener('keypress', function (e) { if (e.key === 'Enter') doSave(); });
  }

  // ================================================================
  // MODAL: AUDIT LOG
  // ================================================================
  async function showAuditModal(root) {
    var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    var overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9998;display:flex;align-items:center;justify-content:center;padding:16px;';
    overlay.innerHTML = '<div class="card shadow" style="max-width:600px;width:100%;max-height:80vh;"><div class="card-header d-flex justify-content-between align-items-center"><h6 class="mb-0"><i class="bi bi-clock-history"></i> Audit Log</h6><button class="btn-close" id="closeAudit"></button></div><div class="card-body"><div class="text-center py-3"><div class="spinner-border text-primary"></div><div class="mt-2 text-muted small">Memuat audit log...</div></div></div></div>';
    document.body.appendChild(overlay);

    overlay.querySelector('#closeAudit').addEventListener('click', function () { overlay.remove(); });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });

    var r = await window.SupabaseSync.adminGetAuditLog(key, 50);
    var body = overlay.querySelector('.card-body');
    if (r.success && r.logs && r.logs.length) {
      var html = '<div style="max-height:60vh;overflow-y:auto;font-size:.85rem;">';
      r.logs.forEach(function (l) {
        var color = l.action === 'DELETE' ? 'danger' : l.action === 'REVOKE' ? 'warning' : l.action === 'RESET_DEVICE' ? 'info' : l.action === 'REACTIVATE' ? 'success' : 'primary';
        html += '<div class="border-bottom py-2"><span class="badge bg-' + color + '">' + esc(l.action) + '</span> <code>' + esc(l.license_code) + '</code>';
        if (l.old_device) html += ' <span class="small text-muted">old: ' + shortDevice(l.old_device) + '</span>';
        if (l.new_device) html += ' <span class="small text-muted">new: ' + shortDevice(l.new_device) + '</span>';
        if (l.detail) html += ' <span class="small text-muted">' + esc(l.detail) + '</span>';
        html += '<div class="small text-muted">' + fmtDate(l.created_at) + '</div></div>';
      });
      html += '</div>';
      body.innerHTML = html;
    } else {
      body.innerHTML = '<p class="text-muted text-center">Belum ada audit log.</p>';
    }
  }

  // ================================================================
  // HELPER: RELOAD CODES
  // ================================================================
  async function reloadCodes(root) {
    var key = sessionStorage.getItem(ADMIN_KEY_STORAGE);
    try {
      var codes = await window.SupabaseSync.adminListCodes(key);
      allCodes = codes || [];
      applyFilter();
    } catch (e) {
      console.warn('[AdminLicense] reload error:', e.message);
    }
  }

  // ================================================================
  // EXPORT EXCEL (Kode Aktivasi & Akun)
  // ================================================================
  function xlsDl(wb, filename) {
    var buf = wb.xlsx.writeBuffer();
    return Promise.resolve(buf).then(function (buffer) {
      var blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      if (window.saveAs) {
        window.saveAs(blob, filename);
      } else {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }
    });
  }

  function xlsHeader(ws, cols) {
    var row = ws.addRow(cols);
    row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3D6E' } };
    row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    row.height = 22;
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    return row;
  }

  function xlsDate(s) {
    if (!s) return '';
    var d = new Date(s);
    return isNaN(d.getTime()) ? s : d;
  }

  function xlsStamp() { return new Date().toISOString().slice(0, 10); }

  function codeStatusText(c) {
    if (c.status === 'revoked') return 'Dinonaktifkan';
    if (codeIsUsed(c)) return 'Sudah Digunakan';
    return 'Belum Digunakan';
  }

  function accountStatusText(a) {
    if (a.status === 'revoked') return 'Nonaktif';
    if (a.license_active === false) return 'Kode Nonaktif';
    return 'Aktif';
  }

  function exportCodesExcel(btn) {
    if (!window.ExcelJS) { toast('Library Excel belum termuat. Muat ulang halaman.', 'danger'); return; }
    if (!allCodes.length) { toast('Belum ada data kode aktivasi untuk diexport.', 'danger'); return; }
    var old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Menyiapkan...';

    try {
      var wb = new window.ExcelJS.Workbook();
      wb.creator = 'PKKM - Panel Admin'; wb.created = new Date();

      // Sheet 1: Ringkasan
      var ws0 = wb.addWorksheet('Ringkasan', { views: [{ showGridLines: false }] });
      ws0.columns = [{ width: 28 }, { width: 18 }, { width: 30 }];
      var t0 = ws0.addRow(['REKAP LISENSI PKKM - KODE AKTIVASI']);
      t0.font = { bold: true, size: 15, color: { argb: 'FF0F3D6E' } };
      ws0.mergeCells('A1:C1');
      ws0.addRow(['Produced by Panel Admin Pokjawasmad Kab. ' + getKab()]).font = { italic: true, size: 10, color: { argb: 'FF5B6B7C' } };
      ws0.mergeCells('A2:C2');
      ws0.addRow(['Diexport:', xlsDate(new Date())]).getCell(1).font = { bold: true };
      ws0.addRow([]);
      var tot = allCodes.length;
      var used = allCodes.filter(function (c) { return codeIsUsed(c); }).length;
      var revoked = allCodes.filter(function (c) { return c.status === 'revoked'; }).length;
      var unused = tot - used - revoked;
      [['Total Kode', tot], ['Belum Digunakan', unused], ['Sudah Digunakan', used], ['Dinonaktifkan', revoked]].forEach(function (r) {
        var row = ws0.addRow(r);
        row.getCell(1).font = { bold: true };
      });
      ws0.getColumn(2).eachCell ? null : null;

      // Sheet 2: Data Kode
      var ws = wb.addWorksheet('Kode Aktivasi', { views: [{ showGridLines: false }] });
      ws.columns = [
        { width: 5 }, { width: 30 }, { width: 16 }, { width: 38 },
        { width: 20 }, { width: 28 }, { width: 20 }, { width: 40 },
      ];
      xlsHeader(ws, ['No', 'Kode Aktivasi', 'Status', 'Device ID', 'Digunakan', 'Catatan / Penerima', 'Dibuat', 'Info Perangkat']);
      allCodes.forEach(function (c, i) {
        ws.addRow([
          i + 1,
          c.code || '',
          codeStatusText(c),
          c.used_by || '',
          xlsDate(c.used_at),
          c.recipient || c.note || '',
          xlsDate(c.created_at),
          c.device_info || '',
        ]);
      });
      ws.getColumn(5).numFmt = 'dd-mmm-yyyy hh:mm';
      ws.getColumn(7).numFmt = 'dd-mmm-yyyy hh:mm';
      ws.autoFilter = { from: 'A1', to: 'H1' };

      xlsDl(wb, 'PKKM_Lisensi_Kode_Aktivasi_' + xlsStamp() + '.xlsx').then(function () {
        toast('Export Excel kode aktivasi berhasil.', 'success');
      });
    } catch (e) {
      console.warn('[AdminLicense] exportCodesExcel error:', e.message);
      toast('Gagal export: ' + e.message, 'danger');
    } finally {
      btn.disabled = false; btn.innerHTML = old;
    }
  }

  function exportAccountsExcel(btn) {
    if (!window.ExcelJS) { toast('Library Excel belum termuat. Muat ulang halaman.', 'danger'); return; }
    if (!allAccounts.length) { toast('Belum ada data akun untuk diexport.', 'danger'); return; }
    var old = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Menyiapkan...';

    try {
      var wb = new window.ExcelJS.Workbook();
      wb.creator = 'PKKM - Panel Admin'; wb.created = new Date();

      // Sheet 1: Ringkasan
      var ws0 = wb.addWorksheet('Ringkasan', { views: [{ showGridLines: false }] });
      ws0.columns = [{ width: 26 }, { width: 16 }];
      var t0 = ws0.addRow(['REKAP LISENSI PKKM - AKUN PENGGUNA']);
      t0.font = { bold: true, size: 15, color: { argb: 'FF0F3D6E' } };
      ws0.mergeCells('A1:B1');
      ws0.addRow(['Pokjawasmad Kabupaten ' + getKab()]).font = { italic: true, size: 10, color: { argb: 'FF5B6B7C' } };
      ws0.mergeCells('A2:B2');
      ws0.addRow(['Diexport:', xlsDate(new Date())]).getCell(1).font = { bold: true };
      ws0.addRow([]);
      var tot = allAccounts.length;
      var active = allAccounts.filter(function (a) { return a.status !== 'revoked' && a.license_active !== false; }).length;
      var revoked = allAccounts.filter(function (a) { return a.status === 'revoked'; }).length;
      [['Total Akun', tot], ['Akun Aktif', active], ['Akun Nonaktif', revoked]].forEach(function (r) {
        ws0.addRow(r).getCell(1).font = { bold: true };
      });

      // Sheet 2: Data Akun
      var ws = wb.addWorksheet('Akun', { views: [{ showGridLines: false }] });
      ws.columns = [
        { width: 5 }, { width: 22 }, { width: 28 }, { width: 34 },
        { width: 30 }, { width: 16 }, { width: 22 },
      ];
      xlsHeader(ws, ['No', 'Username', 'Nama Lengkap', 'Madrasah', 'Kode Aktivasi', 'Status', 'Login Terakhir']);
      allAccounts.forEach(function (a, i) {
        ws.addRow([
          i + 1,
          a.username || '',
          a.fullname || '',
          a.madrasah || '',
          a.license_code || '',
          accountStatusText(a),
          xlsDate(a.last_login_at),
        ]);
      });
      ws.getColumn(7).numFmt = 'dd-mmm-yyyy hh:mm';
      ws.autoFilter = { from: 'A1', to: 'G1' };

      xlsDl(wb, 'PKKM_Lisensi_Akun_' + xlsStamp() + '.xlsx').then(function () {
        toast('Export Excel data akun berhasil.', 'success');
      });
    } catch (e) {
      console.warn('[AdminLicense] exportAccountsExcel error:', e.message);
      toast('Gagal export: ' + e.message, 'danger');
    } finally {
      btn.disabled = false; btn.innerHTML = old;
    }
  }

  // ================================================================
  // HELPER: CLIPBOARD
  // ================================================================
  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }

  // ================================================================
  // PUBLIC API
  // ================================================================
  window.AdminLicense = {
    renderPage: renderPage,
    isAdmin: isAdmin,
  };
})();
