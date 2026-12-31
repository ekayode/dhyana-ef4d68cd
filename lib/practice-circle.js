/* Only aggregate current-period data, computed locally; never upload session logs. */
(function(root){
 const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 function normalize(key){const m=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(key);if(!m)return '';const d=new Date(+m[1],+m[2]-1,+m[3]);return d.getFullYear()===+m[1]&&d.getMonth()===+m[2]-1&&d.getDate()===+m[3]?iso(d):''}
 function periodStarts(now=new Date()){
  const mon=new Date(now.getFullYear(),now.getMonth(),now.getDate());mon.setDate(mon.getDate()-(mon.getDay()+6)%7);
  const today=iso(now);
  return [{period:'w:'+iso(mon),start:iso(mon)},{period:'m:'+today.slice(0,7),start:today.slice(0,7)+'-01'},{period:'y:'+today.slice(0,4),start:today.slice(0,4)+'-01'}];
 }
 function totals(history={},sessions=[],now=new Date()){
  const today=iso(now);
  return periodStarts(now).map(({period,start})=>{
   let minutes=0,yoga=0;const days=new Set();
   const included=d=>d&&d>=start&&d<=today;
   for(const [key,entries] of Object.entries(history||{})){const d=normalize(key);if(!included(d)||!Array.isArray(entries)||!entries.length)continue;days.add(d);
    for(const e of entries)if(Array.isArray(e)&&e[0]!=='breath'&&Number.isFinite(e[1])&&e[1]>0)minutes+=e[1];
   }
   for(const e of Array.isArray(sessions)?sessions:[]){if(!e||![1,2].includes(e.kind)||!Number.isFinite(e.minutes)||e.minutes<=0)continue;const d=normalize(e.date);if(!included(d))continue;days.add(d);if(e.kind===1)yoga++}
   return {period,meditation:Math.min(527040,Math.round(minutes)),yoga:Math.min(10000,yoga),consistency:days.size};
  });
 }
 const api={totals,periodStarts};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PracticeCircleMetrics=api;
})(globalThis);
