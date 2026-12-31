const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const G=require('../lib/guru-context.js');
const common=JSON.parse(fs.readFileSync('content/days.json')).common;
const clips=JSON.parse(fs.readFileSync('audio/clips.json')).clips;
const local=(h,m=0)=>new Date(2026,11,31,h,m);
test('local-time boundaries and 10pm are correct',()=>{
  for(const [h,m,p] of [[0,0,'night'],[4,59,'night'],[5,0,'morning'],[10,59,'morning'],[11,0,'midday'],[14,0,'afternoon'],[18,0,'evening'],[21,0,'night'],[22,0,'night']])assert.equal(G.periodAt(local(h,m)),p);
});
test('all contextual tone and period choices are actual existing voice clips',()=>{
  for(const period of ['morning','midday','afternoon','evening','night'])for(const tone of ['joyful','neutral','encouraging'])for(const kind of ['settle','greeting','bye']){
    const ids=G.candidates(kind,{period,tone});assert.ok(ids.length);for(const id of ids){assert.ok(common[id.slice(7)],id);assert.ok(clips[id],id);}
  }
});
test('morning only receives original daytime intention and night never uses morning audio',()=>{
  for(const period of ['morning','midday','afternoon','evening','night'])assert.equal(G.allowsDayIntention(period),period==='morning');
  for(const tone of ['joyful','neutral','encouraging'])for(const kind of ['greeting','bye'])assert.ok(G.choose(kind,{period:'night',tone}).includes('_night'));
});
test('avoid a recent recording when alternatives remain; fallback stays in period',()=>{
  const context={period:'night',tone:'joyful'};const first=G.choose('greeting',context,{random:()=>0});
  assert.notEqual(G.choose('greeting',context,{recent:[first],random:()=>0}),first);
  assert.equal(G.choose('greeting',context,{available:id=>id==='common-tod_night__2'}),'common-tod_night__2');
  assert.equal(G.choose('greeting',context,{available:()=>false}),null);
});
test('same daily mood, joyful majority, neutral and encouraging variation',()=>{
  const counts={joyful:0,neutral:0,encouraging:0};for(let i=1;i<=365;i++){const d=new Date(2026,0,i,8);const mood=G.toneAt(d);d.setHours(23);assert.equal(G.toneAt(d),mood);counts[mood]++;}
  assert.ok(counts.joyful>182);assert.ok(counts.neutral>20);assert.ok(counts.encouraging>20);
});
test('late future-facing seal and close lines are replaced using recorded safe clips',()=>{
  for(const period of ['evening','night'])for(const [p,k] of [['chakras','seal'],['metta','close'],['kriya','complete']])assert.ok(clips[G.lateLine(p,k,period)]);
  assert.equal(G.lateLine('chakras','seal','morning'),null);
  assert.equal(G.lateLine('nidra','settle','night'),null);
});
