/* Dhyana: screens, timing and audio.
   Practices: the seven chakras (content/days.json, one pool per weekday) plus the practices listed in content/practices.json,
   each described entirely by its own file in content/practices/. Recorded voice from audio/clips.json. */
const $=id=>document.getElementById(id);
let BW=[], bw=null, DATA=null, DAYS=[], SETTLE=10, todayIdx=0, CLIPS=null, PR={}, ORDER=[], pday=null, QUOTES=[];
let cur=0, segs=[], segI=-1, segElapsed=0, running=false, inSession=false, done=false, last=0, timer=null, wake=null, ctx=null, lastPhase=-1, tickAcc=0;
// mode: guided | silent. time: minutes chosen on Home per practice (0 = the practice's own length). defTime: the Settings default for every practice.
// goal: days per week. settle: seconds after Begin (null = the content default). theme: auto (light 6 am to 6 pm, dark otherwise) | light | dark.
// name: what the greeting calls you.
const prefs={voice:true,tones:true,mode:"guided",practice:"chakras",time:{},defTime:0,goal:5,settle:null,theme:"dark",name:"",bwVoice:true,bwSaved:[],scene:"shuffle",music:true};
try{const p=JSON.parse(localStorage.getItem("sp-prefs")||"{}");Object.assign(prefs,p);delete prefs.len;prefs.time=prefs.time||{}}catch(e){}
// Once: phones that picked up the black screen as a saved default go back to the sky scenes.
if(!prefs.sceneV2){if(prefs.scene==="dark")prefs.scene="shuffle";prefs.sceneV2=true;try{localStorage.setItem("sp-prefs",JSON.stringify(prefs))}catch(e){}}
const DAY_FROM=6,NIGHT_FROM=18; // Automatic: light from 6 am, dark from 6 pm
function applyTheme(){const h=new Date().getHours(),t=prefs.theme==="auto"?(h>=DAY_FROM&&h<NIGHT_FROM?"light":"dark"):prefs.theme;
  document.documentElement.dataset.theme=t;const m=document.getElementById("themeColor");if(m)m.content=t==="dark"?"#11100f":"#f5f1ea"}
applyTheme();setInterval(applyTheme,60000);
const canSpeak="speechSynthesis" in window;
const isApp=!!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform()); // running as the iPhone app
const standalone=isApp||matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
const P=()=>PR[prefs.practice]||null; // the current practice file; null means the seven chakras

// The five steps of every chakra sit. All the teaching comes first; then a long silent meditation and a short seal.
// lines: [seconds into the step, ...keys] — the keys are spoken one after another from that point.
function SEGS(d){
  const T=DATA.timeline,G=DATA.guideSeconds||12;
  return [
   {key:"intention",name:"Intention",dur:T.intention,q:true,pre:`${DATA.common.arrive} ${d.say.today}`,read:d.ask,
    lines:[[2,"arrive","today","ask","hold_q"]]},
   {key:"breath",name:d.breath.name,dur:T.breath,read:d.breath.read,pattern:d.breath.pattern,guideUntil:T.breath-G,
    lines:[[0,"intro"],...(d.breath.lines||[]),[T.breath-G,"on_your_own"]]},
   {key:"pool",name:"The pool",dur:T.pool,read:d.say.pool.replace(/\.\.\./g,","),lines:[[1,"pool"]]},
   {key:"sit",name:"Meditation",dur:T.meditation,bell:true,flex:true,
    read:"Mostly silence. The guru checks in on the breath, the pool and your question a third and two-thirds of the way through, and now and then reminds you of the breath or the body. When a thought pulls you away, notice it and return to the breath.",
    lines:[[3,"meditate"],...DATA.checkins.map((s,k)=>[s,"checkin_"+(k+1)])],tend:[]},
   {key:"seal",name:"Seal",dur:T.seal,bell:true,read:d.seal,lines:[[3,"seal_intro","seal"]]}
  ];
}
// No guidance: straight into the meditation. A bell starts it, the guru's two check-ins are the only voice, three bells end it.
function SILENT(d){
  return [{key:"sit",name:"Meditation",dur:DATA.timeline.meditation,flex:true,lines:DATA.checkins.map((s,k)=>[s,"checkin_"+(k+1)]),q:true,read:d.ask,
    pre:"Silence. A bell begins the sit, the guru checks in briefly a third and two-thirds of the way through on the breath, the pool and this question, and three bells end it."}];
}
const LEDE={
  guided:"Take a minute with it. Once you press Begin, you won't need to look again. All the guidance comes first, in about two minutes: your intention, the breath, and the pool. Then ten minutes of quiet, where the guru checks in briefly every few minutes, and a short seal.",
  silent:"No guidance up front. Once you press Begin, you get ten seconds to settle, then the meditation starts straight away. Read the pool above and the question below first: the guru will check in on them twice."
};

/* ---------- steps, and fitting them to a chosen time ---------- */
// A step: dur in seconds. lines: [time, ...keys], time in seconds, negative (from the end) or "50%".
// every: {from, step, keys, endGap} adds check-ins at a steady interval, cycling through keys.
// flex: the step stretches or shrinks when a different time is chosen (true weighs it by its duration; a number is its weight).
// shrink: the step may get shorter for a short session, but never takes extra time.
// Only flexible steps change length; their check-ins and cues spread out in proportion, and the spoken guidance stays as it is.
const TIMES=[5,10,15,20,30,45,60,90,120]; // minutes offered besides each practice's default
function speechSecs(keys){return keys.reduce((a,k)=>{k=k.replace(/^~/,"");const id=k==="in"||k==="out"?null:k[0]==="="?k.slice(1):baseClipId(k),pace=id&&paceOf(id),
    durs=id&&CLIPS?(k[0]==="="?[id]:variants(id)).map(v=>CLIPS.clips[v]&&CLIPS.clips[v].dur).filter(Boolean):[];
  return a+(durs.length?Math.max(...durs):8)*(pace&&pace.slower||1)+(pace&&pace.gap!=null?pace.gap:GAP)},0)}
// The shortest a flexible step can be: room for all its spoken cues plus a little quiet (minQuiet; otherwise 20s, and at least 45s overall), and never shorter than its guided breathing.
function minDur(s){if(!s.dur)return 0;const said=speechSecs((s.lines||[]).flatMap(l=>l.slice(1)).filter(k=>k[0]!=="~"));
  let m=s.minQuiet!=null?said+s.minQuiet:Math.max(45,said+20);
  if(s.guideUntil!=null)m=Math.max(m,s.guideUntil+20);return Math.min(m,s.dur)}
// Durations for each step so the session lasts target seconds, or null if it can't be that short.
function fitDurs(list,target){
  const base=list.map(s=>s.dur);if(!target)return base;
  const can=s=>s.flex||s.shrink,w=i=>list[i].flex===true?base[i]:(+list[i].flex||0),sum=a=>a.reduce((x,i)=>x+i,0);
  const flex=base.map((d,i)=>can(list[i])?i:-1).filter(i=>i>=0);if(!flex.length)return null;
  const mins=list.map(s=>can(s)?minDur(s):s.dur);
  const avail=target-sum(list.filter(s=>!can(s)).map(s=>s.dur)),fbase=sum(flex.map(i=>base[i])),fmin=sum(flex.map(i=>mins[i]));
  const W=sum(flex.map(w));
  if(avail<fmin||(avail>fbase&&!W))return null;
  const out=base.slice();
  if(avail>=fbase)flex.forEach(i=>out[i]=Math.round(base[i]+(avail-fbase)*w(i)/W));
  else{const room=fbase-fmin;flex.forEach(i=>out[i]=Math.round(base[i]-(fbase-avail)*(base[i]-mins[i])/room))}
  const big=flex.reduce((a,i)=>out[i]>out[a]?i:a,flex[0]);out[big]+=target-sum(out); // rounding, on the longest step
  return out;
}
function shape(list,target,fill=t=>t){
  const durs=(target&&fitDurs(list,target))||list.map(s=>s.dur);
  return list.map((s,i)=>{
    const dur=durs[i],r=s.dur?dur/s.dur:1,g=t=>t<0?dur+t:t;
    // Cues in a flexible step move with it, except the opening words and anything tied to the guided breathing.
    const at=t=>typeof t==="string"?Math.round(dur*parseFloat(t)/100):t<0?dur+t:(s.flex||s.shrink)&&t>5&&!(s.guideUntil!=null&&t<=s.guideUntil)?Math.round(t*r):t;
    let lines=(s.lines||[]).map(([t,...k])=>[at(t),...k]);
    if(s.every){const e=s.every,f=s.flex||s.shrink?r:1;for(let t=e.from*f,k=0;t<=dur-(e.endGap||60);t+=Math.max(60,e.step*f),k++)lines.push([Math.round(t),e.keys[k%e.keys.length]])}
    lines.sort((a,b)=>a[0]-b[0]);
    // A line marked "~key" is a second thought: said only when the step has room for it, so speech stays under about a quarter of it.
    const roomy=speechSecs(lines.flatMap(l=>l.slice(1)))<=dur*.25;
    lines=lines.filter(l=>roomy||!l.slice(1).some(k=>k[0]==="~")).map(([t,...k])=>{const o=[t,...k.map(x=>x.replace(/^~/,""))];if(k.some(x=>x[0]==="~"))o.opt=1;return o});
    return {...s,dur,lines,name:fill(s.name),read:fill(s.read),
      guideUntil:s.guideUntil!=null?g(s.guideUntil):undefined,paceUntil:s.paceUntil!=null?g(s.paceUntil):undefined};
  }).filter(s=>s.dur>0);
}
const effTime=()=>{const t=prefs.time[prefs.practice];return t!=null?t:prefs.defTime||0}
const timeLabel=m=>m<60?`${m} min`:`${String(m/60).replace(".5","½")} hr`;
const hasSilent=()=>{const p=P();return p?!!p.silent:true};
const guided=()=>prefs.mode!=="silent"||!hasSilent();

// Progress through a practice's cycle: a log of sits per date. "Day" counts the days you have sat, so a missed day never resets it.
const progKey=p=>"sp-prog-"+p.id;
function progLoad(p){try{return JSON.parse(localStorage.getItem(progKey(p))||"{}")}catch(e){return {}}}
function progSave(p,s){try{localStorage.setItem(progKey(p),JSON.stringify(s))}catch(e){}}
function progress(p){
  const s=progLoad(p),id=p.cycles[s.cycle]?s.cycle:p.defaultCycle,c=p.cycles[id],log=s.log||{},today=log[dateKey()]||0;
  const sat=Object.keys(log).length,full=Object.values(log).filter(n=>n>=c.perDay).length,day=sat+(today?0:1);
  const complete=full>=c.days;
  const status=c.perDay>1?` · ${Math.min(today,c.perDay)} of ${c.perDay} sits today`:today?" · done today":"";
  return {id,c,day,today,complete,full,dayIndex:p.days?(day-1)%p.days.length:null,
    label:complete?`Cycle complete · ${c.days} days`:`Day ${Math.min(day,c.days)} of ${c.days}${status}`,
    short:complete?"Cycle complete":`Day ${Math.min(day,c.days)} of ${c.days}`};
}
function logSit(p){const s=progLoad(p),k=dateKey();s.cycle=s.cycle||p.defaultCycle;s.log=s.log||{};s.log[k]=(s.log[k]||0)+1;progSave(p,s)}

const minLabel=s=>{const m=s/60;if(m>=59.5){const h=Math.floor((m+.5)/60),r=Math.round(m-h*60);return r>0?`${h} hr ${r} min`:`${h} hr`}
  return (Number.isInteger(m)?m:Math.floor(m)+(m%1>=.5?"½":""))+" min"};
function dateKey(){const n=new Date();return n.getFullYear()+"-"+(n.getMonth()+1)+"-"+n.getDate()}
/* ---------- history: every finished sit, for the calendar and streak ---------- */
// sp-hist: {"2026-10-30": [["kriya", 15, 7], ["chakras", 12.5]]} — practice id, minutes (null for sits logged before minutes were kept), the hour it ended (newer sits only), for breathwork which exercise, and for chakras (5th slot) the pool's weekday number; older chakra sits count as the weekday they were on.
const keyOf=d=>d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate();
function histLoad(){try{const h=localStorage.getItem("sp-hist");if(h)return JSON.parse(h)}catch(e){return {}}
  // First run: rebuild from the older per-day counts and per-practice logs.
  const h={};try{
    for(const k of Object.keys(localStorage)){
      let m=k.match(/^sp-prog-(.+)$/);if(m){const log=(JSON.parse(localStorage.getItem(k))||{}).log||{};
        for(const [d,n] of Object.entries(log))for(let i=0;i<n;i++)(h[d]=h[d]||[]).push([m[1],null])}}
    for(const k of Object.keys(localStorage)){const m=k.match(/^sp-(\d{4}-\d{1,2}-\d{1,2})$/);if(!m)continue;
      const extra=(+localStorage.getItem(k)||0)-(h[m[1]]||[]).length;for(let i=0;i<extra;i++)(h[m[1]]=h[m[1]]||[]).push(["chakras",null])}
    localStorage.setItem("sp-hist",JSON.stringify(h))}catch(e){}
  return h}
function histAdd(id,mins,ex,pool){const h=histLoad(),k=dateKey();(h[k]=h[k]||[]).push([id,mins,new Date().getHours(),...(ex?[ex]:pool!=null?[null,pool]:[])]);try{localStorage.setItem("sp-hist",JSON.stringify(h))}catch(e){}}
// A sit from an earlier day, in the same places a finished sit is recorded.
function addPast(id,d,mins){const h=histLoad(),k=keyOf(d);(h[k]=h[k]||[]).push([id,mins,d.getHours()]);h[k].sort((a,b)=>(a[2]??-1)-(b[2]??-1));
  try{localStorage.setItem("sp-hist",JSON.stringify(h))}catch(e){}
  if(PR[id]){const s=progLoad(PR[id]);s.cycle=s.cycle||PR[id].defaultCycle;s.log=s.log||{};s.log[k]=(s.log[k]||0)+1;progSave(PR[id],s)}}
function streak(h=histLoad()){const d=new Date();if(!h[keyOf(d)])d.setDate(d.getDate()-1);let n=0;while(h[keyOf(d)]){n++;d.setDate(d.getDate()-1)}return n}
// Breathwork's own colour: blue sat too close to Yoga Nidra's on the calendar's small dots.
const BREATH_C="#b07be0";
const pColor=id=>id==="chakras"?"#c2413a":id==="breath"?BREATH_C:(PR[id]&&PR[id].c)||"#888";
const pName=id=>id==="chakras"?"Seven chakras":id==="breath"?"Breathwork":(PR[id]&&PR[id].name)||id;
const sitName=e=>{const x=e[3]&&BW.find(b=>b.id===e[3]);return x?x.name:pName(e[0])};
function readCount(){return (histLoad()[dateKey()]||[]).length}
// Days with a sit this week, Monday to today.
function weekDays(h=histLoad()){const d=new Date(),back=(d.getDay()+6)%7;let n=0;for(let i=0;i<=back;i++){const x=new Date(d);x.setDate(d.getDate()-i);if(h[keyOf(x)])n++}return n}
function showCount(){const h=histLoad(),st=streak(h),wk=weekDays(h),parts=[];
  const now=new Date();const weekStart=new Date(now);weekStart.setDate(now.getDate()-(now.getDay()+6)%7);
  let sessions=0;for(let d=new Date(weekStart);d<=now;d.setDate(d.getDate()+1))sessions+=(h[keyOf(d)]||[]).length;
  $("studioWeekCount").textContent=`${sessions} session${sessions===1?"":"s"} this week`;
  $("studioWeekFill").style.width=`${Math.min(100,wk/(prefs.goal||7)*100)}%`;
  if(st>1)parts.push(`${st}-day streak`);if(prefs.goal)parts.push(`${Math.min(wk,prefs.goal)} of ${prefs.goal} this week`);
  else if(readCount())parts.push(`${readCount()} today`);
  $("count").textContent=parts.join(" · ");
  const k=karmaOf().total;$("karmaLvl").textContent=levelOf(k).name;$("karmaPts").textContent=fmtK(k);renderMe();window.PracticeCircleUI?.schedule()}
// The name and its initials, wherever they show: greeting, avatar, drawer.
const initials=n=>n.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase();
function renderMe(){const n=(prefs.name||"").trim(),k=karmaOf().total;
  $("helloName").textContent=n?", "+n.split(/\s+/)[0]:"";
  for(const id of ["avatar","dAvatar"]){const el=$(id);el.textContent=n?initials(n):"";el.classList.toggle("blank",!n)}
  $("dName").textContent=n||"Add your name";$("dKarma").textContent=`✦ ${levelOf(k).name} · ${fmtK(k)} karma`}

/* ---------- karma and badges: worked out from history each time, so they always match the calendar ---------- */
const KARMA={sit:10,perMin:1,minCap:60,sitsPerDay:3,streakStep:5,streakCap:50,goal:50,explore:25};
const LEVELS=[[0,"Seeker"],[150,"Sprout"],[500,"Steady"],[1200,"Lotus"],[2500,"Still water"],[5000,"Sage"],[10000,"Bodhi"]];
const dayNum=k=>{const [y,m,d]=k.split("-").map(Number);return Math.round(Date.UTC(y,m-1,d)/864e5)};
const weekOf=n=>Math.floor((n+3)/7); // weeks run Monday to Sunday
const satDays=h=>Object.keys(h).filter(k=>h[k]&&h[k].length).sort((a,b)=>dayNum(a)-dayNum(b));
// Up to three sits a day earn points, so the total rewards showing up, not stacking sessions.
function karmaOf(h=histLoad()){const by={sits:0,streak:0,goal:0,explore:0},seen=new Set(),weeks={};let run=0,prev=null;
  for(const k of satDays(h)){const n=dayNum(k);run=prev!=null&&n===prev+1?run+1:1;prev=n;
    for(const [id,m] of h[k].slice(0,KARMA.sitsPerDay)){by.sits+=KARMA.sit+Math.min(KARMA.minCap,Math.round(m??10)*KARMA.perMin);
      if(!seen.has(id)){seen.add(id);by.explore+=KARMA.explore}}
    by.streak+=Math.min(KARMA.streakCap,KARMA.streakStep*(run-1));
    const w=weekOf(n);weeks[w]=(weeks[w]||0)+1;if(prefs.goal&&weeks[w]===prefs.goal)by.goal+=KARMA.goal}
  return {...by,total:by.sits+by.streak+by.goal+by.explore}}
function levelOf(pts){let i=0;while(i+1<LEVELS.length&&pts>=LEVELS[i+1][0])i++;
  const [at,name]=LEVELS[i],next=LEVELS[i+1];return {i,name,at,next:next&&next[0],nextName:next&&next[1]}}
