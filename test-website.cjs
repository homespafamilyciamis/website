const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { servicePrice, PRICES } = require('./bookingCatalog');
const chat = require('./api/chat');
const guard = require('./apiGuard');
const store = require('./bookingStore');
const wa = require('./waGroup');
const order = require('./api/booking/index');
const adminBookings = require('./api/bookings');
const adminDetail = require('./api/booking/[id]');
const status = require('./api/booking/[id]/status');
const stats = require('./api/stats');
function response() { return { code:0, body:null, status(c){this.code=c;return this;},json(b){this.body=b;return this;} }; }
test('both pages use both verified contacts and catalog prices',()=>{
 for(const file of ['index.html','public/index.html']){
  const s=fs.readFileSync(file,'utf8');
  assert(!s.includes('6285126246175')); assert(!s.includes('0851-2624-6175'));
  assert(s.includes('6283161142361') && s.includes('6283829392370'));
  for (const [label,price] of Object.entries(PRICES)) {
    assert(s.includes('value="'+label+'"')); assert(price>0);
  }
 }
 assert.equal(servicePrice('Body Massage (Rp 120.000)'),120000);
 assert.equal(servicePrice('bogus'),null);
});
test('Eva direct contact and status is factual even without API',async()=>{
 const old=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;
 try{
  let r=response();await chat({method:'POST',body:{message:'Halo Eva, nomor WhatsApp admin yang resmi berapa?'}},r);
  assert.equal(r.code,200);assert.equal(r.body.source,'faq');assert(r.body.reply.includes('0831-6114-2361')); assert(r.body.reply.includes('0838-2939-2370'));
  r=response();await chat({method:'POST',body:{message:'Saya sudah booking'}},r);assert.match(r.body.reply,/menunggu konfirmasi/);
  r=response();await chat({method:'POST',body:{message:'Berapa harga Body Massage?'}},r);assert.match(r.body.reply,/120\.000/);
 }finally{ if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old; }
});
test('Eva uses Gemini and falls back when both providers return errors',async()=>{
 const old=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='test-key-not-real';
 const original=global.fetch;
 try{
  global.fetch=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:'Jawaban uji'}]}}]})});
  let r=response();await chat({method:'POST',body:{message:'Apa layanan yang cocok untuk relaksasi?'}},r);assert.equal(r.body.source,'gemini');
  global.fetch=async()=>({ok:false,status:429,json:async()=>({error:{message:'quota'}})});
  r=response();await chat({method:'POST',body:{message:'Apa layanan yang cocok?'}},r);assert.equal(r.body.source,'faq');assert.match(r.body.reply,/0831-6114-2361/);
 }finally {global.fetch=original;if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;}
});
test('all admin routes reject unauthenticated requests and missing key',async()=>{
 const old=process.env.ADMIN_KEY;delete process.env.ADMIN_KEY;
 try{
  assert.equal(guard.cekAdmin({headers:{}}),false);
  for(const [handler,method] of [[adminBookings,'GET'],[adminDetail,'GET'],[status,'PUT'],[stats,'GET']]){
   const r=response();await handler({method,headers:{},query:{},body:{}},r);assert.equal(r.code,401);
  }
 } finally {if(old===undefined)delete process.env.ADMIN_KEY;else process.env.ADMIN_KEY=old;}
});
test('booking server calculates catalog price; no real storage or WA effects',async()=>{
 const orig={getAllBookings:store.getAllBookings,generateBookingId:store.generateBookingId,createBooking:store.createBooking,notifyGroupNewBooking:wa.notifyGroupNewBooking};
 let record=null;
 try{
  store.getAllBookings=async()=>[];store.generateBookingId=()=> 'TEST-ONLY';store.createBooking=async b=>{record=b;return b;};wa.notifyGroupNewBooking=async()=>{throw Error('legacy provider must not be called')};
  let r=response();
  const body={service:'Body Massage (Rp 120.000)',price:0,tanggal:'2027-01-01',jam:'09:00',nama:'Synthetic Test',whatsapp:'081234567890',alamat:'Test-only'};
  await order({method:'POST',body},r);assert.equal(r.code,201);assert.equal(record.price,120000);assert.equal(record.status,'Menunggu Konfirmasi');
  r=response();await order({method:'POST',body:{...body,service:'unknown'}},r);assert.equal(r.code,400);
 }finally{Object.assign(store,{getAllBookings:orig.getAllBookings,generateBookingId:orig.generateBookingId,createBooking:orig.createBooking});wa.notifyGroupNewBooking=orig.notifyGroupNewBooking;}
});
test('office inbox requires independent scoped key and only returns pending intake', async()=>{
 const prior=process.env.OFFICE_SYNC_KEY;delete process.env.OFFICE_SYNC_KEY;
 const original=store.listOfficeRequests;
 try{
  const make=()=>({...response(),setHeader(k,v){this[k]=v}});
  let r=make();await order({method:'GET',headers:{},query:{}},r);assert.equal(r.code,401);
  process.env.OFFICE_SYNC_KEY='synthetic-test-key-only-123456789012345';
  r=make();await order({method:'GET',headers:{'x-admin-key':'any'},query:{}},r);assert.equal(r.code,401);
  let called=0;
  store.listOfficeRequests=async(limit,offset)=>{called++;assert.equal(limit,2);assert.equal(offset,0);return {requests:[{id:'SYNTHETIC',status:'Menunggu Konfirmasi'}],more:false}};
  r=make();await order({method:'GET',headers:{'x-office-sync-key':process.env.OFFICE_SYNC_KEY},query:{limit:'2'}},r);
  assert.equal(r.code,200);assert.equal(r.body.requests[0].id,'SYNTHETIC');assert.equal(r.body.more,false);assert.equal(called,1);assert.equal(r['Cache-Control'],'private, no-store');
  r=make();await order({method:'GET',headers:{'x-office-sync-key':process.env.OFFICE_SYNC_KEY},query:{limit:'10000'}},r);assert.equal(r.code,400);
 }finally{store.listOfficeRequests=original;if(prior===undefined)delete process.env.OFFICE_SYNC_KEY;else process.env.OFFICE_SYNC_KEY=prior}
});

