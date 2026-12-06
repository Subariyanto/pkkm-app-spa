const {chromium}=require('/usr/lib/node_modules/openclaw/node_modules/playwright-core');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:'/home/edusmart/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',headless:true,args:['--no-sandbox']});
 try {
  const page=await browser.newPage();
  await page.route('http://pkkm.test/**',r=>r.fulfill({contentType:'text/html',body:'<div id="appRoot"></div>'}));
  await page.goto('http://pkkm.test/');
  await page.evaluate(()=>{
   localStorage.setItem('pkkm_v1_user_role','admin');
   window.account={id:'test-id',username:'test_user',fullname:'Nama Lama',madrasah:'Madrasah Lama',license_code:'PKKM-TEST-TEST-TEST',status:'active'};
   window.calls=[];
   window.SupabaseSync={
    adminGetStats:async()=>({success:true}),adminListCodes:async()=>[],
    adminListAccounts:async()=>[window.account],adminGetAccountStats:async()=>({success:true,total_accounts:1}),
    adminEditAccount:async function(id,fullname,madrasah,key,options,credentials){
     window.calls.push({id,fullname,madrasah,key:key||null,options:options||null,credentials:credentials||null});
     if(window.failDuplicate)return {success:false,reason:'account_exists',message:'Username sudah digunakan.'};
     if(window.fail)return {success:false,message:'Pesan server uji'};
     Object.assign(window.account,{fullname,madrasah});
     if(credentials)window.account.username=credentials.username;
     return {success:true};
    }
   };
  });
  await page.addScriptTag({path:path.resolve(__dirname,'../admin-license.js')});
  await page.evaluate(()=>AdminLicense.renderPage(document.getElementById('appRoot')));
  await page.click('#tabAccounts');

  // Profile-only save remains compatible and sends no credentials.
  await page.locator('#accountsTab [data-acc-edit]').first().click();
  assert.equal(await page.locator('#editAccountUsername').isEditable(),true);
  assert.equal(await page.locator('#editAccountForm input[readonly]').count(),1);
  assert.equal(await page.locator('#editAccountCredentials').isVisible(),false);
  await page.fill('#editAccountFullname','Nama Baru');
  await page.fill('#editAccountMadrasah','Madrasah Baru');
  await page.click('#btnSaveAccount');
  await page.waitForSelector('#editAccountForm',{state:'detached'});
  assert.deepEqual(await page.evaluate(()=>window.calls[0]),{id:'test-id',fullname:'Nama Baru',madrasah:'Madrasah Baru',key:null,options:null,credentials:null});

  // A normalized username change reveals password fields and validates them.
  await page.locator('#accountsTab [data-acc-edit]').first().click();
  await page.fill('#editAccountUsername','  New User  ');
  assert.equal(await page.locator('#editAccountCredentials').isVisible(),true);
  await page.fill('#editAccountPassword','12345');
  await page.fill('#editAccountPasswordConfirm','12345');
  for (const id of ['editAccountPassword','editAccountPasswordConfirm']) {
    const button = page.locator('[data-account-password-toggle="'+id+'"]');
    assert.equal(await page.locator('#'+id).getAttribute('type'),'password');
    await button.click();
    assert.equal(await page.locator('#'+id).getAttribute('type'),'text');
    assert.equal(await button.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#'+id).inputValue(),'12345');
    await button.click();
    assert.equal(await page.locator('#'+id).getAttribute('type'),'password');
    assert.equal(await button.getAttribute('aria-pressed'),'false');
  }

  await page.click('#btnSaveAccount');
  await page.waitForFunction(()=>document.getElementById('editAccountError').textContent.includes('minimal 6'));
  assert.equal((await page.evaluate(()=>window.calls.length)),1);
  await page.fill('#editAccountPassword','rahasia');
  await page.fill('#editAccountPasswordConfirm','berbeda');
  await page.click('#btnSaveAccount');
  await page.waitForFunction(()=>document.getElementById('editAccountError').textContent.includes('tidak cocok'));
  assert.equal((await page.evaluate(()=>window.calls.length)),1);

  // Duplicate username errors from the server remain visible and retryable.
  await page.fill('#editAccountPasswordConfirm','rahasia');
  await page.evaluate(()=>window.failDuplicate=true);
  await page.click('#btnSaveAccount');
  await page.waitForFunction(()=>document.getElementById('editAccountError').textContent==='Username sudah digunakan.');
  assert.equal(await page.locator('#btnSaveAccount').isEnabled(),true);
  const duplicateCall=await page.evaluate(()=>window.calls[1]);
  const expectedHash=crypto.createHash('sha256').update('new user:rahasia').digest('hex');
  assert.equal(duplicateCall.credentials.username,'new user');
  assert.equal(duplicateCall.credentials.password_hash,expectedHash);
  assert.equal(Object.prototype.hasOwnProperty.call(duplicateCall.credentials,'password'),false);

  // Retry succeeds and tells the admin which credentials apply at next login.
  await page.evaluate(()=>window.failDuplicate=false);
  await page.click('#btnSaveAccount');
  await page.waitForSelector('#editAccountForm',{state:'detached'});
  assert((await page.locator('.admin-toast').last().innerText()).includes('username dan password baru'));
  assert((await page.locator('#accountsTab').innerText()).includes('new user'));

  // Returning input to the normalized original hides and clears password fields.
  await page.locator('#accountsTab [data-acc-edit]').first().click();
  await page.fill('#editAccountUsername','OTHER USER');
  await page.fill('#editAccountPassword','abcdef');
  await page.fill('#editAccountPasswordConfirm','abcdef');
  await page.fill('#editAccountUsername','  NEW USER ');
  assert.equal(await page.locator('#editAccountCredentials').isVisible(),false);
  assert.equal(await page.locator('#editAccountPassword').inputValue(),'');
  await page.fill('#editAccountFullname','Nama Profil Akhir');
  await page.click('#btnSaveAccount');
  await page.waitForSelector('#editAccountForm',{state:'detached'});
  assert.equal((await page.evaluate(()=>window.calls.at(-1).credentials)),null);

  console.log('PASS: editable normalized username, conditional password validation/hash, duplicate error, success notice, and profile-only saves');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
