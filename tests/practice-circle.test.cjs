const {test}=require('node:test'),assert=require('node:assert/strict');
const {totals,periodStarts}=require('../lib/practice-circle.js');
test('current periods and unique active days; no raw history in output',()=>{
 const now=new Date(2026,11,31,14),h={'2026-12-28':[['kriya',15],['breath',5]],'2026-12-30':[['chakras',12.5]],'2026-12-20':[['nidra',10]],'2026-1-1':[['chakras',3]],'2027-1-1':[['kriya',200]]};
 const sessions=[{kind:1,date:'2026-12-28',minutes:50},{kind:1,date:'2026-12-29',minutes:45},{kind:2,date:'2026-12-30',minutes:20}];
 assert.deepEqual(totals(h,sessions,now),[{period:'w:2026-12-28',meditation:28,yoga:2,consistency:3},{period:'m:2026-12',meditation:38,yoga:2,consistency:4},{period:'y:2026',meditation:41,yoga:2,consistency:5}]);
});
test('calendar week crosses the year boundary; no invented minutes',()=>{
 const now=new Date(2027,0,1);
 assert.equal(periodStarts(now)[0].period,'w:2026-12-28');
 assert.deepEqual(totals({'2026-12-29':[['chakras',null]],'2027-1-1':[['breath',5]]},[],now)[0],{period:'w:2026-12-28',meditation:0,yoga:0,consistency:2});
});
