/* Pure, shared session context. No DOM, network, storage or audio dependencies. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GuruContext = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Local device time, not UTC. Night starts at 21:00, including after midnight.
  function periodAt(date = new Date()) {
    const h = date.getHours();
    return h < 5 ? 'night' : h < 11 ? 'morning' : h < 14 ? 'midday' : h < 18 ? 'afternoon' : h < 21 ? 'evening' : 'night';
  }
  // A stable daily temperament, sampled across the calendar: predominantly joyful,
  // with quieter and more encouraging days. The voice recordings never change speaker.
  function toneAt(date = new Date()) {
    const key = `${date.getFullYear()}-${date.getMonth()+1}-${date.getDate()}`;
    let hash = 2166136261;
    for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    const bucket = (hash >>> 0) % 100;
    return bucket < 65 ? 'joyful' : bucket < 85 ? 'neutral' : 'encouraging';
  }
  const settle = {
    joyful: [1,2,3,6,11,12,13], neutral: [5,7,8,9,10], encouraging: [3,6,9,10,13]
  };
  const greeting = {
    morning: {joyful:[1,2,4],neutral:[3],encouraging:[1,3]},
    midday: {joyful:[1,2],neutral:[3],encouraging:[1,2]},
    afternoon: {joyful:[1,3],neutral:[2],encouraging:[1,3]},
    evening: {joyful:[2,4],neutral:[1,3],encouraging:[2,3]},
    night: {joyful:[1,3],neutral:[2,3],encouraging:[2,3]}
  };
  const bye = {
    morning: {joyful:[2,1],neutral:[1],encouraging:[2]},
    midday: {joyful:[1,2],neutral:[2],encouraging:[1]},
    afternoon: {joyful:[1,2],neutral:[1],encouraging:[2]},
    evening: {joyful:[1,2],neutral:[1],encouraging:[2]},
    night: {joyful:[1,2],neutral:[1],encouraging:[2]}
  };
  function contextAt(date = new Date()) { return {period: periodAt(date), tone: toneAt(date)}; }
  function candidates(kind, {period, tone}) {
    if (kind === 'settle') return settle[tone].map(n => `common-settle${n===1?'':`_${n}`}`);
    const table = kind === 'greeting' ? greeting : bye;
    const prefix = kind === 'greeting' ? 'tod_' : 'bye_';
    return table[period][tone].map(n => `common-${prefix}${period}${n===1?'':`__${n}`}`);
  }
  function choose(kind, context, {available = () => true, recent = [], random = Math.random} = {}) {
    const preferred = candidates(kind, context).filter(available);
    const all = [...new Set(['joyful','neutral','encouraging'].flatMap(tone => candidates(kind,{...context,tone})))].filter(available);
    const pool = preferred.length ? preferred : all;
    const fresh = pool.filter(id => !recent.includes(id));
    const options = fresh.length ? fresh : pool;
    return options.length ? options[Math.floor(random()*options.length)] : null;
  }
  function allowsDayIntention(period) { return period === 'morning'; }
  function isWindingDown(period) { return period === 'evening' || period === 'night'; }
  // Late practice seals must not give homework meant for earlier in the day.
  function lateLine(practice, key, period) {
    if (!isWindingDown(period)) return null;
    if ((practice === 'chakras' && key === 'seal') || (practice === 'kriya' && key === 'complete')) return 'common-complete__3';
    if (practice === 'metta' && key === 'close') return 'common-seal_intro__2';
    return null;
  }
  function displayText(text) { return (text || '').replace(/\[[^\]]*\]/g,'').replace(/\.\.\./g,'…').replace(/\s+/g,' ').trim(); }
  return {periodAt,toneAt,contextAt,candidates,choose,allowsDayIntention,isWindingDown,lateLine,displayText};
});