// One pass over history for everything the badges look at.
const MONTH_DAYS=12; // a month "counts" with 12 or more days sat, about three a week
function journey(h=histLoad()){const days=satDays(h),nums=days.map(dayNum),all=days.flatMap(k=>h[k]);
  const runs=list=>{let best=0,r=0;list.forEach((x,i)=>{r=i&&x===list[i-1]+1?r+1:1;best=Math.max(best,r)});return best};
  const perMonth={},perWeek={};days.forEach(k=>{const [y,m]=k.split("-").map(Number),mi=y*12+m-1;perMonth[mi]=(perMonth[mi]||0)+1;
    const w=weekOf(dayNum(k));perWeek[w]=(perWeek[w]||0)+1});
  const months=Object.keys(perMonth).map(Number).filter(m=>perMonth[m]>=MONTH_DAYS).sort((a,b)=>a-b);
  const goalWeeks=prefs.goal?Object.keys(perWeek).map(Number).filter(w=>perWeek[w]>=prefs.goal).sort((a,b)=>a-b):[];
  const now=new Date(),mNow=now.getFullYear()*12+now.getMonth(),monthRun=()=>{let m=perMonth[mNow]>=MONTH_DAYS?mNow:mNow-1,r=0;while(perMonth[m]>=MONTH_DAYS){r++;m--}return r};
  return {sits:all.length,mins:all.reduce((a,e)=>a+(e[1]||0),0),best:runs(nums),cur:streak(h),
    months:runs(months),monthsNow:monthRun(),thisMonth:perMonth[mNow]||0,
    fullMonth:Object.keys(perMonth).some(m=>perMonth[m]===new Date(Math.floor(m/12),m%12+1,0).getDate()),
    goalRun:runs(goalWeeks),tried:new Set(all.map(e=>e[0]).filter(id=>id!=="breath")).size,
    pools:new Set(days.flatMap(k=>h[k].filter(e=>e[0]==="chakras").map(e=>e[4]??new Date(k.replace(/-/g,"/")).getDay()))).size,
    early:all.some(e=>e[2]!=null&&e[2]<7),late:all.some(e=>e[2]!=null&&e[2]>=22),
    cycle:ORDER.some(id=>{const s=progLoad(PR[id]);return s.log&&progress(PR[id]).complete})}}
// [id, group, mark, name, what it takes, value it's earned on, target, value shown as progress (defaults to the earned one)]
const BADGES=[
  ["first","Streaks","1","First sit","Finish your first session",j=>j.sits,1],
  ["s3","Streaks","3","Three in a row","Sit 3 days in a row",j=>j.best,3,j=>j.cur],
  ["s5","Streaks","5","Five in a row","Sit 5 days in a row",j=>j.best,5,j=>j.cur],
  ["s7","Streaks","7","A full week","Sit 7 days in a row",j=>j.best,7,j=>j.cur],
  ["s14","Streaks","14","Two weeks","Sit 14 days in a row",j=>j.best,14,j=>j.cur],
  ["s21","Streaks","21","Twenty-one days","Sit 21 days in a row, the length of a cycle",j=>j.best,21,j=>j.cur],
  ["s40","Streaks","40","Mandala","Sit 40 days in a row",j=>j.best,40,j=>j.cur],
  ["s108","Streaks","108","Mala","Sit 108 days in a row",j=>j.best,108,j=>j.cur],
  ["s365","Streaks","365","Unbroken year","Sit every day for a year",j=>j.best,365,j=>j.cur],
  ["m1","Months","1M","A month of practice",`Sit ${MONTH_DAYS} days in one month`,j=>j.months?MONTH_DAYS:j.thisMonth,MONTH_DAYS],
  ["m3","Months","3M","Three months running",`${MONTH_DAYS}+ days a month, 3 months in a row`,j=>j.months,3,j=>j.monthsNow],
  ["m6","Months","6M","Half a year",`${MONTH_DAYS}+ days a month, 6 months in a row`,j=>j.months,6,j=>j.monthsNow],
  ["m12","Months","12M","A year of months",`${MONTH_DAYS}+ days a month, 12 months in a row`,j=>j.months,12,j=>j.monthsNow],
  ["full","Months","★","Perfect month","Sit every day of a calendar month",j=>j.fullMonth?1:0,1],
  ["n10","Practice","10","Ten sits","Finish 10 sessions",j=>j.sits,10],
  ["n108","Practice","108","A full mala","Finish 108 sessions",j=>j.sits,108],
  ["n365","Practice","365","Three sixty-five","Finish 365 sessions",j=>j.sits,365],
  ["h10","Practice","10h","Ten hours","Sit for 10 hours in total",j=>Math.floor(j.mins/60),10],
  ["h100","Practice","100h","A hundred hours","Sit for 100 hours in total",j=>Math.floor(j.mins/60),100],
  ["goal4","Practice","✓","Goal keeper","Meet your weekly goal 4 weeks in a row",j=>j.goalRun,4],
  ["try3","Explore","3","Explorer","Try 3 different practices",j=>j.tried,3],
  ["tryall","Explore","7","Every practice","Try 7 different practices",j=>j.tried,7],
  ["pools","Explore","◎","Every pool","Sit in all 7 chakra pools",j=>j.pools,7],
  ["cycle","Explore","↻","Cycle complete","Finish a full cycle of any practice",j=>j.cycle?1:0,1],
  ["early","Explore","☀","Early riser","Finish a sit before 7 am",j=>j.early?1:0,1],
  ["late","Explore","☾","Night owl","Finish a sit after 10 pm",j=>j.late?1:0,1],
].map(([id,group,mark,name,desc,val,goal,now])=>({id,group,mark,name,desc,val,goal,now:now||val}));
const earned=(j=journey())=>BADGES.filter(b=>b.val(j)>=b.goal).map(b=>b.id);
const fmtK=n=>n.toLocaleString();
function renderKarma(){const k=karmaOf(),lv=levelOf(k.total),j=journey(),got=new Set(earned(j));
  $("kPts").textContent=fmtK(k.total);$("kLevel").textContent=lv.name;
  $("kBar").style.width=lv.next?Math.min(100,(k.total-lv.at)/(lv.next-lv.at)*100)+"%":"100%";
  $("kNext").textContent=lv.next?`${fmtK(lv.next-k.total)} to ${lv.nextName}`:"The highest level. Keep sitting.";
  $("kRules").innerHTML=[[`Each sit: ${KARMA.sit} + 1 per minute (up to ${KARMA.minCap}), up to ${KARMA.sitsPerDay} sits a day`,k.sits],
    [`Streaks: +${KARMA.streakStep} for each day in a row, up to +${KARMA.streakCap} a day`,k.streak],
    [`Weekly goal met: +${KARMA.goal}${prefs.goal?"":" (set a goal in Settings)"}`,k.goal],
    [`First time with a practice: +${KARMA.explore}`,k.explore]].map(([t,v])=>`<li><span>${esc(t)}</span><b>${fmtK(v)}</b></li>`).join("");
  $("bCount").textContent=`${got.size} of ${BADGES.length}`;
  $("badges").innerHTML=[...new Set(BADGES.map(b=>b.group))].map(g=>`<h4>${g}</h4><div class="bgrid">${BADGES.filter(b=>b.group===g).map(b=>{
      const on=got.has(b.id),p=Math.min(b.goal,b.now(j));
      return `<button type="button" class="badge${on?" on":""}" data-g="${g}" data-badge="${b.id}" aria-haspopup="dialog"><i aria-hidden="true">${b.mark}</i><b>${esc(b.name)}</b><small>${on?esc(b.desc):b.goal>1&&p>0?`${p} of ${b.goal}`:esc(b.desc)}</small></button>`}).join("")}</div>`).join("")}


$("badges").onclick=e=>{
  const tile=e.target.closest("[data-badge]");
  if(!tile)return;
  const b=BADGES.find(b=>b.id===tile.dataset.badge);
  const j=journey(),unlocked=b.val(j)>=b.goal;
  const progress=$("badgeProgress"),value=unlocked?b.goal:Math.min(b.goal,b.now(j));
  const label=b.id==="goal4"?"Best run":b.now!==b.val?"Current run":"Progress";
  $("badgeName").textContent=b.name;
  $("badgeDescription").textContent=b.desc;
  $("badgeStatus").textContent=`${b.group} · ${unlocked?"Earned":"Yet to earn"}`;
  $("badgeEmblem").className=unlocked?"badge on":"badge";
  $("badgeEmblem").dataset.g=b.group;
  $("badgeEmblem").firstElementChild.textContent=b.mark;
  $("badgeProgressWrap").hidden=unlocked||b.goal===1;
  $("badgeProgressLabel").textContent=`${label} · ${fmtK(value)} of ${fmtK(b.goal)}`;
  progress.max=b.goal;
  progress.value=value;
  $("badgeDetails").showModal();
};

let calMonth=new Date();calMonth.setDate(1);let calSel=null;
let progressTotals;
function renderCal(){
  const h=histLoad(),y=calMonth.getFullYear(),m=calMonth.getMonth(),today=dateKey();
  $("calTitle").textContent=calMonth.toLocaleDateString(undefined,{month:"long",year:"numeric"});
  const first=(new Date(y,m,1).getDay()+6)%7,days=new Date(y,m+1,0).getDate();let cells="",sits=0,mins=0,sat=0;
  for(let i=0;i<first;i++)cells+=`<span></span>`;
  for(let d=1;d<=days;d++){const k=`${y}-${m+1}-${d}`,list=h[k]||[];
    if(list.length){sat++;sits+=list.length;mins+=list.reduce((a,e)=>a+(e[1]||0),0)}
    const dots=list.slice(0,3).map(e=>`<i style="background:${pColor(e[0])}"></i>`).join("");
    cells+=`<button class="cday${list.length?" sat":""}${k===today?" now":""}${k===calSel?" sel":""}" data-k="${k}" style="--c:${list.length?pColor(list[0][0]):"transparent"}" aria-label="${d}${list.length?`, ${list.length} sit${list.length>1?"s":""}`:""}">${d}<b>${dots}</b></button>`}
  $("calGrid").innerHTML=cells;
  const wk=weekDays(h),g=prefs.goal;
  const now=new Date(),current=y===now.getFullYear()&&m===now.getMonth();
  $("progressMonth").textContent=$("calTitle").textContent;
  progressTotals={month:$("progressMonth").textContent,days:sat,minutes:Math.round(mins),run:streak(h),current};
  const monthName=esc(calMonth.toLocaleDateString(undefined,{month:"long"}));
  $("calStats").innerHTML=`<div><b>${progressTotals.run}</b><small>${current?"day streak":"current streak"}</small></div><div><b>${sat}</b><small>${sat===1?"day":"days"} practiced<br>in ${monthName}</small></div><div><b>${progressTotals.minutes}</b><small>${progressTotals.minutes===1?"minute":"minutes"} sat<br>in ${monthName}</small></div>`;
  $("goalWrap").hidden=!g;if(g){$("goalBar").style.width=Math.min(100,wk/g*100)+"%";
    $("goalNote").textContent=wk>=g?`Weekly goal met: ${wk} of ${g} days. Lovely.`:`This week: ${wk} of ${g} days. ${g-wk} to go.`}
  const sel=calSel&&h[calSel];
  $("calDay").textContent=sel?`${new Date(calSel.replace(/-/g,"/")).toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long"})}: ${sel.map(e=>sitName(e)+(e[1]?` · ${minLabel(e[1]*60)}`:"")).join(", ")}`:
    sits?"Tap a day to see what you practised.":"Days you sit will light up here.";
}
// Only the displayed totals are included in the exported image.
// Card backgrounds contain no user data. Render totals locally at export resolution.
function drawProgressCard(canvas,story,card,bg,i){
  canvas.width=1080;
  const h=canvas.height=story?1920:1080;
  const ctx=canvas.getContext("2d"), light=i===1;
  ctx.fillStyle=["#080605","#ffe6c8","#320811"][i];
  ctx.fillRect(0,0,1080,h);
  if(bg.naturalWidth)ctx.drawImage(bg,0,0,1080,h);
  const ink=["#fff","#40210e","#fff0d2"][i], serif="CardSerif, Georgia, serif";
  ctx.textAlign="center";ctx.textBaseline="middle";
  function line(s,y,size,display=false,color=ink){
    ctx.font=size+"px "+(display?serif:'"DM Sans", sans-serif');
    if(i===0){ctx.shadowColor="#000";ctx.shadowBlur=12}
    ctx.fillStyle=color;ctx.fillText(s,540,h*y,light ? 870 : 940);
  }
  if(i===0){
    const shade=ctx.createRadialGradient(540,h*.315,0,540,h*.315,400);
    shade.addColorStop(0,"#000d");shade.addColorStop(.65,"#0009");shade.addColorStop(1,"#0000");
    ctx.fillStyle=shade;ctx.fillRect(0,0,1080,h);
  }
  line(card.title,light ? .155 : .095,story?124:108,true);
  line("progress",light ? .242 : .18,story?124:108,true);
  line(card.period,light ? .35 : .315,46,false,i===0?"#ed844c":ink);
  line(String(card.minutes),.49,story?300:258,true);
  line(card.minutes===1?"minute":"minutes",.633,54);
  line(card.details,i===0 ? .738 : .785,story?43:39);
  ctx.font="italic 72px "+serif;
  const a=ctx.measureText("dhyana").width;
  ctx.font="72px "+serif;
  const b=ctx.measureText(" Studios").width;
  ctx.textBaseline="alphabetic";ctx.fillText(" Studios",540+a/2,h*.895);
  ctx.font="italic 72px "+serif;
  ctx.fillText("dhyana",540-b/2,h*.895);
}
(()=>{
  const dialog=$("progressShare"),rail=$("cardRail"),toggle=$("includeStreak");
  if(!rail)return;
  const images=[...rail.querySelectorAll("img")],themes=[...$("cardThemes").children];
  const kinds=[...$("cardKinds").children],log=$("cardLog"),day=$("sessionDay"),duration=$("sessionMinutes");
  const names=["garden","courtyard","ritual"];
  let story=false,text="",file=null,image,kind=0,theme=Math.max(0,names.indexOf(prefs.cardTheme));
  let ready,entries=[];
  const status=message=>$("progressStatus").textContent=message;
  function assets(){
    return ready ||= Promise.all([
      ...names.map(name=>new Promise(resolve=>{
        const bg=new Image();bg.onload=bg.onerror=()=>resolve(bg);bg.src="images/"+name+".webp";
      })),
      ...["72px CardSerif","italic 72px CardSerif",'40px "DM Sans"'].map(font=>document.fonts.load(font).catch(()=>null))
    ]);
  }
  const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
  function monthEntries(){
    return entries.filter(e=>e.kind===kind&&e.date.startsWith(iso(calMonth).slice(0,7)));
  }
  function totals(){
    const title=kinds[kind].textContent,{month,minutes,days,current,run}=progressTotals;
    if(!kind)return {title,period:month,minutes,details:days+(days===1?" day practiced":" days practiced")+
      (current&&toggle.checked?"  ·  "+run+"-day streak":"")};
    if(kind===3){
      const period=String(calMonth.getFullYear()),dates=new Set();
      let sum=0,count=0;
      for(const [date,list] of Object.entries(histLoad())){
        if(!date.startsWith(period+"-")||!list.length)continue;
        dates.add(date.split("-").map(Number).join("-"));
        for(const sit of list){sum+=Number(sit[1])||0;count++}
      }
      for(const e of entries)if(e.date.startsWith(period+"-")){
        dates.add(e.date.split("-").map(Number).join("-"));sum+=e.minutes;count++;
      }
      return {title,period,minutes:Math.round(sum),details:dates.size+(dates.size===1?" active day":" active days")+"  ·  "+count+(count===1?" session":" sessions")};
    }
    const list=monthEntries(),n=new Set(list.map(e=>e.date)).size;
    return {title,period:month,minutes:list.reduce((s,e)=>s+e.minutes,0),
      details:n+(n===1?" active day":" active days")+"  ·  "+list.length+(list.length===1?" session":" sessions")};
  }
  function saveEntries(next){
    try{localStorage.setItem("sp-house-sessions",JSON.stringify(next))}
    catch(e){status("Unable to save this change on your device.");return}
    entries=next;duration.value="";preview();window.PracticeCircleUI?.schedule();
  }
  $("logSession").onsubmit=e=>{
    e.preventDefault();
    if(kind!==1&&kind!==2)return;
    saveEntries([...entries,{kind,date:day.value,minutes:+duration.value}]);
  };
  function showLog(){
    log.hidden=kind!==1&&kind!==2;
    if(log.hidden)return;
    log.querySelector("summary").textContent="Log or review "+kinds[kind].textContent.toLowerCase()+" sessions · "+progressTotals.month;
    const list=$("sessionList");list.replaceChildren();
    for(const e of monthEntries().reverse()){
      const row=document.createElement("div"),remove=document.createElement("button");
      row.textContent=e.date+" · "+e.minutes+" min";remove.textContent="Remove";
      remove.onclick=()=>{if(confirm("Remove this session?"))saveEntries(entries.filter(x=>x!==e))};
      row.append(remove);list.append(row);
    }
  }
  function select(i){
    theme=i;image=images[i];file=null;
    themes.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
    images.forEach((im,j)=>im.setAttribute("aria-hidden",String(i!==j)));
    if(prefs.cardTheme!==names[i]){prefs.cardTheme=names[i];savePrefs()}
    try{
      const bytes=Uint8Array.from(atob(image.src.split(",")[1]),c=>c.charCodeAt(0));
      file=new File([bytes],"dhyana-"+kinds[kind].textContent.toLowerCase()+"-"+names[i]+".png",{type:"image/png"});
    }catch(e){}
    $("saveProgress").disabled=!file;
  }
  function move(i){
    select(Math.max(0,Math.min(2,i)));rail.scrollLeft=rail.clientWidth*theme;
  }
  rail.onscroll=()=>{
    if(!dialog.open||!rail.clientWidth)return;
    const i=Math.max(0,Math.min(2,Math.round(rail.scrollLeft/rail.clientWidth)));
    if(theme!==i)select(i);
  };
  rail.onkeydown=e=>{
    if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();move(theme+(e.key==="ArrowLeft"?-1:1))}
  };
  themes.forEach((b,i)=>b.onclick=()=>move(i));
  kinds.forEach((b,i)=>b.onclick=()=>{
    kind=i;duration.value="";log.open=(i===1||i===2)&&!monthEntries().length&&day.min<=day.max;
    preview();
  });
  let revision=0;
  async function preview(){
    const ticket=++revision,card=totals();
    showLog();
    $("streakOption").hidden=kind!==0||!progressTotals.current;
    kinds.forEach((b,i)=>b.setAttribute("aria-pressed",String(i===kind)));
    text=card.title+" progress · "+card.period+"\n"+card.minutes+(card.minutes===1?" minute":" minutes")+"\n"+card.details+"\ndhyana Studios";
    $("progressSquare").setAttribute("aria-pressed",String(!story));
    $("progressStory").setAttribute("aria-pressed",String(story));
    $("progressManual").hidden=true;status("");file=null;
    $("saveProgress").disabled=$("sendProgress").disabled=true;
    const backgrounds=await assets();
    if(ticket!==revision||!dialog.open)return;
    try{
      const canvas=document.createElement("canvas");
      images.forEach((im,i)=>{
        drawProgressCard(canvas,story,card,backgrounds[i],i);
        im.src=canvas.toDataURL("image/png");im.alt=themes[i].textContent+" · "+text;
      });
      canvas.width=0;move(theme);
    }catch(e){images.forEach(im=>im.removeAttribute("src"));status(text)}
    $("sendProgress").disabled=false;
  }
  $("openProgressShare").onclick=()=>{
    try{entries=JSON.parse(localStorage.getItem("sp-house-sessions")||"[]")}catch(e){entries=[]}
    const end=new Date(calMonth.getFullYear(),calMonth.getMonth()+1,0);
    day.min=iso(calMonth);day.max=iso(end<new Date()?end:new Date());day.value=day.max;
    $("logSession").hidden=day.min>day.max;
    story=false;kind=0;log.open=false;
    dialog.showModal();preview();dialog.querySelector(".sheet").scrollTop=0;
  };
  $("progressSquare").onclick=()=>{story=false;preview()};
  $("progressStory").onclick=()=>{story=true;preview()};
  toggle.onchange=preview;
  async function copy(){
    try{await navigator.clipboard.writeText(text);status("Progress copied.")}
    catch(e){const field=$("progressManual");field.value=text;field.hidden=false;field.focus();field.select();status("Select and copy the text below.")}
  }
  $("copyProgress").onclick=copy;
  $("sendProgress").onclick=async()=>{
    if(!navigator.share){status("Sharing is unavailable here. Save the image or copy the text.");return}
    try{
      const files=file?[file]:[];
      if(file&&navigator.canShare?.({files}))await navigator.share({files});
      else await navigator.share({text});
    }catch(e){if(e.name!=="AbortError")status("Couldn’t share. Try Save image or Copy text.")}
  };
  $("saveProgress").onclick=()=>{
    if(!file)return;
    const a=document.createElement("a");a.href=image.src;a.download=file.name;
    document.body.appendChild(a);a.click();a.remove();
    status("If the download doesn’t start, press and hold the preview to save it.");
  };
  dialog.onclose=()=>{revision++;images.forEach(im=>im.removeAttribute("src"));file=null;$("progressManual").value=""};
})();

