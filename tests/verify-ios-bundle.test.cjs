const {test}=require('node:test'),assert=require('node:assert/strict');
const {mkdtempSync,mkdirSync,writeFileSync,rmSync,cpSync}=require('node:fs');
const {tmpdir}=require('node:os'),{join,dirname}=require('node:path');

test('iOS bundle validation accepts fresh app and rejects missing/stale Circle and analytics assets',async t=>{
 const {verifyBundle,requiredWebFiles}=await import('../tools/verify-ios-bundle.mjs');
 const root=mkdtempSync(join(tmpdir(),'dhyana-ios-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const src=join(root,'source'),dest=join(root,'public');mkdirSync(src,{recursive:true});
 const html='<link href="https://example.com/remote.css" rel="stylesheet"><link href="brand.css" rel="stylesheet"><section id="practiceCircle"></section><script src="lib/practice-circle.js"></script><script src="lib/practice-circle-ui.js"></script><script src="analytics.js?v=1"></script>';
 for(const f of requiredWebFiles(html)){const target=join(src,f);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,f==='index.html'?html:'fixture '+f)}
 cpSync(src,dest,{recursive:true});assert.equal(verifyBundle(dest,src),5);
 rmSync(join(dest,'lib/practice-circle-ui.js'));assert.throws(()=>verifyBundle(dest,src),/lib\/practice-circle-ui\.js \(missing\)/);
 cpSync(join(src,'lib/practice-circle-ui.js'),join(dest,'lib/practice-circle-ui.js'));
 writeFileSync(join(dest,'analytics.js'),'old');assert.throws(()=>verifyBundle(dest,src),/analytics\.js \(stale\)/);
 cpSync(join(src,'analytics.js'),join(dest,'analytics.js'));assert.equal(verifyBundle(dest,src),5);
 writeFileSync(join(src,'index.html'),html.replace('id="practiceCircle"','id="old"'));
 assert.throws(()=>verifyBundle(dest,src),/entry point/);
});
test('bundle validation rejects path escape',async()=>{const {requiredWebFiles}=await import('../tools/verify-ios-bundle.mjs');assert.throws(()=>requiredWebFiles('<script src="../bad.js"></script>'),/Unsupported/)});
