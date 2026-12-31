/* Optional browser-level engagement. No account, practice, input or contact data is transmitted. */
(() => {
  'use strict';
  const app = document.currentScript?.dataset.app;
  if (!['house','studios'].includes(app) || !/^https:$/.test(location.protocol)) return;
  const endpoint = 'https://dhyana-engagement.delicatejay9.chatgpt.site/collect';
  const key = 'dhyana-engagement-v1';
  const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
  const tags = ['intro-tech','intro-design','intro-counsel','intro-teacher','intro-community','shared'];
  const params = new URLSearchParams(location.search);
  let enabled, visitor, session, last = Date.now(), section = 'home', source='direct', storageOK=true;
  const prefersPrivacy = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  try {
    if (params.get('analytics') === 'off') {localStorage.setItem(key+'-off','1');localStorage.removeItem(key+'-id');sessionStorage.removeItem(key+'-session');}
    if (params.get('analytics') === 'on' && !prefersPrivacy) localStorage.removeItem(key+'-off');
    enabled = !prefersPrivacy && localStorage.getItem(key+'-off') !== '1';
  } catch {storageOK=false;enabled=false;}
  function initialSource() {
    if (tags.includes(params.get('utm_source'))) return params.get('utm_source');
    if (!document.referrer) return 'direct';
    try {const u=new URL(document.referrer); if (u.origin===location.origin) return 'direct'; if (/(^|\.)(google|bing|duckduckgo)\.[a-z.]+$/i.test(u.hostname)) return 'search';} catch {}
    return 'other';
  }
  function sessionInfo() {
    const now=Date.now(); let prior;
    try {prior=JSON.parse(sessionStorage.getItem(key+'-session')||'null');} catch {}
    if(!prior||now-prior.last>1800000||!prior.id){prior={id:makeId(),last:now,source:initialSource()};}
    if (tags.includes(params.get('utm_source'))) prior.source=params.get('utm_source');
    prior.last=now;session=prior.id;source=prior.source;sessionStorage.setItem(key+'-session',JSON.stringify(prior));last=now;
  }
  function send(event) {
    if (!enabled || !storageOK || prefersPrivacy) return;
    try {
      visitor=localStorage.getItem(key+'-id');
      if(!visitor){visitor=makeId();localStorage.setItem(key+'-id',visitor);}
      sessionInfo();
      fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({app,id:makeId(),visitor,session,event,section,source}),keepalive:true}).catch(()=>{});
    } catch { /* Analytics must never interrupt the app. */ }
  }
  function housePage() {const p=location.hash.slice(1).split(/[?&/]/)[0]||'home';return ['home','visit','memberships','teachers','circles','rituals','community'].includes(p)?p:'other';}
  function studioPage(p) {return ['home','calendar','settings'].includes(p)?p:'explore';}
  function change(p) {if(p!==section){section=p;send('view');}}
  function setup() {
    const btn=document.getElementById('engagement-toggle');
    function paint(){if(btn){btn.textContent=enabled?'Disable anonymous usage analytics':'Enable anonymous usage analytics';btn.setAttribute('aria-pressed',String(enabled));if(prefersPrivacy||!storageOK){btn.textContent='Usage analytics disabled by browser privacy settings';btn.disabled=true;}}}
    paint();
    btn?.addEventListener('click',()=>{
      if(prefersPrivacy||!storageOK)return;
      try {enabled=!enabled;if(enabled){localStorage.removeItem(key+'-off');send('view');}else{localStorage.setItem(key+'-off','1');localStorage.removeItem(key+'-id');sessionStorage.removeItem(key+'-session');}paint();}catch{}
    });
    if(app==='house'){section=housePage();window.addEventListener('hashchange',()=>change(housePage()));}
    else document.addEventListener('click',evt=>{const nav=evt.target.closest?.('[data-go]');if(nav)change(studioPage(nav.dataset.go));},true);
    send('view');
    let visibleSince=document.visibilityState==='visible'?Date.now():null;
    document.addEventListener('visibilitychange',()=>{visibleSince=document.visibilityState==='visible'?Date.now():null;if(visibleSince&&Date.now()-last>1800000)send('view');});
    setInterval(()=>{if(document.visibilityState==='visible'&&visibleSince&&Date.now()-visibleSince>=12000)send('tick');},15000);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();
})();
