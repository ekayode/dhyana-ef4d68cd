/* Practice Circle: online sharing is OFF until explicitly enabled. */
(()=>{
 const section=$('practiceCircle');if(!section)return;
 const endpoint='https://dhyana-practice-circle.delicatejay9.chatgpt.site/api';
 const key='dhyana-circle-v1'; // separate from ordinary sp-* history backups
 let cfg={token:'',visibility:'private',name:'',pendingPrivate:false};
 try{const x=JSON.parse(localStorage.getItem(key)||'{}');if(/^[a-f0-9]{64}$/.test(x.token||'')&&['private','circle','public'].includes(x.visibility))cfg={...cfg,...x}}catch{}
 let period=1,metric='meditation',scope='',circles=[],generation=0,syncTimer,chain=Promise.resolve(),busy=false;
 const getScores=()=>{let logs=[];try{logs=JSON.parse(localStorage.getItem('sp-house-sessions')||'[]')}catch{}return PracticeCircleMetrics.totals(histLoad(),logs)};
 const status=s=>$('circleStatus').textContent=s;
 const save=()=>localStorage.setItem(key,JSON.stringify(cfg));
 const token=()=>{if(!cfg.token){cfg.token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');save()}return cfg.token};
 async function api(data){
  const headers={'Content-Type':'application/json'};if(cfg.token)headers.Authorization='Bearer '+cfg.token;
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
  try{const res=await fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',headers,body:JSON.stringify(data),signal:ctl.signal});const j=await res.json();if(!res.ok){const err=Error(j.error||'Unable to connect');err.status=res.status;throw err}return j}
  finally{clearTimeout(timer)}
 }
 const serial=fn=>{const next=chain.catch(()=>{}).then(fn);chain=next;return next};
 function controls(){
  $('circleVisibility').value=cfg.pendingPrivate?'private':cfg.visibility;$('circleName').value=cfg.name||'';
  $('circleName').disabled=$('circleVisibility').value==='private';
  $('circlePrivacyLabel').textContent=cfg.pendingPrivate?'Privacy pending':({private:'Private',circle:'Circle only',public:'Public'})[cfg.visibility];
  $('circleDelete').hidden=!cfg.token;
 }
 function setBusy(v){busy=v;for(const id of ['circleSave','circleCreate','circleJoin','circleDelete','circleLeave','circleRotate'])$(id).disabled=v}
 function fillScopes(){
  const el=$('circleScope');el.replaceChildren(new Option('Community',''),...circles.map(c=>new Option(c.name,c.id)));
  if(scope&&!circles.some(c=>c.id===scope))scope='';el.value=scope;
  const c=circles.find(x=>x.id===scope);$('circleManage').hidden=!c;
  $('circleInvite').hidden=!c?.owner;$('circleInviteCode').value=c?.owner?c.invite:'';
  $('circleRotate').hidden=!c?.owner;$('circleLeave').textContent=c?.owner?'Close circle':'Leave circle';
 }
 async function fetchCircles(){
  if(!cfg.token){circles=[];fillScopes();return}
  try{circles=(await api({action:'circles'})).circles;fillScopes()}catch{/* keep prior selection, report inability to load only via board */}
 }
 function label(n){return metric==='meditation'?n+' min':metric==='yoga'?n+' '+(n===1?'class':'classes'):n+' '+(n===1?'day':'days')}
 async function board(){
  const gen=++generation,s=getScores()[period];$('circleOwn').textContent=label(s[metric]);
  $('circleRanks').replaceChildren();$('circleRank').textContent='';$('circleBoardNote').textContent='Loading live standings…';
  try{
   const data=await api({action:'board',metric,period:s.period,circle:scope||null});if(gen!==generation)return;
   $('circleBoardNote').textContent=data.rows.length?'Top 10 · Self-reported progress':'No shared progress yet.';
   let last=null,rank=0;
   data.rows.forEach((entry,i)=>{
    if(last!==entry.value)rank=i+1;last=entry.value;
    const li=document.createElement('li'),n=document.createElement('span'),name=document.createElement('span'),v=document.createElement('b');
    n.className='circleRankNo';n.textContent=rank;name.textContent=entry.name+(entry.you?' (you)':'');v.textContent=label(entry.value);li.append(n,name,v);
    if(entry.you)li.classList.add('circleYou');$('circleRanks').append(li);
   });
   if(data.mine)$('circleRank').textContent='Your rank: '+data.mine.rank;
  }catch{if(gen===generation)$('circleBoardNote').textContent='Live standings unavailable. Your own progress is still shown.'}
 }
 async function share(visibility,name){
  token();await api({action:'profile',visibility,name:visibility==='private'?'':name,scores:visibility==='private'?undefined:getScores()});
  cfg.visibility=visibility;cfg.name=visibility==='private'?'':name;cfg.pendingPrivate=false;save();controls();
 }
 function schedule(){
  if(cfg.visibility==='private'&&!cfg.pendingPrivate)return;
  clearTimeout(syncTimer);
  syncTimer=setTimeout(()=>{
   serial(async()=>{
    if(busy)return;
    if(cfg.pendingPrivate){await share('private','');status('Your progress is private.')}
    else if(cfg.visibility!=='private')await api({action:'profile',visibility:cfg.visibility,name:cfg.name,scores:getScores()});
   }).then(()=>{if(!section.closest('main').hidden)board()}).catch(()=>{if(cfg.pendingPrivate)status('Privacy change not confirmed. Reconnect to remove your shared progress.')});
  },400);
 }
 $('circleFilterPeriod').onclick=e=>{const b=e.target.closest('button[data-period]');if(!b)return;period=+b.dataset.period;for(const x of e.currentTarget.children)x.setAttribute('aria-pressed',String(x===b));board()};
 $('circleFilterMetric').onclick=e=>{const b=e.target.closest('button[data-metric]');if(!b)return;metric=b.dataset.metric;for(const x of e.currentTarget.children)x.setAttribute('aria-pressed',String(x===b));board()};
 $('circleScope').onchange=e=>{scope=e.target.value;fillScopes();board()};
 $('circleVisibility').onchange=e=>{$('circleName').disabled=e.target.value==='private';if(e.target.value!=='private'&&!$('circleName').value)$('circleName').value=prefs.name||''};
 $('circlePrivacyForm').onsubmit=async e=>{
  e.preventDefault();if(busy)return;const visibility=$('circleVisibility').value,name=$('circleName').value.trim();
  if(visibility!=='private'&&!name){status('Enter a display name.');return}
  if(visibility==='private'&&!cfg.token){controls();status('Your progress is private.');return}
  setBusy(true);clearTimeout(syncTimer);status('Saving privacy…');
  try{
   if(visibility==='private'){cfg.pendingPrivate=true;save()}
   await serial(()=>share(visibility,name));
   status(visibility==='private'?'Your shared name and totals have been removed.':'Sharing settings saved.');await fetchCircles();board();
  }catch{cfg.pendingPrivate=!!cfg.token;try{save()}catch{}status('Change not confirmed. Reconnect and save again; we will attempt to make your profile private.');controls()}
  finally{setBusy(false)}
 };
 async function ensureProfile(){
  if(!cfg.token){await share('private','');return}
  try{await api({action:'circles'})}catch(e){if(e.status===403)await share('private','');else throw e}
 }
 async function manage(action,data,success){
  if(busy)return;setBusy(true);status('Connecting…');
  try{const result=await serial(async()=>{if(action==='create'||action==='join')await ensureProfile();return api({action,...data})});if(result.id)scope=result.id;
   await fetchCircles();board();status(success);
  }catch(e){status(e.message==='Failed to fetch'?'Unable to connect. Try again when online.':e.message||'Unable to connect.')}
  finally{setBusy(false)}
 }
 $('circleCreateForm').onsubmit=e=>{e.preventDefault();const name=$('circleNewName').value.trim();if(name)manage('create',{name},'Circle created. Invite friends with the private code.')};
 $('circleJoinForm').onsubmit=e=>{e.preventDefault();const invite=$('circleJoinCode').value.trim().toLowerCase();if(invite)manage('join',{invite},'You joined the circle.')};
 $('circleLeave').onclick=()=>{const c=circles.find(x=>x.id===scope);if(c&&confirm(c.owner?'Close this circle for every member?':'Leave this circle?'))manage('leave',{circle:scope},c.owner?'Circle closed.':'Circle left.')};
 $('circleRotate').onclick=()=>{if(confirm('Replace the old invitation code? Existing members stay in the circle.'))manage('rotate',{circle:scope},'Invitation code replaced.')};
 $('circleCopyInvite').onclick=async()=>{const code=$('circleInviteCode').value;if(!code)return;try{await navigator.clipboard.writeText(code);status('Invitation copied. Share only with people you want in this circle.')}catch{$('circleInviteCode').focus();$('circleInviteCode').select();status('Select and copy the code.')}};
 $('circleDelete').onclick=async()=>{
  if(busy||!confirm('Delete your online profile, scores and memberships? Circles you own will close. Device history stays.'))return;
  setBusy(true);clearTimeout(syncTimer);
  try{cfg.pendingPrivate=true;save();await serial(()=>api({action:'delete'}));localStorage.removeItem(key);cfg={token:'',visibility:'private',name:'',pendingPrivate:false};circles=[];scope='';fillScopes();controls();board();status('Online profile deleted. Your history is unchanged.')}
  catch{controls();status('Deletion was not confirmed. Reconnect and try again.')}
  finally{setBusy(false)}
 };
 controls();fillScopes();
 window.PracticeCircleUI={schedule,refresh:async()=>{await fetchCircles();board();schedule()}};
 window.addEventListener('online',()=>{schedule();if(!section.closest('main').hidden)window.PracticeCircleUI.refresh()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){schedule();if(!section.closest('main').hidden)window.PracticeCircleUI.refresh()}});
})();