// "Share my week": a short summary to send to a friend, through the phone's own share sheet.
function weekSummary(){const h=histLoad(),d=new Date(),lines=[];let days=0,mins=0;
  for(let i=6;i>=0;i--){const x=new Date(d);x.setDate(d.getDate()-i);const l=h[keyOf(x)]||[];if(l.length)days++;mins+=l.reduce((a,e)=>a+(e[1]||0),0);
    lines.push(`${x.toLocaleDateString(undefined,{weekday:"short"})} ${l.length?"●":"○"}`)}
  return `My meditation week: ${days} of 7 days, ${Math.round(mins)} minutes, ${streak(h)}-day streak, ${fmtK(karmaOf(h).total)} karma.\n${lines.join("  ")}\nSit with me: ${location.origin+location.pathname}`}
function greet(){const h=new Date().getHours();$("hello").textContent=h<5?"Good night":h<12?"Good morning":h<18?"Good afternoon":"Good evening"}
function savePrefs(){try{localStorage.setItem("sp-prefs",JSON.stringify(prefs))}catch(e){}}
function syncToggles(){const can=!!CLIPS||canSpeak;$("tVoice").setAttribute("aria-pressed",prefs.voice&&can);$("tTones").setAttribute("aria-pressed",prefs.tones);$("tMusic").setAttribute("aria-pressed",prefs.music);
  if(!can){$("tVoice").disabled=true;$("voiceNote").textContent="Voice guidance isn't available on this device. You'll get bells and breath tones only."}}
const fmtDur=s=>s<60?`${s} sec`:s>=3600?minLabel(s):s%60?`${Math.floor(s/60)} min ${s%60} sec`:`${s/60} min`;
const esc=t=>String(t).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]);

/* ---------- screens ---------- */
let catSel="All";
// Line icons for the practice tiles: one simple picture of what each practice is.
const PICON={
  chakras:'<rect x="14.6" y="3" width="2.8" height="26" rx="1.4" fill="rgba(255,255,255,.35)" stroke="none"/><circle cx="16" cy="4.5" r="2.3" fill="#b38cf0" stroke="#fff" stroke-width=".8"/><circle cx="16" cy="8.3" r="2.3" fill="#8c8ff5" stroke="#fff" stroke-width=".8"/><circle cx="16" cy="12.1" r="2.3" fill="#6fb8f0" stroke="#fff" stroke-width=".8"/><circle cx="16" cy="15.899999999999999" r="2.3" fill="#7fd49a" stroke="#fff" stroke-width=".8"/><circle cx="16" cy="19.7" r="2.3" fill="#f5d76e" stroke="#fff" stroke-width=".8"/><circle cx="16" cy="23.5" r="2.3" fill="#f5a35c" stroke="#fff" stroke-width=".8"/><circle cx="16" cy="27.299999999999997" r="2.3" fill="#f27a6e" stroke="#fff" stroke-width=".8"/>',
  nidra:'<path d="M5.5 14.5c2.8 3.8 6.5 5.6 10.5 5.6s7.7-1.8 10.5-5.6"/><path d="M8.6 18.2l-1.6 2.4M12.4 19.8l-.7 2.8M19.6 19.8l.7 2.8M23.4 18.2l1.6 2.4"/><path d="M20 6h4l-4 4h4" stroke-width="1.3"/>',
  kriya:'<circle fill="#fff" stroke="none" cx="16" cy="7" r="3"/><path fill="#fff" stroke="none" d="M16 11c-3.4 0-5.4 2.6-5.6 6.4L10 21.3c-2.6.6-4.4 1.7-5 3.3-.3.8.3 1.7 1.2 1.7h19.6c.9 0 1.5-.9 1.2-1.7-.6-1.6-2.4-2.7-5-3.3l-.4-3.9C21.4 13.6 19.4 11 16 11z"/>',
  metta:'<path d="M16 22.5s-6-3.6-6-7.9a3 3 0 0 1 6-1.4 3 3 0 0 1 6 1.4c0 4.3-6 7.9-6 7.9z"/><path d="M5.5 11.5a11.5 11.5 0 0 1 3-5M26.5 11.5a11.5 11.5 0 0 0-3-5M4.8 20.5a11.5 11.5 0 0 0 3 4.5M27.2 20.5a11.5 11.5 0 0 1-3 4.5" opacity=".7"/>',
  vipassana:'<circle cx="16" cy="9" r="2.4"/><path d="M16 12.5v7M12 15l4-1.5 4 1.5M13.5 25l2.5-5.5 2.5 5.5"/><ellipse cx="16" cy="16" rx="10.5" ry="13" stroke-dasharray="2.2 2.6" opacity=".8"/>',
  sohum:'<path fill="rgba(255,255,255,.4)" stroke="none" d="M3.5 16c2.1-5.3 4.2-5.3 6.3 0s4.2 5.3 6.2 0 4.2-5.3 6.3 0 4.1 5.3 6.2 0v6.5h-25z"/><path d="M3.5 16c2.1-5.3 4.2-5.3 6.3 0s4.2 5.3 6.2 0 4.2-5.3 6.3 0 4.1 5.3 6.2 0"/><path d="M3.5 22.5h25M3.5 9.5h25" opacity=".35"/>',
  trataka:'<circle fill="rgba(255,255,255,.4)" stroke="none" cx="16" cy="10" r="7.5"/><path d="M16 3.5c2.6 3.1 3.6 5.2 3.6 7.1a3.6 3.6 0 0 1-7.2 0c0-1.9 1-4 3.6-7.1z"/><path d="M16 11.5v3.5"/><rect x="11.5" y="15" width="9" height="13" rx="1.5"/>',
  signature:'<circle fill="rgba(255,255,255,.4)" stroke="none" cx="16" cy="8.5" r="4.5"/><circle cx="16" cy="8.5" r="2.6"/><path d="M16 2.2v1.6M9.7 8.5h1.6M20.7 8.5h1.6M11.5 4l1.1 1.1M20.5 4l-1.1 1.1" opacity=".7"/><path d="M11 18.5l5-3.5 5 3.5"/><path d="M10 23.5l6-4 6 4" opacity=".8"/><path d="M9 28.5l7-4.5 7 4.5" opacity=".6"/>',
  breath:'<circle fill="rgba(255,255,255,.4)" stroke="none" cx="16" cy="16" r="12.5"/><path d="M4 11.5h14a3.5 3.5 0 1 0-3.5-3.5M4 16.5h20a3.5 3.5 0 1 1-3.5 3.5M4 21.5h9"/>'
};
// Icons draw in the tile's colour (currentColor), so they suit light and dark themes.
const picon=id=>PICON[id]?`<svg viewBox="0 0 32 32" aria-hidden="true">${PICON[id].replace(/fill="rgba\(255,255,255,(\.\d+)\)"/g,(_,a)=>`fill="currentColor" fill-opacity="${(a*.55).toFixed(2)}"`).replace(/fill="#fff"/g,'fill="currentColor"')}</svg>`:"";
function renderPractices(){
  const sig=ORDER.filter(id=>id==="signature").map(id=>PR[id]); // the signature sit leads
  const all=[...sig,{id:"chakras",name:"Seven chakras",sub:"A pool for each weekday",c:"#c2413a",category:"Energy"},...ORDER.filter(id=>id!=="signature").map(id=>PR[id]),{id:"breath",name:"Breathwork",c:BREATH_C,category:"Breath"}];
  const cats=["All",...new Set(all.map(p=>p.category).filter(Boolean))];
  $("cats").innerHTML=cats.map(c=>`<button data-cat="${c}" aria-pressed="${c===catSel}">${c}</button>`).join("");
  $("practices").innerHTML=all.filter(p=>catSel==="All"||p.category===catSel).map(p=>`<button class="prac" style="--c:${p.c}" data-id="${p.id}" aria-pressed="${prefs.practice===p.id}"><i aria-hidden="true">${picon(p.id)}</i><span>${esc(p.name)}</span><small>${esc(p.category||"")}</small></button>`).join("");
}
function renderDays(){
  $("days").innerHTML=DAYS.map((d,i)=>`<button class="day${i===todayIdx?" today":""}" style="--c:${d.c}" aria-pressed="${i===cur}" data-i="${i}"><small>${d.short}</small><i class="dot"></i><span>${d.el}</span></button>`).join("");
}
const facts=rows=>$("facts").innerHTML=rows.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
function selectDay(i){cur=i;render()}
function render(){
  const p=P();
  $("days").hidden=!!p;$("cycle").hidden=!p;
  document.querySelectorAll("[data-only]").forEach(el=>el.hidden=el.dataset.only!==(p?"other":"chakras"));
  renderPractices();
  let rawFull,rawQuiet,lede,fill;
  if(p){
    const pr=progress(p);pday=pr.dayIndex;const day=pday!=null?p.days[pday]:null;
    document.documentElement.style.setProperty("--chakra",p.c);
    $("poolEyebrow").textContent=pr.label;
    $("poolTitle").innerHTML=p.title;$("heroSub").textContent=day?`${p.tagline||p.sub} · today, ${day.label.toLowerCase()}`:p.sub;
    facts(p.facts);$("release").textContent=(day&&day.release)||p.release;
    $("teach").innerHTML=`<b>Guidelines</b><ul>${p.guidelines.map(g=>`<li>${g}</li>`).join("")}</ul>`;
    $("cycleChips").innerHTML=Object.entries(p.cycles).map(([id,c])=>`<button data-cycle="${id}" aria-pressed="${pr.id===id}">${esc(c.label.replace(" · ",", "))}</button>`).join("");
    $("cycleNote").textContent=p.cycleNote||"The day count goes up each day you sit; a missed day doesn't reset it.";
    rawFull=p.guided;rawQuiet=p.silent;lede=p.lede;
    fill=t=>t&&t.replace(/\{(\w+)\}/g,(m,k)=>day&&day[k]!=null?day[k]:m);
  }else{
    pday=null;const d=DAYS[cur];document.documentElement.style.setProperty("--chakra",d.c);renderDays();
    $("poolEyebrow").textContent=`${cur===todayIdx?"Today · ":""}${d.short}`;
    $("poolTitle").innerHTML=`The <em>${d.el}</em> pool`;$("heroSub").textContent=`${d.skt} · ${d.where}`;
    facts([["Where",d.where],["Deals with",d.deals],["Blocked by",d.block],["Picture",d.see]]);
    $("release").textContent=d.release;
    $("teach").innerHTML=`<b>If you teach this</b>${d.teach}`;
    rawFull=SEGS(d);rawQuiet=SILENT(d);lede=LEDE;
  }
  // The chosen time applies to both modes where it fits; otherwise that mode uses its default.
  const want=effTime()*60,fit=list=>shape(list,want&&fitDurs(list,want)?want:0,fill);
  const full=fit(rawFull),quiet=rawQuiet?fit(rawQuiet):null,act=guided()?rawFull:rawQuiet;
  const def=act.reduce((a,s)=>a+s.dur,0),sel=want&&fitDurs(act,want)?want/60:0;
  $("timeSel").innerHTML=[`<option value="0">${minLabel(def)}</option>`,
    ...TIMES.filter(m=>Math.abs(m*60-def)>=90&&fitDurs(act,m*60)).map(m=>`<option value="${m}">${timeLabel(m)}</option>`)].join("");
  $("timeSel").value=String(sel||0);
  segs=guided()?full:quiet;done=false;drawClock();
  $("modeRow").hidden=!quiet;
  $("modeSel").options[1].textContent=prefs.practice==="chakras"?"Quiet with check-ins":"No guidance";
  $("modeSel").value=guided()?"guided":"silent";
  $("lede").textContent=guided()?lede.guided:lede.silent;$("begin").textContent="Begin →";
  $("flowMeta").textContent=`${segs.length} step${segs.length>1?"s":""} · ${minLabel(total())}`;
  $("steps").innerHTML=segs.map((s,k)=>`<li><span class="n">${k+1}</span><span class="t">${esc(s.name)}</span><span class="m">${fmtDur(s.dur)}</span>${s.q?`<span class="d">${s.pre}</span><span class="q">“${s.read}”</span><span class="hear">Hold it lightly as your intention for the sit.</span>`:`<span class="d">${s.read}</span>`}</li>`).join("");
  renderEasy();
}

