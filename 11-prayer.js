/* ============================================================
   Zamzam v44 - prayer times screen (#prayer)
   Times: AlAdhan API (https://aladhan.com), calculated for the user's own
   location. Cached in localStorage so the screen works offline.

   v44 adds an OPT-IN automatic location refresh (off by default, per device):
   when it is on and the browser already allows location, the app re-detects
   the place every time it is opened (at most once per 10 minutes), updates
   the prayer times, and re-syncs the prayer reminders if they are enabled.
   Nothing changes for anyone who does not turn it on.
   Classic script, no dependencies.
   ============================================================ */
(function(){
'use strict';
const {store, h, ic, toast, esc} = window.ZAMZ;
const ADHAN_ENABLED = true;            // flips to true only after Mariam approves the recording
const ADHAN_SRC = 'audio/adhan.mp3';
const PRAYER_API = 'https://api.aladhan.com/v1';
const PRAYER_METHODS = [
  {id:5,  name:'الهيئة المصرية العامة للمساحة'},
  {id:4,  name:'أم القرى (مكة المكرمة)'},
  {id:3,  name:'رابطة العالم الإسلامي'},
  {id:2,  name:'أمريكا الشمالية (ISNA)'},
  {id:8,  name:'منطقة الخليج'},
  {id:9,  name:'الكويت'},
  {id:10, name:'قطر'},
  {id:13, name:'رئاسة الشؤون الدينية - تركيا'},
  {id:1,  name:'جامعة العلوم الإسلامية - كراتشي'}
];
const PRAYER_ROWS = [
  ['Fajr','الفجر'],['Sunrise','الشروق'],['Dhuhr','الظهر'],['Asr','العصر'],['Maghrib','المغرب'],['Isha','العشاء']
];
let _prayerTick = null;

/* ---- automatic location refresh (v44) ---- */
const AUTO_KEY = 'auto-loc';          // per-device opt-in, default OFF
const LOCMETA_KEY = 'loc-meta';       // {src:'auto'|'geo'|'manual', at, lastAutoAt, perm}
const GEO_OK_KEY = 'geo-ok';          // last time geolocation actually worked
const PREFS_PENDING_KEY = 'prefs-pending';
const AUTO_MIN_MS = 10*60*1000;       // at most one silent check per 10 minutes
const MOVE_KM = 3;                    // ignore GPS jitter under 3 km
/* small built-in city table so the place can be named offline, with no extra
   network call. Used only for the label; the times still come from the coords. */
const CITIES = [
  ['جدة',21.4858,39.1925],['مكة المكرمة',21.3891,39.8579],['المدينة المنورة',24.5247,39.5692],
  ['الرياض',24.7136,46.6753],['الدمام',26.4207,50.0888],['الخبر',26.2794,50.2083],
  ['الطائف',21.2703,40.4158],['أبها',18.2164,42.5053],['تبوك',28.3835,36.5662],
  ['بريدة',26.3260,43.9750],['حائل',27.5114,41.7208],['جيزان',16.8892,42.5511],
  ['نجران',17.4917,44.1322],['ينبع',24.0895,38.0618],['الهفوف',25.3833,49.5833],
  ['الجبيل',27.0174,49.6225],['الخرج',24.1483,47.3050],['سكاكا',29.9697,40.2064],
  ['القاهرة',30.0444,31.2357],['الجيزة',30.0131,31.2089],['الإسكندرية',31.2001,29.9187],
  ['حلوان',29.8414,31.3008],['المعادي',29.9602,31.2569],['طنطا',30.7885,31.0019],
  ['المنصورة',31.0409,31.3785],['الزقازيق',30.5877,31.5020],['دمياط',31.4165,31.8133],
  ['بورسعيد',31.2653,32.3019],['الإسماعيلية',30.5965,32.2715],['السويس',29.9668,32.5498],
  ['الفيوم',29.3084,30.8428],['بني سويف',29.0661,31.0994],['المنيا',28.1099,30.7503],
  ['أسيوط',27.1809,31.1837],['سوهاج',26.5591,31.6957],['قنا',26.1551,32.7160],
  ['الأقصر',25.6872,32.6396],['أسوان',24.0889,32.8998],['الغردقة',27.2579,33.8116],
  ['شرم الشيخ',27.9158,34.3300],['مرسى مطروح',31.3543,27.2373],
  ['دبي',25.2048,55.2708],['أبوظبي',24.4539,54.3773],['الدوحة',25.2854,51.5310],
  ['الكويت',29.3759,47.9774],['المنامة',26.2285,50.5860],['مسقط',23.5880,58.3829],
  ['عمّان',31.9539,35.9106],['بيروت',33.8938,35.5018],['الخرطوم',15.5007,32.5599]
];

function pAr(n){ return String(n).replace(/\d/g, d=>'٠١٢٣٤٥٦٧٨٩'[d]); }
function pMethodName(id){ const m = PRAYER_METHODS.find(x=>x.id===id); return m? m.name : ('طريقة رقم '+id); }
function pDefaultMethod(loc){
  const c = (loc.country||'').trim().toLowerCase();
  if(/egypt|مصر/.test(c)) return 5;
  if(/saudi|السعود/.test(c)) return 4;
  if(/kuwait|الكويت/.test(c)) return 9;
  if(/qatar|قطر/.test(c)) return 10;
  if(/emirates|uae|الإمارات|الامارات|bahrain|البحرين|oman|عمان/.test(c)) return 8;
  if(/turkey|türkiye|تركيا/.test(c)) return 13;
  if(/united states|usa|canada|كندا|أمريكا|امريكا/.test(c)) return 2;
  if(loc.lat!=null && loc.lon!=null){
    if(loc.lat>=22 && loc.lat<=31.8 && loc.lon>=24.6 && loc.lon<=36.9) return 5;     // Egypt
    if(loc.lat>=16 && loc.lat<=32 && loc.lon>=34.5 && loc.lon<=55.7) return 4;       // Saudi Arabia
  }
  return 3;
}
function pGetLoc(){
  let loc = store.get('prayer-loc', null);
  if(!loc){
    const pp = store.get('prayer-prefs', null);      // location already saved for prayer reminders
    if(pp && ((pp.lat!=null && pp.lon!=null) || (pp.city && pp.country))){
      loc = {lat:pp.lat, lon:pp.lon, city:pp.city||'', country:pp.country||''};
    }
  }
  if(loc && !loc.method) loc.method = pDefaultMethod(loc);
  return loc;
}
function pKey(loc){
  return (loc.lat!=null && loc.lon!=null ? loc.lat+','+loc.lon : (loc.city+'|'+loc.country).toLowerCase()) + '|m' + loc.method;
}
function pCalUrl(loc, y, m){
  if(loc.lat!=null && loc.lon!=null) return `${PRAYER_API}/calendar/${y}/${m}?latitude=${loc.lat}&longitude=${loc.lon}&method=${loc.method}`;
  return `${PRAYER_API}/calendarByCity/${y}/${m}?city=${encodeURIComponent(loc.city)}&country=${encodeURIComponent(loc.country)}&method=${loc.method}`;
}
// returns array of day objects for (y, m) or null. Uses cache when offline.
async function pGetMonth(loc, y, m){
  const ck = 'prayer-cal:'+pKey(loc)+':'+y+'-'+m;
  const cached = store.get(ck, null);
  if(cached && cached.fetched && (Date.now()-cached.fetched) < 20*864e5) return cached.days;
  try{
    const res = await fetch(pCalUrl(loc, y, m));
    if(res.ok){
      const j = await res.json();
      if(j && j.code===200 && Array.isArray(j.data)){
        const days = j.data.map(d=>({
          g: d.date.gregorian.date,                     // DD-MM-YYYY
          t: Object.fromEntries(PRAYER_ROWS.map(([k])=>[k, String(d.timings[k]).slice(0,5)])),
          h: d.date.hijri.day+' '+d.date.hijri.month.ar+' '+d.date.hijri.year,
          tz: d.meta && d.meta.timezone
        }));
        // drop older cached months for the same place (keep storage small)
        try{ Object.keys(localStorage).filter(k=>k.startsWith('zamzam-prayer-cal:') ).forEach(k=>{ const o=JSON.parse(localStorage.getItem(k)||'{}'); if(o.fetched && Date.now()-o.fetched>45*864e5) localStorage.removeItem(k); }); }catch(e){}
        store.set(ck, {fetched: Date.now(), days});
        return days;
      }
    }
  }catch(e){}
  return cached? cached.days : null;
}
function pNowIn(tz){
  try{
    const parts = new Intl.DateTimeFormat('en-GB',{timeZone:tz||undefined,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).formatToParts(new Date());
    const o = {}; parts.forEach(p=>{ o[p.type]=p.value; });
    return {key: o.day+'-'+o.month+'-'+o.year, sec: (+o.hour%24)*3600 + (+o.minute)*60 + (+o.second), y:+o.year, m:+o.month, d:+o.day};
  }catch(e){
    const d = new Date();
    return {key: String(d.getDate()).padStart(2,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+d.getFullYear(), sec: d.getHours()*3600+d.getMinutes()*60+d.getSeconds(), y:d.getFullYear(), m:d.getMonth()+1, d:d.getDate()};
  }
}
function pTimeSec(hhmm){ const [h,m] = hhmm.split(':').map(Number); return h*3600+m*60; }
function pFmt12(hhmm){
  const [h,m] = hhmm.split(':').map(Number);
  const ap = h>=12? 'م' : 'ص'; const hh = (h%12)||12;
  return pAr(hh)+':'+pAr(String(m).padStart(2,'0'))+' '+ap;
}
function pCountdown(sec){
  sec = Math.max(0, sec); const h = Math.floor(sec/3600), m = Math.floor(sec%3600/60), s = sec%60;
  return pAr(String(h).padStart(2,'0'))+':'+pAr(String(m).padStart(2,'0'))+':'+pAr(String(s).padStart(2,'0'));
}
function pAddDay(y,m,d,n){ const dt = new Date(Date.UTC(y,m-1,d+n)); return {y:dt.getUTCFullYear(), m:dt.getUTCMonth()+1, d:dt.getUTCDate()}; }

/* ---------- place label + automatic refresh helpers ---------- */
function pMeta(){ return store.get(LOCMETA_KEY, null) || {}; }
function pMergeMeta(o){ store.set(LOCMETA_KEY, Object.assign({}, pMeta(), o)); }
function pDistKm(lat1,lon1,lat2,lon2){
  const R=6371, rad=Math.PI/180;
  const dLat=(lat2-lat1)*rad, dLon=(lon2-lon1)*rad;
  const a=Math.sin(dLat/2)**2 + Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.sqrt(a));
}
function pNearestCity(lat, lon, maxKm){
  if(lat==null || lon==null) return null;
  let best=null, bd=1e9;
  CITIES.forEach(c=>{ const d=pDistKm(lat,lon,c[1],c[2]); if(d<bd){ bd=d; best=c[0]; } });
  return (best && bd <= (maxKm||100)) ? {name:best, km:Math.round(bd)} : null;
}
function pWhen(ts){
  if(!ts) return '';
  const d = new Date(ts), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yest = new Date(now.getTime()-864e5).toDateString() === d.toDateString();
  const hm = pFmt12(String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'));
  if(sameDay) return 'النهارده '+hm;
  if(yest) return 'امبارح '+hm;
  return pAr(d.getDate())+'/'+pAr(d.getMonth()+1)+' '+hm;
}
/* what the card shows as the place: never claim "current location" for a
   place that was detected days ago and never refreshed. */
function pLocLabel(loc){
  if(!loc) return '';
  if(loc.city) return loc.city + (loc.country? '، '+loc.country : '');
  const near = pNearestCity(loc.lat, loc.lon, 100);
  return near? near.name : 'مكان محدد من الجهاز';
}
function pLocSub(loc){
  const m = pMeta();
  const bits = [];
  if(m.at) bits.push('آخر تحديث: '+pWhen(m.at));
  if(m.src==='auto') bits.push('تحديد تلقائي');
  else if(m.src==='geo') bits.push('من زرار «استخدم موقعي»');
  else if(m.src==='manual') bits.push('كتبتيه بنفسك');
  if(loc && loc.lat==null && loc.city) return bits.join(' · ');
  if(m.perm==='denied') bits.push('إذن الموقع مقفول');
  return bits.join(' · ');
}
function pAutoOn(){ return store.get(AUTO_KEY, false) === true; }
function pSetAuto(on){ store.set(AUTO_KEY, !!on); }
function pPermState(){
  return new Promise(res=>{
    let settled = false;
    const done = v=>{ if(!settled){ settled=true; res(v); } };
    setTimeout(()=>done('unknown'), 3000);
    try{
      if(navigator.permissions && navigator.permissions.query){
        navigator.permissions.query({name:'geolocation'}).then(s=>done((s && s.state) || 'unknown')).catch(()=>done('unknown'));
        return;
      }
    }catch(e){}
    done('unknown');
  });
}
function pGeoOnce(){
  return new Promise(res=>{
    if(!navigator.geolocation) return res({err:'unsupported'});
    let done = false;
    const finish = v=>{ if(!done){ done=true; res(v); } };
    const to = setTimeout(()=>finish({err:'timeout'}), 13000);
    try{
      navigator.geolocation.getCurrentPosition(
        pos=>{ clearTimeout(to); finish({lat:+pos.coords.latitude.toFixed(4), lon:+pos.coords.longitude.toFixed(4)}); },
        err=>{ clearTimeout(to); const c = err && err.code; finish({err: c===1? 'denied' : (c===3? 'timeout':'unavailable')}); },
        {timeout:12000, maximumAge:5*60*1000, enableHighAccuracy:false}
      );
    }catch(e){ clearTimeout(to); finish({err:'unsupported'}); }
  });
}
/* Commit a place only when its times can actually be loaded, so an offline
   moment never leaves the screen with a place and no times. */
async function pCommitLoc(nl, src){
  if(!nl.method) nl.method = pDefaultMethod(nl);
  const now = new Date();
  const days = await pGetMonth(nl, now.getFullYear(), now.getMonth()+1);
  if(!days) return {ok:false, reason:'offline'};
  if(days[0] && days[0].tz) nl.tz = days[0].tz;
  store.set('prayer-loc', nl);
  store.set(LOCMETA_KEY, {src, at: Date.now(), lastAutoAt: src==='auto'? Date.now() : (pMeta().lastAutoAt||0), perm: pMeta().perm||'', check:''});
  renderPrayerBody(nl);
  const sync = await pSyncReminders(nl);
  return {ok:true, sync};
}
/* If prayer reminders are enabled on this device, move them to the new place
   too. Otherwise the times on screen would say Jeddah while the notifications
   still fired for Cairo. */
async function pSyncReminders(loc){
  const P = window.ZamzamPush;
  if(!P || !P.savePrayerPrefs || !loc) return {skipped:true};
  const pp = store.get('prayer-prefs', null) || {};
  const anyPrayer = !!(pp.prayers && Object.keys(pp.prayers).some(k=>pp.prayers[k]));
  if(!store.get('adhan-on', false) && !anyPrayer) return {skipped:true};
  const body = {
    prayers: (pp.prayers && anyPrayer)? pp.prayers : {fajr:true,dhuhr:true,asr:true,maghrib:true,isha:true},
    method: loc.method,
    timezone: loc.tz || (Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo')
  };
  if(loc.lat!=null && loc.lon!=null){ body.lat = loc.lat; body.lon = loc.lon; }
  else { body.city = loc.city; body.country = loc.country; }
  if(pp.dailyReminder === false) body.dailyReminder = false;
  try{
    const r = await P.savePrayerPrefs(body);
    if(r && r.status === 'saved'){
      pp.lat = loc.lat; pp.lon = loc.lon; pp.city = loc.city; pp.country = loc.country;
      store.set('prayer-prefs', pp); store.set(PREFS_PENDING_KEY, false);
      return {ok:true};
    }
    store.set(PREFS_PENDING_KEY, true);
    return {ok:false, status:(r && r.status) || 'error'};
  }catch(e){ store.set(PREFS_PENDING_KEY, true); return {ok:false, error:'network'}; }
}
/* The automatic check itself: only runs when the person turned it on. */
let _autoBusy = false;
async function pAutoRefresh(reason){
  if(_autoBusy || !pAutoOn()) return;
  const m = pMeta();
  if(reason !== 'force' && m.lastAutoAt && (Date.now()-m.lastAutoAt) < AUTO_MIN_MS) return;
  _autoBusy = true;
  try{
    const perm = await pPermState();
    if(perm === 'denied'){ pMergeMeta({perm:'denied'}); return; }
    const hadFix = !!store.get(GEO_OK_KEY, 0);
    if(perm !== 'granted' && !hadFix) return;   // never nag people who never allowed it
    const g = await pGeoOnce();
    if(g.err){
      if(g.err === 'denied') pMergeMeta({perm:'denied'});
      pMergeMeta({lastAutoAt: Date.now(), check: g.err === 'denied'? '' : 'failed'});
      return;
    }
    store.set(GEO_OK_KEY, Date.now());
    const cur = pGetLoc();
    const moved = !cur || cur.lat==null || cur.lon==null || pDistKm(cur.lat, cur.lon, g.lat, g.lon) > MOVE_KM;
    if(!moved){
      pMergeMeta({src:'auto', at: (m.at || Date.now()), lastAutoAt: Date.now(), perm:'granted', check:''});
      return;
    }
    const keepMethod = !!(cur && cur.methodManual);
    const nl = {lat:g.lat, lon:g.lon, city:'', country:'', method: keepMethod? cur.method : pDefaultMethod({lat:g.lat, lon:g.lon})};
    if(keepMethod) nl.methodManual = true;
    const r = await pCommitLoc(nl, 'auto');
    pMergeMeta({lastAutoAt: Date.now(), perm:'granted', moved: !!r.ok, reason: r.reason || '',
                check: r.ok? '' : (r.reason === 'offline'? 'offline' : 'failed')});
    if(r.ok && location.hash.replace('#','') === 'prayer') renderPrayer();
  } finally { _autoBusy = false; }
}

function renderPrayer(){
  const loc = pGetLoc();
  const auto = pAutoOn();
  const meta = pMeta();
  const autoDenied = auto && meta.perm==='denied';
  const autoLabel = autoDenied? 'التحديد التلقائي (محتاج إذن)' : (auto? 'التحديد التلقائي شغال ✓' : 'شغّل التحديد التلقائي');
  const autoHint = meta.perm==='denied'
    ? 'إذن الموقع مقفول للتطبيق. فعّله من إعدادات الآيفون: الخصوصية ← خدمات الموقع ← سفاري (أو تطبيق زمزم) ← أثناء استخدام التطبيق.'
    : (auto? 'شغال: كل مرة تفتح التطبيق بيتأكد من مكانك ويظبط المواعيد لو اتغيرت. مش بيشتغل والتطبيق مقفول.'
           : 'مقفول. لو شغّلته، التطبيق هيحدد مكانك كل مرة تفتحه ويظبط المواعيد لوحدها، بشرط إذن الموقع يكون مسموح.');
  h(`<a class="back" href="#home">${ic('back',16)} الرئيسية</a>
    <h2 class="page-title">${ic('moon')} مواعيد الصلاة</h2>
    <div id="prayer-body"><div class="card"><div class="muted">${loc? 'بنجيب المواعيد…' : 'اختار مكانك عشان نعرض مواعيد الصلاة بتاعتك.'}</div></div></div>
    ${ADHAN_ENABLED? `<div class="card" id="adhan-card"><h3>الأذان</h3>
      <div class="muted" style="line-height:1.9">شغّل الأذان، وعند كل صلاة هيوصلك إشعار، ولما تضغط عليه التطبيق يفتح ويشغّل الأذان على طول (لو الجهاز سمح بالصوت التلقائي هيشتغل لوحده، لو لأ هتضغط زرار واحد).</div>
      <div class="audio-row" style="flex-wrap:wrap;gap:8px">
        <button class="btn teal" id="adhan-toggle">تشغيل الأذان</button>
        <button class="btn" id="adhan-test">▶ جرّب الأذان</button>
      </div>
      <div class="muted" id="adhan-status" style="font-size:12px;margin-top:6px"></div>
    </div>`:''}
    <div class="card" id="prayer-loc-card"><h3>المكان وطريقة الحساب</h3>
      <div class="muted" style="line-height:1.9">المواعيد بتتحسب حسب مكان كل شخص. ممكن تسمح للتطبيق بتحديد موقعك، أو اكتب المدينة والدولة.</div>
      <div class="audio-row" style="flex-wrap:wrap;gap:8px">
        <button class="btn teal" id="pr-geo">استخدم موقعي</button>
        <button class="btn ${auto && !autoDenied?'teal':''}" id="pr-auto">${autoLabel}</button>
      </div>
      <div class="muted" id="pr-auto-hint" style="font-size:12px;margin-top:4px">${esc(autoHint)}</div>
      <div class="audio-row" style="flex-wrap:wrap;gap:8px;margin-top:8px">
        <input id="pr-city" class="search-box" maxlength="60" placeholder="المدينة" value="${esc(loc&&loc.city||'')}" />
        <input id="pr-country" class="search-box" maxlength="60" placeholder="الدولة" value="${esc(loc&&loc.country||'')}" />
        <button class="btn" id="pr-save">عرض</button>
      </div>
      <div class="muted" style="margin-top:10px">طريقة الحساب:</div>
      <select id="pr-method" class="search-box" style="width:100%">${PRAYER_METHODS.map(m=>`<option value="${m.id}" ${loc&&loc.method===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select>
      <div class="muted" id="pr-status" style="font-size:12px;margin-top:6px"></div>
    </div>
    <div class="muted" style="font-size:12px;line-height:1.9;margin:6px 4px 20px">المواعيد من موقع AlAdhan (aladhan.com) وبتتحفظ على جهازك فتفتح من غير نت.${auto? ' التحديد التلقائي بيستخدم موقع الجهاز لما الإذن مسموح.':''}</div>
    ${ADHAN_ENABLED? `<div class="muted" style="font-size:12px;line-height:1.9;margin:0 4px 20px">تنبيهات الصلوات بتتشغّل من كارت "الأذان" فوق: اضغط "تشغيل الأذان".<br><button class="btn" id="pr-goto-adhan" style="margin-top:6px">↑ روح لتشغيل الأذان</button></div>`:''}`);
  const g=document.getElementById('pr-goto-adhan'); if(g) g.onclick=()=>{const c=document.getElementById('adhan-card'); if(c) c.scrollIntoView({behavior:'smooth',block:'start'});};

  const status = document.getElementById('pr-status');
  const methodEl = document.getElementById('pr-method');
  const setStatus = (t)=>{ const el = document.getElementById('pr-status'); if(el) el.textContent = t; };
  document.getElementById('pr-geo').onclick = async ()=>{
    status.textContent = 'بنحدد موقعك…';
    const g = await pGeoOnce();
    if(g.err){
      status.textContent = g.err==='denied'
        ? 'الموقع مرفوض للتطبيق. فعّل إذن الموقع من إعدادات الآيفون وجرب تاني، أو اكتب المدينة والدولة.'
        : (g.err==='unsupported'? 'المتصفح مش بيدعم تحديد الموقع، اكتب المدينة والدولة.' : 'مقدرناش نحدد الموقع. جرب تاني أو اكتب المدينة والدولة.');
      return;
    }
    store.set(GEO_OK_KEY, Date.now());
    const nl = {lat:g.lat, lon:g.lon, city:'', country:'', method: pDefaultMethod({lat:g.lat, lon:g.lon})};
    const r = await pCommitLoc(nl, 'geo');
    if(!r.ok){ status.textContent = 'حددنا مكانك بس مفيش نت نجيب المواعيد الجديدة. جرب تاني لما النت يرجع.'; return; }
    renderPrayer();
    setStatus('اتحدد مكانك ✓ المواعيد اتظبطت على مكانك الحالي.');
  };
  document.getElementById('pr-auto').onclick = async ()=>{
    if(pAutoOn()){
      pSetAuto(false);
      pMergeMeta({lastAutoAt:0});
      renderPrayer();
      setStatus('اتوقف التحديد التلقائي. المكان الحالي هيفضل زي ما هو.');
      return;
    }
    status.textContent = 'بنجهز التحديد التلقائي…';
    const g = await pGeoOnce();
    if(g.err){
      pMergeMeta({perm: g.err==='denied'? 'denied' : (pMeta().perm||'')});
      renderPrayer();
      setStatus(g.err==='denied'
        ? 'مقدرناش نشغّله: إذن الموقع مقفول. فعّله من إعدادات الآيفون: الخصوصية ← خدمات الموقع ← سفاري (أو تطبيق زمزم) ← أثناء استخدام التطبيق، وبعدها جرب تاني.'
        : 'مقدرناش نحدد مكانك، فالتحديد التلقائي لسه مقفول. جرب تاني.');
      return;
    }
    store.set(GEO_OK_KEY, Date.now());
    pSetAuto(true);
    const nl = {lat:g.lat, lon:g.lon, city:'', country:'', method: pDefaultMethod({lat:g.lat, lon:g.lon})};
    const r = await pCommitLoc(nl, 'auto');
    pMergeMeta({lastAutoAt: Date.now(), perm:'granted'});
    renderPrayer();
    setStatus(r.ok
      ? 'التحديد التلقائي اتفعّل ✓ هيتظبط لوحده كل مرة تفتح التطبيق.'
      : 'التحديد التلقائي اتفعّل، بس مفيش نت للمواعيد دلوقتي. هيتظبط أول ما تفتحي والنت شغال.');
  };
  document.getElementById('pr-save').onclick = async ()=>{
    const city = document.getElementById('pr-city').value.trim(), country = document.getElementById('pr-country').value.trim();
    if(!city || !country){ status.textContent = 'اكتب المدينة والدولة الاتنين.'; return; }
    status.textContent = 'بنجيب المواعيد…';
    const wasAuto = pAutoOn();
    const nl = {lat:null, lon:null, city, country, method: pDefaultMethod({city, country})};
    const r = await pCommitLoc(nl, 'manual');
    if(!r.ok){ status.textContent = 'مقدرناش نجيب مواعيد المكان ده. اتأكد من اسم المدينة والدولة والنت.'; return; }
    if(wasAuto) pSetAuto(false);
    renderPrayer();
    setStatus(wasAuto
      ? 'اتحفظ المكان ✓ ووقفنا التحديد التلقائي لأنك كتبتي المدينة بنفسك. تقدر تشغّله تاني من الزرار.'
      : 'اتحفظ المكان ✓');
  };
  methodEl.onchange = ()=>{
    const cur = pGetLoc();
    if(!cur){ status.textContent = 'اختار المكان الأول.'; return; }
    cur.method = +methodEl.value; cur.methodManual = true;
    store.set('prayer-loc', cur);
    renderPrayerBody(cur);
  };
  if(loc) renderPrayerBody(loc);
  if(ADHAN_ENABLED) pWireAdhanCard();
  // retry a reminder sync that failed earlier (offline) once the app is open
  if(store.get(PREFS_PENDING_KEY, false) && loc){ pSyncReminders(loc); }
}

async function renderPrayerBody(loc){
  const body = document.getElementById('prayer-body'); if(!body) return;
  if(_prayerTick){ clearInterval(_prayerTick); _prayerTick = null; }
  body.innerHTML = `<div class="card"><div class="muted">بنجيب المواعيد…</div></div>`;
  const first = await pGetMonth(loc, new Date().getFullYear(), new Date().getMonth()+1);
  if(!first){
    body.innerHTML = `<div class="card"><div class="muted" style="line-height:1.9">مقدرناش نجيب المواعيد دلوقتي. اتأكد إن النت شغال وجرب تاني، أو تأكد من اسم المدينة والدولة.</div></div>`;
    return;
  }
  const tz = first[0] && first[0].tz;
  const now0 = pNowIn(tz);
  const months = {};
  async function dayData(y,m,d){
    const k = y+'-'+m;
    if(!months[k]) months[k] = await pGetMonth(loc, y, m);
    const key = String(d).padStart(2,'0')+'-'+String(m).padStart(2,'0')+'-'+y;
    return (months[k]||[]).find(x=>x.g===key) || null;
  }
  const today = await dayData(now0.y, now0.m, now0.d);
  if(!today){ body.innerHTML = `<div class="card"><div class="muted">مفيش بيانات لليوم ده.</div></div>`; return; }
  const nd = pAddDay(now0.y, now0.m, now0.d, 1);
  const tomorrow = await dayData(nd.y, nd.m, nd.d);
  const where = pLocLabel(loc);
  const sub = pLocSub(loc);
  const m = pMeta();
  const staleNote = (pAutoOn() && m.check === 'offline')
    ? 'مفيش نت نتأكد من مكانك دلوقتي. المواعيد اللي تحت دي على آخر مكان محفوظ ('+where+')، وبتتظبط لوحدها أول ما تفتحي والنت شغال.'
    : (pAutoOn() && m.check === 'failed')
      ? 'معرفناش نحدد مكانك دلوقتي. المواعيد دي على آخر مكان محفوظ ('+where+').'
      : '';
  const FIVE = ['Fajr','Dhuhr','Asr','Maghrib','Isha'];

  function nextInfo(){
    const n = pNowIn(tz);
    if(n.key !== today.g) return {stale:true};
    for(const k of FIVE){ const t = pTimeSec(today.t[k]); if(t > n.sec) return {k, left: t - n.sec}; }
    if(tomorrow) return {k:'Fajr', left: 86400 - n.sec + pTimeSec(tomorrow.t.Fajr), tomorrow:true};
    return {k:null,left:0};
  }
  function paint(){
    const info = nextInfo();
    if(info.stale){ renderPrayerBody(loc); return; }
    const nm = info.k ? PRAYER_ROWS.find(r=>r[0]===info.k)[1] : '';
    const rows = PRAYER_ROWS.map(([k,ar])=>`<div class="pr-row${k===info.k && !info.tomorrow?' pr-next':''}${k==='Fajr'&&info.tomorrow?' pr-next':''}"><span class="pr-n">${ar}</span><span class="pr-t">${pFmt12(today.t[k])}</span></div>`).join('');
    const nowSec = pNowIn(tz).sec;
    body.innerHTML = `<div class="card pr-card">
      <div class="muted" style="text-align:center">${esc(where)}</div>
      ${sub? `<div class="muted" style="text-align:center;font-size:11px;opacity:.75">${esc(sub)}</div>`:''}
      ${staleNote? `<div class="pr-warn" style="font-size:11.5px;line-height:1.7;margin:6px 4px 0;padding:7px 9px;border-radius:10px;background:rgba(240,198,116,.12);color:#f0c674">${esc(staleNote)}</div>`:''}
      <div class="muted" style="text-align:center;font-size:12px">${pAr(today.g.split('-').reverse().join('/'))} · ${esc(pAr(today.h))}</div>
      ${info.k? `<div class="pr-next-box"><div class="muted">الصلاة الجاية: <b>${nm}</b>${info.tomorrow?' (بكرة)':''}</div><div class="pr-count" id="pr-count">${pCountdown(info.left)}</div></div>` : ''}
      ${rows}
      <div class="muted" style="font-size:12px;margin-top:8px;text-align:center">طريقة الحساب: ${esc(pMethodName(loc.method))}</div>
    </div>`;
  }
  paint();
  _prayerTick = setInterval(()=>{
    if(location.hash.replace('#','') !== 'prayer'){ clearInterval(_prayerTick); _prayerTick = null; return; }
    const info = nextInfo();
    if(info.stale || info.left <= 0){ paint(); return; }
    const el = document.getElementById('pr-count'); if(el) el.textContent = pCountdown(info.left);
  }, 1000);
  // keep next month cached for offline use
  const nm = pAddDay(now0.y, now0.m, 28, 7); pGetMonth(loc, nm.y, nm.m);
}


/* ---- adhan (notification at prayer time + adhan audio) ---- */
let _adhanEl = null;
function pAdhanBar(show){
  let bar = document.getElementById('adhan-bar');
  if(!show){ if(bar) bar.remove(); return; }
  if(bar) return;
  bar = document.createElement('div'); bar.id = 'adhan-bar'; bar.className = 'adhan-bar';
  bar.innerHTML = '<span>الأذان شغال</span><button class="btn" id="adhan-stop">⏹ إيقاف الأذان</button>';
  document.body.appendChild(bar);
  document.getElementById('adhan-stop').onclick = pStopAdhan;
}
function pStopAdhan(){
  if(_adhanEl){ try{ _adhanEl.pause(); _adhanEl.currentTime = 0; }catch(e){} }
  pAdhanBar(false);
  const ov = document.getElementById('adhan-tap'); if(ov) ov.remove();
}
// returns true if playing started
async function pPlayAdhan(){
  if(!ADHAN_ENABLED) return false;
  if(!_adhanEl){
    _adhanEl = new Audio(ADHAN_SRC); _adhanEl.preload = 'auto';
    _adhanEl.addEventListener('ended', ()=>pAdhanBar(false));
  }
  try{
    _adhanEl.currentTime = 0;
    await _adhanEl.play();
    pAdhanBar(true);
    const ov = document.getElementById('adhan-tap'); if(ov) ov.remove();
    return true;
  }catch(e){ return false; }
}
// Called when the app is opened from a prayer notification, or at prayer time while the app is open.
async function pAutoAdhan(){
  if(!ADHAN_ENABLED || !store.get('adhan-on', false)) return;
  if(_adhanEl && !_adhanEl.paused) return;
  const ok = await pPlayAdhan();
  if(ok) return;
  if(document.getElementById('adhan-tap')) return;
  // the device blocked sound without a tap (normal on iPhone): one tap starts it
  const ov = document.createElement('div'); ov.id = 'adhan-tap'; ov.className = 'adhan-tap';
  ov.innerHTML = '<div class="card" style="text-align:center"><h3>حان وقت الصلاة</h3><div class="muted" style="margin-bottom:10px">اضغط لتشغيل الأذان</div><button class="btn teal" id="adhan-tap-play">▶ شغّل الأذان</button> <button class="btn" id="adhan-tap-close">إغلاق</button></div>';
  document.body.appendChild(ov);
  document.getElementById('adhan-tap-play').onclick = ()=>{ pPlayAdhan(); };
  document.getElementById('adhan-tap-close').onclick = ()=>ov.remove();
}
function pWireAdhanCard(){
  const tg = document.getElementById('adhan-toggle'); if(!tg) return;
  const st = document.getElementById('adhan-status');
  const paint = ()=>{ const on = store.get('adhan-on', false); tg.textContent = on? 'إيقاف الأذان' : 'تشغيل الأذان'; tg.classList.toggle('teal', !on); st.textContent = on? 'الأذان شغال: هيوصلك إشعار عند كل صلاة.' : 'الأذان مقفول حاليًا، ومش هيوصلك إشعار. اضغط "تشغيل الأذان" وسمح بالإشعارات.'; };
  paint();
  document.getElementById('adhan-test').onclick = async ()=>{ const ok = await pPlayAdhan(); if(!ok) st.textContent = 'الجهاز منع الصوت، جرب تاني.'; };
  tg.onclick = async ()=>{
    if(store.get('adhan-on', false)){ store.set('adhan-on', false); pStopAdhan(); paint(); toast('اتوقف الأذان'); return; }
    const loc = pGetLoc();
    if(!loc){ st.textContent = 'اختار مكانك الأول (استخدم موقعي أو اكتب المدينة والدولة).'; return; }
    const P = window.ZamzamPush;
    if(!P || !P.pushSupported()){ st.textContent = 'الجهاز ده مش بيدعم الإشعارات. الأذان هيشتغل بس لما التطبيق يكون مفتوح.'; store.set('adhan-on', true); paint(); return; }
    if(/iP(hone|ad|od)/.test(navigator.userAgent) && !P.isInstalledPwa()){ st.textContent = 'على الآيفون لازم التطبيق يكون متثبت على الشاشة الرئيسية الأول (مشاركة ثم Add to Home Screen).'; return; }
    tg.disabled = true; st.textContent = 'بنفعّل…';
    try{
      const r = await P.enable();
      if(!r || r.status !== 'subscribed'){ st.textContent = 'مقدرناش نفعّل الإشعارات.'; tg.disabled = false; return; }
      const body = {prayers:{fajr:true,dhuhr:true,asr:true,maghrib:true,isha:true}, method: loc.method, timezone: loc.tz || (Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo')};
      if(loc.lat!=null && loc.lon!=null){ body.lat = loc.lat; body.lon = loc.lon; } else { body.city = loc.city; body.country = loc.country; }
      const pr = await P.savePrayerPrefs(body);
      if(!pr || pr.status !== 'saved'){ st.textContent = 'حصل خطأ في الحفظ، جرب تاني.'; tg.disabled = false; return; }
      const pp = store.get('prayer-prefs', {}) || {};
      pp.prayers = body.prayers; pp.lat = loc.lat; pp.lon = loc.lon; pp.city = loc.city; pp.country = loc.country; store.set('prayer-prefs', pp);
      store.set('adhan-on', true); paint(); toast('اتفعّل الأذان ✓');
    }catch(e){
      st.textContent = (e && e.name==='NotAllowedError')? 'الإذن اترفض. فعّل الإشعارات من إعدادات الجهاز وجرب تاني.' : 'مفيش اتصال، جرب تاني.';
    }
    tg.disabled = false;
  };
}
// auto-play at prayer time while the app is open (and when the service worker reports a notification tap)
let _adhanWatch = null;
function pStartAdhanWatcher(){
  if(!ADHAN_ENABLED || _adhanWatch) return;
  _adhanWatch = setInterval(async ()=>{
    if(!store.get('adhan-on', false)) return;
    const loc = pGetLoc(); if(!loc) return;
    const mths = await pGetMonth(loc, new Date().getFullYear(), new Date().getMonth()+1); if(!mths) return;
    const n = pNowIn(mths[0] && mths[0].tz);
    const d = mths.find(x=>x.g===n.key); if(!d) return;
    for(const k of ['Fajr','Dhuhr','Asr','Maghrib','Isha']){
      const t = pTimeSec(d.t[k]); const flag = 'adhan-played:'+n.key+':'+k;
      if(n.sec >= t && n.sec < t+90 && !store.get(flag,false)){ store.set(flag,true); pAutoAdhan(); }
    }
  }, 15000);
}
window.addEventListener('load', ()=>{
  try{ pStartAdhanWatcher(); }catch(e){}
  try{ pAutoRefresh('open'); }catch(e){}
});
document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState === 'visible'){ try{ pAutoRefresh('visible'); }catch(e){} }
});
if('serviceWorker' in navigator){ navigator.serviceWorker.addEventListener('message', e=>{ if(e.data && e.data.type==='adhan') pAutoAdhan(); }); }

window.renderPrayer = renderPrayer; window.pAutoAdhan = pAutoAdhan; window.pPlayAdhan = pPlayAdhan;
window.ZamzamPrayerLoc = {label: pLocLabel, sub: pLocSub, nearest: pNearestCity, autoOn: pAutoOn, meta: pMeta, refresh: pAutoRefresh};
})();
