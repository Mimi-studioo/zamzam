/* ============================================================
   Zamzam v41 - prayer times screen (#prayer)
   Times: AlAdhan API (https://aladhan.com), calculated for the user's own
   location. Cached in localStorage so the screen works offline.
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

function renderPrayer(){
  const loc = pGetLoc();
  const cityTxt = loc && (loc.city || (loc.lat!=null? 'موقعك الحالي' : ''));
  h(`<a class="back" href="#home">${ic('back',16)} الرئيسية</a>
    <h2 class="page-title">${ic('moon')} مواعيد الصلاة</h2>
    <div id="prayer-body"><div class="card"><div class="muted">${loc? 'بنجيب المواعيد…' : 'اختاري مكانك عشان نعرض مواعيد الصلاة بتاعتك.'}</div></div></div>
    ${ADHAN_ENABLED? `<div class="card" id="adhan-card"><h3>الأذان</h3>
      <div class="muted" style="line-height:1.9">شغّلي الأذان، وعند كل صلاة هيوصلك إشعار، ولما تضغطي عليه التطبيق يفتح ويشغّل الأذان على طول (لو الجهاز سمح بالصوت التلقائي هيشتغل لوحده، لو لأ هتضغطي زرار واحد).</div>
      <div class="audio-row" style="flex-wrap:wrap;gap:8px">
        <button class="btn teal" id="adhan-toggle">تشغيل الأذان</button>
        <button class="btn" id="adhan-test">▶ جرّبي الأذان</button>
      </div>
      <div class="muted" id="adhan-status" style="font-size:12px;margin-top:6px"></div>
    </div>`:''}
    <div class="card" id="prayer-loc-card"><h3>المكان وطريقة الحساب</h3>
      <div class="muted" style="line-height:1.9">المواعيد بتتحسب حسب مكان كل شخص. ممكن تسمحي للتطبيق بتحديد موقعك، أو اكتبي المدينة والدولة.</div>
      <div class="audio-row" style="flex-wrap:wrap;gap:8px">
        <button class="btn teal" id="pr-geo">استخدمي موقعي</button>
      </div>
      <div class="audio-row" style="flex-wrap:wrap;gap:8px">
        <input id="pr-city" class="search-box" maxlength="60" placeholder="المدينة" value="${esc(loc&&loc.city||'')}" />
        <input id="pr-country" class="search-box" maxlength="60" placeholder="الدولة" value="${esc(loc&&loc.country||'')}" />
        <button class="btn" id="pr-save">عرض</button>
      </div>
      <div class="muted" style="margin-top:10px">طريقة الحساب:</div>
      <select id="pr-method" class="search-box" style="width:100%">${PRAYER_METHODS.map(m=>`<option value="${m.id}" ${loc&&loc.method===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select>
      <div class="muted" id="pr-status" style="font-size:12px;margin-top:6px"></div>
    </div>
    <div class="muted" style="font-size:12px;line-height:1.9;margin:6px 4px 20px">المواعيد من موقع AlAdhan (aladhan.com) وبتتحفظ على جهازك فتفتح من غير نت. </div>
    ${ADHAN_ENABLED? `<div class="muted" style="font-size:12px;line-height:1.9;margin:0 4px 20px">تنبيهات الصلوات بتتشغّل من كارت "الأذان" فوق: اضغطي "تشغيل الأذان".<br><button class="btn" id="pr-goto-adhan" style="margin-top:6px">↑ روحي لتشغيل الأذان</button></div>`:''}`);
  const g=document.getElementById('pr-goto-adhan'); if(g) g.onclick=()=>{const c=document.getElementById('adhan-card'); if(c) c.scrollIntoView({behavior:'smooth',block:'start'});};

  const status = document.getElementById('pr-status');
  const methodEl = document.getElementById('pr-method');
  const saveLoc = (nl)=>{
    store.set('prayer-loc', nl);
    renderPrayerBody(nl);
  };
  document.getElementById('pr-geo').onclick = ()=>{
    if(!navigator.geolocation){ status.textContent = 'المتصفح مش بيدعم تحديد الموقع، اكتبي المدينة والدولة.'; return; }
    status.textContent = 'بنحدد موقعك…';
    navigator.geolocation.getCurrentPosition(pos=>{
      const nl = {lat:+pos.coords.latitude.toFixed(4), lon:+pos.coords.longitude.toFixed(4), city:'', country:''};
      nl.method = pDefaultMethod(nl);
      methodEl.value = String(nl.method);
      status.textContent = 'تم تحديد موقعك ✓';
      saveLoc(nl);
    }, ()=>{ status.textContent = 'مقدرناش نحدد الموقع (الإذن اترفض أو مش متاح). اكتبي المدينة والدولة.'; }, {timeout: 12000, maximumAge: 600000});
  };
  document.getElementById('pr-save').onclick = ()=>{
    const city = document.getElementById('pr-city').value.trim(), country = document.getElementById('pr-country').value.trim();
    if(!city || !country){ status.textContent = 'اكتبي المدينة والدولة الاتنين.'; return; }
    const nl = {lat:null, lon:null, city, country};
    nl.method = pDefaultMethod(nl);
    methodEl.value = String(nl.method);
    status.textContent = '';
    saveLoc(nl);
  };
  methodEl.onchange = ()=>{
    const cur = pGetLoc();
    if(!cur){ status.textContent = 'اختاري المكان الأول.'; return; }
    cur.method = +methodEl.value; saveLoc(cur);
  };
  if(loc) renderPrayerBody(loc);
  if(ADHAN_ENABLED) pWireAdhanCard();
}

async function renderPrayerBody(loc){
  const body = document.getElementById('prayer-body'); if(!body) return;
  if(_prayerTick){ clearInterval(_prayerTick); _prayerTick = null; }
  body.innerHTML = `<div class="card"><div class="muted">بنجيب المواعيد…</div></div>`;
  const first = await pGetMonth(loc, new Date().getFullYear(), new Date().getMonth()+1);
  if(!first){
    body.innerHTML = `<div class="card"><div class="muted" style="line-height:1.9">مقدرناش نجيب المواعيد دلوقتي. اتأكدي إن النت شغال وجربي تاني، أو تأكدي من اسم المدينة والدولة.</div></div>`;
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
  const where = loc.city? (loc.city + (loc.country? '، '+loc.country : '')) : 'موقعك الحالي';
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
  ov.innerHTML = '<div class="card" style="text-align:center"><h3>حان وقت الصلاة</h3><div class="muted" style="margin-bottom:10px">اضغطي لتشغيل الأذان</div><button class="btn teal" id="adhan-tap-play">▶ شغّلي الأذان</button> <button class="btn" id="adhan-tap-close">إغلاق</button></div>';
  document.body.appendChild(ov);
  document.getElementById('adhan-tap-play').onclick = ()=>{ pPlayAdhan(); };
  document.getElementById('adhan-tap-close').onclick = ()=>ov.remove();
}
function pWireAdhanCard(){
  const tg = document.getElementById('adhan-toggle'); if(!tg) return;
  const st = document.getElementById('adhan-status');
  const paint = ()=>{ const on = store.get('adhan-on', false); tg.textContent = on? 'إيقاف الأذان' : 'تشغيل الأذان'; tg.classList.toggle('teal', !on); st.textContent = on? 'الأذان شغال: هيوصلك إشعار عند كل صلاة.' : 'الأذان مقفول حاليًا، ومش هيوصلك إشعار. اضغطي "تشغيل الأذان" وسمحي بالإشعارات.'; };
  paint();
  document.getElementById('adhan-test').onclick = async ()=>{ const ok = await pPlayAdhan(); if(!ok) st.textContent = 'الجهاز منع الصوت، جربي تاني.'; };
  tg.onclick = async ()=>{
    if(store.get('adhan-on', false)){ store.set('adhan-on', false); pStopAdhan(); paint(); toast('اتوقف الأذان'); return; }
    const loc = pGetLoc();
    if(!loc){ st.textContent = 'اختاري مكانك الأول (استخدمي موقعي أو اكتبي المدينة والدولة).'; return; }
    const P = window.ZamzamPush;
    if(!P || !P.pushSupported()){ st.textContent = 'الجهاز ده مش بيدعم الإشعارات. الأذان هيشتغل بس لما التطبيق يكون مفتوح.'; store.set('adhan-on', true); paint(); return; }
    if(/iP(hone|ad|od)/.test(navigator.userAgent) && !P.isInstalledPwa()){ st.textContent = 'على الآيفون لازم التطبيق يكون متثبت على الشاشة الرئيسية الأول (مشاركة ثم Add to Home Screen).'; return; }
    tg.disabled = true; st.textContent = 'بنفعّل…';
    try{
      const r = await P.enable();
      if(!r || r.status !== 'subscribed'){ st.textContent = 'مقدرناش نفعّل الإشعارات.'; tg.disabled = false; return; }
      const body = {prayers:{fajr:true,dhuhr:true,asr:true,maghrib:true,isha:true}, method: loc.method, timezone: (Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo')};
      if(loc.lat!=null && loc.lon!=null){ body.lat = loc.lat; body.lon = loc.lon; } else { body.city = loc.city; body.country = loc.country; }
      const pr = await P.savePrayerPrefs(body);
      if(!pr || pr.status !== 'saved'){ st.textContent = 'حصل خطأ في الحفظ، جربي تاني.'; tg.disabled = false; return; }
      const pp = store.get('prayer-prefs', {}) || {};
      pp.prayers = body.prayers; pp.lat = loc.lat; pp.lon = loc.lon; pp.city = loc.city; pp.country = loc.country; store.set('prayer-prefs', pp);
      store.set('adhan-on', true); paint(); toast('اتفعّل الأذان ✓');
    }catch(e){
      st.textContent = (e && e.name==='NotAllowedError')? 'الإذن اترفض. فعّلي الإشعارات من إعدادات الجهاز وجربي تاني.' : 'مفيش اتصال، جربي تاني.';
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
window.addEventListener('load', ()=>{ try{ pStartAdhanWatcher(); }catch(e){} });
if('serviceWorker' in navigator){ navigator.serviceWorker.addEventListener('message', e=>{ if(e.data && e.data.type==='adhan') pAutoAdhan(); }); }

window.renderPrayer = renderPrayer; window.pAutoAdhan = pAutoAdhan; window.pPlayAdhan = pPlayAdhan;
})();