/* ---------- countdown ---------- */
const RING=339.29; // circumference of the r=54 ring
const fmt=s=>{s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")};
const total=()=>segs.reduce((a,s)=>a+s.dur,0);
function timeLeft(){if(!inSession)return done?0:total();if(segI<0)return total();
  let r=segs[segI].dur-segElapsed;for(let k=segI+1;k<segs.length;k++)r+=segs[k].dur;return r}
function drawClock(){
  const l=timeLeft(),t=fmt(l);let now;
  if(!inSession)now=done?(bw?"Complete. Let your breath be natural.":P()?P().doneText:"Complete. Carry the seal with you."):`Ready · ${segs.length} step${segs.length>1?"s":""}`;
  else if(openingIntention)now="";
  else if(segI<0)now=intro&&intro.state==="after"?"":`Settling · starts in ${fmt(Math.max(0,settleLen()-segElapsed))}`;
  else now=bw?"":`${segs[segI].name} · ${fmt(segs[segI].dur-segElapsed)} left`;
  if($("sitClock").textContent!==t)$("sitClock").textContent=t;
  if($("sitSub").textContent!==now)$("sitSub").textContent=now;
  $("sitRing").style.strokeDashoffset=RING*(1-l/total());
  sceneProgress(1-l/total());
}

/* ---------- audio: bells and tones ---------- */
// "playback" lets Safari play through the silent switch (iOS 17+).
try{if(navigator.audioSession)navigator.audioSession.type="playback"}catch(e){}
function ac(){try{ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();if(ctx.state!=="running")ctx.resume()}catch(e){}return ctx}
// After the phone locks or the app is left, iOS can leave the audio context "interrupted" and silent.
// Called from a tap (Resume), so a fresh context is allowed to start; decoded recordings work in it as-is.
function wakeAudio(){try{if(ctx&&ctx.state!=="running"){ctx.close().catch(()=>{});ctx=null}}catch(e){ctx=null}return ac()}
function bell(n=1,delay=0){const c=ac();if(!c)return;
  for(let r=0;r<n;r++){const t0=c.currentTime+delay+r*1.6;
    [[220,.2],[330,.08],[607,.05]].forEach(([f,v])=>{const o=c.createOscillator(),g=c.createGain();o.type="sine";o.frequency.value=f;
      g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(v,t0+.02);g.gain.exponentialRampToValueAtTime(.0001,t0+4.5);
      o.connect(g).connect(c.destination);o.start(t0);o.stop(t0+4.6)})}}
function tone(type,dur){ // inhale rises, exhale falls; holds are silent
  if(!prefs.tones)return;const c=ac();if(!c)return;const t0=c.currentTime;
  if(type==="tick"){const o=c.createOscillator(),g=c.createGain();o.type="sine";o.frequency.value=520;g.gain.setValueAtTime(.05,t0);g.gain.exponentialRampToValueAtTime(.0001,t0+.12);o.connect(g).connect(c.destination);o.start(t0);o.stop(t0+.15);return}
  if(type!=="in"&&type!=="out")return;
  const o=c.createOscillator(),g=c.createGain();o.type="sine";
  const lo=174,hi=261;o.frequency.setValueAtTime(type==="in"?lo:hi,t0);o.frequency.linearRampToValueAtTime(type==="in"?hi:lo,t0+dur);
  g.gain.setValueAtTime(0,t0);g.gain.linearRampToValueAtTime(.05,t0+.4);g.gain.setValueAtTime(.05,t0+dur-.5);g.gain.linearRampToValueAtTime(0,t0+dur);
  o.connect(g).connect(c.destination);o.start(t0);o.stop(t0+dur+.05)}

/* ---------- audio: the voice ---------- */
// Each spoken line is a recording (audio/<id>.mp3). Until recordings exist, the device's own voice reads the same text.
// Ids: common-<key>, <weekday>-<key> for the chakras, <practice>-<key>, and <practice>-d<n>-<key> for a day of a practice's cycle.
const GAP=1.8; // seconds of quiet between consecutive lines
const buffers={}, voiceQ=[];
let speaking=false, gapTimer=null, curSrc=null, rot={in:0,out:0};
function clipId(key,d=DAYS[cur]){
  const safe=!bw&&GuruContext.lateLine(prefs.practice,key,GuruContext.periodAt());
  if(safe)return safe;
  if(bw)return key==="intro"?`bw-${bw.id}-intro`:bwCueId(key,rot); // breathwork reuses the cues already recorded
  if(key==="in"||key==="out")return "common-"+cueKey(key);
  return vary(baseClipId(key,d))}
function baseClipId(key,d=DAYS[cur]){
  const p=P();
  if(p){const day=pday!=null&&p.days[pday].say;
    if(day&&day[key]!=null)return `${p.id}-d${pday+1}-${key}`;return p.say[key]!=null?`${p.id}-${key}`:"common-"+key}
  return d.say[key]!=null?`${d.short.toLowerCase()}-${key}`:"common-"+key}
/* ---------- variety: the guru doesn't say the same thing every sit ---------- */
// Any line "x" can have variants "x__2", "x__3"... in the same file. Each sit picks one, preferring recorded ones (so his own voice
// never switches to the phone's) and avoiding the ones used in the last few sits, even several times a day.
let varPick={},said={};try{said=JSON.parse(localStorage.getItem("sp-said")||"{}")}catch(e){}
const rec=id=>!CLIPS||!!CLIPS.clips[id];
function variants(id){const out=[id];for(let n=2;clipText(id+"__"+n)!=null;n++)out.push(id+"__"+n);return out.filter(v=>clipText(v)!=null)}
function vary(id){if(varPick[id])return varPick[id];const all=variants(id);if(all.length<2)return varPick[id]=id;
  const r=all.filter(rec),pool=r.length?r:all,recent=said[id]||[],fresh=pool.filter(v=>!recent.includes(v)),from=fresh.length?fresh:pool;
  const pick=from[Math.floor(Math.random()*from.length)];
  said[id]=[pick,...recent.filter(v=>v!==pick)].slice(0,Math.max(1,Math.floor(pool.length/2)));
  try{localStorage.setItem("sp-said",JSON.stringify(said))}catch(e){}return varPick[id]=pick}
// An optional line (time of day, posture, goodbye): only if it has a recording, unless nothing is recorded at all.
const extra=id=>{const v=vary(id);return clipText(v)!=null&&rec(v)?v:null};
const chance=p=>Math.random()<p;
// Breath cues: the plain ones in turn (in_a, in_b, in_c), and now and then one where the guru breathes audibly (in_d, in_e...).
function cueKey(dir){const n=rot[dir]++,plain=`${dir}_${"abc"[n%3]}`;
  const loud=Object.keys(DATA.common).filter(k=>new RegExp(`^${dir}_[d-z]$`).test(k)&&rec("common-"+k));
  const was=rot["loud_"+dir];
  if(n<1||!loud.length||!chance(.2)||was!=null&&n-was<3)return plain;rot["loud_"+dir]=n;return loud[Math.floor(Math.random()*loud.length)]}
// Local time and a consistent daily temperament. Selection is kept separate from audio playback.
let guruSession=null;
function guruClip(kind,context){
  const key=`sp-guru-${kind}-${kind==="settle"?"all":context.period}`;
  let recent=[];try{recent=JSON.parse(localStorage.getItem(key)||"[]")}catch(e){}
  if(!Array.isArray(recent))recent=[];
  const id=GuruContext.choose(kind,context,{available:id=>clipText(id)!=null&&rec(id),recent});
  if(id)try{localStorage.setItem(key,JSON.stringify([id,...recent.filter(x=>x!==id)].slice(0,2)))}catch(e){}
  return id;
}
function openingPlan(context,contextIsIntention){
  const ids=[],settle=pickSettle(context),satToday=(histLoad()[dateKey()]||[]).length>0;
  // A context intention is delivered after settling; otherwise say the greeting now.
  const time=contextIsIntention?null:guruClip("greeting",context);
  if(time)ids.push(time);if(settle)ids.push(settle);
  // Repeated sessions still acknowledge local time. Keep the welcome brief.
  if(satToday&&!time&&!contextIsIntention&&chance(.35)){const again=extra("common-again");if(again)ids.unshift(again)}
  if(bw)return ids;
  const p=P(),kind=p?p.posture:"taught",r=Math.random(),lying=kind==="lying";
  const start=!kind&&r<.4,later=kind?r<.55:r>=.4&&r<.8||(start&&chance(.3));
  if(start){const x=extra("common-posture");if(x)ids.push(x)}
  if(later)placeLater(lying?"posture_lying":"posture_soft");
  return ids}
// A short posture nudge in the first long quiet step, a fifth to two-fifths of the way in, clear of other lines and guided breathing.
function placeLater(key){const id=extra("common-"+key);if(!id)return;loadClips([id]);
  const s=segs.filter(x=>x.dur>=150&&!x.waitVoice).sort((a,b)=>b.dur-a.dur)[0];if(!s)return;
  for(let i=0;i<8;i++){const t=Math.round(s.dur*(.2+Math.random()*.2));
    if(t>(s.guideUntil||0)+10&&t<s.dur-30&&s.lines.every(l=>Math.abs(l[0]-t)>30)){s.lines.push([t,key]);s.lines.sort((a,b)=>a[0]-b[0]);return}}}
/* ---------- the quiet between: an attentive teacher, not a script ---------- */
// A step with "tend": [keys] gets a few short check-ins spread through its silences: the practice's own imagery and reflections
// (its tend keys), a return to the breath, a gentle body check (shoulders, jaw, spine, hands) or an invitation to adjust.
// All the speech in a step, these included, stays within about a quarter of it, with at least `quiet` seconds of silence on either
// side of every line (more in longer steps). Long steps get only a handful, further apart as the sit deepens.
// Each line is said at most once a sit, never the one heard last time if there's another, and only if it has a recording.
const TEND_MIX=["back","body","own","back","comfort","own","body","back","own"];
let tendUsed=new Set(),tendN=0;
function tendPick(base){if(!CLIPS)return null;const all=variants(base).filter(v=>CLIPS.clips[v]),used=new Set([...tendUsed,...Object.values(varPick)]);
  const left=all.filter(v=>!used.has(v));if(!left.length)return null;
  const recent=said["t:"+base]||[],fresh=left.filter(v=>!recent.includes(v)),from=fresh.length?fresh:left,pick=from[Math.floor(Math.random()*from.length)];
  said["t:"+base]=[pick,...recent.filter(v=>v!==pick)].slice(0,Math.max(1,Math.floor(all.length/2)));tendUsed.add(pick);return pick}
function tendLine(cat,s){const p=P(),lying=p&&p.posture==="lying";
  if(lying&&cat==="comfort")cat="body"; // lying still: no invitations to shift about
  const bases=cat==="own"?(s.tend||[]).map(k=>baseClipId(k)):cat==="back"?["common-back"]:cat==="comfort"?["common-comfort"]
    :lying?["common-body_lying","common-posture_lying"]:["common-body","common-posture_soft"];
  for(const b of bases.sort(()=>Math.random()-.5)){const id=tendPick(b);if(id)return id}return null}
function tendPlan(s){const quiet=Math.min(150,Math.max(20,14+s.dur*.06)),busy=s.lines.map(([t,...k])=>[t,t+speechSecs(k)]);
  if(s.pattern&&s.guideUntil)busy.push([0,s.guideUntil+4]);busy.sort((a,b)=>a[0]-b[0]);
  let talk=busy.reduce((a,[x,y])=>a+y-x,0)+(s.pattern&&s.guideUntil?-s.guideUntil*.6:0); // guided breathing is mostly quiet tones
  // Where a new line may start: quiet after whatever was said, room to finish, and quiet before the next line or the step's end.
  const free=[];let from=0;
  for(const [a,b] of [...busy,[s.dur-12,s.dur]]){const st=from+(from?quiet:quiet*.6),en=a-quiet-8;if(en>st)free.push([st,en]);from=Math.max(from,b)}
  const F=free.reduce((a,[x,y])=>a+y-x,0),n=Math.min(2+Math.floor(s.dur/240),8,Math.floor(F/(quiet+8))+(F>0?1:0));
  const out=[];let lastEnd=-1e9;
  for(let i=0;i<n;i++){
    let f=Math.pow((i+.5+(Math.random()-.5)*.5)/n,.85)*F,t=null; // a little later each time, so the gaps grow as the sit deepens
    for(const [x,y] of free){if(f<=y-x){t=x+f;break}f-=y-x}
    if(t==null)continue;if(t<lastEnd+quiet)t=lastEnd+quiet;if(!free.some(([x,y])=>t>=x&&t<=y))continue;
    const cat=i===0&&s.tend&&s.tend.length&&chance(.7)?"own":TEND_MIX[tendN++%TEND_MIX.length],
      id=tendLine(cat,s)||tendLine("back",s)||tendLine("body",s);if(!id)break;
    const len=speechSecs(["="+id]);if((talk+len)/s.dur>.25){tendUsed.delete(id);break}
    out.push([Math.round(t),"="+id]);talk+=len;lastEnd=t+len}
  return out}
function tend(){if(!CLIPS)return;tendUsed=new Set();tendN=Math.floor(Math.random()*TEND_MIX.length);const ids=[];
  segs.forEach(s=>{if(!s.tend||s.dur<45)return;const add=tendPlan(s);
    // A step too full for anything extra: about half the time its second thought ("~" line) makes way for a check-in instead,
    // so the breath and the body still come up in steps that are already at their quarter.
    if(!add.length){const i=s.lines.findIndex(l=>l.opt);if(i>=0&&chance(.5)){
      const id=tendLine(chance(.5)&&s.tend.length?"own":TEND_MIX[tendN++%TEND_MIX.length],s);if(id){s.lines[i]=[s.lines[i][0],"="+id];ids.push(id)}}return}
    s.lines.push(...add);s.lines.sort((a,b)=>a[0]-b[0]);ids.push(...add.map(l=>l[1].slice(1)))});
  loadClips(ids)}
function clipText(id){const [pfx,...rest]=id.split("-"),key=rest.join("-");
  if(pfx==="daily")return QUOTES[Number(key)]?.say;
  if(pfx==="common")return DATA.common[key];
  if(pfx==="bw"){const x=BW.find(b=>b.id===key.replace(/-intro$/,""));return x&&x.intro}
  const p=PR[pfx];if(p){const m=key.match(/^d(\d+)-(.+)$/);return m?p.days[m[1]-1].say[m[2]]:p.say[key]}
  const d=DAYS.find(x=>x.short.toLowerCase()===pfx);return d&&d.say[key]}
function sessionClipIds(){const common=Object.keys(DATA.common).filter(k=>!/__\d+$|^(settle|tod_|again|bye_|posture)|^(in|out)_[d-z]$/.test(k)).map(k=>vary("common-"+k)),p=P();
  if(bw)return [...common,`bw-${bw.id}-intro`,"tue-in_left","tue-out_right","tue-in_right","tue-out_left","wed-pump"];
  const own=o=>Object.keys(o||{}).filter(k=>!/__\d+$/.test(k));
  if(!p){const d=DAYS[cur];return [...common,...own(d.say).map(k=>vary(`${d.short.toLowerCase()}-${k}`))]}
  return [...common,...own(p.say).map(k=>vary(`${p.id}-${k}`)),...(pday!=null?own(p.days[pday].say).map(k=>vary(`${p.id}-d${pday+1}-${k}`)):[])]}
function loadClips(ids){if(!CLIPS)return;const c=ac();if(!c)return;
  ids.forEach(id=>{const meta=CLIPS.clips[id];if(!meta||buffers[id])return;buffers[id]="loading";const pace=paceOf(id);
    fetch("audio/"+meta.file).then(r=>{if(!r.ok)throw 0;return r.arrayBuffer()}).then(b=>c.decodeAudioData(b))
      .then(buf=>buffers[id]=pace?paced(buf,pace,c):buf).catch(()=>{delete buffers[id]})})}
// Pacing. The voice model keeps its pauses short (about half a second) whatever the script says, which feels hurried in slow practices.
// A practice with "pace": {pause, stretch, gap} gets its recordings reshaped as they load: every natural pause lasts at least `pause`
// seconds (longer ones grow by `stretch`), the silence at each end is trimmed, and lines are separated by exactly `gap` seconds.
const paceOf=id=>{const p=PR[id.split("-")[0]];return p&&p.pace||null};
function paced(buf,pace,c){
  const sr=buf.sampleRate,win=Math.round(sr*.02),d=buf.getChannelData(0),n=Math.floor(d.length/win),rms=new Float32Array(n);
  for(let w=0;w<n;w++){let s=0;for(let j=w*win,e=j+win;j<e;j++)s+=d[j]*d[j];rms[w]=Math.sqrt(s/win)}
  let peak=0;for(const v of rms)peak=Math.max(peak,v);const th=Math.max(peak*.04,.004);
  let first=0,last=n-1;while(first<n&&rms[first]<=th)first++;while(last>first&&rms[last]<=th)last--;
  if(first>=last)return buf;
  // Pieces to copy: [start, end) in samples, then extra silence to add after each piece.
  const pieces=[];let from=Math.max(0,first-2)*win,run=0;
  for(let w=first;w<=last;w++){
    if(rms[w]<=th){run++;continue}
    if(run*.02>=.3){const want=Math.max(pace.pause,run*.02*(pace.stretch||1)),extra=Math.round((want-run*.02)*sr),mid=(w-Math.ceil(run/2))*win;
      pieces.push([from,mid,extra]);from=mid}
    run=0}
  pieces.push([from,Math.min(d.length,(last+6)*win),0]);
  const len=pieces.reduce((a,[s,e,x])=>a+(e-s)+x,0),out=c.createBuffer(buf.numberOfChannels,len,sr);
  for(let ch=0;ch<buf.numberOfChannels;ch++){const src=buf.getChannelData(ch),dst=out.getChannelData(ch);let o=0;
    for(const [s,e,x] of pieces){dst.set(src.subarray(s,e),o);o+=e-s+x}}
  return out}
let deviceVoice=null;
function pickVoice(){if(!canSpeak)return;const vs=speechSynthesis.getVoices().filter(v=>/^en/i.test(v.lang));
  deviceVoice=vs.find(v=>/Samantha|Daniel|Google UK English Male|Karen|Moira|Serena/i.test(v.name))||vs[0]||null}
if(canSpeak){pickVoice();speechSynthesis.onvoiceschanged=pickVoice}
let openingIntention="";
let voiceGen=0; // goes up whenever the voice is stopped, so a line still waiting for its recording is dropped
function playClip(id,doneFn,waited){
  doneFn=doneFn||(()=>{});
  if(!prefs.voice){doneFn();return}
  const buf=buffers[id];
  // The recording exists but hasn't arrived yet (slow connection): wait up to 8 seconds for it rather than switch to the phone's voice.
  if(!waited&&CLIPS&&CLIPS.clips[id]&&!(buf&&buf!=="loading")){
    if(!buf)loadClips([id]);const gen=voiceGen,t0=Date.now();
    const wait=()=>{if(gen!==voiceGen)return;const b=buffers[id];
      if(b==="loading"&&Date.now()-t0<8000){setTimeout(wait,150);return}playClip(id,doneFn,true)};
    wait();return}
  if(buf&&buf!=="loading"){const c=ac(),s=c.createBufferSource(),g=c.createGain();g.gain.value=1;s.buffer=buf;s.connect(g).connect(c.destination);
    // If the audio is stalled, onended never fires; the timeout keeps one stuck line from silencing the rest.
    let fired=false;const fin=()=>{if(!fired&&curSrc===s){fired=true;curSrc=null;doneFn()}};
    curSrc=s;s.onended=fin;s.start();setTimeout(fin,(buf.duration+2)*1000);return}
  const text=id==="daily-intention"?openingIntention:clipText(id);
  if(!canSpeak||!text){doneFn();return}
  try{const gen=voiceGen;let fired=false;const fin=()=>{if(!fired&&gen===voiceGen){fired=true;doneFn()}};
    const u=new SpeechSynthesisUtterance(text.replace(/\[[^\]]*\]/g,"").replace(/\.\.\./g,","));if(deviceVoice)u.voice=deviceVoice;u.rate=.8;u.pitch=.95;u.onend=fin;u.onerror=fin;
    speechSynthesis.speak(u);setTimeout(fin,text.length*85+2500)} // onend can fail to fire on iOS
  catch(e){doneFn()}
}
let curLine=null, heldLines=[]; // the line being spoken, and lines kept aside while paused
function speak(ids){voiceQ.push(...ids);if(!speaking)nextLine()}
function nextLine(){
  const id=voiceQ.shift();
  if(!id){speaking=false;onVoiceIdle();return}
  const pace=paceOf(id),gap=pace&&pace.gap!=null?pace.gap:GAP;
  speaking=true;curLine=id;playClip(id,()=>{curLine=null;gapTimer=setTimeout(nextLine,gap*1000)});
}
// Pausing keeps the interrupted line and everything queued after it, so Resume can pick up where the guru left off.
function holdVoice(){heldLines=[...(curLine?[curLine]:[]),...voiceQ];stopVoice()}
function stopVoice(){voiceGen++;voiceQ.length=0;clearTimeout(gapTimer);speaking=false;curLine=null;
  if(curSrc){const s=curSrc;curSrc=null;try{s.stop()}catch(e){}}try{speechSynthesis.cancel()}catch(e){}}
// Breath pacing waits for the breath's spoken introduction to finish.
function onVoiceIdle(){const seg=segs[segI];if(seg&&seg.pattern&&seg.paceFrom==null&&running)seg.paceFrom=segElapsed+.5}

/* ---------- session ---------- */
function keepAwake(){try{navigator.wakeLock&&navigator.wakeLock.request("screen").then(w=>wake=w).catch(()=>{})}catch(e){}}
function phaseIdx(seg,t){const len=seg.pattern.reduce((a,p)=>a+p[1],0);let x=t%len,k=0,cyc=Math.floor(t/len);
  for(;k<seg.pattern.length;k++){if(x<seg.pattern[k][1])break;x-=seg.pattern[k][1]}return cyc*100+k}
function enterSeg(i){segI=i;segElapsed=0;lastPhase=-1;tickAcc=0;rot={in:0,out:0};$("sitIntention").hidden=true;
  const s=segs[i];s.fired=0;s.paceFrom=s.paceNow?0:null;if(s.c)document.documentElement.style.setProperty("--chakra",s.c);
  if(s.bell)bell(1);$("sitStep").textContent=bw||segs.length<2?s.name:`Step ${i+1} of ${segs.length}`}
