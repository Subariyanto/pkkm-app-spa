// Run: PLAYWRIGHT_MODULE=/path/to/playwright node tests/pkb-browser.cjs
// Uses an isolated browser context and synthetic records; no login/server writes.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname, '..');
(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(root, req.url.split('?')[0] === '/' ? 'index.html' : req.url.split('?')[0]);
    try {
      let body = fs.readFileSync(file, 'utf8');
      if (file.endsWith('index.html')) {
        body = body.replace(/<script[^>]*src="([^"]+)"[^>]*><\/script>/g, (tag, src) =>
          /^(instrumen(?:-ra|-mi-v3)?|db|app)\.js/.test(src) ? tag : '');
        body = body.replace(/<link[^>]+>/g, tag => tag.includes('style.css') ? tag : '');
      }
      res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html');
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.syncCalls = [];
      window.CloudSyncPkkm = { onSet: (key, value) => window.syncCalls.push({ key, value: JSON.parse(JSON.stringify(value)) }) };
      localStorage.setItem('pkkm_v1_kamad', JSON.stringify([
        { id: 1, nama: 'Kamad A', nama_madrasah: 'MI A', jenjang: 'MI' },
        { id: 2, nama: 'Kamad B', nama_madrasah: 'RA B', jenjang: 'RA' },
        { id: 3, nama: 'Kamad C', nama_madrasah: 'MA C', jenjang: 'MA' },
      ]));
      localStorage.setItem('pkkm_v1_periode', JSON.stringify([
        { id: 10, kamad_id: 1, label: 'Periode A', tahun: 2026, type: 'sumatif' },
        { id: 20, kamad_id: 2, label: 'Periode B', tahun: 2026, type: 'tahun_4' },
        { id: 30, label: 'Periode Bersama', tahun: 2025, type: 'sumatif' },
      ]));
      localStorage.setItem('pkkm_v1_meta', JSON.stringify({ next_pkb: 51 }));
      localStorage.setItem('pkkm_v2_pkb', JSON.stringify([
        { id: 50, kamad_id: 2, periode_id: 20, sub_aspek_kode: 'LEGACY', kegiatan_pkb: 'Rencana lama', prioritas: 1 },
      ]));
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/#/pkb`);
    await page.locator('#pkbMadrasah').waitFor();
    assert.equal(await page.locator('#mainNav a[href="#/pkb"]').count(), 1);
    assert.equal(await page.locator('a[href="#/pkb/1/20"]').count(), 0);
    assert((await page.locator('#appRoot').innerText()).includes('Periode Bersama'));
    await page.locator('a[href="#/pkb/1/10"]').click();
    await page.locator('#pkbSubAspek').waitFor();
    const code = await page.locator('#pkbSubAspek option').nth(1).getAttribute('value');
    assert(code);
    assert.equal(await page.locator('#pkbSubAspek option[value^="HK"]').count(), 0);
    await page.locator('#pkbSubAspek').selectOption(code);
    await page.locator('#pkbTambahForm button').click();
    await page.locator('[name="kegiatan_pkb"]').fill('Pelatihan khusus MI A');
    await page.locator('[name="catatan"]').fill('Target semester depan');
    await page.locator('[name="unsur_pkb"]').selectOption({ index: 1 });
    await page.locator('[name="jenis_pkb"]').selectOption({ index: 1 });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pkkm_v2_pkb')));
    assert.equal(saved.length, 2);
    assert.equal(saved.find(x => x.id === 50).kegiatan_pkb, 'Rencana lama');
    const own = saved.find(x => x.kamad_id === 1);
    assert.equal(own.kegiatan_pkb, 'Pelatihan khusus MI A');
    assert(own.jenis_pkb);
    assert(await page.evaluate(() => window.syncCalls.some(x => x.key === 'pkkm_v2_pkb')));
    // Navigate immediately after input: no pending debounce should lose it.
    await page.locator('[name="catatan"]').fill('Isian terakhir');
    await page.evaluate(() => navigate('#/pkb/2/20'));
    await page.locator('[name="kegiatan_pkb"]').waitFor();
    assert.equal(await page.locator('[name="kegiatan_pkb"]').inputValue(), 'Rencana lama');
    await page.evaluate(() => navigate('#/pkb/1/10'));
    await page.locator('[name="catatan"]').waitFor();
    assert.equal(await page.locator('[name="catatan"]').inputValue(), 'Isian terakhir');
    await page.evaluate(() => { window.originalPriorityCalculator = window.identifikasiPrioritasPKB; });
    // Refresh preserves manual and legacy plans, while adding calculated priorities.
    await page.evaluate(() => {
      window.identifikasiPrioritasPKB = () => [{ sub_aspek_kode: 'TEST', prioritas: 1, komponen_code: 'PM', sub_aspek_unsur: 'Baru', nilai: 50 }];
    });
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#btnRefreshPkb').click();
    assert.equal(await page.locator('form[data-pkb-id]').count(), 2);
    assert((await page.evaluate(() => PKB.forKamadPeriode(1,10))).some(x => x.catatan === 'Isian terakhir'));
    await page.evaluate(() => navigate('#/pkb/1/20'));
    await page.waitForFunction(() => document.querySelector('#appRoot').textContent.includes('milik madrasah lain'));
    await page.evaluate(() => navigate('#/pkb?k=3'));
    await page.waitForFunction(() => document.querySelector('#appRoot').textContent.includes('Periode Bersama'));
    assert(!(await page.locator('#appRoot').innerText()).includes('Periode A'));
    // Existing recap picker must update period options when madrasah changes.
    await page.evaluate(() => {
      window.bootstrap = { Modal: class { show() {} hide() {} } };
      openPilihKamadPKB();
    });
    await page.locator('#pilihPkbKamad').selectOption('2');
    assert.equal(await page.locator('#pilihPkbPeriode option[value="10"]').count(), 0);
    assert.equal(await page.locator('#pilihPkbPeriode option[value="20"]').count(), 1);
    assert.equal(await page.locator('#pilihPkbPeriode option[value="30"]').count(), 1);
    // Kabupaten uses real scored assessments, never the mocked refresh calculator.
    const fixture = await page.evaluate(() => {
      window.identifikasiPrioritasPKB = window.originalPriorityCalculator;
      const kamads = [1,2].map(id => ({ id, nama: `Kepala ${id}`, nama_madrasah: `MI Kabupaten ${id}`, jenjang: 'MI', kkma: `KKM ${id}`, kecamatan: `Wilayah ${id}` }));
      const periods = [], sessions = [], scores = [], plans = [];
      const aspects = getInstrumenByJenjang('MI').filter(k => k.code !== 'HK').flatMap(k => k.aspek.map(a => ({ k, a }))).slice(0,5);
      for (const k of kamads) {
        // Cycle years deliberately differ from calendar years; mixed legacy types.
        for (let n = 1; n <= 5; n++) {
          const pid = k.id * 100 + n;
          periods.push({ id: pid, kamad_id: k.id, tahun: 2020 + n, semester: '1', label: `Periode ${k.id}/${n}`, type: n === 2 ? 'tahun_2' : n === 4 ? 'tahun_4' : n === 1 ? 'formatif' : 'sumatif' });
          sessions.push({ id: pid, kamad_id: k.id, periode_id: pid, role: 'pengawas_1' });
          aspects.forEach(({ k: comp, a }, idx) => a.indikator.forEach(ind => scores.push({ penilaian_id: pid, indikator_id: `${comp.code}_${a.kode}_${ind.no}`, skor: [4,1,3,2,4][idx] })));
          if (n === 1) aspects.forEach(({ k: comp, a }, idx) => plans.push({ id: pid * 10 + idx, kamad_id: k.id, periode_id: pid, sub_aspek_kode: a.kode, prioritas: idx + 1, nilai: 99, kegiatan_pkb: `Detail ${k.id} ${a.kode} <aman>`, catatan: 'Target tersimpan', unsur_pkb: 'PD', jenis_pkb: 'Pelatihan' }));
        }
      }
      // Shared saved-only legacy pair; >3 plans must still produce at most three.
      kamads.push({ id: 3, nama: 'Kepala Lama', nama_madrasah: 'RA Lama', jenjang: 'RA', kkma: 'KKM Lama' });
      periods.push({ id: 900, label: 'Bersama lama', tahun: 2019, type: 'sumatif' });
      for (let i = 1; i <= 5; i++) plans.push({ id: 9000+i, kamad_id: 3, periode_id: 900, sub_aspek_kode: `L${i}`, prioritas: i, kegiatan_pkb: `Lama ${i}` });
      localStorage.setItem('pkkm_v1_kamad', JSON.stringify(kamads));
      localStorage.setItem('pkkm_v1_periode', JSON.stringify(periods));
      localStorage.setItem('pkkm_v1_penilaian', JSON.stringify(sessions));
      localStorage.setItem('pkkm_v1_skor', JSON.stringify(scores));
      localStorage.setItem('pkkm_v2_pkb', JSON.stringify(plans));
      window.syncCalls = [];
      window.printCaptures = [];
      window.print = () => {
        const doc = document.querySelector('.pkb-print-doc');
        window.printCaptures.push({ html: doc.outerHTML, text: doc.textContent,
          pages: [...doc.querySelectorAll('.pkb-print-page')].map(el => ({
            rows: el.querySelectorAll('.pkb-t tbody tr').length,
            headers: el.querySelectorAll('.pkb-t thead tr').length,
            identity: el.querySelector('.pkb-repeat-context')?.textContent,
          })), active: document.body.classList.contains('pkb-printing'), rule: !!document.getElementById('pkbPrintPageRule') });
        window.dispatchEvent(new Event('afterprint'));
      };
      navigate('#/rekap-pkb-kabupaten');
      return { storage: JSON.stringify(localStorage), expected: aspects.slice(0,4).filter((_,i) => i !== 0).map(x => x.a.kode), plans: plans.length };
    });
    await page.locator('#pkbKabPeriode').waitFor();
    assert.equal(await page.locator('#pkbKabPeriode option').count(), 5);
    assert((await page.locator('#appRoot').innerText()).includes('bukan seluruh pengguna server'));
    for (const value of ['1','2','3','4','all']) {
      await page.locator('#pkbKabPeriode').selectOption(value);
      const groups = await page.evaluate(filter => prioritasPKBKabupaten(filter), value);
      const expectedCount = value === 'all' ? 11 : value === '1' ? 3 : 2;
      const visiblePairs = await page.locator('[data-pkb-pair]:visible').evaluateAll(rows => rows.map(r => r.dataset.pkbPair));
      const expectedPairs = groups.map(g => `${g.kamad.id}_${g.periode.id}`);
      assert(visiblePairs.every(pair => expectedPairs.includes(pair)), `visible rows match cycle ${value}`);
      const savedPairs = await page.evaluate(() => [...new Set(PKB.list().map(x => `${x.kamad_id}_${x.periode_id}`))]);
      assert.equal(visiblePairs.length, expectedPairs.filter(pair => savedPairs.includes(pair)).length);

      assert.equal(groups.length, expectedCount, `pair count for ${value}`);
      for (const group of groups) {
        assert.equal(group.items.length, 3);
        assert.deepEqual(group.items.map(x => x.prioritas), [1,2,3]);
        if (value !== 'all') assert.equal(String(group.tahunKe), value);
        if (!group.legacy) {
          const expected = await page.evaluate(({ kid, pid }) => identifikasiPrioritasPKB(kid,pid,3), { kid: group.kamad.id, pid: group.periode.id });
          assert.deepEqual(group.items.map(x => [x.sub_aspek_kode,x.nilai]), expected.map(x => [x.sub_aspek_kode,x.nilai]));
          assert(group.items.every(x => x.nilai !== 99), 'saved scores cannot override calculated scores');
          if (group.periode.id % 100 === 1) assert(group.items.every(x => x.kegiatan_pkb.includes('<aman>')));
          else assert(group.items.every(x => !x.kegiatan_pkb));
        } else assert.deepEqual(group.items.map(x => x.sub_aspek_kode), ['L1','L2','L3']);
      }
      const previous = await page.evaluate(() => printCaptures.length);
      await page.locator('#btnCetakPrioritasPkbKabupaten').click();
      await page.waitForFunction(n => printCaptures.length > n, previous);
      const capture = await page.evaluate(() => printCaptures.at(-1));
      assert.equal(capture.pages.length, expectedCount);
      assert(capture.pages.every(p => p.rows === 3 && p.headers === 2 && p.identity.includes('Kepala')));
      assert(capture.active && capture.rule);
      assert(capture.text.includes('Prioritas PKB Kabupaten'));
      assert(capture.text.includes(value === 'all' ? 'Semua Periode' : `Tahun ke ${value}`));
      assert(capture.text.includes('bukan seluruh pengguna server'));
      if (value === '1' || value === 'all') {
        assert(capture.html.includes('&lt;aman&gt;'));
        assert(capture.text.includes('Data lama tanpa nilai penilaian'));
      }
      assert.equal(await page.locator('.pkb-print-doc, #pkbPrintPageRule').count(), 0);
      assert.equal(await page.evaluate(() => document.body.classList.contains('pkb-printing')), false);
      // Flush the existing fallback cleanup before the next print job.
      await page.waitForTimeout(1550);
    }
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), fixture.storage);
    assert.equal(await page.evaluate(() => syncCalls.length), 0);
    // Print CSS exposes only the document, repeats headings and avoids split rows.
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', buildPKBPrintHTML(prioritasPKBKabupaten('all'), { kabupaten: true, label: 'Semua Periode' }));
      document.body.classList.add('pkb-printing');
    });
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.pkb-print-doc').evaluate(el => getComputedStyle(el).display), 'block');
    assert.equal(await page.locator('#appRoot').evaluate(el => getComputedStyle(el.closest('body > *')).display), 'none');
    assert.equal(await page.locator('.pkb-t thead').first().evaluate(el => getComputedStyle(el).display), 'table-header-group');
    assert.equal(await page.locator('.pkb-t tbody tr').first().evaluate(el => getComputedStyle(el).breakInside), 'avoid');
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => { document.querySelector('.pkb-print-doc').remove(); document.body.classList.remove('pkb-printing'); });
    // Existing individual print remains full-plan (five manual/older entries).
    const beforeIndividual = await page.evaluate(() => printCaptures.length);
    await page.locator('[data-cetak-rekap-pkb="1_101"]').click();
    await page.waitForFunction(n => printCaptures.length > n, beforeIndividual);
    const individual = await page.evaluate(() => printCaptures.at(-1));
    assert.equal(individual.pages[0].rows, 5);
    assert(individual.text.includes('Rencana Pengembangan'));
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), fixture.storage);
    await page.waitForTimeout(1550);
    // Empty filtered state and fully empty dataset must not launch print.
    await page.evaluate(() => {
      localStorage.setItem('pkkm_v1_penilaian', '[]');
      localStorage.setItem('pkkm_v2_pkb', '[]');
      render();
    });
    for (const value of ['1','2','3','4','all']) {
      await page.locator('#pkbKabPeriode').selectOption(value);
      assert(await page.locator('#btnCetakPrioritasPkbKabupaten').isDisabled());
      assert((await page.locator('#pkbKabStatus').innerText()).includes('Belum ada nilai'));
    }
    await page.evaluate(() => navigate('#/pkb?k=3'));
    // Empty states are explicit.
    await page.evaluate(() => {
      localStorage.setItem('pkkm_v1_kamad', '[]');
      render();
    });
    assert((await page.locator('#appRoot').innerText()).includes('Belum ada madrasah'));
    await page.evaluate(() => {
      localStorage.setItem('pkkm_v1_kamad', JSON.stringify([{ id: 3, nama: 'C', nama_madrasah: 'MA C', jenjang: 'MA' }]));
      localStorage.setItem('pkkm_v1_periode', '[]');
      render();
    });
    assert((await page.locator('#appRoot').innerText()).includes('Belum ada periode'));
    // Read-only storage cannot be mutated by upsert.
    assert.equal(await page.evaluate(() => {
      window.__PKKM_VIEW = { data: { pkb: [{ id: 5, kamad_id: 1, periode_id: 10, sub_aspek_kode: 'X', catatan: 'aman' }] } };
      const ok = PKB.upsert(1,10,'X',{catatan:'berubah'});
      return ok === false && window.__PKKM_VIEW.data.pkb[0].catatan === 'aman';
    }), true);
    assert.deepEqual(errors, []);
    console.log('PASS: menu, scoped periods/shared legacy, manual input, immediate persistence, cloud hook, independent madrasah data, refresh preservation, invalid pair guard, read-only safety, kabupaten all five cycle filters, true top3 per pair, legacy fallback, no mutations, print DOM/CSS/cleanup and individual print preservation.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