test('Fonnte is disabled even with legacy credentials and no provider network calls',async()=>{
 const original=global.fetch,prior=process.env.FONNTE_TOKEN;
 process.env.FONNTE_TOKEN='synthetic-provider-token';
 const b={id:'TEST-ONLY',nama:'Synthetic Test',service:'Body Massage',price:120000,tanggal:'2027-01-01',jam:'09:00',whatsapp:'081234567890',alamat:'PRIVATE ADDRESS',catatan:'PRIVATE NOTE'};
 try {
   let calls=0; global.fetch=async()=>{calls++;throw Error('legacy network call')};
   const report=wa.buildGroupBookingText(b);
   assert(report.includes('TEST-ONLY')&&report.includes('Menunggu konfirmasi'));
   assert(!report.includes('PRIVATE ADDRESS')&&!report.includes('PRIVATE NOTE')&&!report.includes(b.whatsapp));
   assert.equal((await wa.bookingGroupStatus()).reason,'fonnte_removed');
   assert.equal((await wa.notifyGroupNewBooking(b)).ok,false);
   assert.equal((await wa.forwardMedia({url:'https://example.invalid/test'})).ok,false);
   assert.equal((await wa.sendToGroup('test')).ok,false);
   assert.equal((await require('./waBlast').sendSingle({to:'synthetic',message:'test'})).ok,false);
   const r=response();await require('./api/wa-webhook')({method:'POST',body:{}},r);assert.equal(r.code,410);
   assert.equal(calls,0);assert.deepEqual(JSON.parse(fs.readFileSync('vercel.json','utf8')).crons,[]);
 } finally {global.fetch=original;if(prior===undefined)delete process.env.FONNTE_TOKEN;else process.env.FONNTE_TOKEN=prior}
});
test('protected event feed filters window and has no legacy messaging side effects',async()=>{
 const prior=process.env.OFFICE_SYNC_KEY,events=store.listOfficeEvents,diagnostic=store.officeStorageDiagnostic;
 process.env.OFFICE_SYNC_KEY='synthetic-test-key-only-123456789012345';
 const since=new Date(Date.now()-60000).toISOString();
 const make=()=>({...response(),setHeader(k,v){this[k]=v}});
 let calls=0;
 try {
  store.listOfficeEvents=async(s,l,o)=>{calls++;assert.equal(s,since);assert.equal(l,2);assert.equal(o,0);return {events:[{id:'TEST',name:'Synthetic',service:'Body Massage',created_at:since}],more:false}};
  store.officeStorageDiagnostic=async()=>({ready:false,code:'TEST',total:null});
  let r=make();await order({method:'GET',headers:{},query:{mode:'events',since}},r);assert.equal(r.code,401);
  const headers={'x-office-sync-key':process.env.OFFICE_SYNC_KEY};
  r=make();await order({method:'GET',headers,query:{mode:'events',since:'invalid',limit:'2'}},r);assert.equal(r.code,400);
  r=make();await order({method:'GET',headers,query:{mode:'events',since,limit:'2'}},r);assert.equal(r.code,200);assert.equal(r.body.events[0].id,'TEST');assert.equal(calls,1);
  r=make();await order({method:'GET',headers,query:{check:'storage'}},r);assert.equal(r.body.code,'TEST');
 } finally {store.listOfficeEvents=events;store.officeStorageDiagnostic=diagnostic;if(prior===undefined)delete process.env.OFFICE_SYNC_KEY;else process.env.OFFICE_SYNC_KEY=prior}
});