function showOpeningIntention(text){
  openingIntention=text;
  $("sitIntention").hidden=!text;
  $("sitIntention").textContent=text;
  $("sitStep").textContent=text?"Intention":"Settling";
}
function begin(){
  varPick={};rot={in:0,out:0};segs=segs.map(s=>({...s,lines:(s.lines||[]).slice()})); // this sit's own copy: check-ins are added to it
  wakeAudio();loadClips(sessionClipIds());stopVoice();heldLines=[];if(prefs.music)musicStart(ac());
  sceneStart(prefs.scene,!!bw);
  const withGuidance=bw?prefs.bwVoice:guided();
  // Use the device's local time on every Begin, not the last opening of the app.
  // Morning gets the daily quote's original recorded intention. Later in the day,
  // the existing guru's time-appropriate recorded reflection replaces future-facing tasks.
  guruSession=GuruContext.contextAt();
  const morning=GuruContext.allowsDayIntention(guruSession.period);
  const q=withGuidance&&morning&&(bw||P())?quoteFor(new Date()):null;
  const contextId=withGuidance&&!morning?guruClip("greeting",guruSession):null;
  const introId=q?`daily-${QUOTES.indexOf(q)}`:contextId;
  const intention=q?q.intention:contextId?GuruContext.displayText(clipText(contextId)):"";
  const repeatMorning=q&&(histLoad()[dateKey()]||[]).length&&chance(.6);
  const spoken=!!(introId&&prefs.voice&&rec(introId)&&!repeatMorning);
  intro=spoken?{id:introId,text:intention,state:"wait",t:0}:null;
  if(spoken)loadClips([introId]);
  $("sit").hidden=false;$("sitLive").hidden=false;$("sitPause").hidden=false;$("paused").hidden=true;
  showOpeningIntention("");$("sitIntention").textContent=intention||"";$("sitIntention").hidden=!intention||!!spoken;
  segI=-1;segElapsed=0;inSession=true;done=false;run();keepAwake();drawClock();
  if(withGuidance&&prefs.voice){queueSettle(openingPlan(guruSession,!!contextId&&spoken));if(!bw)tend()}
}
let intro=null; // the spoken intention: wait (settling) → speak → after (a few quiet seconds) → first step
const INTRO_AT=20,INTRO_AFTER=6; // seconds into settling when the guru offers it, and the quiet after it
const settleLen=()=>intro?Math.max(SETTLE,INTRO_AT):SETTLE;
// Pick from the existing recorded lines, biased toward the session's daily temperament.
function pickSettle(context=guruSession||GuruContext.contextAt()){
  return guruClip("settle",context)||"common-settle";
}
function queueSettle(ids){
  const gen=voiceGen;loadClips(ids);
  setTimeout(()=>{if(gen===voiceGen&&running&&segI<0)speak(ids)},600);
}
function run(){running=true;last=performance.now();clearInterval(timer);timer=setInterval(()=>{tick();drawClock()},100)}
function tick(){
  const now=performance.now(),dt=Math.min((now-last)/1000,1);last=now;
  if(intro&&intro.state==="speak"){if(speaking||voiceQ.length||heldLines.length)return;intro.state="after";openingIntention=""}
  if(intro&&intro.state==="after"){intro.t+=dt;if(intro.t<INTRO_AFTER)return;intro=null;bell(1);enterSeg(0);return}
  segElapsed+=dt;
  if(segI===-1){
    if(intro){if(segElapsed>=settleLen()&&!speaking&&!voiceQ.length){intro.state="speak";openingIntention=intro.text;
      $("sitStep").textContent="Intention";$("sitIntention").hidden=false;speak([intro.id])}return}
    if(segElapsed>=SETTLE&&(!speaking&&!voiceQ.length||segElapsed>SETTLE+45)){bell(1);enterSeg(0)}return}
  const seg=segs[segI];
  if(segElapsed>=seg.dur){if(seg.waitVoice&&(speaking||voiceQ.length)&&segElapsed<seg.dur+20)return; // let the guru finish
    if(segI<segs.length-1){enterSeg(segI+1)}else{finish()}return}
  // Spoken lines scheduled for this step.
  while(seg.fired<seg.lines.length&&segElapsed>=seg.lines[seg.fired][0]){
    const [,...keys]=seg.lines[seg.fired++];speak(keys.map(k=>k[0]==="="?k.slice(1):clipId(k)))}
  // Breath pacing: a tone and a soft spoken cue at each phase, until paceUntil if the step sets one.
  if(seg.pattern&&(seg.paceUntil==null||segElapsed<seg.paceUntil)){
    if(seg.paceFrom==null&&segElapsed>25)seg.paceFrom=segElapsed; // in case the introduction never reports finishing
    if(seg.paceFrom!=null&&segElapsed>=seg.paceFrom){
      const pi=phaseIdx(seg,segElapsed-seg.paceFrom),p=seg.pattern[pi%100];
      if(pi!==lastPhase){lastPhase=pi;tone(p[0],p[1]);if(!speaking&&segElapsed<seg.guideUntil&&(seg.guideRounds==null||Math.floor(pi/100)<seg.guideRounds)){const id=bw?bwCueFor(seg.pattern,pi%100,rot):p[1]>=3&&clipId(p[2]);if(id)playClip(id)};if(bw)bwPhase(p,seg)}
      if(bw)bwCount(p,seg);
      if(p[0]==="pump"){tickAcc+=dt;if(tickAcc>=.9){tickAcc=0;tone("tick")}}
    }
  }
}
function finish(){stop();stopVoice();musicStop(8);inSession=false;bell(3);$("bwCue").hidden=true;
  if((bw?prefs.bwVoice:guided())&&prefs.voice){
    // Re-evaluate at the end: a sit that began before bedtime can finish at night.
    const context={...GuruContext.contextAt(),tone:guruSession?.tone||GuruContext.toneAt()};
    const last=bw?[]:[clipId("complete")],bye=guruClip("bye",context);
    if(bye)last.push(bye);const gen=voiceGen;loadClips(last);
    if(last.length)setTimeout(()=>{if(gen===voiceGen&&!inSession)speak(last)},4200);
  }
  const k0=karmaOf().total,b0=new Set(earned());
  histAdd(bw?"breath":prefs.practice,bw?bwMins:Math.round(total()/30)/2,bw&&bw.id,!bw&&prefs.practice==="chakras"&&DAYS[cur]?DAYS[cur].dow:null);
  const p=bw?null:P();if(p){logSit(p);render()}done=true;drawClock();showCount();
  const fresh=BADGES.filter(b=>!b0.has(b.id)&&earned().includes(b.id)),gain=karmaOf().total-k0;
  $("sitReward").innerHTML=(gain>0?`<b>+${fmtK(gain)} karma</b>`:"")+fresh.map(b=>`<span>New badge · ${esc(b.name)}</span>`).join("");
  $("sitReward").hidden=!$("sitReward").innerHTML;
  $("sitPause").hidden=true;
  setTimeout(()=>{$("sit").hidden=true;$("sitReward").hidden=true;bwEnd();if(fresh.length)toast(`New badge: ${fresh.map(b=>b.name).join(", ")}`)},fresh.length?10000:7500)}
function toast(t){const el=$("toast");el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>el.hidden=true,4500)}
function stop(){running=false;clearInterval(timer);timer=null;try{wake&&wake.release()}catch(e){}wake=null}
function pause(why){if(!running)return;stop();holdVoice();musicStop(1.5);$("sitLive").hidden=true;$("paused").hidden=false;
  const s=segI<0?"settling":`step ${segI+1}, ${segs[segI].name}`;$("pausedNote").textContent=(why||"Paused")+` during ${s}`}

$("begin").onclick=begin;
$("sitPause").onclick=()=>{if(running){pause();$("resume").focus()}};
$("resume").onclick=()=>{wakeAudio();if(prefs.music)musicStart(ac());$("paused").hidden=true;$("sitLive").hidden=false;run();keepAwake();
  const held=heldLines;heldLines=[];if(held.length)speak(held)};
$("end").onclick=()=>{stop();stopVoice();musicStop(2);heldLines=[];intro=null;showOpeningIntention("");inSession=false;drawClock();$("sit").hidden=true;bwEnd()};
$("tVoice").onclick=()=>{prefs.voice=!prefs.voice;savePrefs();syncToggles()};
$("tMusic").onclick=()=>{prefs.music=!prefs.music;savePrefs();syncToggles()};
$("tTones").onclick=()=>{prefs.tones=!prefs.tones;savePrefs();syncToggles()};
$("test").onclick=()=>{ac();loadClips(["common-test"]);bell(1);setTimeout(()=>tone("in",3),600);setTimeout(()=>tone("out",3),3700);
  setTimeout(()=>{stopVoice();speak(["common-test"])},900)};
$("days").onclick=e=>{const b=e.target.closest(".day");if(b)selectDay(+b.dataset.i)};
$("practices").onclick=e=>{const b=e.target.closest(".prac");if(!b)return;if(b.dataset.id==="breath"){go("breath");return}prefs.practice=b.dataset.id;savePrefs();
  if(prefs.practice==="chakras")cur=todayIdx;render();$("pHome").querySelector(".hero").scrollIntoView({behavior:"smooth",block:"center"})};
$("cats").onclick=e=>{const b=e.target.closest("[data-cat]");if(b){catSel=b.dataset.cat;renderPractices()}};
$("cycleChips").onclick=e=>{const p=P(),b=e.target.closest("[data-cycle]");if(!p||!b)return;const s=progLoad(p);s.cycle=b.dataset.cycle;progSave(p,s);render()};
$("restart").onclick=()=>{const p=P();if(!p||!confirm(`Start ${p.name} over from day 1? Your sits so far will be cleared.`))return;
  const s=progLoad(p);s.log={};progSave(p,s);render()};
$("timeSel").onchange=e=>{prefs.time[prefs.practice]=+e.target.value;savePrefs();render()};
$("karmaBtn").onclick=()=>{go("calendar");$("karma").scrollIntoView({block:"start"})};
/* ---------- easy start: the app picks a short sit from the hour and how you feel ---------- */
// Each feeling lists, for each part of the day, the practices that suit it and the breathwork tag to draw from.
// "bw:<tag>" means any Beginner breathing exercise with that tag (Intermediate too for "energy", which has one Beginner). Picks are random, never the same twice in a row.
// Each feeling: [id, chip label, icon, why it was picked]
const EASY_FEEL=[["any","Surprise me","","Picked for"],
  ["calm","Stressed",'<path d="M3 9c3-3 6-3 9 0s6 3 9 0M3 15c3-3 6-3 9 0s6 3 9 0"/>',"To ease stress,"],
  ["energy","Tired",'<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',"To lift you up,"],
  ["focus","Scattered",'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>',"To gather your mind,"],
  ["heart","Low",'<path d="M12 20s-7-4.200-7-9.200a3.500 3.500 0 0 1 7-1.600 3.500 3.500 0 0 1 7 1.600c0 5-7 9.200-7 9.200z"/>',"For a heavy heart,"],
  ["sleep","Can't sleep",'<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',"To help you sleep,"]];
const EASY_SLOTS=[[5,"night","the small hours"],[11,"morning","this morning"],[15,"midday","the middle of the day"],[19,"afternoon","this afternoon"],[22,"evening","this evening"],[24,"night","tonight"]];
const EASY={
  any:{morning:["kriya","trataka","chakras","sohum","bw:focus","bw:energy"],midday:["kriya","sohum","metta","bw:focus","bw:balance"],
    afternoon:["signature","vipassana","metta","sohum","bw:balance","bw:calm"],evening:["signature","nidra","vipassana","metta","bw:calm"],night:["nidra","bw:sleep"]},
  calm:{morning:["sohum","kriya","bw:calm"],midday:["sohum","vipassana","bw:calm"],afternoon:["sohum","vipassana","metta","bw:calm"],evening:["nidra","vipassana","bw:calm"],night:["nidra","bw:sleep"]},
  energy:{morning:["trataka","chakras","signature","bw:energy"],midday:["trataka","chakras","bw:energy"],afternoon:["chakras","signature","bw:energy","bw:balance"],evening:["nidra","bw:calm"],night:["nidra","bw:sleep"]},
  focus:{morning:["trataka","kriya","bw:focus"],midday:["kriya","trataka","sohum","bw:focus"],afternoon:["kriya","sohum","bw:focus"],evening:["kriya","vipassana","bw:focus"],night:["vipassana","bw:sleep"]},
  heart:{morning:["metta","bw:balance"],midday:["metta","bw:calm"],afternoon:["metta","signature","bw:calm"],evening:["metta","signature","nidra","bw:calm"],night:["nidra","metta","bw:sleep"]},
  sleep:{morning:["nidra","bw:sleep"],midday:["nidra","bw:sleep"],afternoon:["nidra","bw:sleep"],evening:["nidra","vipassana","bw:sleep"],night:["nidra","vipassana","bw:sleep"]}};
let easyFeel="any",easyPick=null,easyTarget=10;
// The length a practice will really run for: the target if its steps can stretch or shrink to it, else its own length.
function easyLen(id,target){const p=PR[id],d=DAYS[todayIdx],silent=prefs.mode==="silent"&&(p?p.silent:true),
  list=p?(silent?p.silent:p.guided):(silent?SILENT(d):SEGS(d));
  const def=list.reduce((a,s)=>a+s.dur,0);return Math.abs(target*60-def)>=90&&fitDurs(list,target*60)?target:Math.round(def/60)}
const easySlot=()=>{const h=new Date().getHours();return EASY_SLOTS.find(s=>h<s[0])};
// Recommend a sit close to the selected duration; beginner breathwork stays at five minutes or its lower limit.
function easyChoose(){const [,slot,when]=easySlot(),list=[];
  for(const c of EASY[easyFeel][slot]){
    if(c.startsWith("bw:")){const t=c.slice(3);BW.filter(x=>x.tags.includes(t)&&(x.level==="Beginner"||t==="energy"&&x.level==="Intermediate")).forEach(x=>list.push({bw:x.id}))}
    else if(c==="chakras"||PR[c])list.push({id:c})}
  if(!list.length)return null;
  // Keep recommendations contextual. Prefer the chosen duration when a safe, existing practice supports it.
  // Breathwork remains capped at its original short recommendation, not extended by the duration picker.
  const matches=x=>x.bw?easyTarget===Math.min(5,BW.find(b=>b.id===x.bw).max||30):easyLen(x.id,easyTarget)===easyTarget;
  // Never the same as the pick on screen now, the last one shown, or the last one started, while there is anything else to offer.
  // Those are ruled out first, across practices and breathwork, so a group with one option can't force a repeat.
  const key=x=>x.id||"bw-"+x.bw,avoid=new Set([easyPick&&easyPick.key,localStorage.getItem("sp-easy-shown"),localStorage.getItem("sp-easy-last")].filter(Boolean));
  const ok=list.filter(x=>!avoid.has(key(x))),cand=ok.length?ok:list.filter(x=>!easyPick||key(x)!==easyPick.key),available=cand.length?cand:list;
  const timed=available.filter(matches),from=timed.length?timed:available;
  // Practices and breathwork weigh the same, however many breathing exercises match.
  const pr=from.filter(x=>x.id),bws=from.filter(x=>x.bw),pool=bws.length&&(!pr.length||Math.random()<1/(pr.length+1))?bws:pr;
  const x=pool[Math.floor(Math.random()*pool.length)];return easyItem(x,`${EASY_FEEL.find(f=>f[0]===easyFeel)[3]} ${when}`)}
// Everything the card needs for a practice ({id}) or a breathing exercise ({bw}).
function easyItem(x,why){const key=x.id?x.id:"bw-"+x.bw;
  if(x.bw){const ex=BW.find(b=>b.id===x.bw);if(!ex)return null;return {bw:x.bw,key,name:ex.name,mins:Math.min(5,ex.max||30),c:BW_C[ex.group],why,
    icon:BWICON[ex.id]?`<svg viewBox="0 0 32 32" aria-hidden="true">${BWICON[ex.id]}</svg>`:picon("breath")}}
  if(x.id!=="chakras"&&!PR[x.id])return null;
  return {id:x.id,key,name:pName(x.id),mins:easyLen(x.id,easyTarget),c:pColor(x.id),why,icon:picon(x.id)}}
// Saved picks: the bookmark on the card keeps one; the saved row below brings it back to the card, ready to begin.
const easySaved=()=>{try{return JSON.parse(localStorage.getItem("sp-easy-saved")||"[]")}catch(e){return []}};
function easySaveToggle(){const x=easyPick;if(!x)return;let list=easySaved();
  list=list.some(s=>s.key===x.key)?list.filter(s=>s.key!==x.key):[{key:x.key,...(x.bw?{bw:x.bw}:{id:x.id})},...list];
  try{localStorage.setItem("sp-easy-saved",JSON.stringify(list))}catch(e){}renderEasySaved()}
function renderEasySaved(){const list=easySaved().map(s=>easyItem(s,"Saved")).filter(Boolean),on=!!easyPick&&list.some(s=>s.key===easyPick.key);
  $("easySave").setAttribute("aria-pressed",on);$("easySave").setAttribute("aria-label",on?"Saved. Tap to remove":"Save this one");
  $("easySaved").hidden=!list.length;
  $("easySavedList").innerHTML=list.map(s=>`<button data-saved="${esc(s.key)}" style="--sc:${s.c}" aria-current="${!!easyPick&&s.key===easyPick.key}"><i aria-hidden="true">${s.icon}</i>${esc(s.name)}</button>`).join("")}
function renderEasy(reroll){if(!DAYS.length)return;
  $("easyTimes").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(+b.dataset.mins===easyTarget)));
  $("easyFeel").innerHTML=EASY_FEEL.map(([id,t,ic])=>`<button data-feel="${id}" aria-pressed="${id===easyFeel}">${ic?`<svg viewBox="0 0 24 24" aria-hidden="true">${ic}</svg>`:""}${t}</button>`).join("");
  if(reroll||!easyPick){easyPick=easyChoose();if(easyPick)localStorage.setItem("sp-easy-shown",easyPick.key)}const x=easyPick;$("easy").hidden=!x;if(!x)return;
  $("easy").style.setProperty("--c",x.c);$("easyIc").innerHTML=x.icon;$("easyName").textContent=x.name;
  $("easyWhy").textContent=`${x.mins} min · ${x.why}`;$("easyWhen").textContent=x.bw?"Breathwork":prefs.mode==="silent"?"Meditation":"Guided sit";
  $("easyGo").setAttribute("aria-label",`Begin ${x.name}, ${x.mins} minutes`);renderEasySaved()}
// Starts the pick straight away. A practice runs at the nearest length it offers to the pick's minutes;
// the length you normally choose for that practice is left as it was.
function easyStart(){const x=easyPick;if(!x)return;localStorage.setItem("sp-easy-last",x.key);easyPick=null;
  if(x.bw){bwOpen=BW.find(b=>b.id===x.bw);bwMins=x.mins;bwStart();return}
  const had=prefs.time[x.id];prefs.practice=x.id;savePrefs();if(x.id==="chakras")cur=todayIdx;
  prefs.time[x.id]=0;render();const def=total()/60,opts=[...$("timeSel").options].map(o=>+o.value);
  const near=opts.reduce((a,m)=>Math.abs((m||def)-x.mins)<Math.abs((a||def)-x.mins)?m:a,0);
  prefs.time[x.id]=near;render();if(had==null)delete prefs.time[x.id];else prefs.time[x.id]=had;begin()}
$("easyFeel").onclick=e=>{const b=e.target.closest("[data-feel]");if(!b)return;easyFeel=b.dataset.feel;renderEasy(true)};
$("easyShuffle").onclick=()=>renderEasy(true);
$("easyTimes").onclick=e=>{const b=e.target.closest("[data-mins]");if(!b)return;easyTarget=+b.dataset.mins;renderEasy(true)};
$("studioBreath").onclick=()=>go("breath");
$("studioStillness").onclick=()=>{document.querySelector("#pHome .hero").scrollIntoView({behavior:"smooth",block:"start"})};
$("studioProgress").onclick=()=>go("calendar");
$("easyGo").onclick=easyStart;
$("easySave").onclick=easySaveToggle;
$("easySavedList").onclick=e=>{const b=e.target.closest("[data-saved]");if(!b)return;const s=easySaved().find(x=>x.key===b.dataset.saved);
  const x=s&&easyItem(s,"Saved");if(!x)return;easyPick=x;renderEasy()};
