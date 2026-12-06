const {chromium}=require('/usr/lib/node_modules/openclaw/node_modules/playwright-core');
const assert=require('node:assert/strict');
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
 window.SupabaseSync={adminGetStats:async()=>({success:true}),adminListCodes:async()=>[],adminListAccounts:async()=>[window.account],adminGetAccountStats:async()=>({success:true,total_accounts:1}),adminEditAccount:async(id,fullname,madrasah)=>{window.calls.push({id,fullname,madrasah});if(window.fail)return {success:false,message:'Pesan server uji'};Object.assign(window.account,{fullname,madrasah});return {success:true}}};
 });
 await page.addScriptTag({path:path.resolve(__dirname,'../admin-license.js')});
 await page.evaluate(()=>AdminLicense.renderPage(document.getElementById('appRoot')));
 await page.click('#tabAccounts');
 await page.locator('#accountsTab [data-acc-edit]').first().click();
 assert.equal(await page.locator('#editAccountForm input[readonly]').count(),2);
 await page.fill('#editAccountFullname','Nama Baru');await page.fill('#editAccountMadrasah','Madrasah Baru');
 await page.click('#btnSaveAccount');await page.waitForSelector('#editAccountForm',{state:'detached'});
 assert.deepEqual(await page.evaluate(()=>window.calls),[{id:'test-id',fullname:'Nama Baru',madrasah:'Madrasah Baru'}]);
 assert((await page.locator('#accountsTab').innerText()).includes('Nama Baru'));
 await page.locator('#accountsTab [data-acc-edit]').first().click();
 await page.evaluate(()=>window.fail=true);await page.click('#btnSaveAccount');
 await page.waitForFunction(()=>document.getElementById('editAccountError').textContent==='Pesan server uji');
 assert.equal(await page.locator('#btnSaveAccount').isEnabled(),true);
 console.log('PASS: Edit button, readonly credentials, modal save, list refresh, server error and retry');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
