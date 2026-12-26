/* Bordrom web: ana sayfadan maaş ya da görev seçilir, sorular tek tek sorulur, sonuç gösterilir, PDF alınır. Bilgiler yalnız açık sekmenin belleğinde durur; hiçbir şey saklanmaz. */
(function () {
  'use strict';

  const E = window.BordromEngine;
  const rates = window.BORDROM_RATES;
  const engine = E.createEngine(rates);
  const { tl, plain, r2, leaveHours, leaveTitle, halfPartText, SCHEDULES, WORKER_TITLES, COVERAGE, TRANSPORT_KINDS } = E;
  const RATE_YEAR = rates.year;   // tarife yılı; ödeme yılı için payYear()

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** Sayı okur: "2,5" ve "2.5" aynı; bordrodan kopyalanan "1.131.019,74" de doğru okunur */
  const num = (v) => {
    let t = String(v).trim().replace(/\s|₺/g, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
    const x = parseFloat(t);
    return Number.isFinite(x) ? x : 0;
  };
  const optNum = (v) => (v === '' || v == null ? null : num(v));
  const moneyFmt = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: 'halfEven' });
  const money = (x) => moneyFmt.format(x);
  const pad = (n) => String(n).padStart(2, '0');

  const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const WEEKDAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  const dayFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' });
  const shortFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const tileFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' });
  const dateOfKey = (k) => new Date(engine.dayOf(k) * 86400000);
  const longDay = (k) => dayFmt.format(dateOfKey(k));
  const shortDay = (k) => shortFmt.format(dateOfKey(k));
  const dotted = (k) => `${k.slice(8, 10)}.${k.slice(5, 7)}.${k.slice(0, 4)}`;
  const hh = (h) => `${pad(h)}:00`;
  /** Yarım saat adımlı seçenekler: elle yazınca virgül/nokta karıştığı için saatler menüden seçilir */
  function halfHourOptions(min, max, cur) {
    const out = [];
    for (let h = min; h <= max + 1e-9; h += 0.5) {
      const v = h === 0 ? '' : String(h);
      out.push(`<option value="${v}"${num(cur) === h ? ' selected' : ''}>${plain(h)} saat</option>`);
    }
    return out.join('');
  }
  /** Saat menüsünü değere getirir; listede olmayan (ör. eski kayıttan 37,25) değer eklenir */
  function setHours(sel, v) {
    const el = $(sel);
    const h = num(v);
    const val = h === 0 ? '' : String(h);
    if (![...el.options].some((o) => o.value === val)) el.insertAdjacentHTML('beforeend', `<option value="${val}">${plain(h)} saat</option>`);
    el.value = val;
  }
  /** Gidiş ve dönüş (yol) günleri arasındaki Pazarlar: "yyyy-MM-dd" */
  function interiorSundays(t) {
    if (!validDates(t)) return [];
    const out = [];
    for (let d = engine.dayOf(t.start) + 1; d < engine.dayOf(t.end); d++) if (engine.weekday(d) === 0) out.push(engine.keyOf(d));
    return out;
  }
  const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mondayIndex = (y, m, d) => (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;

  /** Bugünün Türkiye tarihi */
  function todayParts() {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return { y: +p.slice(0, 4), m: +p.slice(5, 7), d: +p.slice(8, 10), key: p };
  }

  /** Maaş her ayın 14'ünde yatar: 14'ünden sonra sıradaki aya geçilir */
  function actualPayMonth() {
    const t = todayParts();
    let y = t.y, m = t.m;
    if (t.d > 14) { m += 1; if (m > 12) { m = 1; y += 1; } }
    return { y, m };
  }
  function currentPayMonth() {
    const { y, m } = actualPayMonth();
    if (y < RATE_YEAR) return 1;
    if (y === RATE_YEAR + 1) return m;   // yeni yılın ilk ayları (ör. Ocak 2027) seçilebilir
    if (y > RATE_YEAR) return 12;
    return m;
  }
  /** Seçilen ödeme ayının yılı: yeni yıla girildiyse o yılın geçmiş/şimdiki ayları yeni yıla aittir.
   *  Ocak maaşında kümülatif matrah sıfırlanır ve o yılın vergi dilimleri kullanılır. */
  function payYear(month) {
    const { y, m } = actualPayMonth();
    return y === RATE_YEAR + 1 && month <= m ? y : RATE_YEAR;
  }

  // MARK: Durum (yalnız bellekte)

  let tripSeq = 0;

  function newTrip() {
    return {
      id: ++tripSeq, destination: 'domestic', placeID: '', countryID: rates.foreign[0].id, exchangeRate: '', coverage: 'none',
      start: '', end: '', roundTrip: true, stayedAtHotel: true, hotelNights: '', transport: [],
      travelExtraOut: '', travelExtraBack: '', saturdaysWorked: '', sundaysWorked: '', weekendTravelDays: '',
      extraWorkHours: '', nightStartHour: '', nightEndHour: '', nightCount: '',
      // Tarih seçici (uygulamadaki gibi önce gidiş, sonra dönüş)
      phase: 'start', view: null, startTime: '08:00', endTime: '17:30',
    };
  }

  /** Tek görev: yer, tarih ve mesai soruları; mesai soruları "Hayır" ile başlar */
  const soloTrip = () => Object.assign(newTrip(), { sundayYes: false, sundayDays: [], extraYes: false, extraDaily: 2, extraDays: 1, nightYes: false, nightStartHour: 22, nightEndHour: 6, nightCount: 1 });

  function freshState() {
    return {
      month: currentPayMonth(),
      grade: '', years: '', title: 'isci', schedule: null,
      taxMode: 'bracket', rate: null, cumulative: '',
      known: false, guest: false, taxKnown: false, raiseDone: {},
      holidayOff: new Set(), extraHolidays: [],
      leaves: [], leaveKind: 'full', leaveUnpaid: false, leavePart: 'morning', hourlyHours: 2, openLeave: null,
      sick: [],
      meal: 'none', mealDays: 0, mealExtra: 0,
      trips: [],
      fsc35: 0, fsc80: 0, night: 0, gallery: 0,
      bonus: 0, bonusAsked: false, prevBonus: null, clothing: false, otherGross: 0, deductions: 0,
      // Sorularda düzenlenen görev: görev hesabı ya da maaşa eklenen görev
      solo: soloTrip(),
      placeQuery: '',
    };
  }

  /** Unvan, saat, derece ve vergi bir kez sorulur; sekme açık kaldıkça bellekte durur, hiçbir yere yazılmaz */
  let profile = null;
  function saveProfile() {
    if (state.guest || !state.grade || !state.schedule) return;
    const { title, schedule, grade, years, taxMode, rate, cumulative } = state, bracket = taxRate();
    // Görevde yalnız dilim gerekir; dilim aynıysa maaşta yazılan matrah korunur
    const tax = flow === 'gorev' && profile && profile.bracket === bracket
      ? { taxMode: profile.taxMode, rate: profile.rate, cumulative: profile.cumulative, taxMonth: profile.taxMonth }
      : { taxMode, rate, cumulative, taxMonth: flow === 'maas' ? state.month : null };
    profile = { title, schedule, grade, years, ...tax, bracket };
  }
  function loadProfile() {
    if (!profile) return;
    const { title, schedule, grade, years } = profile;
    Object.assign(state, { title, schedule, grade, years });
    if (flow === 'maas' && profile.taxMonth === state.month) Object.assign(state, { taxMode: profile.taxMode, rate: profile.rate, cumulative: profile.cumulative });
    else if (flow === 'gorev' || profile.taxMonth == null) state.rate = profile.bracket;
    state.known = flow === 'maas' ? state.years !== '' : state.rate != null;
  }

  let state = freshState();
  let flow = null;      // 'maas' | 'gorev'
  let stepIndex = 0;
  let lastCalc = null;  // PDF dosya adı için

  const period = () => engine.period(payYear(state.month), state.month);
  const periodKeys = () => { const p = period(); return { first: engine.keyOf(p.start), last: engine.keyOf(p.end - 1) }; };
  const inPeriod = (k) => { const d = engine.dayOf(k), p = period(); return d >= p.start && d < p.end; };
  const official = () => engine.officialHolidays(payYear(state.month), state.month);
  function holidayDays() {
    const list = official().filter((k) => !state.holidayOff.has(k));
    for (const k of state.extraHolidays) if (!list.includes(k)) list.push(k);
    return list.sort();
  }
  const isJanuary = () => flow === 'maas' && state.month === 1;
  const taxBrackets = () => engine.taxTable(payYear(state.month)).brackets;
  const pct = (rate) => Math.round(rate * 100);
  const cumulative = () => num(state.cumulative);

  /** Vergi dilimi: seçilen dilim ya da elle girilen kümülatif matrahtan bulunan dilim */
  function taxRate() {
    if (isJanuary()) return taxBrackets()[0].rate;
    if (state.taxMode === 'manual') return cumulative() > 0 ? engine.bracketRate(cumulative(), payYear(state.month)) : null;
    return state.rate;
  }

  /** Bu aydan önceki kümülatif matrah: elle girildiyse o; dilim seçildiyse dilimin alt sınırı */
  function priorCumulative(rate) {
    if (isJanuary()) return 0;
    if (state.taxMode === 'manual') return cumulative();
    return engine.bracketLower(rate, payYear(state.month));
  }

  const leavesInUse = () => state.leaves;
  const sickInUse = () => state.sick;

  function applyMonthDefaults() {
    // Tam ikramiye Mayıs ve Eylül'de yatar; öbür aylarda son adımda sorulur
    state.bonusAsked = state.month === 5 || state.month === 9;
    state.bonus = state.bonusAsked ? engine.payroll.bonusHours : 0;
    state.prevBonus = state.month === 6 || state.month === 10 ? 'full' : null;
    state.clothing = state.month === 10;
    state.holidayOff = new Set();
    state.extraHolidays = [];
  }

  // MARK: Simgeler

  const svg = (d, size = 20, w = 2.2) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const iconTrash = svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 18);
  const iconPrev = svg('<path d="M15 6l-6 6 6 6"/>', 18, 2.6);
  const iconNext = svg('<path d="M9 6l6 6-6 6"/>', 18, 2.6);
  const iconClock = svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 18);
  const TITLE_ICONS = {
    isci: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
    postaBasi: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M17 14.5c2.4 0 4 1.5 4.6 4"/>',
    sef: '<path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>',
    ustaBasi: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z"/>',
  };
  const SCHEDULE_ICON = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
  const DEST_ICONS = {
    domestic: '<path d="M4 17V8l8-5 8 5v9"/><path d="M4 17h16"/><path d="M9 17v-5h6v5"/>',
    abroad: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.8 3.8 5.8 3.8 9S14.5 18.2 12 21c-2.5-2.8-3.8-5.8-3.8-9S9.5 5.8 12 3z"/>',
    kktc: '<path d="M2 19c3 0 3-2 6-2s3 2 6 2 3-2 6-2"/><path d="M5 14l3-8 4 5 3-3 4 6"/>',
  };


  // MARK: Resmî tatiller (ana sayfa)

  const DAY_NAMES = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const utcDay = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));
  const DAY_MS = 86400000;
  let holShowAll = false;

  /** Bugünden itibaren tatiller (süren dahil), en yakını ilk sırada; uygulamadaki HolidayCalendar.upcoming */
  function upcomingHolidays() {
    const today = utcDay(todayParts().key);
    return (rates.holidayCalendar || []).map((h) => {
      const s = utcDay(h.start), e = utcDay(h.end);
      let weekdays = 0;
      for (let d = s; d <= e; d += DAY_MS) { const wd = new Date(d).getUTCDay(); if (wd !== 0 && wd !== 6) weekdays++; }
      return { ...h, s, e, half: !!h.half, total: Math.round((e - s) / DAY_MS) + 1, weekdays,
        onWeekend: weekdays === 0, isNow: s <= today, daysLeft: Math.max(0, Math.round((s - today) / DAY_MS)) };
    }).filter((u) => u.e >= today).sort((a, b) => a.s - b.s || a.e - b.e);
  }
  function holDate(u) {
    const d = (t) => new Date(t), day = (t) => d(t).getUTCDate(), mon = (t) => MONTHS[d(t).getUTCMonth()], wd = (t) => DAY_NAMES[d(t).getUTCDay()];
    if (u.s === u.e) return `${day(u.s)} ${mon(u.s)} ${wd(u.s)}`;
    const range = mon(u.s) === mon(u.e) ? `${day(u.s)}–${day(u.e)} ${mon(u.e)}` : `${day(u.s)} ${mon(u.s)} – ${day(u.e)} ${mon(u.e)}`;
    return `${range} · ${wd(u.s)}–${wd(u.e)}`;
  }
  function holNote(u) {
    if (u.onWeekend) return 'Hafta sonuna denk geliyor';
    if (u.half) return 'Sabah çalışılır, öğleden sonra tatil';
    if (u.total === 1) return '1 iş günü tatil';
    return u.weekdays === u.total ? `${u.total} gün tatil` : `${u.total} gün · ${u.weekdays} iş günü tatil`;
  }
  const holCountdown = (u) => (u.isNow ? (u.half ? 'Bugün öğleden sonra tatil' : 'Bugün tatil') : u.daysLeft === 1 ? 'Yarın' : `${u.daysLeft} gün kaldı`);
  const holBadge = (u) => (u.isNow ? 'Bugün' : u.daysLeft === 1 ? 'Yarın' : `${u.daysLeft} gün`);

  function renderHolidaysHome() {
    const list = upcomingHolidays();
    const sect = $('#tatiller'), pill = $('#hol-pill');
    sect.hidden = pill.hidden = !list.length;
    if (!list.length) return;
    const n = list[0];
    pill.querySelector('span').textContent = n.isNow
      ? `Bugün tatil: ${n.name}`
      : `En yakın tatil: ${n.name} · ${holDate(n).split(' · ')[0]} · ${holCountdown(n).toLocaleLowerCase('tr')}`;
    const big = n.isNow || n.daysLeft === 1
      ? `<b class="hol-num word">${n.isNow ? 'Bugün' : 'Yarın'}</b>`
      : `<b class="hol-num">${n.daysLeft}</b><small>gün kaldı</small>`;
    $('#hol-next').innerHTML = `<div class="hol-count" aria-hidden="true">${big}</div>
      <div class="hol-next-txt"><span class="eyebrow">${n.isNow ? 'Tatildesin' : 'En yakın tatil'}</span>
        <h3>${esc(n.name)}</h3><p>${esc(holDate(n))}</p><small>${esc(holNote(n))}</small></div>
      <p class="sr-only">${esc(`${n.name}, ${holDate(n)}: ${holCountdown(n)}`)}</p>`;
    const rest = list.slice(1);
    const shown = holShowAll ? rest : rest.slice(0, 6);
    $('#hol-list').innerHTML = shown.map((u) => `<li class="hol-row${u.onWeekend ? ' weekend' : ''}${u.half ? ' half' : ''}">
        <span class="hol-dot" aria-hidden="true"></span>
        <span class="hol-txt"><b>${esc(u.name)}</b><small>${esc(holDate(u))} · ${esc(holNote(u))}</small></span>
        <span class="hol-badge">${holBadge(u)}</span></li>`).join('');
    const more = $('#hol-more');
    more.hidden = rest.length <= 6;
    more.textContent = holShowAll ? 'Daha az göster' : `Tümünü göster (${rest.length})`;
  }

  // MARK: Bordro kâğıdı (örnek ve sorulardaki yan bordro)

  const slipRows = (rows, old) => `<ul class="slip-rows">${rows.map(([t, v, cls]) => `<li class="${cls || ''}${old && !old.has(t + v) ? ' new' : ''}"><span>${esc(t)}</span><b>${esc(v)}</b></li>`).join('')}</ul>`;
  const rowSet = (root) => { const li = $$('.slip-rows li', root); return li.length ? new Set(li.map((x) => x.firstChild.textContent + x.lastChild.textContent)) : null; };

  /** Ana sayfadaki örnek bordro: aynı hesap motoru, örnek bir işçi */
  const sample = { izin: false, mesai: false, ikramiye: false };
  function renderSample() {
    const { y: year, m: month } = actualPayMonth();
    const hol = engine.officialHolidays(year, month);
    const p = engine.period(year, month);
    const work = [];
    for (let d = p.start; d < p.end && work.length < 3; d++) { const k = engine.keyOf(d); if (d >= p.start + 4 && engine.isWorkday(k, hol) && !engine.isHalfHoliday(k, hol)) work.push(k); }
    const w = engine.worker(15, 0.15, 'isci', 'h85');
    const i = { year, month, grade: 15, serviceYears: 4, titlePremiumRate: 0, workSchedule: 'h85', priorCumulative: 0, holidayDays: hol,
      leaves: sample.izin ? work.map((k) => ({ date: k, kind: 'full', hours: 0, part: null, unpaid: false, mealCut: false })) : [], sickDays: [],
      mealReport: false, mealReportDaily: w.normalMeal, mealReportDaysOverride: null, mealReportExtraDays: 0,
      fsc35Hours: sample.mesai ? 10 : 0, fsc80Hours: 0, nightHours: 0, galleryHours: 0, weekendTravelHours: 0,
      bonusHours: sample.ikramiye ? engine.payroll.bonusHours : 0, clothingAid: 0, deferredBonusSSKBase: 0, otherDeductions: 0, otherGross: 0, taskMealNet: 0, taskPrimNet: 0 };
    engine.applyAbsences(i);
    const r = engine.calculate(i);
    const e = (re) => r2(r.earnings.filter((l) => re.test(l.title)).reduce((s, l) => s + l.amount, 0));
    const rows = [['Çalışma ve izin', tl(e(/^Normal/))], ['Hafta sonu ve tatil', tl(e(/^Tatil/))]];
    if (sample.mesai) rows.push(['Fazla mesai, 10 saat', tl(e(/^Fazla/))]);
    rows.push(['Teşvik', tl(e(/^Teşvik/))], ['Sosyal yardım ve hizmet zammı', tl(e(/^(Sosyal|Hizmet)/))]);
    if (r.bonusGross) rows.push(['Net ikramiye', tl(r.bonusNet)]);
    rows.push(['SGK ve işsizlik', `−${tl(r2(r.sskWorker + r.issWorker))}`, 'minus'], ['Gelir ve damga vergisi', `−${tl(r2(r.incomeTax + r.stampTax))}`, 'minus'], ['Sendika', `−${tl(r.union)}`, 'minus']);
    const box = $('#sample');
    const old = rowSet(box);
    box.innerHTML = `<div class="slip-head"><b>Maaş bordrosu</b><span>14 ${MONTHS[month - 1]} ${year}</span></div>${slipRows(rows, old)}
      <div class="slip-sum"><span>Hesaba geçecek</span><b>${tl(r.totalPaid)}</b></div>`;
    $$('[data-sample]').forEach((b) => b.setAttribute('aria-pressed', String(sample[b.dataset.sample])));
  }

  /** "Nasıl çalışır" şeridi: içinde bulunulan ödeme dönemi, örnek izin ve görev günleriyle */
  function renderPeriodDemo() {
    const { y, m } = actualPayMonth();
    const p = engine.period(y, m), hol = engine.officialHolidays(y, m), n = p.end - p.start;
    const box = $('#period-days');
    box.style.setProperty('--col', String(((engine.weekday(p.start) + 6) % 7) + 1));
    box.innerHTML = Array.from({ length: n }, (_, k) => {
      const key = engine.keyOf(p.start + k), wd = engine.weekday(p.start + k);
      const cls = k === n - 1 ? 'p' : hol.includes(key) ? 'h' : wd === 0 || wd === 6 ? 'w' : k > 5 && k < 10 ? 'l' : k > 18 && k < 24 ? 'g' : '';
      return `<i class="${cls}">${+key.slice(8)}</i>`;
    }).join('');
  }

  /** Geniş ekranda soruların yanındaki bordro: verilen cevaplar satır satır yazılır */
  function renderWizSlip(total, label) {
    if (!flow) return;
    const rows = [], s = state.solo, past = (id) => !!sub || steps().indexOf(id) < stepIndex, at = (id) => state.known || past(id);
    const me = (t, sc, g) => {
      if (at(t)) rows.push(['Unvan', WORKER_TITLES[state.title].title]);
      if (at(sc) && state.schedule) rows.push(['Günlük çalışma', SCHEDULES[state.schedule].title]);
      if (at(g) && state.grade) rows.push(['Derece', `${state.grade}. derece`]);
    };
    if (flow === 'maas') {
      if (sub || stepIndex >= steps().indexOf('m-start')) rows.push(['Maaş günü', `14 ${MONTHS[state.month - 1]} ${payYear(state.month)}`]);
      me('m-title', 'm-schedule', 'm-grade');
      if (at('m-grade') && state.years !== '') rows.push(['Hizmet', `${num(state.years)} yıl`]);
      if (taxRate() != null && (sub || stepIndex >= steps().indexOf('m-start'))) rows.push(['Vergi dilimi', `%${pct(taxRate())}`]);
      if (state.leaves.length) rows.push(['İzin', `${state.leaves.length} gün`]);
      if (state.sick.length) rows.push(['Rapor', `${state.sick.length} gün`]);
      if (state.trips.length) rows.push(['Görev', String(state.trips.length)]);
      const h = state.fsc35 + state.fsc80 + state.night + state.gallery;
      if (h) rows.push(['Mesai, gece, galeri', `${plain(h)} saat`]);
      if (state.meal !== 'none') rows.push(['Yemek raporu', state.meal === 'all' ? 'Tüm dönem' : `${plain(state.mealDays)} gün`]);
      if (state.bonus) rows.push(['İkramiye', state.bonus === engine.payroll.bonusHours ? 'Tam' : 'Yarım']);
      if (state.clothing) rows.push(['Giyecek yardımı', 'Var']);
    } else {
      me('g-title', 'g-schedule', 'g-grade');
      if (at('g-grade') && taxRate() != null) rows.push(['Vergi dilimi', `%${pct(taxRate())}`]);
      if (past('g-dest') && s.destination) rows.push(['Görev yeri', s.destination === 'domestic' && !s.placeID ? 'Yurt içi' : placeName(tripModel(s))]);
      if (s.start) rows.push(['Gidiş', shortDay(datePart(s.start))]);
      if (s.start && s.end) rows.push(['Dönüş', shortDay(datePart(s.end))]);
      if (past('g-hotel') && validDates(s)) rows.push(['Otel', `${s.stayedAtHotel ? (s.hotelNights === '' ? engine.tripNights(tripModel(s)) : num(s.hotelNights)) : 0} gece`]);
    }
    const box = $('#wiz-slip');
    const old = rowSet(box);
    box.innerHTML = `<div class="slip-head"><b>${FLOWS[flow].label}</b></div>${slipRows(rows, old || new Set())}
      ${total != null ? `<div class="slip-sum"><span>${esc(label)}</span><b>${tl(total)}</b></div>` : `<p class="slip-note">${rows.length ? 'Tutar, bilgiler tamamlanınca burada görünür.' : 'Cevapların buraya yazılır.'}</p>`}`;
  }

  // MARK: Sabit alanlar

  function fillStatic() {
    $$('[data-fill="version"]').forEach((el) => { el.textContent = rates.version; });
    $$('[data-fill="origin"]').forEach((el) => { el.textContent = rates.busFares.origin; });
    $$('[data-fill="clothing"]').forEach((el) => { el.textContent = `${tl(engine.payroll.clothingAid)} · genelde Ekim maaşında`; });

    // Sayı alanları: büyük − / + düğmeleri, istenirse yazarak
    $$('input[data-num]').forEach((el) => {
      const name = document.querySelector(`label[for="${el.id}"]`).textContent.trim();
      const btn = (dl, sign, word) => `<button type="button" class="st-btn" data-num-for="${el.id}" data-delta="${dl}" aria-label="${esc(name)} ${word}">${sign}</button>`;
      const box = document.createElement('div');
      box.className = 'num';
      el.before(box);
      box.append(el);
      el.insertAdjacentHTML('beforebegin', btn(-1, '−', 'azalt'));
      el.insertAdjacentHTML('afterend', btn(1, '+', 'artır'));
    });

    // Gizlilik: derece seçiminde saat ücreti gösterilmez
    const gradeCount = rates.wageTable.hourly.length;
    let g = '<option value="">Derece seç</option>';
    for (let k = 1; k <= gradeCount; k++) g += `<option value="${k}">${k}. derece</option>`;
    $('#f-grade').innerHTML = g;
    $('#g-grade').innerHTML = g;

    const titles = ['isci', 'postaBasi', 'sef', 'ustaBasi'].map((id) => {
      const t = WORKER_TITLES[id];
      return `<button type="button" class="opt" role="radio" aria-checked="false" data-title="${id}"><span class="o-ico">${svg(TITLE_ICONS[id])}</span>
        <span class="txt"><b>${t.title}</b><small>${t.premiumRate ? `%${pct(t.premiumRate)} idareci primi` : 'İdareci primi yok'}</small></span></button>`;
    }).join('');
    $('#f-titles').innerHTML = titles;
    $('#g-titles').innerHTML = titles;

    const schedules = Object.entries(SCHEDULES).map(([id, s]) =>
      `<button type="button" class="opt" role="radio" aria-checked="false" data-schedule="${id}"><span class="o-ico">${svg(SCHEDULE_ICON)}</span>
        <span class="txt"><b>Günde ${s.title}</b><small>${esc(s.detail)}</small></span></button>`).join('');
    $('#f-schedules').innerHTML = schedules;
    $('#g-schedules').innerHTML = schedules;

    const dests = [
      ['domestic', 'Yurt içi', `${rates.busFares.origin}'den otobüs fiyat listesi`],
      ['abroad', 'Yurt dışı', 'Ülkeye göre döviz gündeliği'],
      ['kktc', 'KKTC', 'Sabit gündelik'],
    ];
    $('#g-dests').innerHTML = dests.map(([id, title, sub]) =>
      `<button type="button" class="opt" role="radio" aria-checked="false" data-dest="${id}"><span class="o-ico">${svg(DEST_ICONS[id])}</span>
        <span class="txt"><b>${title}</b><small>${esc(sub)}</small></span></button>`).join('');

    $('#g-country').innerHTML = rates.foreign.map((c) => `<option value="${c.id}">${esc(c.name)} · ${esc(c.currency)}</option>`).join('');
    $('#g-coverage').innerHTML = Object.entries(COVERAGE).map(([id, c]) => `<option value="${id}">${esc(c.title)}</option>`).join('');
    const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${hh(h)}</option>`).join('');
    $('#g-nstart').innerHTML = hours;
    $('#g-nend').innerHTML = hours;
  }

  const HOUR_FIELDS = { 'f-fsc35': 'fsc35', 'f-fsc80': 'fsc80', 'f-night': 'night', 'f-gallery': 'gallery' };
  const clampHours = (v) => Math.min(250, Math.max(0, num(v)));

  function syncInputs() {
    $$('select[data-hours]').forEach((el) => {
      const [min, max] = el.dataset.hours.split('-').map(Number);
      el.innerHTML = halfHourOptions(min, max, 0);
    });
    $('#f-grade').value = String(state.grade);
    $('#g-grade').value = String(state.grade);
    $('#f-years').value = state.years;
    Object.entries(HOUR_FIELDS).forEach(([id, key]) => { $(`#${id}`).value = state[key] ? plain(state[key]).replace(/\./g, '') : ''; });
    $('#f-clothing').checked = state.clothing;
    $('#f-other-gross').value = state.otherGross;
    $('#f-deductions').value = state.deductions;
    $('#f-meal-days').value = state.mealDays;
    $('#f-meal-extra').value = state.mealExtra;
    const s = state.solo;
    $('#g-country').value = s.countryID;
    $('#g-rate').value = s.exchangeRate;
    $('#g-coverage').value = s.coverage;
    $('#g-round').checked = s.roundTrip;
    setHours('#g-out', s.travelExtraOut);
    setHours('#g-back', s.travelExtraBack);
    setHours('#g-extra-daily', s.extraDaily);
    $('#g-extra-days').value = s.extraDays;
    $('#g-nstart').value = String(s.nightStartHour);
    $('#g-nend').value = String(s.nightEndHour);
    $('#g-ncount').value = s.nightCount;
    $('#g-search').value = state.placeQuery;
  }

  // MARK: Takvim

  /** Ödeme dönemi takvimi: önceki ayın 15'i – bu ayın 14'ü, iki ay bloğu */
  function periodCalendar(kind, dayClass, opts = {}) {
    const p = period();
    const first = engine.keyOf(p.start), last = engine.keyOf(p.end - 1);
    const today = todayParts().key;
    const block = (y, m, from, to) => {
      let cells = WEEKDAYS.map((w) => `<span class="cal-wd">${w}</span>`).join('');
      cells += '<span></span>'.repeat(mondayIndex(y, m, from));
      for (let d = from; d <= to; d++) {
        const k = ymd(y, m, d);
        const cls = dayClass(k);
        const we = mondayIndex(y, m, d) >= 5 ? ' we' : '';
        const off = opts.disabled && opts.disabled(k), tag = opts.tag ? opts.tag(k) : '';
        cells += `<button type="button"${off ? ' disabled' : ''} class="day${off ? ' dis' : ''}${we}${k === today ? ' today' : ''} ${cls}" data-cal="${kind}" data-key="${k}" aria-pressed="${/\bsel\b/.test(cls)}" aria-label="${esc(longDay(k) + (opts.say ? opts.say(k) : ''))}">${d}${tag ? `<small>${tag}</small>` : ''}</button>`;
      }
      return `<div class="cal-month"><div class="cal-title">${MONTHS[m - 1]} ${y}</div><div class="cal-grid">${cells}</div></div>`;
    };
    const y1 = +first.slice(0, 4), m1 = +first.slice(5, 7), y2 = +last.slice(0, 4), m2 = +last.slice(5, 7);
    return `<div class="cal">${block(y1, m1, 15, daysIn(y1, m1))}${block(y2, m2, 1, 14)}</div>`;
  }

  function holidayMarks(k, hol, half) {
    if (half.includes(k)) return ' half';
    return hol.includes(k) ? ' hol' : '';
  }

  const legend = (hol, half, unpaid = false) => (unpaid || hol.some(isWeekday) || half.length ? `<div class="cal-legend" style="margin-top: 10px">${unpaid ? '<span><i class="k-paid"></i>Ücretli</span><span><i class="k-unpaid"></i>Ücretsiz</span>' : ''}${hol.some(isWeekday) ? '<span><i class="k-line"></i>Resmî tatil</span>' : ''}${half.length ? '<span><i class="k-half"></i>Arife</span>' : ''}</div>` : '');

  // MARK: Maaş bölümleri

  /** Seçilebilen ödeme ayları, eskiden yeniye (yıl dönümünde Ocak 2027 en sonda) */
  const monthOrder = () => MONTHS.map((_, k) => k + 1).sort((a, b) => payYear(a) - payYear(b) || a - b);
  const isWeekday = (k) => mondayIndex(+k.slice(0, 4), +k.slice(5, 7), +k.slice(8, 10)) < 5;
  const row = (attr, title, text, act, on) => `<button type="button" class="hub-row${on ? ' on' : ''}" ${attr}>
        <span class="txt"><b>${esc(title)}</b><small>${esc(text)}</small></span><em>${act}</em></button>`;

  /** Derece yükselmesi: 15 Nisan Mayıs, 15 Eylül Ekim maaşına yansır (uygulamadaki GradeRaise) */
  function raiseCard() {
    const g = +state.grade, max = rates.wageTable.hourly.length;
    if (![5, 10].includes(state.month) || state.raiseDone[state.month] || !g || g >= max) return '';
    return `<div class="raise"><b>${state.month === 5 ? "15 Nisan'da" : "15 Eylül'de"} derece yükselmesi var</b>
        <p>Bu dönem yeni dereceden ödenir. ${g}. dereceden ${g + 1}. dereceye geçtin mi?</p>
        <div class="raise-acts"><button type="button" class="btn line" data-action="raise" data-up="1">Evet, ${g + 1}. derece</button>
        <button type="button" class="btn line" data-action="raise" data-up="0">Değişmedi</button></div></div>`;
  }

  function taxText() {
    const r = taxRate();
    if (isJanuary()) return `%${pct(r)} · Ocak'ta matrah sıfırdan başlar`;
    if (r == null) return 'Devam edince sorulacak';
    return state.taxMode === 'manual' ? `%${pct(r)} · matrah ${tl(cumulative())}` : `%${pct(r)} · yaklaşık, seçtiğin dilimden`;
  }

  /** Uygulamadaki başlangıç ekranı: ay ve bilgiler tek yerde onaylanır */
  function renderStart() {
    state.taxKnown = taxRate() != null;
    const y = payYear(state.month), k = periodKeys(), order = monthOrder(), at = order.indexOf(state.month);
    const hol = holidayDays(), wd = hol.filter(isWeekday);
    const i = { year: y, month: state.month, workSchedule: schedule(), holidayDays: hol, sickDays: state.sick.slice(),
      leaves: state.leaves.map((l) => ({ ...l, hours: l.hours || 0, part: l.part || null })) };
    engine.applyAbsences(i);
    const nav = (delta, label, icon) => `<button type="button" class="cal-nav" data-action="month" data-delta="${delta}" aria-label="${label}"${order[at + delta] ? '' : ' disabled'}>${icon}</button>`;
    $('#m-start-title').textContent = state.guest ? 'Başkası için hesap' : 'Maaşını hesaplayalım';
    $('#m-start-sub').textContent = state.guest ? 'Kendi bilgilerin değişmez.' : 'Bilgilerin doğruysa devam et.';
    $('#m-start').innerHTML = `<div class="month-nav">${nav(-1, 'Önceki ay', iconPrev)}
        <div aria-live="polite"><b>14 ${MONTHS[state.month - 1]} ${y}</b><small>${esc(shortDay(k.first))} – ${esc(shortDay(k.last))}</small></div>${nav(1, 'Sonraki ay', iconNext)}</div>
      ${raiseCard()}
      <div class="hub">
        ${row('data-goto="m-title"', `${WORKER_TITLES[state.title].title} · ${state.grade}. derece`, `Günde ${SCHEDULES[schedule()].title} · ${num(state.years)} yıl`, 'Değiştir')}
        ${isJanuary() ? `<div class="hub-row still"><span class="txt"><b>Vergi dilimi</b><small>${esc(taxText())}</small></span></div>` : row('data-open="m-bracket"', 'Vergi dilimi', taxText(), taxRate() == null ? 'Gir' : 'Değiştir')}
        ${row('data-open="m-holidays"', wd.length ? `${wd.length} gün resmî tatil` : 'Resmî tatil yok', wd.length ? dayList(wd) : 'Bu dönemde hafta içi tatil yok', 'Değiştir')}
      </div>
      <p class="hint">Çalışma ${plain(i.workedHours + i.paidLeaveHours)} saat · hafta sonu ve tatil ${plain(i.holidayHours)} saat</p>
      ${state.guest ? '' : '<button type="button" class="text-btn" data-action="guest">Başkası için hesapla</button>'}`;
  }

  /** Görevde bilgiler bir kez sorulur, sonra tek satırda onaylanır */
  function renderTripStart() {
    $('#g-start').innerHTML = row('data-goto="g-title"', `${WORKER_TITLES[state.title].title} · ${state.grade}. derece`, `Günde ${SCHEDULES[schedule()].title} · %${pct(taxRate())} vergi dilimi`, 'Değiştir');
  }

  /** Ay değişince matrah da değişir: vergi yeniden sorulur */
  function setMonth(m) {
    state.month = m;
    Object.assign(state, { taxMode: 'bracket', rate: null, cumulative: '' });
    applyMonthDefaults();
    dropOutsidePeriod();
    renderStart();
  }

  function renderTitles() {
    $$('[data-title]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.title === state.title)));
  }

  /** Günlük çalışma süresi (8,5 / 7,5); seçilmeden geçilmez */
  const schedule = () => state.schedule || 'h85';
  function renderSchedules() {
    $$('[data-schedule]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.schedule === state.schedule)));
  }

  /** Matrah alanı ve dilim düğmeleri aynı ekranda: hangisi biliniyorsa o. Görevde yalnız dilim gerektiği için önce dilim */
  const MAX_CUM = 10000000;
  function renderTax() {
    $$('[data-tax-box]').forEach((box) => {
      const which = box.dataset.taxBox;
      const prev = MONTHS[(state.month + 10) % 12];
      const field = `<div><label for="cum-${which}">${which === 'm' ? 'Kümülatif vergi matrahı (₺)' : 'Dilimini bilmiyorsan kümülatif vergi matrahını yaz (₺)'}</label>
            <input id="cum-${which}" data-cum type="text" inputmode="decimal" autocomplete="off" placeholder="Ör. 1.131.019,74" value="${esc(state.cumulative)}"></div>
           <div class="tax-result" data-cum-result></div>`;
      const picks = `<div class="tax-pick"><p class="tax-q">${which === 'm' ? 'Matrahını bilmiyor musun? Dilimini seç.' : 'Vergi dilimin'}</p>
          <div class="seg five big" role="radiogroup" aria-label="Vergi dilimi">${taxBrackets().map((b) =>
            `<button type="button" role="radio" aria-checked="${state.taxMode === 'bracket' && state.rate === b.rate}" data-rate="${b.rate}">%${pct(b.rate)}</button>`).join('')}</div>
          ${which === 'm' ? '<p class="hint">Sonuç yaklaşık olur; dilim sınırına yakınsan vergi biraz daha fazla çıkabilir.</p>' : ''}</div>`;
      box.innerHTML = which === 'm' ? field + picks : picks + field;
      if (which === 'm') $('#m-bracket-sub').textContent = `14 ${prev} bordrosunda “KÜM. VRG. MATRAHI” satırındaki rakam.`;
    });
    renderCumResult();
  }

  function renderCumResult() {
    $$('[data-cum-result]').forEach((el) => {
      const c = cumulative();
      el.hidden = !(c > 0);
      if (c > MAX_CUM) el.innerHTML = '<span>Tutar çok büyük görünüyor. Kuruştan önce virgül koy.</span>';
      else if (c > 0) {
        const r = engine.bracketRate(c, payYear(state.month));
        el.innerHTML = `<b>%${pct(r)}</b><span>${tl(c)} matrah %${pct(r)} dilimine denk geliyor.</span>`;
      }
    });
  }

  function renderHolidays() {
    const hol = holidayDays();
    const half = engine.halfHolidays(payYear(state.month), state.month, hol);
    $('#holiday-cal').innerHTML = periodCalendar('holiday', (k) => (hol.includes(k) ? 'sel' : '') + (half.includes(k) ? ' half' : '')) +
      '<div class="cal-legend" style="margin-top: 10px"><span><i class="k-hol"></i>Tatil</span><span><i class="k-half"></i>Arife (öğleden sonra tatil)</span></div>';
    const weekday = hol.filter((k) => mondayIndex(+k.slice(0, 4), +k.slice(5, 7), +k.slice(8, 10)) < 5);
    const h = engine.defaultHours(payYear(state.month), state.month, hol, schedule());
    const info = [weekday.length
      ? `${weekday.length} hafta içi tatil günü · çalışma ${plain(h.worked)} sa, tatil ${plain(h.holiday)} sa`
      : 'Bu dönemde hafta içine denk gelen tatil yok.'];
    const sc = SCHEDULES[schedule()];
    if (half.length) info.push(schedule() === 'h85'
      ? `Arife (${half.map(shortDay).join(', ')}): sabah 08.00–12.00 çalışılır, öğleden sonra 13.00–17.30 tatildir. İdari izinle tam gün tatil olduysa günü takvimden işaretle.`
      : `Arife (${half.map(shortDay).join(', ')}): öğleden önce ${plain(sc.arifeWork)} saat çalışılır, kalan ${plain(sc.arifeHoliday)} saat tatildir. İdari izinle tam gün tatil olduysa günü takvimden işaretle.`);
    $('#holiday-info').innerHTML = info.map((t) => `<p>${esc(t)}</p>`).join('');
  }

  function toggleHoliday(k) {
    if (official().includes(k)) {
      if (state.holidayOff.has(k)) state.holidayOff.delete(k); else state.holidayOff.add(k);
    } else if (state.extraHolidays.includes(k)) state.extraHolidays = state.extraHolidays.filter((x) => x !== k);
    else state.extraHolidays.push(k);
    renderHolidays();
  }

  /** "1 gün ücretli izin" / "12,5 saat ücretsiz izin" (uygulamadaki HomeView.leaveText) */
  function leaveText(hours, unpaid) {
    const days = hours / SCHEDULES[schedule()].daily;
    const label = unpaid ? 'ücretsiz izin' : 'ücretli izin';
    return Math.abs(days * 2 - Math.round(days * 2)) < 0.01 ? `${plain(days)} gün ${label}` : `${plain(hours)} saat ${label}`;
  }

  /** Güne dokununca izin hemen eklenir; tür ve ücret aynıysa kaldırılır, farklıysa değişir (uygulamadaki PayrollInput.tapLeave) */
  function tapLeave(k) {
    const old = state.leaves.filter((l) => l.date === k);
    const rest = state.leaves.filter((l) => l.date !== k);
    const o = old[0], kind = state.leaveKind;
    const same = old.length === 1 && o.kind === kind && (kind !== 'half' || o.part === state.leavePart) && (kind !== 'hourly' || o.hours === state.hourlyHours) && !!o.unpaid === state.leaveUnpaid;
    if (!same) {
      const l = { id: Date.now() + Math.random(), date: k, kind, unpaid: state.leaveUnpaid, mealCut: kind !== 'hourly' && !!(o && o.mealCut) };
      if (kind === 'half') l.part = state.leavePart;
      if (kind === 'hourly') l.hours = state.hourlyHours;
      rest.push(l);
      state.sick = state.sick.filter((x) => x !== k);
    }
    state.leaves = rest;
  }

  /** Yemek yalnız tam ya da yarım gün izinde, normal iş gününde kesilir (arife ve tatilde yemek çıkmaz) */
  function mealCutApplies(l) {
    const hol = holidayDays();
    return l.kind !== 'hourly' && engine.countedHours(l, hol, schedule()) > 0 && !engine.isHalfHoliday(l.date, hol);
  }

  /** İzin yeni eklendiyse ne zaman yazdırıldığı sorulur; pencere kapatılırsa yemek kesilmez */
  function askMealCut(k, before) {
    const l = state.leaves.find((x) => x.date === k);
    if (!l || !mealCutApplies(l) || (before && before.kind !== 'hourly')) return;
    const box = $('#ask-meal');
    box.dataset.key = k;
    $('#ask-meal-title').textContent = `${shortDay(k)} iznini ne zaman yazdırdın?`;
    box.showModal();
  }

  function tapSick(k) {
    if (state.sick.includes(k)) { state.sick = state.sick.filter((x) => x !== k); return; }
    state.sick = state.sick.concat(k).sort();
    state.leaves = state.leaves.filter((l) => l.date !== k);
  }

  function renderLeaveStep() {
    $$('[data-leave-kind]').forEach((b) => b.setAttribute('aria-checked', String(state.leaveKind === b.dataset.leaveKind)));
    $$('[data-leave-paid]').forEach((b) => b.setAttribute('aria-checked', String(state.leaveUnpaid === (b.dataset.leavePaid === '0'))));
    $$('[data-leave-part]').forEach((b) => {
      b.setAttribute('aria-checked', String(state.leavePart === b.dataset.leavePart));
      b.querySelector('small').textContent = halfPartText(b.dataset.leavePart, schedule());
    });
    $('#leave-part').hidden = state.leaveKind !== 'half';
    $('#leave-hourly').hidden = state.leaveKind !== 'hourly';
    $('#leave-hours-sel').value = String(state.hourlyHours);
    const hol = holidayDays();
    const half = engine.halfHolidays(payYear(state.month), state.month, hol);
    const on = (k) => state.leaves.find((l) => l.date === k);
    $('#leave-cal').innerHTML = periodCalendar('leave', (k) => (on(k) ? (on(k).unpaid ? 'sel unpaid' : 'sel') : '') + holidayMarks(k, hol, half), {
      disabled: (k) => !on(k) && !engine.isWorkday(k, hol),
      tag: (k) => { const l = on(k); return !l || l.kind === 'full' ? '' : l.kind === 'half' ? 'yarım' : `${plain(l.hours)} sa`; },
      say: (k) => { const l = on(k); return l ? `, ${l.unpaid ? 'ücretsiz' : 'ücretli'} izin` : ''; },
    }) + legend(hol, half, state.leaves.some((l) => l.unpaid));
    renderLeaves();
    nextLabel();
  }

  function renderLeaves() {
    const hol = holidayDays();
    const box = $('#leave-list');
    if (!state.leaves.length) { box.innerHTML = ''; return; }
    const sorted = state.leaves.slice().sort((a, b) => a.date.localeCompare(b.date));
    const rows = sorted.map((l) => {
      const counted = engine.countedHours(l, hol, schedule());
      const arife = engine.isHalfHoliday(l.date, hol);
      const open = state.openLeave === l.id;
      const text = counted === 0 ? 'tatil günü, sayılmaz' : `${leaveTitle(l)} · ${plain(counted)} sa · ${l.unpaid ? 'ücretsiz' : 'ücretli'}${arife ? ' · arife' : ''}${l.mealCut ? ' · yemek kesilir' : ''}`;
      const pay = (v, name) => `<button type="button" role="radio" aria-checked="${!!l.unpaid === v}" data-leave-pay="${l.id}" data-unpaid="${v ? 1 : ''}">${name}</button>`;
      return `<div class="row leave-row">
        <button type="button" class="leave-open" data-leave-open="${l.id}" aria-expanded="${open}"><span class="info"><span class="when">${esc(longDay(l.date))}</span>
        <span class="what${l.unpaid ? ' unpaid' : ''}">${esc(text)}</span></span><em>${open ? 'Kapat' : 'Ayrıntı'}</em></button>
        <button type="button" class="icon-btn" data-action="remove-leave" data-id="${l.id}" aria-label="${esc(shortDay(l.date))} iznini sil">${iconTrash}</button>
        ${open ? `<div class="leave-more"><div class="seg" role="radiogroup" aria-label="Ücret">${pay(false, 'Ücretli')}${pay(true, 'Ücretsiz')}</div>
        ${mealCutApplies(l) ? `<label class="check"><input type="checkbox" data-leave-meal="${l.id}"${l.mealCut ? ' checked' : ''}><span>İzni aynı gün yazdırdım<small>Bir günlük yemek ücreti kesilir</small></span></label>` : ''}</div>` : ''}
      </div>`;
    });
    const t = engine.leaveTotals(state.leaves, hol, schedule());
    const all = state.leaves.every((l) => l.unpaid);
    box.innerHTML = `<div class="list">${rows.join('')}</div>
      ${state.leaves.length > 1 ? `<label class="check"><input type="checkbox" data-leave-all${all ? ' checked' : ''}><span>Hepsi ücretsiz izin</span></label>` : ''}
      <div class="totals">${t.paid ? `<span>Ücretli izin <strong>${plain(t.paid)} sa</strong></span>` : ''}${t.unpaid ? `<span>Ücretsiz izin <strong>${plain(t.unpaid)} sa</strong></span>` : ''}</div>`;
  }

  // MARK: Bu dönem neler oldu

  function dayList(keys) {
    const t = keys.slice().sort().slice(0, 4).map((k) => `${+k.slice(8, 10)} ${MONTHS[+k.slice(5, 7) - 1].slice(0, 3)}`).join(', ');
    return keys.length > 4 ? `${t} +${keys.length - 4}` : t;
  }

  function renderHub() {
    const k = periodKeys();
    $('#hub-period').textContent = `${shortDay(k.first)} – ${shortDay(k.last)}`;
    const unpaid = state.leaves.filter((l) => l.unpaid).length, n = state.leaves.length;
    const ot = [[state.fsc35 + state.fsc80, 'mesai'], [state.night, 'gece'], [state.gallery, 'galeri']].filter((x) => x[0] > 0).map((x) => `${plain(x[0])} sa ${x[1]}`).join(' · ');
    const bonusName = { none: 'yok', half: 'yarım', full: 'tam' };
    const bonusText = [state.prevBonus ? `Geçen ay ${bonusName[state.prevBonus]}` : '', state.bonusAsked ? `Bu ay ${!state.bonus ? 'yok' : state.bonus === engine.payroll.bonusHours ? 'tam' : 'yarım'}` : ''].filter(Boolean).join(' · ');
    const ex = [state.clothing ? 'giyecek yardımı' : '', state.otherGross ? `ek ödeme ${tl(state.otherGross)}` : '', state.deductions ? `kesinti ${tl(state.deductions)}` : ''].filter(Boolean).join(' · ');
    const rows = [
      ['m-leave', 'İzin', n ? `${n} gün${unpaid ? (unpaid === n ? ' ücretsiz' : ` (${unpaid} ücretsiz)`) : ''} · ${dayList(state.leaves.map((l) => l.date))}` : ''],
      ['m-sick', 'Rapor (hastalık)', state.sick.length ? `${state.sick.length} gün · ${dayList(state.sick)}` : ''],
      ['m-trips', 'Görev', state.trips.length ? `${state.trips.length} görev` : ''],
      ['m-overtime', 'Fazla mesai, gece, galeri', ot],
      ['m-meal', 'Yemek raporu', state.meal === 'all' ? 'Tüm dönem' : state.meal === 'custom' ? `${plain(state.mealDays)} gün` : ''],
      ['m-extras', 'Giyecek yardımı, kesinti', ex],
      ['m-bonus', 'İkramiye', bonusText],
    ];
    const empty = (id) => (id === 'm-bonus' ? 'Son adımda soracağız' : 'Yok');
    $('#hub').innerHTML = rows.map(([id, title, text]) => row(`data-open="${id}"`, title, text || empty(id), text ? 'Değiştir' : id === 'm-bonus' ? 'Seç' : '+ Ekle', !!text)).join('');
  }

  function renderSick() {
    const hol = holidayDays();
    const half = engine.halfHolidays(payYear(state.month), state.month, hol);
    $('#sick-cal').innerHTML = periodCalendar('sick', (k) => (state.sick.includes(k) ? 'sel' : '') + holidayMarks(k, hol, half)) + legend(hol, half);
    $('#sick-info').textContent = state.sick.length ? `${state.sick.length} gün rapor, ${state.sick.filter((k) => engine.isWorkday(k, hol)).length} iş günü çalışmadan düşülür.` : '';
    nextLabel();
  }

  function renderMeal() {
    $$('#f-meal .opt').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.meal === state.meal)));
    $('#meal-fields').hidden = state.meal === 'none';
    $('#meal-days-wrap').hidden = state.meal !== 'custom';
    $('#meal-extra-wrap').hidden = state.meal !== 'all';
    $('#f-meal-days').value = state.mealDays;
    renderMealTotal();
  }

  function renderMealTotal() {
    const r = state.meal === 'none' ? null : compute(true).r;
    $('#meal-total').textContent = r ? `${plain(r.mealReportDays)} gün × ${tl(r.mealReportDaily)} = ${tl(r.mealReportNet)}` : '';
  }

  /** Son adım: geçen ayın ve bu ayın ikramiyesi */
  function renderBonus() {
    const prevMonth = MONTHS[(state.month + 10) % 12], h = engine.hourlyWage(+state.grade), pr = engine.payroll;
    $('#prev-bonus-title').textContent = `Geçen ay (${prevMonth}) ikramiye yattı mı?`;
    $('#bonus-title').textContent = `Bu ay (${MONTHS[state.month - 1]}) ikramiye var mı?`;
    $$('[data-prev-bonus]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.prevBonus === state.prevBonus)));
    $$('#f-bonus [data-bonus]').forEach((b) => b.setAttribute('aria-checked', String(state.bonusAsked && num(b.dataset.bonus) === state.bonus)));
    let prev = '';
    if (state.prevBonus === 'half') prev = `SGK ve işsizlik kesintisi (${tl(r2(r2(pr.halfBonusHours * h) * 0.15))}) bu ayın maaşından yapılır.`;
    else if (state.prevBonus === 'full') prev = "Tam ikramiyenin SGK'sı geçen ay kesildi, bu ayı etkilemez.";
    else if (!state.prevBonus && state.month === 1) prev = "Aralık'ta yatan ilave tediye yarım ikramiyedir.";
    $('#prev-bonus-info').textContent = prev;
    let now = '';
    if (state.bonusAsked && state.bonus) {
      now = `Brüt ${tl(r2(state.bonus * h))}. ${state.bonus === pr.bonusHours ? "Maaşla aynı bordroda, SGK'sı bu ay kesilir." : "Maaştan sonra yatar, SGK'sı gelecek ay kesilir."}`;
    }
    $('#bonus-info').textContent = now;
  }

  // MARK: Görev tarih seçici (uygulamadaki gibi: gidiş gününe dokun, ardından dönüş sorulur)

  const datePart = (s) => (s ? s.slice(0, 10) : '');
  const timePart = (s, fallback) => (s ? s.slice(11, 16) : fallback);

  function addHour(s) {
    const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13) + 1, +s.slice(14, 16)));
    return `${ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }

  function defaultView(t) {
    if (t.view) return t.view;
    const base = datePart(t.phase === 'end' ? t.end || t.start : t.start);
    if (base) return base.slice(0, 7);
    const today = todayParts().key;
    if (flow === 'gorev') return today.slice(0, 7);
    // Maaştaki görev: bugün dönemin içindeyse bu ay, değilse dönemin son ayı
    const k = periodKeys();
    return (today >= k.first && today <= k.last ? today : k.last).slice(0, 7);
  }

  /** İlk dokunuş gidiş, ikincisi dönüş; gidişten önceki güne dokunulursa o gün yeni gidiş olur */
  function pickTripDay(t, k) {
    if (t.phase === 'start' || !t.start || k < datePart(t.start)) {
      const again = t.phase === 'end';
      t.start = `${k}T${t.startTime}`;
      if (again || !t.end || t.end <= t.start) t.end = `${k}T${t.endTime}`;
      if (t.end <= t.start) t.end = addHour(t.start);
      t.phase = 'end';
    } else {
      const merged = `${k}T${t.endTime}`;
      t.end = merged > t.start ? merged : addHour(t.start);
    }
    t.view = k.slice(0, 7);
    // Tarih değişince geceler ve hafta sonları yeniden otomatik sayılır
    t.hotelNights = t.saturdaysWorked = t.weekendTravelDays = '';
    renderSoloDates();
  }

  /** part: "sh", "sm" (gidiş saati, dakikası), "eh", "em" (dönüş) */
  function setTripTime(t, part, value) {
    const phase = part[0] === 's' ? 'start' : 'end';
    const cur = t[`${phase}Time`].split(':');
    cur[part[1] === 'h' ? 0 : 1] = pad(value);
    t[`${phase}Time`] = cur.join(':');
    if (t[phase]) t[phase] = `${datePart(t[phase])}T${t[`${phase}Time`]}`;
  }

  function datePickerHTML(t) {
    const view = defaultView(t);
    const y = +view.slice(0, 4), m = +view.slice(5, 7);
    const sd = datePart(t.start), ed = datePart(t.end);
    const today = todayParts().key;
    let cells = WEEKDAYS.map((w) => `<span class="cal-wd">${w}</span>`).join('');
    cells += '<span></span>'.repeat(mondayIndex(y, m, 1));
    for (let d = 1; d <= daysIn(y, m); d++) {
      const k = ymd(y, m, d);
      let cls = mondayIndex(y, m, d) >= 5 ? ' we' : '';
      if (k === today) cls += ' today';
      if (k === sd) cls += ' start';
      else if (k === ed) cls += ' end';
      else if (sd && ed && k > sd && k < ed) cls += ' in-range';
      cells += `<button type="button" class="day${cls}" data-tday="${k}" aria-label="${esc(longDay(k))}">${d}</button>`;
    }
    const tile = (phase, label, dt, fallback) => `<button type="button" class="dtile${t.phase === phase ? ' on' : ''}" data-tphase="${phase}" aria-pressed="${t.phase === phase}">
        <small>${label}</small><b>${dt ? esc(tileFmt.format(dateOfKey(datePart(dt)))) : 'Seç'}</b><span>${esc(timePart(dt, fallback))}</span></button>`;
    const timeRow = (p, label, time) => {
      const [th, tm] = time.split(':').map(Number);
      const mins = [0, 15, 30, 45];
      if (!mins.includes(tm)) mins.push(tm);
      const opts = (list, cur) => list.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${pad(v)}</option>`).join('');
      return `<div class="time-row"><span class="tl">${iconClock}${label}</span>
        <select data-ttime="${p}h" aria-label="${label}, saat">${opts(Array.from({ length: 24 }, (_, h) => h), th)}</select>
        <select data-ttime="${p}m" aria-label="${label}, dakika">${opts(mins.sort((x, y) => x - y), tm)}</select></div>`;
    };
    let pills = '';
    if (validDates(t)) {
      const days = engine.calculateTrip(engine.worker(1, 0.15, 'isci'), tripModel(t)).taskDays;
      pills = `<div class="pills"><span>${days} görev günü</span><span>${engine.tripNights(tripModel(t))} gece</span></div>`;
    }
    return `<div class="datepick">
      <div class="dtiles">${tile('start', 'Gidiş', t.start, t.startTime)}${tile('end', 'Dönüş', t.end, t.endTime)}</div>
      <div class="cal"><div class="cal-month">
        <div class="cal-title"><button type="button" class="cal-nav" data-tnav="-1" aria-label="Önceki ay">${iconPrev}</button>
          <span>${MONTHS[m - 1]} ${y}</span>
          <button type="button" class="cal-nav" data-tnav="1" aria-label="Sonraki ay">${iconNext}</button></div>
        <div class="cal-grid">${cells}</div></div></div>
      ${timeRow('s', 'Hareket saati', t.startTime)}
      ${timeRow('e', 'Dönüş saati', t.endTime)}
      ${pills}
    </div>`;
  }

  // MARK: Maaştaki görevler

  const sortedPlaces = rates.busFares.items.slice().sort((a, b) => a.name.localeCompare(b.name, 'tr'));

  /** Formdaki görev → motorun görev modeli */
  function tripModel(t) {
    return {
      destination: t.destination, start: t.start, end: t.end,
      placeID: t.destination === 'domestic' && t.placeID ? t.placeID : null,
      countryID: t.countryID, exchangeRate: num(t.exchangeRate), coverage: t.coverage,
      roundTrip: t.roundTrip, stayedAtHotel: t.stayedAtHotel, hotelNights: optNum(t.hotelNights),
      transport: t.transport.map((x) => ({ kind: x.kind, amount: num(x.amount) })),
      travelExtraOut: num(t.travelExtraOut), travelExtraBack: num(t.travelExtraBack),
      saturdaysWorked: optNum(t.saturdaysWorked), sundaysWorked: optNum(t.sundaysWorked),
      weekendTravelDays: optNum(t.weekendTravelDays), extraWorkHours: num(t.extraWorkHours),
      nightStartHour: t.nightStartHour === '' ? null : +t.nightStartHour,
      nightEndHour: t.nightEndHour === '' ? null : +t.nightEndHour,
      nightCount: num(t.nightCount),
    };
  }

  const validDates = (t) => /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(t.start) && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(t.end) && t.end > t.start;

  function tripProblems(t) {
    const out = [];
    if (!t.start || !t.end) out.push('gidiş ve dönüş gününü seç');
    else if (!validDates(t)) out.push('dönüş, gidişten sonra olmalı');
    else if (!engine.tripInPeriod(soloModel(t), payYear(state.month), state.month)) out.push('dönüşü bu ödeme dönemi içinde olmalı');
    if (t.destination === 'abroad' && !(num(t.exchangeRate) > 0)) out.push('döviz kurunu gir');
    return out;
  }

  const tripRangeText = (t) => { const a = datePart(t.start), b = datePart(t.end); return a === b ? shortDay(a) : `${shortDay(a)} – ${shortDay(b)}`; };

  function renderTrips() {
    const w = engine.worker(+state.grade || 1, taxRate() || 0.15, state.title, schedule());
    $('#trip-list').innerHTML = state.trips.map((t) => {
      const problems = tripProblems(t), m = soloModel(t);
      let text;
      if (problems.length) text = `Hesaba katılamadı: ${problems.join(', ')}.`;
      else { const r = engine.calculateTrip(w, m); text = `${r.taskDays} gün · banka ile ${tl(r.bankaTL)} · bordroya ${tl(r.primTL + r.mealTL)}`; }
      return `<div class="row trip-row"><span class="info"><span class="when">${esc(placeName(m))}</span><span class="what">${esc(tripRangeText(t))}</span><span class="what${problems.length ? ' unpaid' : ''}">${esc(text)}</span></span>
        <button type="button" class="text-btn" data-action="edit-trip" data-trip="${t.id}">Düzenle</button>
        <button type="button" class="icon-btn" data-action="remove-trip" data-trip="${t.id}" aria-label="${esc(placeName(m))} görevini sil">${iconTrash}</button></div>`;
    }).join('');
    $('#add-trip-label').textContent = state.trips.length ? 'Başka görev ekle' : 'Görev ekle';
  }

  /** Maaşa eklenen görev, görev hesabındaki sorularla girilir */
  const TRIP_STEPS = ['g-dest', 'g-place', 'g-dates', 'g-sunday', 'g-hotel', 'g-travel', 'g-extra', 'g-night'];
  const inTrip = () => flow === 'maas' && !!sub && TRIP_STEPS.includes(sub);
  let tripBase = 0;   // görev listesinin geçmişteki yeri: kaydedince oraya dönülür

  function openTrip(t) {
    state.solo = t ? structuredClone(t) : soloTrip();
    state.solo.phase = 'start';
    state.placeQuery = '';
    tripBase = history.state.n;
    syncInputs();
    openSub('g-dest');
  }
  function saveTrip() {
    const t = structuredClone(state.solo), k = state.trips.findIndex((x) => x.id === t.id);
    if (k < 0) state.trips.push(t); else state.trips[k] = t;
    history.go(tripBase - history.state.n);
  }

  // MARK: Tek görev (Görev hesapla)

  const SOLO_FIELDS = {
    'g-country': 'countryID', 'g-rate': 'exchangeRate', 'g-coverage': 'coverage',
    'g-round': 'roundTrip', 'g-out': 'travelExtraOut', 'g-back': 'travelExtraBack',
    'g-sat': 'saturdaysWorked', 'g-wtravel': 'weekendTravelDays',
    'g-extra-daily': 'extraDaily', 'g-extra-days': 'extraDays', 'g-nstart': 'nightStartHour', 'g-nend': 'nightEndHour', 'g-ncount': 'nightCount',
  };

  /** Sihirbazdaki tek görev → motorun görev modeli */
  function soloModel(s = state.solo) {
    const m = tripModel(s);
    m.extraWorkHours = s.extraYes ? r2(num(s.extraDaily) * num(s.extraDays)) : 0;
    // Pazar genelde haftalık izin: yalnız seçilen Pazarlar çalışılmış sayılır
    const sundays = interiorSundays(s);
    m.sundaysWorked = s.sundayYes ? s.sundayDays.filter((k) => sundays.includes(k)).length : 0;
    if (!s.nightYes) { m.nightStartHour = null; m.nightEndHour = null; m.nightCount = 0; }
    return m;
  }

  function placeName(m) {
    if (m.destination === 'abroad') return (rates.foreign.find((c) => c.id === m.countryID) || {}).name || 'Yurt dışı';
    if (m.destination === 'kktc') return 'KKTC';
    return (rates.busFares.items.find((b) => b.id === m.placeID) || {}).name || 'Yurt içi';
  }

  function renderDests() {
    $$('#g-dests .opt').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.dest === state.solo.destination)));
  }

  function renderPlace() {
    const s = state.solo;
    const abroad = s.destination === 'abroad';
    $('#g-domestic').hidden = abroad;
    $('#g-abroad').hidden = !abroad;
    $('#g-place-title').textContent = abroad ? 'Hangi ülke?' : 'Görev yeri neresi?';
    $('#g-place-sub').textContent = abroad
      ? 'Yurt dışı gündelik cetvelindeki ülkeler. Kuru TCMB döviz satış kurundan gir.'
      : `${rates.busFares.origin}'den otobüs ücreti bu listeden alınır.`;
    if (abroad) {
      const c = rates.foreign.find((x) => x.id === s.countryID) || rates.foreign[0];
      $('#g-rate-label').textContent = `Kur (1 ${c.currency} = ? ₺)`;
      return;
    }
    const q = state.placeQuery.trim().toLocaleLowerCase('tr');
    const list = q ? sortedPlaces.filter((p) => p.name.toLocaleLowerCase('tr').includes(q)) : sortedPlaces;
    $('#g-places').innerHTML = list.length
      ? list.map((p) => `<button type="button" class="place" role="radio" aria-checked="${p.id === s.placeID}" data-place="${p.id}"><span>${esc(p.name)}</span>${p.fare != null ? `<small>${tl(p.fare)}</small>` : ''}</button>`).join('')
      : '<p class="hint">Bu adla yer bulunamadı.</p>';
  }

  function renderSoloDates() {
    const s = state.solo;
    $('#g-dates-sub').textContent = s.phase === 'start' ? 'Gidiş gününe dokun.' : 'Dönüş gününe dokun.';
    $('#g-datepicker').innerHTML = datePickerHTML(s);
  }

  function renderSunday() {
    const s = state.solo;
    const sundays = interiorSundays(s);
    s.sundayDays = s.sundayDays.filter((k) => sundays.includes(k));
    $('#g-sunday-sub').textContent = `Görev aralığında ${sundays.length} Pazar var. Pazar genelde haftalık izin günüdür; çalışmadıysan o gün yalnız harcırah ödenir. Çalıştıysan günleri seç: her Pazar için +2 günlük ücret eklenir.`;
    $$('[data-yes="sunday"]').forEach((b) => b.setAttribute('aria-checked', String(s.sundayYes === (b.dataset.value === '1'))));
    const box = $('#g-sunday-days');
    box.hidden = !s.sundayYes;
    box.innerHTML = sundays.map((k) => {
      const on = s.sundayDays.includes(k);
      return `<button type="button" class="sun-day" data-sunday="${k}" aria-pressed="${on}" aria-label="${esc(longDay(k))}"><b>${+k.slice(8, 10)}</b><small>${MONTHS[+k.slice(5, 7) - 1].slice(0, 3)} · Paz</small></button>`;
    }).join('');
    $('#g-sunday-total').textContent = s.sundayYes ? `${s.sundayDays.length} Pazar çalışıldı` : '';
  }

  function renderHotel() {
    const s = state.solo;
    const total = validDates(s) ? engine.tripNights(soloModel()) : 0;
    $('#g-hotel-sub').textContent = `Görevde toplam ${total} gece var. Yolda (otobüste) geçen geceleri düşün.`;
    const n = s.hotelNights === '' ? total : Math.min(num(s.hotelNights), total);
    $('#g-nights').textContent = `${n} gece`;
    $('[data-action="nights"][data-delta="-1"]').disabled = n <= 0;
    $('[data-action="nights"][data-delta="1"]').disabled = n >= total;
  }

  function renderTravel() {
    const s = state.solo;
    const domestic = s.destination === 'domestic';
    $('#g-round-wrap').hidden = !domestic;
    const fare = domestic ? sortedPlaces.find((p) => p.id === s.placeID) : null;
    $('#g-round-hint').textContent = fare && fare.fare != null ? `${fare.name}: tek yön ${tl(fare.fare)}` : 'Görev yeri seçilmediyse otobüs ücreti eklenmez';
    $('#g-back-wrap').hidden = domestic && !s.roundTrip;
    const auto = validDates(s) ? engine.autoWeekend(soloModel()) : null;
    // Yalnız gereken sorulur: aralıkta Cumartesi ya da hafta sonu yol günü yoksa alan gizli
    const auto2 = (id, raw, value, max) => { const el = $(id); el.value = raw === '' ? value : raw; el.max = max; $(`${id}-wrap`).hidden = !(max > 0); };
    auto2('#g-sat', s.saturdaysWorked, auto ? auto.saturdays : 0, auto ? auto.saturdays : 0);
    auto2('#g-wtravel', s.weekendTravelDays, auto ? auto.travel : 0, auto && auto.travel ? 2 : 0);
    const sel = (v, cur) => (String(v) === String(cur) ? ' selected' : '');
    $('#g-transport').innerHTML = s.transport.map((x, xi) => `<div class="transport-row">
        <div><label for="g-tk${xi}">Ek yol gideri</label><select id="g-tk${xi}" data-gtransport="${xi}" data-key="kind">
          ${Object.entries(TRANSPORT_KINDS).map(([id, name]) => `<option value="${id}"${sel(id, x.kind)}>${name}</option>`).join('')}</select></div>
        <div><label for="g-ta${xi}">Tutar (₺)</label><input id="g-ta${xi}" type="number" inputmode="decimal" min="0" step="0.01" data-gtransport="${xi}" data-key="amount" value="${esc(x.amount)}"></div>
        <button type="button" class="icon-btn" data-action="g-remove-transport" data-index="${xi}" aria-label="Ek yol giderini sil">${iconTrash}</button>
      </div>`).join('');
  }

  function renderYes() {
    const s = state.solo;
    const sc = SCHEDULES[schedule()];
    $('#g-extra-sub').textContent = `Görev yerinde normal mesai (günde ${sc.title}) dışında çalıştığın saatler. Haftada ${plain(sc.topUp)} saate kadar %35, fazlası %80 zamlı ödenir.`;
    $$('[data-yes="extra"], [data-yes="night"]').forEach((b) => {
      const v = b.dataset.yes === 'extra' ? s.extraYes : s.nightYes;
      b.setAttribute('aria-checked', String(v != null && v === (b.dataset.value === '1')));
    });
    const days = validDates(s) ? Math.max(engine.calculateTrip(engine.worker(1, 0.15, 'isci'), tripModel(s)).taskDays, 1) : 1;
    $('#g-extra-days').max = $('#g-ncount').max = days;
    $('#g-extra-fields').hidden = !s.extraYes;
    $('#g-extra-total').textContent = s.extraYes ? `Toplam ${plain(r2(num(s.extraDaily) * num(s.extraDays)))} saat · net fazla mesai olarak eklenir` : '';
    $('#g-night-fields').hidden = !s.nightYes;
    const w = engine.worker(1, 0.15, state.title, schedule());
    $('#g-night-sub').textContent = `Çalışma başlangıç ve bitiş saatini seç; 20:00–08:00 arasına düşen saatler gece çalışması sayılır ve her saat için saat ücretinin %${pct(w.nightRate)}'si prim ödenir. Ör. 14:00–24:00 → 4 saat.`;
    if (s.nightYes) {
      const per = engine.nightHoursPerNight({ nightStartHour: +s.nightStartHour, nightEndHour: +s.nightEndHour });
      $('#g-night-total').textContent = `Günde ${plain(per)} saat · toplam ${plain(per * num(s.nightCount))} saat gece çalışması`;
    } else $('#g-night-total').textContent = '';
  }

  // MARK: Sihirbaz

  const FLOWS = {
    maas: { label: 'Maaş hesabı', steps: ['m-title', 'm-schedule', 'm-grade', 'm-start', 'm-bracket', 'm-hub', 'm-bonus'] },
    gorev: { label: 'Görev hesabı', steps: ['g-title', 'g-schedule', 'g-grade', 'g-start', 'g-dest', 'g-place', 'g-dates', 'g-sunday', 'g-hotel', 'g-travel', 'g-extra', 'g-night'] },
  };

  /** Atlanacak sorular */
  const SKIP = {
    'm-bracket': () => isJanuary() || state.taxKnown,
    'g-start': () => !state.known,
    'g-place': () => state.solo.destination === 'kktc',
    'g-sunday': () => interiorSundays(state.solo).length === 0,
  };

  /** Her sorunun girişte yenilenen kısmı */
  const ENTER = {
    'm-start': renderStart,
    'g-start': renderTripStart,
    'm-title': renderTitles,
    'm-schedule': renderSchedules,
    'm-bracket': renderTax,
    'm-hub': renderHub,
    'm-holidays': renderHolidays,
    'm-overtime': () => { syncInputs(); $('#ot-info').textContent = `Haftada ilk ${plain(SCHEDULES[schedule()].topUp)} saat %35, fazlası %80 zamlıdır.`; },
    'm-leave': renderLeaveStep,
    'm-sick': renderSick,
    'm-meal': renderMeal,
    'm-trips': renderTrips,
    'm-extras': syncInputs,
    'm-bonus': renderBonus,
    'g-title': renderTitles,
    'g-schedule': renderSchedules,
    'g-grade': renderTax,
    'g-dest': renderDests,
    'g-place': renderPlace,
    'g-dates': renderSoloDates,
    'g-sunday': renderSunday,
    'g-hotel': renderHotel,
    'g-travel': renderTravel,
    'g-extra': renderYes,
    'g-night': renderYes,
  };

  const taxProblem = () => {
    const el = $('#form .q:not([hidden]) [data-cum]');
    if (taxRate() == null) return [{ el, msg: 'Matrahını yaz ya da vergi dilimini seç.' }];
    return state.taxMode === 'manual' && !isJanuary() && cumulative() > MAX_CUM ? [{ el, msg: 'Matrah çok büyük görünüyor. Kuruştan önce virgül koy.' }] : [];
  };

  /** Sorudan çıkmadan önce denetim: sorun varsa { el, msg } */
  const scheduleProblem = (box) => (state.schedule ? [] : [{ el: $(`${box} [data-schedule]`), msg: 'Günde kaç saat çalıştığını seç.' }]);
  const CHECK = {
    'm-schedule': () => scheduleProblem('#f-schedules'),
    'g-schedule': () => scheduleProblem('#g-schedules'),
    'm-grade': () => {
      const out = [];
      if (!state.grade) out.push({ el: $('#f-grade'), msg: 'Ücret dereceni seç.' });
      const y = state.years === '' ? NaN : num(state.years);
      if (!(y >= 0 && y <= 45) || !Number.isInteger(y)) out.push({ el: $('#f-years'), msg: 'Hizmet yılını tam sayı olarak gir.' });
      return out;
    },
    'm-bracket': taxProblem,
    'm-hub': () => (state.trips.some((t) => tripProblems(t).length) ? [{ el: $('[data-open="m-trips"]'), msg: 'Bir görev bu döneme uymuyor; Görev satırından düzelt ya da sil.' }] : []),
    'm-bonus': () => (sub ? [] : [].concat(
      state.prevBonus ? [] : [{ el: $('[data-prev-bonus]'), msg: 'Geçen ay için seç: Yatmadı, Yarım ya da Tam.' }],
      state.bonusAsked ? [] : [{ el: $('#f-bonus [data-bonus]'), msg: 'Bu ay için seç: Yok, Yarım ya da Tam.' }])),
    'm-trips': () => state.trips.flatMap((t, idx) => {
      const p = tripProblems(t);
      return p.length ? [{ el: $(`[data-action="edit-trip"][data-trip="${t.id}"]`), msg: `Görev ${idx + 1}: ${p.join(', ')}.` }] : [];
    }),
    'g-grade': () => (state.grade ? [] : [{ el: $('#g-grade'), msg: 'Ücret dereceni seç.' }]).concat(taxProblem()),
    'g-dest': () => (state.solo.destination ? [] : [{ el: $('#g-dests .opt'), msg: 'Görev yerinin türünü seç.' }]),
    'g-place': () => {
      const s = state.solo;
      if (s.destination === 'abroad') {
        if (!rates.foreign.some((c) => c.id === s.countryID)) return [{ el: $('#g-country'), msg: 'Ülkeyi seç.' }];
        return num(s.exchangeRate) > 0 ? [] : [{ el: $('#g-rate'), msg: 'Döviz kurunu gir.' }];
      }
      return s.placeID ? [] : [{ el: $('#g-search'), msg: 'Listeden görev yerini seç.' }];
    },
    'g-dates': () => {
      const s = state.solo;
      if (!s.start || !s.end) return [{ el: $('#g-datepicker .dtile'), msg: 'Gidiş ve dönüş gününü seç.' }];
      if (!validDates(s)) return [{ el: $('#g-datepicker .dtile'), msg: 'Dönüş, gidişten sonra olmalı.' }];
      const k = periodKeys();
      return inTrip() && tripProblems(s).some((p) => p.startsWith('dönüşü')) ? [{ el: $('#g-datepicker .dtile'), msg: `Dönüş bu ödeme dönemi içinde olmalı (${shortDay(k.first)} – ${shortDay(k.last)}).` }] : [];
    },
    'g-sunday': () => {
      const s = state.solo;
      if (s.sundayYes == null) return [{ el: $('[data-yes="sunday"]'), msg: 'Hayır ya da Evet seç.' }];
      if (s.sundayYes && !s.sundayDays.length) return [{ el: $('#g-sunday-days .sun-day'), msg: 'Çalıştığın Pazar gününe dokun.' }];
      return [];
    },
    'g-extra': () => {
      const s = state.solo;
      if (s.extraYes == null) return [{ el: $('[data-yes="extra"]'), msg: 'Hayır ya da Evet seç.' }];
      if (s.extraYes && !(num(s.extraDaily) > 0 && num(s.extraDays) >= 1)) return [{ el: $('#g-extra-daily'), msg: 'Saat ve gün sayısını gir.' }];
      return [];
    },
    'g-night': () => {
      const s = state.solo;
      if (s.nightYes == null) return [{ el: $('[data-yes="night"]'), msg: 'Hayır ya da Evet seç.' }];
      if (s.nightYes && !(num(s.nightCount) >= 1)) return [{ el: $('#g-ncount'), msg: 'Gece çalışılan gün sayısını gir.' }];
      return [];
    },
  };

  const steps = () => FLOWS[flow].steps;
  /** Dönem ekranından açılan alt sayfa (izin, rapor…); null = ana akış */
  let sub = null;
  const currentStep = () => sub || steps()[stepIndex];

  // Tarayıcının geri tuşu bir önceki soruya döner, cevaplar korunur
  let session = 0;
  const remember = (view, replace) => history[replace ? 'replaceState' : 'pushState']({ s: session, flow, i: stepIndex, sub, view, g: state.guest, n: !replace && history.state && history.state.s === session ? history.state.n + 1 : 0 }, '', `#${flow}`);

  function nextLabel() {
    const id = currentStep();
    let t = 'Devam';
    if (inTrip()) t = sub === 'g-night' ? 'Görevi maaşa ekle' : 'Devam';
    else if (sub) {
      const n = id === 'm-leave' ? state.leaves.length : id === 'm-sick' ? state.sick.length : 0;
      t = id === 'm-holidays' || id === 'm-bracket' ? 'Tamam' : n ? `Tamam · ${n} gün, menüye dön` : 'Tamam, menüye dön';
    } else if (id === 'm-start' || id === 'g-start') t = state.guest ? 'Devam' : 'Bilgilerim doğru';
    else if (stepIndex === steps().length - 1) t = flow === 'maas' ? 'Maaşı hesapla' : 'Harcırahı hesapla';
    $('#wiz-next-label').textContent = t;
  }

  // Hızlı çift dokunuşta ikinci dokunuş yeni açılan soruya sayılmaz (menü atlanıyordu)
  let shownAt = -1e6, leaving = -1e6;
  const tooSoon = () => performance.now() - shownAt < 450 || performance.now() - leaving < 1500;
  const goBack = () => { leaving = performance.now(); history.back(); };

  function showStep(back = false) {
    shownAt = performance.now(); leaving = -1e6;
    const id = currentStep();
    $$('#form .q').forEach((q) => { q.hidden = q.dataset.step !== id; });
    const q = $(`#form .q[data-step="${id}"]`);
    q.classList.toggle('back', back);
    q.style.animation = 'none'; void q.offsetWidth; q.style.animation = '';
    if (ENTER[id]) ENTER[id]();
    $('#wizard').classList.toggle('in-sub', !!sub);
    // Sayaç yalnız sorulacak adımları sayar
    const all = inTrip() ? TRIP_STEPS : steps().slice(state.known ? 3 : 0);
    const shown = all.filter((x) => x === id || !(SKIP[x] && SKIP[x]()));
    const here = shown.indexOf(sub && !inTrip() ? steps()[stepIndex] : id) + 1;
    $('#wiz-flow').textContent = inTrip() ? 'Maaşa görev ekle' : FLOWS[flow].label;
    $('#wiz-count').textContent = here ? `Adım ${here} / ${shown.length}` : 'Bilgilerin';
    $('#wiz-arc').setAttribute('stroke-dasharray', `${(here / shown.length) * 100} 100`);
    $('#wiz-fill').style.width = `${(here / shown.length) * 100}%`;
    nextLabel();
    showError('#form-error', '');
    window.scrollTo(0, 0);
    $('.q-title', q).focus({ preventScroll: true });
    updateLive();
  }

  function openSub(id) { sub = id; remember('wizard'); showStep(); }

  function move(dir) {
    if (dir < 0) { if (history.state && history.state.s === session && history.state.n > 0) goBack(); else goHome(); return; }
    if (inTrip()) {
      let k = TRIP_STEPS.indexOf(sub) + 1;
      while (k < TRIP_STEPS.length && SKIP[TRIP_STEPS[k]] && SKIP[TRIP_STEPS[k]]()) k += 1;
      if (k >= TRIP_STEPS.length) saveTrip(); else openSub(TRIP_STEPS[k]);
      return;
    }
    if (sub) { goBack(); return; }
    let i = stepIndex + dir;
    while (i < steps().length && SKIP[steps()[i]] && SKIP[steps()[i]]()) i += 1;
    if (i >= steps().length) { finish(); return; }
    stepIndex = i;
    remember('wizard');
    showStep();
  }

  function next() {
    const check = CHECK[currentStep()];
    const problems = check ? check() : [];
    $$('#form [aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
    if (problems.length) {
      problems.forEach((p) => { if (p.el && p.el.matches('input, select')) p.el.setAttribute('aria-invalid', 'true'); });
      showError('#form-error', problems.map((p) => p.msg).join(' '));
      if (problems[0].el) problems[0].el.focus();
      return;
    }
    saveProfile();
    move(1);
  }

  /** Uygulamadaki BuildingView: halka dolar, satırlar tek tek işaretlenir */
  let buildToken = 0;
  function finish() {
    const token = ++buildToken;
    const c = flow === 'maas' ? compute() : computeSolo();
    const lines = flow === 'maas' ? buildLines(c) : soloBuildLines(c);
    $('#form').hidden = true;
    $('.wiz-top').hidden = true;
    const b = $('#building');
    b.hidden = false;
    $('#build-title').textContent = flow === 'maas' ? 'Maaşın hesaplanıyor' : 'Harcırahın hesaplanıyor';
    $('#build-lines').innerHTML = lines.map((l) => `<li>${esc(l)}</li>`).join('');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = reduced ? 200 : 1500;
    const t0 = performance.now();
    const items = $$('#build-lines li');
    function frame(now) {
      if (token !== buildToken) return;
      const p = Math.min(1, (now - t0) / duration);
      $('#build-arc').setAttribute('stroke-dasharray', `${p * 100} 100`);
      $('#build-pct').textContent = `${Math.round(p * 100)}%`;
      items.forEach((li, k) => li.classList.toggle('on', p >= (k + 1) / (items.length + 1)));
      if (p < 1) requestAnimationFrame(frame);
      else setTimeout(() => {
        if (token !== buildToken) return;
        b.hidden = true;
        $('#form').hidden = false;
        $('.wiz-top').hidden = false;
        if (flow === 'maas') { renderResult(c); renderPrint(c); } else { renderSoloResult(c); renderSoloPrint(c); }
        lastCalc = c;
        remember('result');
        showView('result');
      }, reduced ? 0 : 350);
    }
    requestAnimationFrame(frame);
  }

  function buildLines(c) {
    const out = [`Çalışma ${plain(c.absences.worked)} sa · tatil ${plain(c.i.holidayHours)} sa`];
    if (c.absences.paidLeave > 0) out.push(`İzin ${plain(c.absences.paidLeave)} sa`);
    if (c.leaveTotals.unpaid > 0) out.push(`Ücretsiz izin ${plain(c.leaveTotals.unpaid)} sa (ödenmez)`);
    if (sickInUse().length) out.push(`Rapor ${sickInUse().length} gün`);
    if (c.models.length) out.push(`${c.models.length} görev aktarıldı`);
    out.push('SSK, gelir ve damga vergisi');
    return out;
  }

  function soloBuildLines(c) {
    const r = c.r;
    const out = [`${r.taskDays} gün gündelik`];
    if (r.nights) out.push(`${r.nights} gece otel`);
    out.push('Yol ve görev primi');
    if (r.overtimeTL) out.push('Fazla mesai, vergi ve SGK');
    return out;
  }

  // MARK: Görünümler

  function showView(view) {
    $('#home').hidden = view !== 'home';
    $('#wizard').hidden = view !== 'wizard';
    $('#app-result').hidden = view !== 'result';
    $('#nav-home').hidden = view !== 'home';
    $('#nav-wizard').hidden = view !== 'wizard';
    $('#nav-result').hidden = view !== 'result';
    $('#wizard').classList.toggle('coral', flow === 'gorev');
    $('#app-result').classList.toggle('coral', flow === 'gorev');
    window.scrollTo(0, 0);
    if (view === 'result') { $('#app-result').focus({ preventScroll: true }); countUp($('#app-result')); }
    updateLive();
  }

  function startFlow(name, replace = false) {
    session = Date.now();
    sub = null;
    state = freshState();
    stash = {};
    flow = name;
    loadProfile();
    // Bilgiler bu sekmede girildiyse onay ekranından, eksikse eksik sorudan başlanır
    stepIndex = state.known ? steps().indexOf(name === 'maas' ? 'm-start' : 'g-start') : profile ? 2 : 0;
    applyMonthDefaults();
    syncInputs();
    showView('wizard');
    showStep();
    remember('wizard', replace);
  }

  /** Başkası için hesap: kendi cevapların saklı kalır, geri tuşuyla onlara dönülür */
  let stash = {};
  function startGuest() {
    stash.own = state;
    const month = state.month;
    state = Object.assign(freshState(), { month, guest: true });
    stash.guest = state;
    applyMonthDefaults();
    syncInputs();
    goStep('m-title');
  }
  function goStep(id) { sub = null; stepIndex = steps().indexOf(id); remember('wizard'); showStep(); }

  function goHome() {
    flow = null;
    showView('home');
    if (location.hash) history.pushState(null, '', location.pathname + location.search);
  }

  /** Sonuçtan düzenleme: cevaplar korunur; maaşta dönem ekranı, görevde bilgi onayı açılır */
  function editAnswers() {
    sub = null;
    if (flow === 'gorev') state.known = true;
    stepIndex = steps().indexOf(flow === 'maas' ? 'm-hub' : 'g-start');
    remember('wizard');
    showView('wizard');
    showStep(true);
  }

  // MARK: Olaylar

  function onInput(e) {
    const el = e.target;
    if (el.dataset.ttime) {
      if (e.type !== 'change') return;
      const t = state.solo;
      setTripTime(t, el.dataset.ttime, +el.value);
      t.hotelNights = '';
      renderSoloDates();
      return;
    }
    if (el.dataset.leaveMeal || el.hasAttribute('data-leave-all')) {
      if (e.type !== 'change') return;
      if (el.hasAttribute('data-leave-all')) state.leaves.forEach((l) => { l.unpaid = el.checked; });
      else {
        const l = state.leaves.find((x) => String(x.id) === el.dataset.leaveMeal);
        if (l) l.mealCut = el.checked;
      }
      renderLeaveStep();
      return;
    }
    if (HOUR_FIELDS[el.id]) { state[HOUR_FIELDS[el.id]] = clampHours(el.value); return; }
    if (el.dataset.gtransport != null) {
      state.solo.transport[+el.dataset.gtransport][el.dataset.key] = el.value;
      return;
    }
    if (el.hasAttribute('data-cum')) {
      state.cumulative = el.value;
      state.taxMode = 'manual';
      state.rate = null;
      $$('[data-rate]').forEach((b) => b.setAttribute('aria-checked', 'false'));
      el.removeAttribute('aria-invalid');
      renderCumResult();
      return;
    }
    if (el.getAttribute('aria-invalid') === 'true') el.removeAttribute('aria-invalid');
    if (SOLO_FIELDS[el.id]) {
      const s = state.solo;
      s[SOLO_FIELDS[el.id]] = el.type === 'checkbox' ? el.checked : el.value;
      if (el.id === 'g-round') renderTravel();
      if (el.id === 'g-country') renderPlace();
      if (['g-extra-daily', 'g-extra-days', 'g-nstart', 'g-nend', 'g-ncount'].includes(el.id)) renderYes();
      return;
    }
    switch (el.id) {
      case 'g-search': state.placeQuery = el.value; renderPlace(); break;
      case 'f-grade': case 'g-grade': state.grade = el.value; break;
      case 'f-years': state.years = el.value; break;
      case 'leave-hours-sel': state.hourlyHours = num(el.value) || 0.5; break;
      case 'f-clothing': state.clothing = el.checked; break;
      case 'f-other-gross': state.otherGross = num(el.value); break;
      case 'f-deductions': state.deductions = num(el.value); break;
      case 'f-meal-days': state.mealDays = num(el.value); renderMealTotal(); break;
      case 'f-meal-extra': state.mealExtra = num(el.value); renderMealTotal(); break;
      default: break;
    }
  }

  /** Ay değişince yeni dönemin dışında kalan izin ve raporlar çıkarılır */
  function dropOutsidePeriod() {
    const before = state.leaves.length + state.sick.length;
    state.leaves = state.leaves.filter((l) => inPeriod(l.date));
    state.sick = state.sick.filter(inPeriod);
    const removed = before - state.leaves.length - state.sick.length;
    showError('#form-error', removed ? `Yeni dönemin dışında kalan ${removed} izin/rapor günü çıkarıldı.` : '');
  }

  function showError(sel, msg) {
    const el = $(sel);
    el.textContent = msg;
    el.hidden = !msg;
  }

  function onClick(e) {
    const btn = e.target.closest('[data-sample], [data-open], [data-hf], [data-action], [data-rate], [data-meal], [data-bonus], [data-prev-bonus], [data-goto], [data-num-for], [data-title], [data-schedule], [data-dest], [data-place], [data-yes], [data-cal], [data-meal-cut], [data-leave-pay], [data-leave-open], [data-leave-kind], [data-leave-paid], [data-leave-part], [data-tday], [data-tphase], [data-tnav], [data-sunday]');
    if (!btn || btn.disabled) return;
    const s = state.solo;
    const d = btn.dataset;
    if (d.sample) { sample[d.sample] = !sample[d.sample]; renderSample(); return; }
    if (d.open) { openSub(d.open); return; }
    if (d.hf) {
      const key = HOUR_FIELDS[d.hf];
      state[key] = clampHours(state[key] + num(d.delta));
      syncInputs();
      updateLive();
      return;
    }
    if (d.rate) { Object.assign(state, { taxMode: 'bracket', rate: num(d.rate), cumulative: '' }); renderTax(); showError('#form-error', ''); $(`#form .q:not([hidden]) [data-rate="${d.rate}"]`).focus(); return; }
    if (d.goto) { goStep(d.goto); return; }
    if (d.numFor) {
      const el = $(`#${d.numFor}`), min = el.min === '' ? 0 : +el.min, max = el.max === '' ? 999 : +el.max;
      el.value = String(el.value === '' && +d.delta < 0 ? min : Math.min(max, Math.max(min, num(el.value) + num(d.delta))));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (d.leaveOpen) {
      state.openLeave = String(state.openLeave) === d.leaveOpen ? null : state.leaves.find((l) => String(l.id) === d.leaveOpen).id;
      renderLeaves();
      $(`[data-leave-open="${d.leaveOpen}"]`).focus();
      return;
    }
    if (d.leavePay) {
      state.leaves.find((l) => String(l.id) === d.leavePay).unpaid = !!d.unpaid;
      renderLeaveStep();
      $(`[data-leave-pay="${d.leavePay}"][data-unpaid="${d.unpaid}"]`).focus();
      return;
    }
    if (d.meal) { state.meal = d.meal; if (d.meal === 'custom' && !state.mealDays) state.mealDays = 4; renderMeal(); return; }
    if (d.bonus) { state.bonus = num(d.bonus); state.bonusAsked = true; renderBonus(); showError('#form-error', ''); return; }
    if (d.prevBonus) { state.prevBonus = d.prevBonus; renderBonus(); showError('#form-error', ''); return; }
    if (d.title) { state.title = d.title; renderTitles(); return; }
    if (d.schedule) { state.schedule = d.schedule; renderSchedules(); return; }
    if (d.dest) { s.destination = d.dest; renderDests(); return; }
    if (d.place) { s.placeID = d.place; renderPlace(); $(`[data-place="${d.place}"]`).focus(); return; }
    if (d.yes) {
      const yes = d.value === '1';
      if (d.yes === 'sunday') { s.sundayYes = yes; showError('#form-error', ''); renderSunday(); return; }
      if (d.yes === 'extra') s.extraYes = yes; else s.nightYes = yes;
      renderYes();
      return;
    }
    if (d.sunday) {
      s.sundayDays = s.sundayDays.includes(d.sunday) ? s.sundayDays.filter((k) => k !== d.sunday) : s.sundayDays.concat(d.sunday);
      showError('#form-error', '');
      renderSunday();
      const again = $(`[data-sunday="${d.sunday}"]`);
      if (again) again.focus();
      return;
    }
    if (d.mealCut) {
      const box = $('#ask-meal'), l = state.leaves.find((x) => x.date === box.dataset.key);
      if (l) l.mealCut = d.mealCut === '1';
      box.close();
      return;
    }
    if (d.leaveKind) { state.leaveKind = d.leaveKind; renderLeaveStep(); return; }
    if (d.leavePaid) { state.leaveUnpaid = d.leavePaid === '0'; renderLeaveStep(); return; }
    if (d.leavePart) { state.leavePart = d.leavePart; renderLeaveStep(); return; }
    if (d.cal) {
      const k = d.key;
      if (d.cal === 'holiday') toggleHoliday(k);
      else if (d.cal === 'sick') { tapSick(k); renderSick(); }
      else if (d.cal === 'leave') { const before = state.leaves.find((l) => l.date === k); tapLeave(k); renderLeaveStep(); askMealCut(k, before); }
      const again = $(`[data-cal="${d.cal}"][data-key="${k}"]`);
      if (again && !$('#ask-meal').open) again.focus();
      return;
    }
    if (d.tday) { pickTripDay(s, d.tday); const again = $(`[data-tday="${d.tday}"]`); if (again) again.focus(); return; }
    if (d.tphase) { s.phase = d.tphase; s.view = null; renderSoloDates(); return; }
    if (d.tnav) {
      const v = defaultView(s);
      let y = +v.slice(0, 4), m = +v.slice(5, 7) + num(d.tnav);
      if (m < 1) { m = 12; y -= 1; } else if (m > 12) { m = 1; y += 1; }
      s.view = `${y}-${pad(m)}`;
      renderSoloDates();
      const nav = $(`[data-tnav="${d.tnav}"]`);
      if (nav) nav.focus();
      return;
    }
    const trip = d.trip ? state.trips.find((x) => x.id === +d.trip) : null;
    switch (d.action) {
      case 'home': e.preventDefault(); goHome(); break;
      case 'hol-more': holShowAll = !holShowAll; renderHolidaysHome(); break;
      case 'scroll': e.preventDefault(); $(btn.getAttribute('href')).scrollIntoView({ behavior: 'smooth' }); break;
      case 'start': startFlow(d.flow); break;
      case 'prev': if (!tooSoon()) move(-1); break;
      case 'remove-leave': state.leaves = state.leaves.filter((l) => String(l.id) !== d.id); renderLeaveStep(); break;
      case 'month': {
        const o = monthOrder(), m = o[o.indexOf(state.month) + num(d.delta)];
        if (m) { setMonth(m); const again = $(`[data-action="month"][data-delta="${d.delta}"]`); if (again && !again.disabled) again.focus(); }
        break;
      }
      case 'raise': if (d.up === '1') state.grade = String(+state.grade + 1); state.raiseDone[state.month] = true; syncInputs(); saveProfile(); renderStart(); break;
      case 'guest': startGuest(); break;
      case 'add-trip': openTrip(null); break;
      case 'edit-trip': openTrip(trip); break;
      case 'remove-trip': state.trips = state.trips.filter((x) => x !== trip); renderTrips(); break;
      case 'g-add-transport': s.transport.push({ kind: 'taksi', amount: '' }); renderTravel(); $(`#g-ta${s.transport.length - 1}`).focus(); break;
      case 'g-remove-transport': s.transport.splice(+d.index, 1); renderTravel(); break;
      case 'nights': {
        const total = engine.tripNights(soloModel());
        const cur = s.hotelNights === '' ? total : num(s.hotelNights);
        s.hotelNights = String(Math.min(Math.max(cur + num(d.delta), 0), total));
        renderHotel(); break;
      }
      case 'edit': editAnswers(); break;
      case 'pdf': printPdf(); break;
      default: break;
    }
  }

  // MARK: Hesap

  function compute(liveOnly = false) {
    const year = payYear(state.month), month = state.month;
    const grade = +state.grade;
    const hourly = engine.hourlyWage(grade);
    const rate = taxRate();
    const w = engine.worker(grade, rate, state.title, schedule());
    const hol = holidayDays();
    const leaves = leavesInUse();
    const i = {
      year, month, grade, serviceYears: num(state.years), titlePremiumRate: WORKER_TITLES[state.title].premiumRate, workSchedule: schedule(),
      priorCumulative: priorCumulative(rate),
      holidayDays: hol, leaves: leaves.map((l) => ({ date: l.date, kind: l.kind, hours: l.hours || 0, part: l.part || null, unpaid: !!l.unpaid, mealCut: !!l.mealCut })),
      sickDays: sickInUse().slice(),
      mealReport: state.meal !== 'none', mealReportDaily: w.normalMeal,
      mealReportDaysOverride: state.meal === 'custom' ? state.mealDays : null, mealReportExtraDays: state.mealExtra,
      fsc35Hours: state.fsc35, fsc80Hours: state.fsc80, nightHours: state.night, galleryHours: state.gallery, weekendTravelHours: 0,
      bonusHours: state.bonus, clothingAid: state.clothing ? engine.payroll.clothingAid : 0,
      deferredBonusSSKBase: state.prevBonus === 'half' ? r2(engine.payroll.halfBonusHours * hourly) : 0,
      otherDeductions: state.deductions, otherGross: state.otherGross, taskMealNet: 0, taskPrimNet: 0,
    };
    engine.applyAbsences(i);
    const absences = { worked: i.workedHours, paidLeave: i.paidLeaveHours, holiday: i.holidayHours };
    const models = (liveOnly ? state.trips.filter((t) => !tripProblems(t).length) : state.trips).map((t) => soloModel(t));
    const trips = engine.applyTrips(i, models, w);
    const r = engine.calculate(i);
    const places = models.map(placeName);
    return { kind: 'maas', year, month, grade, hourly, rate, w, hol, i, r, absences, trips, models, places, leaveTotals: engine.leaveTotals(i.leaves, hol, schedule()) };
  }

  function computeSolo() {
    const grade = +state.grade;
    const rate = taxRate();
    const w = engine.worker(grade, rate, state.title, schedule());
    const m = soloModel();
    const r = engine.calculateTrip(w, m);
    return { kind: 'gorev', grade, rate, w, m, r, place: placeName(m) };
  }

  function onSubmit(e) {
    e.preventDefault();
    if (tooSoon()) return;
    next();
  }

  // MARK: Sonuç

  const splitTL = (x) => { const s = tl(x); const k = s.lastIndexOf(','); return k < 0 ? [s, ''] : [s.slice(0, k), s.slice(k)]; };
  const sumAmounts = (lines) => r2(lines.reduce((s, l) => s + l.amount, 0));

  function lineHTML(l, cls = '') {
    return `<div class="line"><span><span class="t">${esc(l.title)}</span>${l.detail ? `<span class="d">${esc(l.detail)}</span>` : ''}</span><span class="a ${cls}">${tl(l.amount)}</span></div>`;
  }

  /** Uygulamadaki HeroAmount: küçük ₺, gümüş rakamlar, soluk kuruş */
  function heroAmount(x) {
    const [whole, cents] = splitTL(x);
    return `<div class="hero-amount" data-value="${x}"><span class="cur">₺</span><span class="main">${esc(whole.replace('₺', ''))}</span><span class="tail">${esc(cents)}</span></div>`;
  }

  /** Uygulamadaki "BU AY YATACAK" kartı */
  function totalCard(kicker, amount, lines, meta) {
    return `<section class="total-card big">
        <div class="tc-head"><span class="tc-kicker">${esc(kicker)}</span></div>
        ${heroAmount(amount)}
        <div class="tc-lines">${lines.filter(Boolean).map(([t, v, sep]) => `<div${sep ? ' class="sep"' : ''}><span>${esc(t)}</span><b>${tl(v)}</b></div>`).join('')}</div>
        <span class="tc-meta">${esc(meta)}</span>
      </section>`;
  }

  /** Tutarlar şerit hâlinde: brüt nereye gidiyor */
  function stripCard(title, parts) {
    const list = parts.filter((p) => p.v > 0);
    const total = list.reduce((a, p) => a + p.v, 0) || 1;
    return `<section class="card strip-card"><h2 class="table-title">${esc(title)}</h2>
        <div class="strip" role="img" aria-label="${esc(list.map((p) => `${p.t} ${tl(p.v)}`).join(', '))}">${list.map((p) => `<i class="${p.cls}" style="flex: ${(p.v / total * 100).toFixed(2)}"></i>`).join('')}</div>
        <ul class="legend">${list.map((p) => `<li><i class="${p.cls}"></i><span>${esc(p.t)}</span><em>%${Math.round(p.v / total * 100)}</em><b>${tl(p.v)}</b></li>`).join('')}</ul>
      </section>`;
  }

  /** Toplam tutar 0'dan sayarak dolar (uygulamadaki numericText geçişi gibi) */
  function countUp(root) {
    const el = root.querySelector('.hero-amount[data-value]');
    if (!el) return;
    const target = +el.dataset.value;
    const main = el.querySelector('.main'), tail = el.querySelector('.tail');
    const final = splitTL(target);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t0 = performance.now(), dur = 1100;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      const [w, c] = splitTL(target * e);
      main.textContent = w.replace('₺', ''); tail.textContent = c;
      if (p < 1) requestAnimationFrame(step); else { main.textContent = final[0].replace('₺', ''); tail.textContent = final[1]; }
    };
    requestAnimationFrame(step);
  }

  /** Tek PDF düğmesi: bordro gösteriminin hemen altında */
  const pdfButton = `<section class="pdf-cta">
        <button type="button" class="btn-pdf" data-action="pdf">
          <span class="pdf-ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></span>
          <span class="pdf-txt"><b>PDF olarak indir</b><small>A4 belge · doğrudan cihazına iner</small></span>
        </button>
      </section>`;

  function tripRange(m) {
    const s = m.start.slice(0, 10), e = m.end.slice(0, 10);
    return s === e ? shortDay(s) : `${shortDay(s)} – ${shortDay(e)}`;
  }

  function facts(c) {
    const out = [`${plain(c.absences.worked + c.absences.paidLeave)} sa normal`, `${plain(c.i.holidayHours)} sa tatil`];
    if (c.leaveTotals.paid) out.push(leaveText(c.leaveTotals.paid, false));
    if (c.leaveTotals.unpaid) out.push(leaveText(c.leaveTotals.unpaid, true));
    if (sickInUse().length) out.push(`${sickInUse().length} gün rapor`);
    if (c.models.length) out.push(`${c.models.length} görev`);
    const fsc = c.i.fsc35Hours + c.i.fsc80Hours;
    if (fsc) out.push(`${plain(fsc)} sa fazla mesai`);
    return out;
  }

  function resultNotes(c) {
    const notes = [];
    if (!isJanuary()) {
      notes.push(state.taxMode === 'manual'
        ? `Gelir vergisi, girdiğin ${tl(cumulative())} kümülatif matrahtan devam ederek hesaplandı.`
        : `Gelir vergisi, %${pct(c.rate)} diliminin başından hesaplandı. Yıl içinde biriken matrahın dilim sınırına yakınsa vergi biraz daha yüksek çıkabilir; kesin sonuç için matrahı elle gir.`);
      if (c.r.bracketRate > c.rate) notes.push(`Bu ayla birlikte %${pct(c.r.bracketRate)} dilimine geçiyorsun.`);
    }
    if (!c.r.taxYearKnown) notes.push(`${c.year} vergi dilimleri henüz açıklanmadı; dilim sınırları tahmini.`);
    if (c.r.bonusDeferred) notes.push('Yarım ikramiye maaştan sonra yatar; SGK ve işsizlik kesintisi gelecek ayın maaşından yapılır.');
    c.trips.results.forEach((t, k) => t.notes.forEach((n) => notes.push(`Görev ${k + 1}: ${n}`)));
    return notes;
  }

  const resultActions = () => `<section class="notice">
        <p>Bu sonuç yalnızca bu sekmede duruyor. Sayfayı kapatınca silinir; saklamak için yukarıdan PDF indir.</p>
        <div class="result-actions">
          <button type="button" class="btn glass sm" data-action="home">Ana sayfa</button>
          <button type="button" class="btn glass sm" data-action="edit">${flow === 'maas' ? 'Menüye dön, ekle' : 'Cevapları düzenle'}</button>
        </div>
      </section>`;

  function deductionParts(c) {
    const by = (re) => sumAmounts(c.r.deductions.filter((l) => re.test(l.title)));
    const sgk = by(/^(SSK|İşsizlik)/i), gv = by(/^Gelir vergisi/i);
    const other = r2(sumAmounts(c.r.deductions) - sgk - gv);
    return [
      { t: 'Net maaş', v: c.r.net, cls: 's-net' },
      { t: 'SGK ve işsizlik', v: sgk, cls: 's-sgk' },
      { t: 'Gelir vergisi', v: gv, cls: 's-gv' },
      { t: 'Damga, sendika ve diğer', v: other, cls: 's-oth' },
    ];
  }

  function renderResult(c) {
    const p = period();
    const harcirah = c.trips.harcirah;
    const total = c.r.totalPaid + harcirah;
    const dedTotal = sumAmounts(c.r.deductions);

    let extras = '';
    if (c.r.bonusGross) {
      extras += `<section class="card"><h2 class="table-title">İkramiye · ${plain(state.bonus)} saat</h2>
        ${lineHTML({ title: 'Brüt ikramiye', detail: `${plain(state.bonus)} saat`, amount: c.r.bonusGross })}
        ${lineHTML({ title: 'Gelir vergisi', detail: '', amount: c.r.bonusIncomeTax }, 'minus')}
        ${lineHTML({ title: 'Damga vergisi', detail: '', amount: c.r.bonusStampTax }, 'minus')}
        <div class="line total"><span class="t">Net ikramiye</span><span class="a plus">${tl(c.r.bonusNet)}</span></div></section>`;
    }
    if (c.r.taskMealNet + c.r.taskPrimNet + c.r.mealReportNet > 0) {
      extras += `<section class="card"><h2 class="table-title">Bordroya eklenen kesintisiz ödemeler</h2>
        ${c.r.taskMealNet ? lineHTML({ title: 'Görevde yemek', detail: 'görevlerden', amount: c.r.taskMealNet }) : ''}
        ${c.r.taskPrimNet ? lineHTML({ title: 'Geçici görev primi', detail: 'görevlerden', amount: c.r.taskPrimNet }) : ''}
        ${c.r.mealReportNet ? lineHTML({ title: 'Yemek raporu', detail: `${plain(c.r.mealReportDays)} gün × ${tl(c.r.mealReportDaily)}`, amount: c.r.mealReportNet }) : ''}
      </section>`;
    }

    const tripsHTML = c.trips.results.map((t, k) => {
      const m = c.models[k];
      const tile = (label, amount, where) => amount ? `<div class="trip-tile"><span>${label}</span><strong>${tl(amount)}</strong><small>${where}</small></div>` : '';
      return `<section class="card" style="gap: 16px">
        <div style="display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; align-items: baseline">
          <h2 class="table-title" style="margin: 0">Görev ${k + 1} · ${esc(c.places[k])} · ${esc(tripRange(m))}</h2>
          <span class="hint">${t.taskDays} gün${t.nights ? ` · ${t.nights} gece otel` : ''}</span></div>
        <div class="trip-grid">
          ${tile('Gündelik', t.allowanceTL, 'banka')}${tile('Otel', t.lodgingTL, 'banka')}${tile('Yol', t.transportTL, 'banka')}
          ${tile('Görevde yemek', t.mealTL, 'bordro')}${tile('Görev primi', t.primTL, 'bordro')}
        </div>
        <details><summary class="hint" style="cursor: pointer; min-height: 44px; display: flex; align-items: center">Hesap ayrıntısı</summary>
          ${t.lines.map((l) => lineHTML(l, l.amount < 0 ? 'minus' : '')).join('')}
          <p class="hint" style="margin-top: 10px">Görevdeki fazla mesai, Pazar, gece ve hafta sonu yol saatleri maaşın kazançlarına eklendi.</p>
        </details>
      </section>`;
    }).join('');

    const notes = resultNotes(c);
    $('#app-result').innerHTML = `
      ${totalCard('Bu ay hesabına geçecek', total, [
        ['Maaş (banka ita)', c.r.net],
        c.r.bonusNet ? [c.r.bonusDeferred ? 'Yarım ikramiye (maaştan sonra)' : 'İkramiye', c.r.bonusNet] : null,
        c.r.taskMealNet ? ['Görev yemeği', c.r.taskMealNet] : null,
        c.r.taskPrimNet ? ['Geçici görev primi', c.r.taskPrimNet] : null,
        c.r.mealReportNet ? [`Yemek raporu (${plain(c.r.mealReportDays)} gün)`, c.r.mealReportNet] : null,
        harcirah ? ['Harcırah (banka ita)', harcirah, true] : null,
      ], `14 ${MONTHS[c.month - 1]} ${c.year} · dönem ${shortDay(engine.keyOf(p.start))} – ${shortDay(engine.keyOf(p.end - 1))} · ${c.grade}. derece · ${num(state.years)} yıl · ${WORKER_TITLES[state.title].title} · günde ${SCHEDULES[schedule()].title} · vergi %${pct(c.rate)}`)}
      ${stripCard(`Brüt ${tl(c.r.gross)} nereye gidiyor`, deductionParts(c))}
      <section class="facts">${facts(c).map((f) => `<span class="fact">${esc(f)}</span>`).join('')}</section>
      <div class="split">
        <section class="card"><h2 class="table-title">Kazançlar</h2>
          ${c.r.earnings.map((l) => lineHTML(l)).join('')}
          <div class="line total"><span class="t">Brüt</span><span class="a plus">${tl(c.r.gross)}</span></div></section>
        <section class="card"><h2 class="table-title">Kesintiler</h2>
          ${c.r.deductions.map((l) => lineHTML(l)).join('')}
          <div class="line total"><span class="t">Toplam kesinti</span><span class="a minus">${tl(dedTotal)}</span></div>
          <div class="line total" style="padding-top: 6px"><span class="t">Net maaş</span><span class="a plus">${tl(c.r.net)}</span></div></section>
      </div>
      ${pdfButton}
      ${extras}
      ${tripsHTML}
      ${notes.length ? `<section class="card side"><h2>Notlar</h2><ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></section>` : ''}
      ${resultActions()}`;
  }

  function soloRange(m) {
    const s = m.start.slice(0, 10), e = m.end.slice(0, 10);
    const t = (x) => x.slice(11, 16);
    return s === e ? `${shortDay(s)} ${t(m.start)}–${t(m.end)}` : `${shortDay(s)} ${t(m.start)} – ${shortDay(e)} ${t(m.end)}`;
  }

  function renderSoloResult(c) {
    const r = c.r;
    const notes = r.notes.slice();
    if (r.missingPlace) notes.push('Görev yeri seçilmediği için otobüs ücreti eklenmedi.');
    $('#app-result').innerHTML = `
      ${totalCard(`${c.place} görevi · toplam harcırah`, r.totalTL, [
        ['Gündelik', r.allowanceTL], r.lodgingTL ? [`Otel · ${r.nights} gece`, r.lodgingTL] : null, r.transportTL ? ['Yol', r.transportTL] : null,
        ['Görevde yemek (bordro)', r.mealTL, true], ['Görev primi (bordro)', r.primTL], r.overtimeTL ? ['Hafta sonu ve fazla mesai, net (bordro)', r.overtimeTL] : null,
      ], `${soloRange(c.m)} · ${r.taskDays} gün · ${c.grade}. derece · ${WORKER_TITLES[state.title].title} · günde ${SCHEDULES[schedule()].title}`)}
      ${stripCard('Harcırah nasıl ödenir', [
        { t: 'Banka ile: gündelik, otel, yol', v: r.bankaTL, cls: 's-net' },
        { t: 'Bordroyla: yemek ve prim', v: r.primTL + r.mealTL, cls: 's-gv' },
        { t: 'Bordroyla: hafta sonu ve fazla mesai', v: r.overtimeTL, cls: 's-sgk' },
      ])}
      <section class="card">
        <h2 class="table-title">Hesap ayrıntısı</h2>
        ${r.lines.map((l) => lineHTML(l, l.amount < 0 ? 'minus' : '')).join('')}
        <div class="line total"><span class="t">Toplam</span><span class="a plus">${tl(r.totalTL)}</span></div>
      </section>
      ${pdfButton}
      ${notes.length ? `<section class="card side"><h2>Notlar</h2><ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></section>` : ''}
      <section class="card side"><h2>Maaşına etkisi</h2><p>Görev primi, görevde yemek ve fazla mesai, dönüşün düştüğü ayın maaşıyla bordrodan ödenir. Gündelik, otel ve yol banka ile ayrıca yatar. Bu görevle birlikte maaşını görmek için ana sayfadan Maaş hesapla'yı seç.</p></section>
      ${resultActions()}`;
  }

  // MARK: PDF (tarayıcının yazdır → PDF olarak kaydet)

  const pdBrand = (title) => `<div class="pd-brand"><img src="img/app-icon-96.png" width="38" height="38" alt="">
      <div><div class="pd-title">${title}</div><div class="pd-sub">Bordrom</div></div></div>`;
  const pdCredit = 'Bu Uygulama Savunma Sanayi İşçileri için Geliştirilmiştir. · Özgür Yılmaz';
  const pdFoot = (extra) => `<div class="pd-foot">Bu belge Bordrom ile girilen bilgilere göre hazırlanmış bir tahmindir; resmî bordronun yerine geçmez. Tarife sürümü ${esc(rates.version)}. ${extra}Girilen bilgiler hiçbir yerde saklanmaz.<br>${pdCredit}</div>`;
  const pl = (l) => `<div class="pd-line"><span>${esc(l.title)}${l.detail ? `<small>${esc(l.detail)}</small>` : ''}</span><span>${money(l.amount)}</span></div>`;

  function renderPrint(c) {
    const p = period();
    const t = todayParts();
    const leaves = [c.leaveTotals.paid ? leaveText(c.leaveTotals.paid, false) : '', c.leaveTotals.unpaid ? leaveText(c.leaveTotals.unpaid, true) : ''].filter(Boolean).join(', ') || 'yok';
    let extra = '';
    if (c.r.bonusGross) {
      extra += `<div class="pd-sec"><div class="pd-h">İkramiye · ${plain(state.bonus)} saat</div>
        ${pl({ title: 'Brüt', detail: '', amount: c.r.bonusGross })}${pl({ title: 'Gelir vergisi', detail: '', amount: c.r.bonusIncomeTax })}
        ${pl({ title: 'Damga vergisi', detail: '', amount: c.r.bonusStampTax })}<div class="pd-line total"><span>Net ikramiye</span><span>${money(c.r.bonusNet)}</span></div></div>`;
    }
    if (c.r.mealReportNet) extra += `<div class="pd-sec"><div class="pd-h">Yemek raporu</div>${pl({ title: `${plain(c.r.mealReportDays)} gün × ${tl(c.r.mealReportDaily)}`, detail: '', amount: c.r.mealReportNet })}</div>`;
    const trips = c.trips.results.map((r, k) => `<div class="pd-sec"><div class="pd-h">Görev ${k + 1} · ${esc(c.places[k])} · ${esc(tripRange(c.models[k]))}</div>
      ${r.lines.filter((l) => l.amount !== 0).map(pl).join('')}</div>`).join('');
    const harcirah = c.trips.harcirah;
    const taxNote = isJanuary() ? '' : state.taxMode === 'manual'
      ? `Gelir vergisi ${tl(cumulative())} kümülatif matrahtan devam ederek hesaplanmıştır. `
      : `Gelir vergisi %${pct(c.rate)} diliminin başından hesaplanmıştır. `;
    $('#print-doc').innerHTML = `
      <div class="pd-head">
        ${pdBrand('Maaş tahmini')}
        <div class="pd-dates"><div><strong>14 ${MONTHS[c.month - 1]} ${c.year}</strong></div>
          <div>Dönem ${dotted(engine.keyOf(p.start))} – ${dotted(engine.keyOf(p.end - 1))}</div><div>Oluşturma ${dotted(t.key)}</div></div>
      </div>
      <div class="pd-info">
        <div><span>Derece</span><b>${c.grade}. derece</b></div>
        <div><span>Hizmet yılı · unvan</span><b>${num(state.years)} · ${esc(WORKER_TITLES[state.title].title)}</b></div>
        <div><span>Günlük çalışma</span><b>${SCHEDULES[schedule()].title}</b></div>
        <div><span>Vergi dilimi</span><b>%${pct(c.rate)}</b></div>
        <div><span>İzin</span><b>${esc(leaves)}</b></div>
      </div>
      <div class="pd-cols">
        <div class="pd-sec" style="margin-top: 0"><div class="pd-h">Kazançlar</div>${c.r.earnings.map(pl).join('')}
          <div class="pd-line total"><span>Brüt</span><span>${money(c.r.gross)}</span></div></div>
        <div class="pd-sec" style="margin-top: 0"><div class="pd-h">Kesintiler</div>${c.r.deductions.map(pl).join('')}
          <div class="pd-line total"><span>Toplam</span><span>${money(sumAmounts(c.r.deductions))}</span></div></div>
      </div>
      ${extra}${trips}
      <div class="pd-band">
        <div><span>Net maaş</span><b>${tl(c.r.net)}</b></div>
        <div><span>Bordroya yatan</span><b>${tl(c.r.totalPaid)}</b></div>
        <div class="grand"><span>${harcirah ? 'Toplam (harcırah dahil)' : 'Toplam'}</span><b>${tl(c.r.totalPaid + harcirah)}</b></div>
      </div>
      ${pdFoot(taxNote)}`;
  }

  function renderSoloPrint(c) {
    const r = c.r;
    const t = todayParts();
    $('#print-doc').innerHTML = `
      <div class="pd-head">
        ${pdBrand('Görev harcırahı')}
        <div class="pd-dates"><div><strong>${esc(c.place)}</strong></div><div>${esc(soloRange(c.m))}</div><div>Oluşturma ${dotted(t.key)}</div></div>
      </div>
      <div class="pd-info">
        <div><span>Derece</span><b>${c.grade}. derece</b></div>
        <div><span>Unvan</span><b>${esc(WORKER_TITLES[state.title].title)}</b></div>
        <div><span>Günlük çalışma</span><b>${SCHEDULES[schedule()].title}</b></div>
        <div><span>Süre</span><b>${r.taskDays} gün · ${r.nights} gece otel</b></div>
        <div><span>Vergi dilimi</span><b>%${pct(c.rate)}</b></div>
      </div>
      <div class="pd-sec" style="margin-top: 0"><div class="pd-h">Hesap ayrıntısı</div>${r.lines.map(pl).join('')}
        <div class="pd-line total"><span>Toplam</span><span>${money(r.totalTL)}</span></div></div>
      ${r.notes.length ? `<div class="pd-sec"><div class="pd-h">Notlar</div>${r.notes.map((n) => `<div class="pd-line"><span>${esc(n)}</span></div>`).join('')}</div>` : ''}
      <div class="pd-band">
        <div><span>Banka ile</span><b>${tl(r.bankaTL)}</b></div>
        <div><span>Bordroya</span><b>${tl(r.bordroTL)}</b></div>
        <div class="grand"><span>Toplam harcırah</span><b>${tl(r.totalTL)}</b></div>
      </div>
      ${pdFoot('')}`;
  }

  const pdfName = () => (lastCalc && lastCalc.kind === 'gorev'
    ? `Bordrom-gorev-${lastCalc.m.start.slice(0, 10)}`
    : `Bordrom-maas-${payYear(state.month)}-${pad(state.month)}`);

  /** Yedek yol: tarayıcının yazdır → PDF olarak kaydet */
  function printFallback() {
    const old = document.title;
    document.title = pdfName();
    window.addEventListener('afterprint', () => { document.title = old; }, { once: true });
    window.print();
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
      const sc = document.createElement('script');
      sc.src = src; sc.onload = resolve; sc.onerror = reject;
      document.head.appendChild(sc);
    });
  }

  /** PDF doğrudan iner: belge görüntüye çizilir, A4 sayfalara bölünür (Türkçe harfler ve ₺ olduğu gibi kalır) */
  async function printPdf() {
    const btn = $('.btn-pdf');
    const label = btn && btn.querySelector('b');
    if (btn) { btn.disabled = true; label.textContent = 'PDF hazırlanıyor…'; }
    const host = document.createElement('div');
    host.className = 'pd-render';
    host.innerHTML = $('#print-doc').innerHTML;
    document.body.appendChild(host);
    try {
      await Promise.all([loadScript('vendor/html2canvas.min.js'), loadScript('vendor/jspdf.umd.min.js')]);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await Promise.all(Array.from(host.querySelectorAll('img')).map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
      const scale = 2;
      const canvas = await window.html2canvas(host, { scale, backgroundColor: '#ffffff', logging: false });
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
      const margin = 12, pageW = 210 - margin * 2, pageH = 297 - margin * 2;
      const pxPerMm = canvas.width / pageW;
      const pageHpx = pageH * pxPerMm;
      // Sayfa sonunu bölümlerin arasına denk getir
      const hostTop = host.getBoundingClientRect().top;
      const cuts = Array.from(host.querySelectorAll('.pd-head, .pd-info, .pd-cols, .pd-sec, .pd-line, .pd-band, .pd-foot'))
        .map((el) => (el.getBoundingClientRect().bottom - hostTop) * scale).sort((a, b) => a - b);
      let y = 0, first = true;
      while (y < canvas.height - 1) {
        let end = Math.min(canvas.height, y + pageHpx);
        if (end < canvas.height) {
          const fit = cuts.filter((c) => c > y + 40 && c <= end);
          if (fit.length) end = fit[fit.length - 1];
        }
        const slice = document.createElement('canvas');
        slice.width = canvas.width; slice.height = Math.ceil(end - y);
        slice.getContext('2d').drawImage(canvas, 0, y, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
        if (!first) pdf.addPage();
        pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, pageW, slice.height / pxPerMm);
        first = false;
        y = end;
      }
      pdf.save(`${pdfName()}.pdf`);
    } catch (err) {
      console.error('[Bordrom] PDF oluşturulamadı, yazdırma açılıyor', err);
      printFallback();
    } finally {
      host.remove();
      if (btn) { btn.disabled = false; label.textContent = 'PDF olarak indir'; }
    }
  }

  // MARK: Canlı ara toplam (sihirbazın altında)

  let liveShown = null;
  function liveValue() {
    if (!flow || $('#wizard').hidden) return null;
    if (!state.grade || taxRate() == null) return null;
    try {
      if (flow === 'maas' && !inTrip()) {
        if (!['m-hub', 'm-bonus'].includes(currentStep()) && (!sub || sub === 'm-holidays' || sub === 'm-bracket')) return null;
        const c = compute(true);
        return { label: 'Tahmini yatacak', v: c.r.totalPaid + c.trips.harcirah };
      }
      const s = state.solo;
      if (!s.destination || !validDates(s)) return null;
      if (s.destination === 'domestic' && !s.placeID) return null;
      if (s.destination === 'abroad' && !(num(s.exchangeRate) > 0)) return null;
      return { label: inTrip() ? 'Bu görevin harcırahı' : 'Şu ana kadar harcırahın', v: computeSolo().r.totalTL };
    } catch (e) { return null; }
  }

  function updateLive() {
    const box = $('#live');
    const lv = liveValue();
    renderWizSlip(lv && isFinite(lv.v) ? lv.v : null, lv && lv.label);
    box.hidden = !lv || !isFinite(lv.v);
    if (box.hidden) { liveShown = null; return; }
    $('#live-label').textContent = lv.label;
    const el = $('#live-amount');
    const from = liveShown == null ? lv.v : liveShown;
    liveShown = lv.v;
    if (from === lv.v || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = tl(lv.v); return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 500), e = 1 - Math.pow(1 - p, 3);
      el.textContent = tl(from + (lv.v - from) * e);
      if (p < 1 && liveShown === lv.v) requestAnimationFrame(step); else if (p >= 1) el.textContent = tl(lv.v);
    };
    requestAnimationFrame(step);
    box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump');
  }
  const liveSoon = () => requestAnimationFrame(updateLive);

  // MARK: Başlangıç

  /** Geri / ileri tuşu */
  function onPop(e) {
    const st = e.state;
    buildToken += 1;
    if ($('#ask-meal').open) $('#ask-meal').close();
    $('#building').hidden = true; $('#form').hidden = false; $('.wiz-top').hidden = false;
    if (st && st.flow && st.s === session) {
      const back = !sub || !st.sub;
      flow = st.flow; stepIndex = st.i; sub = st.sub;
      const want = st.g ? stash.guest : stash.own;
      if (want && want !== state) { state = want; syncInputs(); }
      if (st.view === 'result' && lastCalc && lastCalc.kind === flow) { showView('result'); return; }
      showView('wizard');
      showStep(back);
      return;
    }
    if (st && st.flow) { startFlow(st.flow, true); return; }
    if (location.hash === '#maas' || location.hash === '#gorev') flow = null;
    route();
  }

  function route() {
    const h = location.hash.slice(1);
    if (h === 'maas' || h === 'gorev') { if (flow !== h) startFlow(h, true); }
    else if (flow) { flow = null; showView('home'); }
  }

  fillStatic();
  renderHolidaysHome();
  renderSample();
  renderPeriodDemo();
  // Sayfa açık kalırsa gün dönünce geri sayım güncellensin
  setInterval(renderHolidaysHome, 30 * 60 * 1000);
  const form = $('#form');
  form.addEventListener('input', onInput);
  form.addEventListener('change', onInput);
  form.addEventListener('submit', onSubmit);
  // Arama ve görev kartı alanlarında Enter bir sonraki soruya geçirmesin
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest('[data-no-enter]')) e.preventDefault();
  });
  document.addEventListener('click', onClick);
  form.addEventListener('input', liveSoon);
  form.addEventListener('change', liveSoon);
  form.addEventListener('click', () => setTimeout(updateLive, 0));
  $('#ask-meal').addEventListener('close', () => {
    if (currentStep() !== 'm-leave') return;
    renderLeaveStep(); updateLive();
    const day = $(`[data-cal="leave"][data-key="${$('#ask-meal').dataset.key}"]`);
    if (day) day.focus({ preventScroll: true });
  });
  window.addEventListener('popstate', onPop);
  route();
})();