/* ---------- breathwork: one breathing exercise as the whole sit ---------- */
const BW_C={Relaxing:"#3b7dd8",Balancing:"#12a08f",Energizing:"#ee7a1f",Deepening:"#7a5ae0"};
const BW_GOALS=[["all","All",""],
  ["calm","Stressed",'<path d="M3 9c3-3 6-3 9 0s6 3 9 0M3 15c3-3 6-3 9 0s6 3 9 0"/>'],
  ["energy","Tired",'<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>'],
  ["focus","Scattered",'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/>'],
  ["sleep","Can't sleep",'<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>'],
  ["balance","Off balance",'<path d="M12 4v16M7 20h10M5 7h14M5 7l-2.5 6a3 3 0 0 0 5 0zM19 7l-2.500 6a3 3 0 0 0 5 0z"/>'],
  ["cool","Too hot",'<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9"/>']];
const bwHolds=x=>x.pattern.some(p=>p[0]==="hold"||p[0]==="holdout");
// Recorded cue for a breath phase: three takes of in and out in turn, the nostril cues from Tuesday's pool, the pump from Wednesday's.
// Which cue to speak for phase k. Short phases are only spoken when they are part of a run (in, in, in): the first says
// "Breathe in...", the rest "And in...". Other short phases stay silent so fast rhythms don't chatter.
function bwCueFor(pat,k,r){const p=pat[k],n=pat.length,dir=p[2]==="in"||p[2]==="out",
    prevSame=n>1&&pat[(k-1+n)%n][2]===p[2],run=n>1&&(prevSame||pat[(k+1)%n][2]===p[2]);
  if(p[1]<3&&!(run&&p[1]>=1.5))return null;
  if(run&&dir)return `common-${p[2]}_${prevSame?"c":"a"}`;
  return bwCueId(p[2],r)}
function bwCueId(key,r){if(key==="in"||key==="out")return "common-"+cueKey(key);
  return /_(left|right)$/.test(key)?"tue-"+key:key==="pump"?"wed-pump":"common-"+key}
const bwTried=()=>new Set(Object.values(histLoad()).flat().map(e=>e[3]).filter(Boolean));
// Inside a group any choice can match; across groups all must. Goal and search sit on the page; the rest are in the Filters sheet.
const BW_FILTERS=[
  {key:"level",page:true,label:"Your level",opts:[["Beginner","Beginner"],["Intermediate","Intermediate"],["Advanced","Advanced"]],test:(x,v)=>x.level===v},
  {key:"effect",label:"Effect",opts:[["Relaxing","Relaxing"],["Balancing","Balancing"],["Energizing","Energizing"],["Deepening","Deepening"]],test:(x,v)=>x.group===v},
  {key:"time",label:"Time you have",opts:[["quick","A few minutes"],["long","20 minutes or more"]],test:(x,v)=>v==="quick"?(x.def||10)<=5:(x.max||30)>=20},
  {key:"where",label:"Where you are",opts:[["desk","At a desk"],["bed","In bed"]],test:(x,v)=>(x.where||[]).includes(v)},
  {key:"holds",label:"Breath holds",opts:[["with","With holds"],["without","No holds"]],test:(x,v)=>bwHolds(x)===(v==="with")},
  {key:"tech",label:"Technique",opts:[["nostril","Nostril work"],["sound","Humming and sound"],["fast","Fast breathing"],["mouth","Through the mouth"]],test:(x,v)=>(x.tech||[]).includes(v)},
  {key:"mine",label:"Your list",opts:[["saved","Saved",'<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/>'],["new","New to me",'<path d="M12 3l1.800 6.200L20 11l-6.200 1.800L12 19l-1.800-6.200L4 11l6.200-1.800z"/>'],["tried","Done before",'<path d="M5 12.500l4.500 4.500L19 7.500"/>']],test:(x,v,tried)=>v==="saved"?prefs.bwSaved.includes(x.id):v==="tried"?tried.has(x.id):!tried.has(x.id)}];
const BW_WORD={in:"Breathe in",out:"Breathe out",hold:"Hold",holdout:"Hold empty",pump:"Pump",free:"Breathe freely"};
const BW_SHORT={in:"In",out:"Out",hold:"Hold",holdout:"Hold",pump:"Pump",free:"Rest"};
const isSide=l=>l==="left"||l==="right";
const bwPattern=ex=>ex.pattern.map(([t,d,l])=>[t,d,isSide(l)?`${t}_${l}`:t,isSide(l)?`${BW_WORD[t]} · ${l}`:l||BW_WORD[t]]);
const bwRhythm=ex=>ex.pattern.length===1?"Your own pace":ex.pattern.map(([t,d,l])=>`${isSide(l)?`${BW_SHORT[t]} ${l}`:BW_SHORT[t]} ${d}`).join(" · ");
let bwGoal="all", bwQ="", bwOpen=null, bwMins=10;
const bwSel=Object.fromEntries(BW_FILTERS.map(f=>[f.key,[]]));
const BW_SHEET=BW_FILTERS.filter(f=>!f.page); // level sits on the page, next to goals
const bwSelCount=()=>BW_SHEET.flatMap(f=>bwSel[f.key]).length;
const bwDigits=x=>x.pattern.length===1?"Free":x.pattern.some(p=>p[0]==="pump")?"Fast":x.pattern.length>4?"":x.pattern.map(p=>p[1]).join("·");
function bwMatch(tried){const q=bwQ.trim().toLowerCase();
  return BW.filter(x=>(bwGoal==="all"||x.tags.includes(bwGoal))&&
    (!q||[x.name,x.skt,x.line,x.best,...x.benefits].join(" ").toLowerCase().includes(q))&&
    BW_FILTERS.every(f=>!bwSel[f.key].length||bwSel[f.key].some(v=>f.test(x,v,tried))))}
// The shape of one round of breath: up on the in-breath, flat on a hold, down on the out-breath. Width is time.
function bwCurve(ex,w,h,pad=4){const T=ex.pattern.reduce((a,p)=>a+p[1],0),X=t=>+(pad+t/T*(w-2*pad)).toFixed(1),Y=l=>+(h-pad-l*(h-2*pad)).toFixed(1),pts=[[0,0]];
  let t=0,lv=0,step=1;
  ex.pattern.forEach(([ty,d],i)=>{
    if(ty==="in"){if(lv===0){step=1;for(let n=0,j=i;j<ex.pattern.length&&ex.pattern[j][0]!=="out";j++)if(ex.pattern[j][0]==="in"){n++;step=1/n}}
      lv=Math.min(1,lv+step);pts.push([t+d,lv])}
    else if(ty==="out"){lv=0;pts.push([t+d,0])}
    else if(ty==="pump"){const n=8;for(let k=1;k<=n;k++)pts.push([t+d*k/n,k===n?0:k%2?.8:.25])}
    else if(ty==="free"){const n=ex.pattern.length===1?8:4;for(let k=1;k<=n;k++)pts.push([t+d*k/n,k===n?lv:lv+(k%2?.35:.08)])}
    else pts.push([t+d,lv]);
    t+=d});
  return {T,pts:pts.map(([a,b])=>[a,X(a),Y(b)])}}
const BWICON={"diaphragm":"<circle fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" cx=\"16\" cy=\"16\" r=\"5\"/><circle cx=\"16\" cy=\"16\" r=\"5\"/><circle cx=\"16\" cy=\"16\" r=\"11\" stroke-dasharray=\"2.4 2.6\" opacity=\".7\"/>","threepart":"<rect x=\"9\" y=\"21\" width=\"14\" height=\"5\" rx=\"2.5\" fill=\"currentColor\" fill-opacity=\".55\" stroke=\"none\"/><rect x=\"9\" y=\"21\" width=\"14\" height=\"5\" rx=\"2.5\"/><rect x=\"9\" y=\"14\" width=\"14\" height=\"5\" rx=\"2.5\" fill=\"currentColor\" fill-opacity=\".3\" stroke=\"none\"/><rect x=\"9\" y=\"14\" width=\"14\" height=\"5\" rx=\"2.5\"/><rect x=\"9\" y=\"7\" width=\"14\" height=\"5\" rx=\"2.5\"/><path d=\"M27 25V8M24.8 10.2 27 8l2.2 2.2\"/>","ujjayi":"<path d=\"M3 15c2.2-3.5 4.6-3.5 6.8 0s4.6 3.5 6.8 0 4.6-3.5 6.8 0 3.5 2.6 5.6.8\"/><path d=\"M5 21c2-3 4.2-3 6.2 0s4.2 3 6.2 0 4.2-3 6.2 0\" opacity=\".55\"/><path d=\"M7 9c1.7-2.4 3.5-2.4 5.2 0s3.5 2.4 5.2 0\" opacity=\".35\"/>","nadi":"<path d=\"M10 27V13a6 6 0 0 1 12 0v14\"/><path d=\"M7.8 24.8 10 27l2.2-2.2\" transform=\"rotate(180 10 25.9)\"/><path d=\"M19.8 24.8 22 27l2.2-2.2\"/><circle cx=\"16\" cy=\"7\" r=\"1.5\" fill=\"currentColor\" stroke=\"none\"/>","anulom":"<path d=\"M16 16c-2.5-3.3-4.6-5-7-5a5 5 0 0 0 0 10c2.4 0 4.5-1.7 7-5zm0 0c2.5 3.3 4.6 5 7 5a5 5 0 0 0 0-10c-2.4 0-4.5 1.7-7 5z\"/><path d=\"M22 9.2 24 11l-2 1.8\" />","kapalabhati":"<circle fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" cx=\"13\" cy=\"16\" r=\"6\"/><circle cx=\"13\" cy=\"16\" r=\"6\"/><path d=\"M21.5 11.5l5-2.5M22.5 16h5.5M21.5 20.5l5 2.5\"/>","bhastrika":"<path d=\"M6 10.5 20 13v6L6 21.5c-1.4.2-2.5-.8-2.5-2.2v-6.6c0-1.4 1.1-2.4 2.5-2.2z\"/><path d=\"M9 11v10M13 11.7v8.6M16.8 12.3v7.4\"/><path d=\"M20 15h3.5l3-1.5M23.5 17l3 1.5\"/>","fire":"<path d=\"M16 3.5c1 4 5.5 6.2 5.5 12.3A5.6 5.6 0 0 1 16 21.5a5.6 5.6 0 0 1-5.5-5.7c0-2.6 1.3-4.3 2.6-5.6.3 1.7 1.1 2.7 2.1 3.2C15.6 10 15 6.5 16 3.5z\" fill=\"currentColor\" fill-opacity=\".18\"/><path d=\"M8 26.5h16M10.5 29h11\" opacity=\".55\"/>","bhramari":"<ellipse cx=\"16\" cy=\"19\" rx=\"5.5\" ry=\"7\"/><path d=\"M10.8 17h10.4M10.8 21h10.4\"/><path d=\"M14 12.5c-2.5-3.5-7.5-4-8.5-1.5s3 4.5 8.5 4M18 12.5c2.5-3.5 7.5-4 8.5-1.5s-3 4.5-8.5 4\" fill=\"currentColor\" fill-opacity=\".18\"/><path d=\"M14.5 8 13 5M17.5 8 19 5\"/>","sitali":"<path d=\"M16 4v24M5.6 10l20.8 12M5.6 22l20.8-12\"/><path d=\"M13.5 6.5 16 9l2.5-2.5M13.5 25.5 16 23l2.5 2.5M6.4 13.3l3.4-.9-.9-3.4M25.6 18.7l-3.4.9.9 3.4M8.9 22.6l.9-3.4-3.4-.9M23.1 9.4l-.9 3.4 3.4.9\"/>","sitkari":"<path d=\"M5 13.5c3.5-3 7-4 11-4s7.5 1 11 4c-3.5 5.5-7 8-11 8s-7.5-2.5-11-8z\"/><path d=\"M9 14h14M12 14v3.5M16 14v4.5M20 14v3.5\"/><path d=\"M10 26.5h12M13 29h6\" opacity=\".55\"/>","surya":"<circle fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" cx=\"16\" cy=\"16\" r=\"5.5\"/><circle cx=\"16\" cy=\"16\" r=\"5.5\"/><path d=\"M16 3.5v3M16 25.5v3M3.5 16h3M25.5 16h3M7.2 7.2l2.1 2.1M22.7 22.7l2.1 2.1M7.2 24.8l2.1-2.1M22.7 9.3l2.1-2.1\"/>","chandra":"<path fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" d=\"M24.5 19.5A10 10 0 0 1 12.5 7.5a10 10 0 1 0 12 12z\"/><path d=\"M24.5 19.5A10 10 0 0 1 12.5 7.5a10 10 0 1 0 12 12z\"/><path d=\"M23 5v3M21.5 6.5h3\"/>","box":"<rect fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" x=\"7\" y=\"7\" width=\"18\" height=\"18\" rx=\"2.5\"/><rect x=\"7\" y=\"7\" width=\"18\" height=\"18\" rx=\"2.5\"/><circle fill=\"currentColor\" stroke=\"none\" cx=\"7\" cy=\"25\" r=\"2.2\"/>","triangle":"<path fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" d=\"M16 6 26.5 25h-21z\"/><path d=\"M16 6 26.5 25h-21z\"/><circle fill=\"currentColor\" stroke=\"none\" cx=\"5.5\" cy=\"25\" r=\"2.2\"/>","visama":"<path d=\"M5 10.5h8M10.5 8l2.5 2.5-2.5 2.5\"/><path d=\"M27 21.5H8M10.5 19 8 21.5l2.5 2.5\"/><path d=\"M5 16h22\" opacity=\".25\"/>","coherent":"<path d=\"M2.5 16c3.4-8 6.8-8 10.2 0s6.8 8 10.2 0c1.5-3.5 3-5.3 4.6-5.6\"/><path d=\"M2.5 24.5h27\" opacity=\".25\"/>","478":"<text x=\"16\" y=\"20.5\" text-anchor=\"middle\" font-family=\"DM Sans,sans-serif\" font-size=\"11\" font-weight=\"600\" fill=\"currentColor\" stroke=\"none\">4\u00b77\u00b78</text><circle cx=\"16\" cy=\"16\" r=\"13\" opacity=\".35\"/>","sigh":"<path d=\"M8 15V8.5M6 10.5l2-2 2 2M14 15V5.5M12 7.5l2-2 2 2\"/><path d=\"M22 6v20M20 24l2 2 2-2\"/>","pursed":"<path d=\"M5 16c2-3 4-4.5 6-4.5 1.3 0 2.2.8 3 .8s1.7-.8 3-.8c2 0 4 1.5 6 4.5-2 3-4 4.5-6 4.5-1.3 0-2.2-.8-3-.8s-1.7.8-3 .8c-2 0-4-1.5-6-4.5z\" transform=\"translate(-2 0)\"/><path d=\"M5 16h16\" opacity=\".5\" transform=\"translate(-2 0)\"/><path d=\"M23 13h6M24 16h5.5M23 19h6\" opacity=\".7\"/>","viloma":"<path d=\"M4 26h6v-6h6v-6h6V8h6\"/><circle fill=\"currentColor\" stroke=\"none\" cx=\"10\" cy=\"26\" r=\"1.6\"/><circle fill=\"currentColor\" stroke=\"none\" cx=\"16\" cy=\"20\" r=\"1.6\"/><circle fill=\"currentColor\" stroke=\"none\" cx=\"22\" cy=\"14\" r=\"1.6\"/>","counting":"<path d=\"M8 8v16M12 8v16M16 8v16M20 8v16M5 21 23 11\"/><circle cx=\"26.5\" cy=\"23\" r=\"2\" fill=\"currentColor\" stroke=\"none\"/>","natural":"<path d=\"M3.5 16s4.6-7.5 12.5-7.5S28.5 16 28.5 16s-4.6 7.5-12.5 7.5S3.5 16 3.5 16z\"/><circle fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" cx=\"16\" cy=\"16\" r=\"4\"/><circle cx=\"16\" cy=\"16\" r=\"4\"/>","lion":"<path d=\"M16 3.5l2.6 2.3 3.4-.7 1.1 3.3 3.3 1.1-.7 3.4 2.3 2.6-2.3 2.6.7 3.4-3.3 1.1-1.1 3.3-3.4-.7-2.6 2.3-2.6-2.3-3.4.7-1.1-3.3-3.3-1.1.7-3.4L3.5 15.5l2.3-2.6-.7-3.4 3.3-1.1 1.1-3.3 3.4.7z\"/><circle fill=\"currentColor\" stroke=\"none\" cx=\"12.8\" cy=\"13\" r=\"1.1\"/><circle fill=\"currentColor\" stroke=\"none\" cx=\"19.2\" cy=\"13\" r=\"1.1\"/><path d=\"M13 17.5h6l-.6 3.2a2.4 2.4 0 0 1-4.8 0z\" fill=\"currentColor\" fill-opacity=\".25\"/>","joy":"<circle cx=\"16\" cy=\"13\" r=\"2.6\"/><path d=\"M16 16v6.5M12.5 28l3.5-5.5 3.5 5.5M16 17.5l-7-8M16 17.5l7-8\"/><path d=\"M6 6.5 5 4M9 5l.5-2.5M26 6.5 27 4M23 5l-.5-2.5\" opacity=\".6\"/>","udgeeth":"<text x=\"15.5\" y=\"23\" text-anchor=\"middle\" font-family=\"serif\" font-size=\"19\" fill=\"currentColor\" stroke=\"none\">\u0950</text>","murccha":"<path d=\"M9 4.5h14M9 27.5h14\"/><path d=\"M10.5 4.5c0 5.5 5.5 7.5 5.5 11.5s-5.5 6-5.5 11.5M21.5 4.5c0 5.5-5.5 7.5-5.5 11.5s5.5 6 5.5 11.5\"/><path fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" fill-opacity=\".35\" d=\"M12.3 25.5c.8-3 3.7-4.5 3.7-6.5 0 2 2.9 3.5 3.7 6.5z\"/>","plavini":"<path fill=\"currentColor\" fill-opacity=\".18\" stroke=\"none\" d=\"M16 3.5a8 8 0 0 1 8 8c0 5.2-4.6 9.5-8 10.5-3.4-1-8-5.3-8-10.5a8 8 0 0 1 8-8z\"/><path d=\"M16 3.5a8 8 0 0 1 8 8c0 5.2-4.6 9.5-8 10.5-3.4-1-8-5.3-8-10.5a8 8 0 0 1 8-8z\"/><path d=\"M14.5 22.5h3l-1.5 1.8zM16 24.3c0 1.5-1.5 2.2-1.5 3.7\"/><path d=\"M12 9a4.5 4.5 0 0 1 3-2.4\" opacity=\".6\"/>"}; // Breathe list icons (32×32 line drawings)
function bwShape(ex,w,h,move){const {T,pts}=bwCurve(ex,w,h),d="M"+pts.map(p=>p[1]+" "+p[2]).join("L");let dot="";
  if(move&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
    let len=0;const ls=pts.map((p,i)=>i?(len+=Math.hypot(p[1]-pts[i-1][1],p[2]-pts[i-1][2])):0);
    dot=`<circle r="5" class="bwDot"><animateMotion dur="${T}s" repeatCount="indefinite" calcMode="linear" path="${d}" keyTimes="${pts.map(p=>(p[0]/T).toFixed(4)).join(";")}" keyPoints="${ls.map(l=>(l/len).toFixed(4)).join(";")}"/></circle>`}
  return `<svg class="bwShape" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path class="area" d="${d}L${pts[pts.length-1][1]} ${h}L${pts[0][1]} ${h}Z"/><path class="line" d="${d}"/>${dot}</svg>`}
const bwBook='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/></svg>';
// A suggestion that fits the hour and changes each day.
// Only beginner exercises get suggested; the stronger ones are there to be chosen.
function bwSuggest(){const hr=new Date().getHours(),[tag,why]=hr<5?["sleep","For the small hours"]:hr<11?["focus","To start your morning"]:hr<15?["focus","For the middle of the day"]:hr<19?["balance","For this afternoon"]:hr<22?["calm","To wind down this evening"]:["sleep","Before you sleep"];
  const pool=BW.filter(x=>x.tags.includes(tag)&&x.level==="Beginner");return {ex:pool[dayNum(dateKey())%pool.length],why}}
function renderBreath(){if(!BW.length)return;
  const {ex,why}=bwSuggest(),pick=$("bwPick"),m=Math.min(ex.def||10,ex.max||30);pick.dataset.bw=ex.id;pick.dataset.mins=m;
  $("bwPickWhy").textContent=why;$("bwPickName").textContent=ex.name;$("bwPickLine").textContent=ex.line;
  $("bwPickShape").innerHTML=bwShape(ex,320,52,true);$("bwPickRhythm").textContent=bwRhythm(ex);$("bwPickGo").textContent=`Begin · ${m} min`;
  $("bwGoals").innerHTML=BW_GOALS.map(([id,t,ic])=>`<button data-goal="${id}" aria-pressed="${id===bwGoal}">${ic?`<svg viewBox="0 0 24 24" aria-hidden="true">${ic}</svg>`:""}${t}</button>`).join("");
  $("bwLevels").innerHTML=BW_FILTERS[0].opts.map(([v,t])=>`<button data-v="${v}" aria-pressed="${bwSel.level.includes(v)}">${t}</button>`).join("");
  bwResults()}
function bwResults(){const tried=bwTried(),list=bwMatch(tried),n=bwSelCount();
  $("bwCount").textContent=`${list.length} exercise${list.length===1?"":"s"}`;
  $("bwFilterBtn").setAttribute("aria-pressed",n>0);$("bwFilterN").textContent=n||"";$("bwFilterN").hidden=!n;
  $("bwClear").hidden=!(n||bwQ||bwGoal!=="all"||bwSel.level.length);
  $("bwActive").hidden=!n;
  $("bwActive").innerHTML=BW_SHEET.flatMap(f=>bwSel[f.key].map(v=>`<button data-key="${f.key}" data-v="${v}" aria-label="Remove ${f.opts.find(o=>o[0]===v)[1]}">${f.opts.find(o=>o[0]===v)[1]}<i aria-hidden="true">×</i></button>`)).join("");
  const LEVELS_ORDER=["Beginner","Intermediate","Advanced"];
  $("bwList").innerHTML=list.length?Object.keys(BW_C).map(g=>{const rows=list.filter(x=>x.group===g).sort((a,b)=>LEVELS_ORDER.indexOf(a.level)-LEVELS_ORDER.indexOf(b.level));
    return rows.length?`<h2 class="bwHead"><i aria-hidden="true"></i>${g}<small>${rows.length}</small></h2>`+rows.map(x=>`<article class="bwRow"><button class="bwMain" data-bw="${x.id}"><span class="bwTile">${BWICON[x.id]?`<svg class="bwIcon" viewBox="0 0 32 32" aria-hidden="true">${BWICON[x.id]}</svg>`:bwShape(x,64,bwDigits(x)?30:44)}<small>${bwDigits(x)}</small></span><span class="bwTxt"><b>${esc(x.name)}</b><small>${esc(x.line)}</small><em><span class="bwLvl" data-l="${LEVELS_ORDER.indexOf(x.level)}" aria-hidden="true"><i></i><i></i><i></i></span>${x.level}${tried.has(x.id)?" · Done before":""}</em></span></button><button class="bwSave" data-save="${x.id}" aria-pressed="${prefs.bwSaved.includes(x.id)}" aria-label="Save ${esc(x.name)}">${bwBook}</button></article>`).join(""):""}).join(""):
    `<div class="bwEmpty"><b>Nothing fits all of that</b><p class="note">Try removing a filter.</p></div>`}
function bwClearAll(){bwGoal="all";bwQ="";$("bwSearch").value="";BW_FILTERS.forEach(f=>bwSel[f.key]=[]);renderBreath()}
function bwToggleSave(id){const s=prefs.bwSaved,i=s.indexOf(id);if(i<0)s.push(id);else s.splice(i,1);savePrefs();bwResults();
  if(bwOpen&&bwOpen.id===id)$("bwSave").setAttribute("aria-pressed",i<0)}
function bwFiltersDraw(){const tried=bwTried();
  $("bwFilterGroups").innerHTML=BW_SHEET.map(f=>`<div class="opt"><span class="label">${f.label}</span><div class="bwChips">${f.opts.map(([v,t,ic])=>`<button data-key="${f.key}" data-v="${v}" aria-pressed="${bwSel[f.key].includes(v)}">${ic?`<svg viewBox="0 0 24 24" aria-hidden="true">${ic}</svg>`:""}${t}</button>`).join("")}</div></div>`).join("");
  const n=bwMatch(tried).length;$("bwFilterShow").textContent=`Show ${n} exercise${n===1?"":"s"}`;$("bwFilterReset").disabled=!bwSelCount()}
function bwShow(id){const x=BW.find(b=>b.id===id);if(!x)return;bwOpen=x;bwMins=Math.min(x.def||10,x.max||30);
  const sheet=$("bwSheet");
  $("bwName").textContent=x.name;$("bwSkt").textContent=[x.skt,x.group,x.level].join(" · ");$("bwRhythm").textContent=bwRhythm(x);$("bwSheetShape").innerHTML=bwShape(x,320,72,true);
  $("bwSave").setAttribute("aria-pressed",prefs.bwSaved.includes(x.id));
  $("bwHow").innerHTML=x.how.map(t=>`<li>${esc(t)}</li>`).join("");$("bwBenefits").innerHTML=x.benefits.map(t=>`<li>${esc(t)}</li>`).join("");
  $("bwBest").textContent=x.best;$("bwCareWrap").hidden=!x.care;$("bwCare").textContent=x.care||"";
  bwControls();sheet.showModal();sheet.querySelector(".sheet").scrollTop=0;bwPreview(x,false)}
// Preview: as soon as an exercise opens, the dot and count run automatically. Hear it plays the tones and guru cues on request.
let prev=null;
function bwPreview(x,sound){bwPrevStop();
  const svg=$("bwSheetShape").querySelector("svg");try{svg&&svg.setCurrentTime(0)}catch(e){} // dot and count start together
  const pat=bwPattern(x),T=pat.reduce((a,p)=>a+p[1],0);
  prev={pat,T,t0:performance.now(),sound:!!sound,until:Math.min(Math.max(2*T,16),30),last:-1,rot:{in:0,out:0},tick:0};
  if(sound){ac();if(prefs.voice&&prefs.bwVoice)loadClips([...new Set(pat.map(p=>p[2]).flatMap(k=>k==="in"||k==="out"?["a","b","c"].map(v=>`common-${k}_${v}`):[bwCueId(k,{})]))])}
  prev.timer=setInterval(bwPrevTick,100);bwPrevTick()}
function bwPrevTick(){const p=prev;if(!p)return;const t=(performance.now()-p.t0)/1000;let x=t%p.T,k=0;
  while(k<p.pat.length-1&&x>=p.pat[k][1]){x-=p.pat[k][1];k++}
  const ph=p.pat[k],idx=Math.floor(t/p.T)*100+k,n=p.pat.length>1?Math.max(1,Math.ceil(ph[1]-x)):"";
  const html=`${esc(ph[3])}${n?`<b>${n}</b>`:""}`;if($("bwPrevCue").innerHTML!==html)$("bwPrevCue").innerHTML=html;
  if(p.sound&&t>=p.until){p.sound=false;bwPrevBtn()}
  if(idx!==p.last){p.last=idx;bwPrevPhase(ph);if(p.sound){tone(ph[0],ph[1]);if(prefs.voice&&prefs.bwVoice){const id=bwCueFor(p.pat,k,p.rot);if(id)playClip(id)}}}
  if(p.sound&&ph[0]==="pump"&&prefs.tones){p.tick+=.1;if(p.tick>=.9){p.tick=0;tone("tick")}}
  bwPrevBtn()}
// The preview panel swells on the in-breath and settles on the out-breath, and the cue pops on each new phase.
function bwPrevPhase(ph){const v=document.querySelector("#bwSheet .bwSheetViz"),c=$("bwPrevCue");if(!v)return;
  v.style.setProperty("--phd",ph[1]+"s");v.dataset.ph=ph[0];c.classList.remove("pop");void c.offsetWidth;c.classList.add("pop")}
function bwPrevStop(){const v=document.querySelector("#bwSheet .bwSheetViz");if(v)delete v.dataset.ph;if(!prev)return;clearInterval(prev.timer);const had=prev.sound;prev=null;if(had)stopVoice()}
const SPK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/>';
function bwPrevBtn(){const on=!!(prev&&prev.sound),b=$("bwPrevBtn"),html=on?`${SPK}<path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/></svg>Stop sound`:`${SPK}<path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>Hear it`;
  if(b.innerHTML!==html){b.innerHTML=html;b.setAttribute("aria-pressed",on)}}
function bwControls(){const x=bwOpen;
  $("bwTimes").innerHTML=[3,5,10,15,20,30].filter(m=>m<=(x.max||30)).map(m=>`<button data-mins="${m}" aria-pressed="${m===bwMins}">${m}</button>`).join("");
  $("bwBegin").textContent=`Begin · ${bwMins} min`;
  $("bwVoiceOn").setAttribute("aria-pressed",prefs.bwVoice);$("bwVoiceOff").setAttribute("aria-pressed",!prefs.bwVoice)}
function bwStart(){bw=bwOpen;if($("bwSheet").open)$("bwSheet").close();document.documentElement.style.setProperty("--chakra",BW_C[bw.group]);
  // With guidance, the guru first explains the exercise (what it is, what it helps, how to do it), then guides the breath for a minute.
  const introId=`bw-${bw.id}-intro`,intro=prefs.bwVoice&&bw.intro,
    idur=intro?Math.ceil((CLIPS&&CLIPS.clips[introId]&&CLIPS.clips[introId].dur)||bw.intro.length/13)+2:0;
  segs=[...(intro?[{key:"intro",name:"How it works",dur:idur,lines:[[0,"intro"]],waitVoice:true}]:[]),
    {key:"breath",name:bw.name,dur:bwMins*60,lines:[],pattern:bwPattern(bw),paceNow:true,guideUntil:prefs.bwVoice?60:0}];
  $("sit").classList.add("bw");$("bwCue").hidden=true;begin()}
// The word, the count and the glow on the eyes-closed screen.
let bwAt=0;
function bwPhase(p,seg){bwAt=segElapsed;$("sit").dataset.ph=p[0];$("bwCue").hidden=false;$("bwWord").textContent=p[3];
  const g=document.querySelector(".sitDial .glow"),scale={in:1.3,out:.72}[p[0]];g.style.transitionDuration=p[1]+"s";
  if(scale)g.style.transform=`scale(${scale})`;else if(p[0]==="pump"||p[0]==="free")g.style.transform="scale(1)"}
function bwCount(p,seg){const n=seg.pattern.length>1?Math.max(1,Math.ceil(p[1]-(segElapsed-bwAt))):"";if($("bwNum").textContent!==String(n))$("bwNum").textContent=n}
function bwEnd(){if(!bw)return;bw=null;delete $("sit").dataset.ph;$("sit").classList.remove("bw");$("bwCue").hidden=true;const g=document.querySelector(".sitDial .glow");g.style.transform="";g.style.transitionDuration="";render()}
$("bwGoals").onclick=e=>{const b=e.target.closest("[data-goal]");if(!b)return;bwGoal=b.dataset.goal===bwGoal?"all":b.dataset.goal;
  document.querySelectorAll("#bwGoals button").forEach(x=>x.setAttribute("aria-pressed",x.dataset.goal===bwGoal));bwResults()};
$("bwSearch").oninput=e=>{bwQ=e.target.value;bwResults()};
$("bwClear").onclick=bwClearAll;
$("bwActive").onclick=e=>{const b=e.target.closest("[data-key]");if(!b)return;bwSel[b.dataset.key]=bwSel[b.dataset.key].filter(v=>v!==b.dataset.v);bwResults()};
$("bwList").onclick=e=>{const s=e.target.closest("[data-save]");if(s){bwToggleSave(s.dataset.save);return}const b=e.target.closest("[data-bw]");if(b)bwShow(b.dataset.bw)};
$("bwPickMore").onclick=()=>bwShow($("bwPick").dataset.bw);
$("bwPickGo").onclick=()=>{bwOpen=BW.find(x=>x.id===$("bwPick").dataset.bw);bwMins=+$("bwPick").dataset.mins;bwStart()};
$("bwSave").onclick=()=>bwToggleSave(bwOpen.id);
$("bwFilterBtn").onclick=()=>{bwFiltersDraw();$("bwFilters").showModal()};
$("bwFilterClose").onclick=$("bwFilterShow").onclick=()=>{$("bwFilters").close();bwResults()};
$("bwFilterReset").onclick=()=>{BW_SHEET.forEach(f=>bwSel[f.key]=[]);bwFiltersDraw()};
$("bwLevels").onclick=e=>{const b=e.target.closest("[data-v]");if(!b)return;const v=b.dataset.v,l=bwSel.level,i=l.indexOf(v);if(i<0)l.push(v);else l.splice(i,1);b.setAttribute("aria-pressed",i<0);bwResults()};
$("bwFilterGroups").onclick=e=>{const b=e.target.closest("[data-key]");if(!b)return;const k=b.dataset.key,v=b.dataset.v,i=bwSel[k].indexOf(v);if(i<0)bwSel[k].push(v);else bwSel[k].splice(i,1);bwFiltersDraw()};
$("bwClose").onclick=()=>$("bwSheet").close();
$("bwSheet").addEventListener("close",bwPrevStop);
$("bwPrevBtn").onclick=()=>{if(prev&&prev.sound){prev.sound=false;stopVoice();bwPrevBtn()}else if(bwOpen){$("bwSheetShape").innerHTML=bwShape(bwOpen,320,72,true);bwPreview(bwOpen,true)}};
$("bwTimes").onclick=e=>{const b=e.target.closest("[data-mins]");if(b){bwMins=+b.dataset.mins;bwControls()}};
$("bwVoiceOn").onclick=()=>{prefs.bwVoice=true;savePrefs();bwControls()};
$("bwVoiceOff").onclick=()=>{prefs.bwVoice=false;savePrefs();bwControls()};
$("bwBegin").onclick=bwStart;
/* ---------- menu drawer ---------- */
function renderRecent(){const h=histLoad(),out=[];
  for(const k of Object.keys(h).sort((a,b)=>dayNum(b)-dayNum(a))){for(const e of [...h[k]].reverse()){if(out.length<5)out.push([k,e])}if(out.length>=5)break}
  const day=k=>{const n=dayNum(dateKey())-dayNum(k);return n===0?"Today":n===1?"Yesterday":n<7?new Date(k.replace(/-/g,"/")).toLocaleDateString(undefined,{weekday:"long"}):new Date(k.replace(/-/g,"/")).toLocaleDateString(undefined,{day:"numeric",month:"short"})};
  $("recent").innerHTML=out.length?out.map(([k,e])=>`<div class="rec"><i style="--c:${pColor(e[0])}"></i><span><b>${esc(sitName(e))}</b><small>${day(k)}${e[1]?` · ${minLabel(e[1]*60)}`:""}</small></span></div>`).join(""):`<p class="note">Your sits will show here.</p>`}
function drawer(open){$("drawer").hidden=$("scrim").hidden=!open;$("menuBtn").setAttribute("aria-expanded",open);document.body.classList.toggle("drawerOpen",open);
  if(open){renderRecent();renderMe();document.querySelectorAll("#dNav button").forEach(b=>b.toggleAttribute("aria-current",!b.dataset.to&&b.dataset.go===document.body.dataset.page))}}
$("menuBtn").onclick=$("avatar").onclick=()=>drawer(true);
$("scrim").onclick=()=>drawer(false);
$("dNav").onclick=e=>{const b=e.target.closest("[data-go]");if(!b)return;drawer(false);go(b.dataset.go);if(b.dataset.to)$(b.dataset.to).scrollIntoView({block:"start"})};
$("who").onclick=()=>{drawer(false);go("settings");$("setName").focus()};
window.addEventListener("storage", event => {
  if (document.body.dataset.page === "calendar" && [togetherKey, "sp-hist", null].includes(event.key)) renderTogether();
});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("drawer").hidden)drawer(false)});
$("toast").onclick=()=>{$("toast").hidden=true;go("calendar");$("badgesCard").scrollIntoView({block:"start"})};
$("calPrev").onclick=()=>{calMonth.setMonth(calMonth.getMonth()-1);renderCal()};
$("calNext").onclick=()=>{calMonth.setMonth(calMonth.getMonth()+1);renderCal()};
$("calGrid").onclick=e=>{const b=e.target.closest(".cday");if(b){calSel=b.dataset.k;renderCal()}};
$("shareWeek").onclick=async()=>{const text=weekSummary();
  try{if(navigator.share){await navigator.share({text});return}}catch(e){if(e.name==="AbortError")return}
  try{await navigator.clipboard.writeText(text);$("shareWeek").textContent="Copied. Paste it to a friend";setTimeout(()=>$("shareWeek").textContent="Share my week",2500)}catch(e){}};
/* ---------- practice together ---------- */
const togetherKey = "sp-together";

function loadCommitment() {
  try {
    return JSON.parse(localStorage.getItem(togetherKey));
  } catch {
    return null;
  }
}

function saveCommitment(commitment) {
  try {
    if (commitment) localStorage.setItem(togetherKey, JSON.stringify(commitment));
    else localStorage.removeItem(togetherKey);
  } catch {
    $("togetherStatus").textContent = "Could not save on this device. Try again.";
    return;
  }
  $("togetherStatus").textContent = "";
  renderTogether();
}

function commitmentDates(commitment, today = new Date()) {
  const [year, month, day] = commitment.start.split("-").map(Number);
  const start = new Date(year, month - 1, day);
  const end = new Date(year, month - 1, day + commitment.days - 1);
  const keys = new Set();
  for (const date = new Date(start); date <= end && date <= today; date.setDate(date.getDate() + 1)) {
    keys.add(keyOf(date));
  }
  return { start, end, keys };
}

function renderTogether() {
  const commitment = loadCommitment();
  $("togetherForm").hidden = Boolean(commitment);
  $("togetherActive").hidden = !commitment;
  if (!commitment) return;

  const { start, end, keys } = commitmentDates(commitment);
  const today = dateKey();
  const trackingToday = keys.has(today);
  const history = histLoad();
  const personalDays = [...keys].filter(key => history[key]?.length).length;
  const partnerDays = commitment.checkIns.filter(key => keys.has(key)).length;
  const ranked = [["You", personalDays], [commitment.partner, partnerDays]].sort((a, b) => b[1] - a[1]);
  $("togetherRanks").replaceChildren(...ranked.map(([name, days]) => {
    const row = document.createElement("li");
    row.value = days === ranked[0][1] ? 1 : 2;
    row.textContent = `${name} · ${days} of ${commitment.days}`;
    return row;
  }));

  const dateLabel = date => date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  $("togetherPartnerName").textContent = `With ${commitment.partner}`;
  $("togetherDates").textContent = (commitment.days === 1 ? dateLabel(start) : `${dateLabel(start)} – ${dateLabel(end)}`)
    + (trackingToday ? "" : " · Finished");
  $("togetherLog").textContent = commitment.checkIns.includes(today)
    ? "Undo partner’s check-in"
    : "Log partner’s sit today";
  $("togetherLog").hidden = !trackingToday;
  $("togetherEnd").textContent = trackingToday ? "End commitment" : "Clear results";
}

$("togetherForm").onsubmit = event => {
  event.preventDefault();
  if (loadCommitment()) {
    renderTogether();
    return;
  }
  const partner = $("togetherPartner").value.trim();
  const duration = $("togetherDays");
  const days = Number(duration.value);
  if (!partner || !duration.value) {
    $("togetherStatus").textContent = "Enter a partner name and choose a duration.";
    return;
  }
  saveCommitment({ partner, days, start: dateKey(), checkIns: [] });
  if ($("togetherForm").hidden) event.target.reset();
};

$("togetherLog").onclick = () => {
  const commitment = loadCommitment();
  const today = dateKey();
  if (!commitment || !commitmentDates(commitment).keys.has(today)) {
    renderTogether();
    return;
  }
  const index = commitment.checkIns.indexOf(today);
  if (index >= 0) commitment.checkIns.splice(index, 1);
  else commitment.checkIns.push(today);
  saveCommitment(commitment);
};

$("togetherEnd").onclick = () => {
  if (loadCommitment() && confirm("Remove this commitment and its partner check-ins?")) saveCommitment(null);
};

/* ---------- pages: Home, Today, Calendar, Settings ---------- */
const PAGES={home:"pHome",breath:"pBreath",today:"pToday",calendar:"pCal",settings:"pSettings"};
function go(name){if(!PAGES[name])name="home";
  for(const [k,id] of Object.entries(PAGES))$(id).hidden=k!==name;
  document.querySelectorAll(".tabs button").forEach(b=>b.dataset.go===name?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"));
  document.body.dataset.page=name;
  if(name==="today")renderQuote();
  if(name==="breath")renderBreath();
  if(name==="calendar"){calMonth=new Date();calMonth.setDate(1);calSel=null;renderCal();renderKarma();renderTogether();window.PracticeCircleUI?.refresh()}
  if(name==="settings")renderSettings();
  if(name==="home")render();
  try{history.replaceState(null,"",name==="home"?location.pathname:"#"+name)}catch(e){}
  scrollTo(0,0)}
function openPageFromHash(){
  const target=location.hash.slice(1);
  go(target==="together"?"calendar":target);
  if(target==="together")$("together").scrollIntoView({block:"start"});
}
window.addEventListener("hashchange",()=>{if(DAYS.length&&!inSession)openPageFromHash()});
document.querySelector(".tabs").onclick=e=>{const b=e.target.closest("[data-go]");if(!b)return;if(b.dataset.go==="today")qOff=0;go(b.dataset.go)};

// Today: one quote and intention per day, the same for everyone on that date.
const THEME_C={Mindfulness:"#2f8f83",Courage:"#d0782a",Devotion:"#c25a86",Motivation:"#c2413a",Wisdom:"#5b54c9",Patience:"#3f7fb5",Surrender:"#4f7f9f",Compassion:"#c25a86",Gratitude:"#a8772f",Discipline:"#6a6f7a"};
let qOff=0; // days from today while browsing
function quoteFor(date){if(!QUOTES.length)return null;const n=Math.floor((Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()))/864e5);
  return QUOTES[((n*37)%QUOTES.length+QUOTES.length)%QUOTES.length]} // 37 is coprime with the list length, so themes interleave
function renderQuote(){const d=new Date();d.setDate(d.getDate()+qOff);const q=quoteFor(d);if(!q)return;
  $("qDate").textContent=qOff===0?d.toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long"}):
    `${qOff<0?"Earlier":"Coming up"} · ${d.toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long"})}`;
  $("pToday").querySelector("h1").textContent=qOff===0?"Today":qOff===-1?"Yesterday":qOff===1?"Tomorrow":d.toLocaleDateString(undefined,{weekday:"long"});
  $("pToday").style.setProperty("--q",THEME_C[q.theme]||"var(--chakra)");
  $("qTheme").textContent=q.theme;$("qText").textContent=q.quote;$("qBy").textContent=q.by;$("qIntent").textContent=q.intention;}
$("qPrev").onclick=()=>{qOff--;renderQuote()};
$("qNext").onclick=()=>{qOff++;renderQuote()};
$("qSit").onclick=()=>{qOff=0;go("home")};
// Read line breaks from the visible cards, including the selected day's theme.
// Encode synchronously so the iOS share sheet still has the original tap.
function todayPng(){
  const card=$("qCard"), note=$("qIntent").parentElement, pill=$("qTheme");
  const box=card.getBoundingClientRect(), pad=18, scale=3;
  const canvas=document.createElement("canvas");
  canvas.width=Math.ceil((box.width+2*pad)*scale);
  canvas.height=Math.ceil((note.getBoundingClientRect().bottom-box.top+2*pad)*scale);
  const ctx=canvas.getContext("2d"), css=el=>getComputedStyle(el);
  ctx.fillStyle=css(document.body).backgroundColor;
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.scale(scale,scale);
  ctx.translate(pad-box.left,pad-box.top);
  for(const el of [card,note,pill]){
    const r=el.getBoundingClientRect(), s=css(el);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(r.left,r.top,r.width,r.height,parseFloat(s.borderTopLeftRadius));
    if(el!==pill){ctx.shadowColor="rgba(0,0,0,.17)";ctx.shadowBlur=12*scale;ctx.shadowOffsetY=5*scale}
    ctx.fillStyle=s.backgroundColor;ctx.fill();ctx.shadowColor="transparent";
    if(el===card){
      ctx.clip();
      function glow(x,y,rx,ry,color,alpha){
        ctx.save();ctx.translate(r.left+r.width*x,r.top+r.height*y);
        ctx.scale(rx*r.width,ry*r.height);
        const g=ctx.createRadialGradient(0,0,0,0,0,1);
        g.addColorStop(0,color);g.addColorStop(1,"transparent");
        ctx.globalAlpha=alpha;ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();
      }
      if(card.closest('[data-theme="dark"]'))glow(.75,0,.795,1.061,"#39291e",1);
      else{
        const q=s.getPropertyValue("--q").trim();
        glow(0,1,.63,.49,q,.14);glow(1,0,.72,.48,q,.32);
      }
      if(parseFloat(s.borderTopWidth)){ctx.strokeStyle=s.borderTopColor;ctx.lineWidth=2;ctx.stroke()}
    }
    ctx.restore();
  }
  function font(s){
    ctx.font=s.fontStyle+" "+s.fontWeight+" "+s.fontSize+" "+s.fontFamily;
    ctx.letterSpacing=s.letterSpacing==="normal"?"0px":s.letterSpacing;
    ctx.fillStyle=s.color;ctx.globalAlpha=Number(s.opacity);
    ctx.textBaseline="middle";
  }
  for(const el of [pill,$("qText"),$("qBy"),note.querySelector(".label"),$("qIntent")]){
    const s=css(el), r=el.getBoundingClientRect(), range=document.createRange();
    const node=el.firstChild, lines=[];
    if(!node)continue;
    for(const match of node.data.matchAll(/\S+/g)){
      range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);
      const rect=range.getBoundingClientRect(), prev=lines.at(-1);
      if(prev&&Math.abs(prev.top-rect.top)<1)prev.end=range.endOffset;
      else lines.push({top:rect.top,x:rect.left,start:match.index,end:range.endOffset});
    }
    if(el.id==="qText"){
      font(getComputedStyle(el,"::before"));
      ctx.fillText("“",r.left,r.top+10+64*.3);
    }
    font(s);
    const h=parseFloat(s.lineHeight), bottom=r.bottom-parseFloat(s.paddingBottom);
    lines.forEach((line,i)=>{
      const prefix=el.id==="qBy"&&!i?"— ":"";
      ctx.fillText(prefix+node.data.slice(line.start,line.end),prefix?r.left:line.x,bottom-(lines.length-i-.5)*h);
    });
  }
  return canvas.toDataURL("image/png");
}
function saveTodayImage(url){
  const dialog=document.createElement("dialog"), image=new Image();
  const save=document.createElement("a"), close=document.createElement("button");
  dialog.style.cssText="margin:auto;width:min(92vw,460px);height:fit-content;max-height:95dvh;background:var(--bg);border-radius:20px;text-align:center;padding:14px";
  image.src=url;image.alt="Daily quote and intention";
  image.style.cssText="display:block;width:100%;max-height:72dvh;object-fit:contain";
  save.href=url;save.download="dhyana-today.png";save.textContent="Save image";
  save.style.cssText="color:inherit;margin-right:24px";
  close.className="share";close.textContent="Done";close.onclick=()=>dialog.close();
  dialog.append(image,save,close);document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();dialog.showModal();
}
$("qShare").onclick=async()=>{
  if(!$("qText").textContent)return;
  let url;
  try{
    url=todayPng();
    const bytes=Uint8Array.from(atob(url.split(",")[1]),c=>c.charCodeAt(0));
    const files=[new File([bytes],"dhyana-today.png",{type:"image/png"})];
    if(navigator.share&&(!navigator.canShare||navigator.canShare({files}))){
      await navigator.share({files});return;
    }
  }catch(e){
    if(e.name==="AbortError")return;
    if(!url){alert("Couldn’t create the card. Please try again.");return}
  }
  saveTodayImage(url);
};

// Settings: defaults for every practice.
const SETTLES=[5,10,20,30],GOALS=[0,1,2,3,4,5,6,7];
function renderSettings(){
  $("setTime").innerHTML=[`<button data-time="0" aria-pressed="${!prefs.defTime}">Each practice's own</button>`,
    ...TIMES.map(m=>`<button data-time="${m}" aria-pressed="${prefs.defTime===m}">${timeLabel(m)}</button>`)].join("");
  $("sGuided").setAttribute("aria-pressed",prefs.mode!=="silent");$("sSilent").setAttribute("aria-pressed",prefs.mode==="silent");
  $("setSettle").innerHTML=SETTLES.map(n=>`<button data-settle="${n}" aria-pressed="${SETTLE===n}">${n} sec</button>`).join("");
  $("setGoal").innerHTML=GOALS.map(n=>`<button data-goal="${n}" aria-pressed="${prefs.goal===n}">${n||"Off"}</button>`).join("");
  $("setGoalNote").textContent=prefs.goal?`${prefs.goal} day${prefs.goal>1?"s":""} a week. Your progress shows on Home and in Calendar.`:"No weekly goal. Home shows your streak.";
  document.querySelectorAll("#setTheme button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.theme===prefs.theme));
  $("setThemeNote").textContent=prefs.theme==="auto"?"Light from 6 am, dark from 6 pm.":prefs.theme==="dark"?"Dark all day.":"Light all day.";
  document.querySelectorAll("#setScene button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.scene===prefs.scene));
  $("setSceneNote").textContent=prefs.scene==="dark"?"A black screen that gives off almost no light.":prefs.scene==="guru"?"The little guru keeps you company every session.":"A pale sky with a different drawing each session.";
  if(document.activeElement!==$("setName"))$("setName").value=prefs.name||"";
  const ps=$("pastPractice"),keep=ps.value||prefs.practice;ps.innerHTML=["chakras",...ORDER,"breath"].map(id=>`<option value="${id}">${esc(pName(id))}</option>`).join("");ps.value=keep;
}
$("setTime").onclick=e=>{const b=e.target.closest("[data-time]");if(!b)return;prefs.defTime=+b.dataset.time;prefs.time={};savePrefs();
  $("setTime").querySelectorAll("button").forEach(option=>option.setAttribute("aria-pressed",String(option===b)));
}; // a new default applies everywhere
$("sGuided").onclick=()=>{prefs.mode="guided";savePrefs();renderSettings()};
$("sSilent").onclick=()=>{prefs.mode="silent";savePrefs();renderSettings()};
$("setSettle").onclick=e=>{const b=e.target.closest("[data-settle]");if(!b)return;prefs.settle=SETTLE=+b.dataset.settle;savePrefs();renderSettings()};
$("setGoal").onclick=e=>{const b=e.target.closest("[data-goal]");if(!b)return;prefs.goal=+b.dataset.goal;savePrefs();renderSettings();showCount()};
$("setTheme").onclick=e=>{const b=e.target.closest("[data-theme]");if(!b)return;prefs.theme=b.dataset.theme;savePrefs();applyTheme();renderSettings()};
$("setScene").onclick=e=>{const b=e.target.closest("[data-scene]");if(!b)return;prefs.scene=b.dataset.scene;savePrefs();renderSettings()};
$("setName").oninput=e=>{prefs.name=e.target.value.trim();savePrefs();renderMe()};
$("clearHist").onclick=()=>{if(!confirm("Clear your practice history? Your calendar, streak, karma, badges and cycle days start again from zero."))return;
  try{for(const k of Object.keys(localStorage))if(/^sp-(hist|prog-|\d)/.test(k))localStorage.removeItem(k);localStorage.setItem("sp-hist","{}")}catch(e){}
  showCount();alert("History cleared.")};
// Backup: every sp-* entry in one JSON file. Saved through the share sheet (Save to Files) where the phone offers it, else downloaded.
function backupWhen(){const t=localStorage.getItem("sp-backup-at");$("backupWhen").textContent=t?`Last backup: ${new Date(+t).toLocaleDateString(undefined,{day:"numeric",month:"long",year:"numeric"})}.`:"No backup saved yet."}
$("backupSave").onclick=async()=>{const data={};for(const k of Object.keys(localStorage))if(k.startsWith("sp-")&&k!=="sp-backup-at")data[k]=localStorage.getItem(k);
  const name=`dhyana-backup-${dateKey()}.json`,file=new File([JSON.stringify({app:"dhyana",saved:new Date().toISOString(),data})],name,{type:"application/json"});
  try{if(navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title:"Dhyana backup"});
    else{const a=document.createElement("a");a.href=URL.createObjectURL(file);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
    localStorage.setItem("sp-backup-at",Date.now());backupWhen();toast("Backup saved.")}catch(e){if(e&&e.name!=="AbortError")toast("Couldn't save the backup.")}};
$("backupLoad").onclick=()=>$("backupFile").click();
$("backupFile").onchange=async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;
  let b;try{b=JSON.parse(await f.text())}catch(err){}
  if(!b||b.app!=="dhyana"||!b.data){toast("That file isn't a Dhyana backup.");return}
  const days=Object.keys(JSON.parse(b.data["sp-hist"]||"{}")).length;
  if(!confirm(`Restore the backup from ${new Date(b.saved).toLocaleDateString()}? It has ${days} day${days===1?"":"s"} of practice. Sits from both are kept; settings come from the backup.`))return;
  const now=histLoad(),old=JSON.parse(b.data["sp-hist"]||"{}");
  for(const [k,v] of Object.entries(b.data))if(k.startsWith("sp-"))localStorage.setItem(k,v);
  for(const [day,list] of Object.entries(now)){const have=(old[day]=old[day]||[]).map(x=>JSON.stringify(x));list.forEach(x=>{if(!have.includes(JSON.stringify(x)))old[day].push(x)})}
  localStorage.setItem("sp-hist",JSON.stringify(old));toast("Backup restored.");setTimeout(()=>location.reload(),900)};
backupWhen();
$("pastForm").onsubmit=e=>{e.preventDefault();const d=new Date($("pastWhen").value),mins=+$("pastMins").value;
  if(isNaN(d)||d>new Date()){toast("Pick a date and time that has already passed.");return}
  addPast($("pastPractice").value,d,mins);showCount();$("pastWhen").value="";toast(`Added ${pName($("pastPractice").value)}.`)};
const setMode=m=>{prefs.mode=m;savePrefs();render()};
$("modeSel").onchange=e=>setMode(e.target.value);
// Timers stop when the phone locks, so pause cleanly instead of skipping ahead.
document.addEventListener("visibilitychange",()=>{if(document.hidden&&prev&&prev.sound){prev.sound=false;stopVoice()}if(document.hidden&&running)pause("Paused (screen locked or app left)");if(!document.hidden){applyTheme();greet();newDay()}});
// A home-screen app can stay open for days. When it comes back on a new day, move "today" on: the pool, the streak and the page.
let openDay=dateKey();
function newDay(){if(!DAYS.length||inSession||dateKey()===openDay)return;openDay=dateKey();
  const was=todayIdx;todayIdx=DAYS.findIndex(d=>d.dow===new Date().getDay());if(cur===was)cur=todayIdx;qOff=0;
  showCount();go(document.body.dataset.page)}

const getJSON=u=>fetch(u).then(r=>r.json());
Promise.all([
  getJSON("content/days.json"),
  getJSON("content/daily.json").catch(()=>[]),
  getJSON("content/practices.json").then(ids=>Promise.all(ids.map(id=>getJSON(`content/practices/${id}.json`).then(p=>({...p,id}))))).catch(()=>[]),
  fetch("audio/clips.json").then(r=>r.ok?r.json():null).catch(()=>null),
  getJSON("content/breathwork.json").catch(()=>[])
]).then(([data,daily,practices,clips,breaths])=>{
  BW=breaths;
  DATA=data;DAYS=data.days;SETTLE=prefs.settle||data.settleSeconds||10;QUOTES=daily;CLIPS=clips&&clips.clips?clips:null;
  practices.forEach(p=>PR[p.id]=p);ORDER=practices.map(p=>p.id);
  if(prefs.practice!=="chakras"&&!PR[prefs.practice])prefs.practice="chakras";
  todayIdx=DAYS.findIndex(d=>d.dow===new Date().getDay());cur=todayIdx;
  greet();showCount();syncToggles();openPageFromHash();
  hideSplash();
});
/* ---------- opening screen ---------- */
const splashAt=performance.now();
function hideSplash(){const el=$("splash"),wait=Math.max(0,900-(performance.now()-splashAt));
  setTimeout(()=>{el.classList.add("out");setTimeout(()=>el.hidden=true,500)},wait)}
if(!standalone&&/iPhone|iPad|iPod/.test(navigator.userAgent))$("install").classList.add("show");
if(!isApp&&"serviceWorker" in navigator)addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));

