/* ============================================================
 * app.js —— 報表引擎
 * 讀 config.js 的設定 + data/data.js 的資料，把每一頁畫出來。
 * 一般新增頁面/圖表不需要改這個檔案，改 config.js 就好。
 * ============================================================ */
(function () {
  'use strict';

  const DATA = window.DASHBOARD_DATA;
  const CANVAS_W = 1920, CANVAS_H = 1080; // Power BI 畫布大小

  /* ----------------------------------------------------------
   * 一、篩選狀態
   * 每一頁各自記住自己的篩選器（跟 Power BI 一樣，切頁再回來會保留）
   *   county: Set（空的 = 全選）
   *   year:   [起, 迄]
   *   cross:  交叉篩選 { field, value, source }（點圖表上的元素產生）
   * ---------------------------------------------------------- */
  const YEARS = DATA.dims['年份'];
  const MIN_YEAR = YEARS[0], MAX_YEAR = YEARS[YEARS.length - 1];
  const pageState = {};

  function defaultState(page) {
    const st = { county: new Set(), year: [MIN_YEAR, MAX_YEAR], cross: null };
    for (const v of page.visuals) {
      if (v.type === 'slicerList') st.county = new Set(v.default || []);
      if (v.type === 'slicerRange') {
        const d = v.default || [];
        st.year = [d[0] ?? MIN_YEAR, d[1] ?? MAX_YEAR];
      }
    }
    return st;
  }
  function getState(page) {
    if (!pageState[page.id]) pageState[page.id] = defaultState(page);
    return pageState[page.id];
  }

  /* 把頁面狀態轉成篩選條件陣列。
   * extra：額外條件（例如圖表 X 軸的某一個年季）
   * visual：目前要畫的視覺效果（交叉篩選不套用在「被點的那張圖」自己身上） */
  function buildFilters(st, visual, extra) {
    const f = [];
    if (st.county.size) f.push({ field: '縣市', type: 'in', values: st.county });
    // 年份滑桿拉到最左最右 = 不篩選（跟 Power BI 一樣，連維度表以外的年份，例如 1998 年的所得資料也算進去）
    if (st.year[0] > MIN_YEAR || st.year[1] < MAX_YEAR) {
      f.push({ field: '年份', type: 'range', min: st.year[0], max: st.year[1] });
    }
    if (visual && visual.yearRange) {
      f.push({ field: '年份', type: 'range', min: visual.yearRange[0], max: visual.yearRange[1] });
    }
    if (st.cross && st.cross.source !== visual) {
      f.push({ field: st.cross.field, type: 'eq', value: st.cross.value });
    }
    return extra ? f.concat(extra) : f;
  }

  /* 一筆資料是否通過所有篩選條件。
   * 重點：如果這張表根本沒有該欄位（例如「薪資」表沒有縣市），就不套用該條件，
   * 這跟 Power BI「沒有關聯的表不受篩選影響」的行為一致。 */
  function rowPass(row, filters) {
    for (const f of filters) {
      if (!(f.field in row)) continue;
      const v = row[f.field];
      if (f.type === 'in' && !f.values.has(v)) return false;
      if (f.type === 'range' && (v < f.min || v > f.max)) return false;
      if (f.type === 'eq' && v !== f.value) return false;
    }
    return true;
  }

  /* ----------------------------------------------------------
   * 二、量值計算
   * ---------------------------------------------------------- */
  /* 權重查詢表：例如「移轉筆數」表做成 { '台北市|2026Q1': 2656, ... }，
   * 加權平均時用「同一個縣市、同一季」的成交量當權重 */
  const weightIndex = {};
  function weightOf(row, w) {
    const key = w.table + '|' + w.field + '|' + w.keys.join(',');
    if (!weightIndex[key]) {
      const idx = new Map();
      for (const r of DATA.tables[w.table]) idx.set(w.keys.map((k) => r[k]).join('|'), r[w.field]);
      weightIndex[key] = idx;
    }
    return weightIndex[key].get(w.keys.map((k) => row[k]).join('|'));
  }

  /* 分組工具（給 config.js 的 calc 用）：
   * weightedMean(表, [分組欄位], 值的算法, 權重的算法)
   * 先把資料依分組欄位（例如 縣市+年份）分成一組一組，每組各自算一個值，
   * 再把各組的值依權重加權平均。 */
  function makeGroupTools(filters) {
    return {
      weightedMean(table, fields, valueFn, weightFn) {
        const seen = new Set();
        let sum = 0, ws = 0;
        for (const r of DATA.tables[table]) {
          if (!rowPass(r, filters)) continue;
          const key = fields.map((f) => r[f]).join('|');
          if (seen.has(key)) continue;
          seen.add(key);
          const sub = filters.concat(fields.map((f) => ({ field: f, type: 'eq', value: r[f] })));
          const mm = (n) => measure(n, sub);
          const v = valueFn(mm), w = weightFn(mm);
          if (v == null || w == null || !(w > 0)) continue;
          sum += v * w; ws += w;
        }
        return ws ? sum / ws : null;
      },
    };
  }

  function measure(name, filters) {
    const m = MEASURES[name];
    if (!m) throw new Error('config.js 裡找不到量值：' + name);
    if (m.calc) return m.calc((n) => measure(n, filters), makeGroupTools(filters));
    const rows = DATA.tables[m.table];
    if (!rows) throw new Error('找不到資料表：' + m.table + '（檢查 build_data.py 的 TABLES）');
    let sum = 0, cnt = 0, wsum = 0;
    for (const r of rows) {
      if (!rowPass(r, filters)) continue;
      const v = r[m.field];
      if (v == null || v === '') continue;
      if (m.agg === 'wavg' || m.agg === 'wsum') {
        // 加權平均：找不到權重（例如那一季沒有成交量資料）的列就不算進來
        const w = weightOf(r, m.weight);
        if (w == null || !(w > 0)) continue;
        sum += +v * w; wsum += w; cnt++;
      } else { sum += +v; cnt++; }
    }
    if (!cnt) return null;
    if (m.agg === 'sum') return sum;
    if (m.agg === 'wavg') return sum / wsum;
    if (m.agg === 'wsum') return wsum; // 只回傳權重總和（例如「有房價資料的那幾季」的成交量）
    return sum / cnt;
  }

  /* 數字格式化 */
  function fmt(v, f) {
    if (v == null || isNaN(v)) return '(空白)';
    const digits = f === 'int' ? 0 : (typeof f === 'number' ? f : 2);
    return v.toLocaleString('zh-TW', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  const fmtOf = (name) => (MEASURES[name] && MEASURES[name].fmt) ?? 2;
  const labelOf = (name) => (MEASURES[name] && MEASURES[name].label) || name;

  /* 取得 X 軸類別（年季 / 年份 / 縣市），只留下篩選範圍內的 */
  function categories(field, st) {
    if (field === '年季') {
      return DATA.dims['年季'].filter((q) => { const y = parseInt(q, 10); return y >= st.year[0] && y <= st.year[1]; });
    }
    if (field === '年份') return YEARS.filter((y) => y >= st.year[0] && y <= st.year[1]);
    if (field === '縣市') return DATA.dims['縣市'].filter((c) => !st.county.size || st.county.has(c));
    throw new Error('不支援的類別欄位：' + field);
  }

  /* 依類別逐一計算量值；全部量值都是空白的類別會被拿掉（Power BI 也會隱藏空白類別） */
  function seriesByCategory(field, measures, st, visual) {
    let cats = categories(field, st);
    const values = measures.map(() => []);
    const keep = [];
    cats.forEach((c) => {
      const vals = measures.map((m) => measure(m, buildFilters(st, visual, [{ field, type: 'eq', value: c }])));
      if (vals.some((v) => v != null)) {
        keep.push(c);
        vals.forEach((v, i) => values[i].push(v));
      }
    });
    return { cats: keep, values };
  }

  /* ----------------------------------------------------------
   * 三、畫面
   * ---------------------------------------------------------- */
  const canvas = document.getElementById('canvas');
  const tabs = document.getElementById('tabs');
  const crossBar = document.getElementById('cross-bar');
  let charts = [];       // 目前頁面上的 ECharts 實例
  let currentPage = null;

  // 依視窗大小等比例縮放 1920x1080 畫布
  /* ---------- 手機版 ----------
   * 螢幕窄（直式手機）時，不再把 1920x1080 整張縮小，
   * 改成所有元件由上往下排成一欄，可以往下滑。 */
  const isMobile = () => window.innerWidth < 820 || (window.innerWidth < window.innerHeight && window.innerWidth < 1000);
  // 手機版每種元件的高度（px）；null = 依內容自動
  const MOBILE_H = { combo: 380, line: 360, bar: 300, scatter: 480, table: 230, card: 90, slicerRange: 96,
                     slicerList: null, button: 50, heading: null, text: null, chapter: null, ecg: null };
  // 手機版排列順序：標題 → 按鈕 → 篩選器 → 數字卡片 → 圖表（同一組再依原本位置由上而下、由左而右）
  const MOBILE_ORDER = { heading: 0, button: 1, slicerList: 2, slicerRange: 2, card: 3 };
  function mobileSorted(visuals) {
    return visuals.slice().sort((a, b) =>
      ((MOBILE_ORDER[a.type] ?? 4) - (MOBILE_ORDER[b.type] ?? 4)) || (a.y - b.y) || (a.x - b.x));
  }

  function fitCanvas() {
    if (isMobile()) {
      document.body.classList.add('mobile');
      document.documentElement.classList.add('mobile');
      canvas.style.width = '100%';
      canvas.style.height = 'auto';
      // 字體縮放比例：390px 寬的手機約 0.7
      canvas.style.setProperty('--s', Math.min(0.9, Math.max(0.6, window.innerWidth / 560)));
      charts.forEach((c) => c.chart.resize());
      return;
    }
    document.body.classList.remove('mobile');
    document.documentElement.classList.remove('mobile');
    const availW = window.innerWidth;
    const availH = window.innerHeight - tabs.offsetHeight;
    const scale = Math.min(availW / CANVAS_W, availH / CANVAS_H);
    canvas.style.width = CANVAS_W * scale + 'px';
    canvas.style.height = CANVAS_H * scale + 'px';
    canvas.style.setProperty('--s', scale);
    charts.forEach((c) => c.chart.resize());
  }

  // 有白色外框的元件（圖表、卡片、篩選器）四周留 4px 縫，寬高要扣掉
  const PANEL_TYPES = new Set(['combo', 'line', 'bar', 'scatter', 'table', 'slicerList', 'slicerRange', 'card']);
  function place(el, v) {
    if (isMobile()) {
      const h = MOBILE_H[v.type];
      if (h) el.style.height = h + 'px';
      return;
    }
    el.style.left = (v.x / CANVAS_W * 100) + '%';
    el.style.top = (v.y / CANVAS_H * 100) + '%';
    el.style.setProperty('--w', (v.w / CANVAS_W * 100) + '%');
    el.style.setProperty('--h', (v.h / CANVAS_H * 100) + '%');
    const gap = PANEL_TYPES.has(v.type) ? ' - var(--s) * 8px' : '';
    el.style.width = `calc(var(--w)${gap})`;
    el.style.height = `calc(var(--h)${gap})`;
  }

  function px(n) { return `calc(var(--s) * ${n}px)`; }
  function scaleNow() { return parseFloat(getComputedStyle(canvas).getPropertyValue('--s')) || 1; }

  // 底部頁籤
  function renderTabs() {
    tabs.innerHTML = '';
    PAGES.forEach((p) => {
      const a = document.createElement('a');
      a.href = '#' + p.id;
      a.textContent = p.name;
      if (currentPage && p.id === currentPage.id) a.className = 'active';
      tabs.appendChild(a);
    });
  }

  function showPage(id) {
    const page = PAGES.find((p) => p.id === id) || PAGES[0];
    currentPage = page;
    charts.forEach((c) => c.chart.dispose());
    charts = [];
    canvas.innerHTML = '';
    renderTabs();
    fitCanvas();

    const list = isMobile() ? mobileSorted(page.visuals) : page.visuals;
    list.forEach((v) => {
      const el = document.createElement('div');
      el.className = 'visual v-' + v.type;
      place(el, v);
      canvas.appendChild(el);
      v._el = el;
    });
    refresh();
  }

  /* 篩選改變時重畫目前頁面的所有視覺效果 */
  function refresh() {
    const page = currentPage, st = getState(page);
    page.visuals.forEach((v) => {
      const r = RENDERERS[v.type];
      if (!r) { v._el.textContent = '不支援的類型：' + v.type; return; }
      r(v, v._el, st);
    });
  }

  /* 短暫提示：出現約 2.5 秒後自動淡出，不會一直擋住內容 */
  let toastTimer;
  function toast(msg) {
    crossBar.textContent = msg;
    crossBar.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => crossBar.classList.remove('show'), 2500);
  }

  /* 取得（或建立）這個視覺效果的 ECharts 實例 */
  function chartOf(v, el) {
    let rec = charts.find((c) => c.v === v);
    if (!rec) {
      el.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'chart-box';
      el.appendChild(box);
      const chart = echarts.init(box, 'ecg', { renderer: 'canvas' });
      rec = { v, chart };
      charts.push(rec);
      // 點空白處 → 取消交叉篩選（泡泡圖的軌跡也一起清掉）
      chart.getZr().on('click', (e) => {
        if (e.target) return;
        const st = getState(currentPage);
        const hadTrace = v._traced && v._traced.size;
        if (hadTrace) v._traced.clear();
        if (st.cross || hadTrace) { st.cross = null; toast('已取消交叉篩選'); refresh(); }
      });
    }
    return rec.chart;
  }

  /* 點圖表元素 → 設定/取消交叉篩選 */
  function setCross(v, field, value) {
    const st = getState(currentPage);
    if (st.cross && st.cross.field === field && st.cross.value === value) {
      st.cross = null;
      toast('已取消交叉篩選');
    } else {
      st.cross = { field, value, source: v };
      toast(`交叉篩選：${field} = ${value}（再點一次或點空白處取消）`);
    }
    refresh();
  }

  // ECharts 主題：座標軸、格線用暖灰色，跟心電圖紙的底色搭配
  const axisStyle = {
    axisLine: { lineStyle: { color: '#CDB8B4' } },
    axisTick: { lineStyle: { color: '#CDB8B4' } },
    axisLabel: { color: THEME.subText },
    splitLine: { lineStyle: { color: THEME.gridLine } },
    nameTextStyle: { color: THEME.subText },
  };
  echarts.registerTheme('ecg', {
    categoryAxis: axisStyle, valueAxis: axisStyle,
    legend: { textStyle: { color: THEME.text } },
    timeline: { lineStyle: { color: '#CDB8B4' }, itemStyle: { color: '#CDB8B4' },
      checkpointStyle: { color: THEME.lineColor, borderColor: '#fff' },
      controlStyle: { color: THEME.lineColor, borderColor: THEME.lineColor },
      label: { color: THEME.subText }, progress: { lineStyle: { color: THEME.lineColor }, itemStyle: { color: THEME.lineColor } } },
  });

  // 共用的 ECharts 基本設定
  function baseOption(v) {
    const s = scaleNow();
    // 標題在窄的圖上可能放不下一行：估算會換成幾行，圖例和圖表區就往下挪
    const titleFs = 16 * s * 1.4;
    const boxW = (v._el && v._el.clientWidth ? v._el.clientWidth : 600) - 24;
    const titleLines = v.title ? Math.max(1, Math.ceil(v.title.length * titleFs / boxW)) : 0;
    const extra = Math.max(0, titleLines - 1) * titleFs * 1.3;
    return {
      color: THEME.dataColors,
      textStyle: { fontFamily: THEME.font, fontSize: 12 * s * 1.4 },
      title: v.title ? { text: v.title, left: 10 * s, top: 8 * s, textStyle: { fontFamily: THEME.serif, fontSize: titleFs, fontWeight: 700, color: THEME.text, width: boxW, overflow: 'break', lineHeight: titleFs * 1.3 } } : undefined,
      tooltip: { trigger: 'axis', confine: true },
      legend: { type: 'scroll', top: (v.title ? 34 : 8) * s * 1.4 + extra, left: 8 * s, right: 8 * s, itemWidth: 14 * s * 1.4, itemHeight: 9 * s * 1.4, textStyle: { fontSize: 12 * s * 1.4 } },
      grid: { left: 12 * s, right: 18 * s, bottom: 10 * s, top: (v.title ? 72 : 44) * s * 1.4 + extra, containLabel: true },
      animationDuration: 400,
    };
  }
  const axisNum = (unit, unitLabel) => (val) =>
    unit ? (val / unit).toLocaleString('zh-TW', { maximumFractionDigits: 1 }) + unitLabel : val.toLocaleString('zh-TW');

  /* ----------------------------------------------------------
   * 四、各種視覺效果的畫法
   * ---------------------------------------------------------- */
  const RENDERERS = {
    // ---- 文字 ----
    text(v, el) {
      el.innerHTML = '';
      const d = document.createElement('div');
      d.className = 'text-inner';
      d.style.fontSize = px(v.fontSize || 24);
      d.style.justifyContent = v.align === 'left' ? 'flex-start' : 'center';
      if (v.weight) d.style.fontWeight = v.weight;
      if (v.color) d.style.color = v.color;
      d.textContent = v.text;
      el.appendChild(d);
    },

    // ---- 大標題（宋體）----
    heading(v, el) {
      if (el.firstChild) return;
      const h = document.createElement('h1');
      h.className = 'heading-inner';
      h.style.fontSize = isMobile() ? `min(${px(v.fontSize || 48)}, 12vw)` : px(v.fontSize || 48);
      if (v.weight) h.style.fontWeight = v.weight;
      if (v.color) h.style.color = v.color;
      if (v.number) {
        const n = document.createElement('span');
        n.className = 'heading-num';
        n.textContent = v.number;
        h.appendChild(n);
      }
      h.appendChild(document.createTextNode(v.text));
      el.appendChild(h);
    },

    // ---- 封面章節按鈕 ----
    chapter(v, el) {
      if (el.firstChild) return;
      const b = document.createElement('button');
      b.className = 'chapter-btn';
      b.innerHTML = `<span class="chapter-num" style="font-size:${px(56)}">${v.number}</span>
        <span class="chapter-title" style="font-size:${px(30)}">${v.text}</span>
        <span class="chapter-desc" style="font-size:${px(18)}">${v.desc || ''}</span>`;
      b.onclick = () => { location.hash = v.page; };
      el.appendChild(b);
    },

    // ---- 封面心跳線：用真實資料畫成心電圖 ----
    ecg(v, el, st) {
      if (el.firstChild) return;
      const r = seriesByCategory(v.category, [v.measure], st, v);
      const pts = r.cats.map((c, i) => [c, r.values[0][i]]).filter((d) => d[1] != null);
      if (pts.length < 2) return;
      const mob = isMobile();
      const W = mob ? 600 : v.w, H = mob ? 330 : v.h, padT = 50, padB = 70, padL = 0, padR = mob ? 20 : 150;
      const vals = pts.map((d) => d[1]);
      const lo = Math.min(...vals), hi = Math.max(...vals);
      const X = (i) => padL + i / (pts.length - 1) * (W - padL - padR);
      const Y = (val) => padT + (1 - (val - lo) / (hi - lo || 1)) * (H - padT - padB);
      const path = pts.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(d[1]).toFixed(1)}`).join(' ');
      const first = pts[0], last = pts[pts.length - 1];
      const f = (n) => Math.round(n).toLocaleString('zh-TW');
      // X 軸年份刻度：每兩年一個
      const ticks = pts.map((d, i) => [d[0], i]).filter(([c]) => c.endsWith('Q1') && (+c.slice(0, 4)) % 2 === 0)
        .map(([c, i]) => `<text x="${X(i)}" y="${H - 30}" class="ecg-tick">${c.slice(0, 4)}</text>
                          <line x1="${X(i)}" x2="${X(i)}" y1="${H - padB + 8}" y2="${H - padB + 18}" class="ecg-tickline"/>`).join('');
      el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" class="ecg-svg" role="img"
          aria-label="${v.caption}：從 ${first[0]} 的 ${f(first[1])} 萬元，到 ${last[0]} 的 ${f(last[1])} 萬元">
        ${ticks}
        <path d="${path}" class="ecg-trace" pathLength="1"/>
        <circle cx="${X(0)}" cy="${Y(first[1])}" r="6" class="ecg-dot-start"/>
        <circle cx="${X(pts.length - 1)}" cy="${Y(last[1])}" r="9" class="ecg-dot-end"/>
        <text x="${X(0)}" y="${Y(first[1]) - 58}" class="ecg-val">${first[0]}　${f(first[1])} ${v.unit || ''}</text>
        ${mob
          ? `<text x="${W}" y="${H - padB - 30}" text-anchor="end" class="ecg-val-big">${f(last[1])}</text>
             <text x="${W}" y="${H - padB - 4}" text-anchor="end" class="ecg-val">${v.unit || ''}，${last[0]}</text>`
          : `<text x="${X(pts.length - 1) + 22}" y="${Y(last[1]) - 4}" class="ecg-val-big">${f(last[1])}</text>
             <text x="${X(pts.length - 1) + 22}" y="${Y(last[1]) + 28}" class="ecg-val">${v.unit || ''}，${last[0]}</text>`}
        <text x="0" y="${H - 2}" class="ecg-caption">${v.caption || ''}</text>
      </svg>`;
    },

    // ---- 按鈕 ----
    button(v, el) {
      if (el.firstChild) return; // 按鈕不用每次重畫
      const b = document.createElement('button');
      b.className = 'btn btn-' + (v.variant || 'solid');
      b.textContent = v.text;
      b.style.fontSize = px(v.fontSize || 20);
      if (v.color) b.style.background = v.color;
      b.onclick = () => {
        if (v.action === 'goto') location.hash = v.page;
        if (v.action === 'clear') {
          // 跟 Power BI 的「清除所有交叉分析篩選器」一樣：全部恢復成「不篩選」
          const st = getState(currentPage);
          st.county = new Set(); st.year = [MIN_YEAR, MAX_YEAR]; st.cross = null;
          currentPage.visuals.forEach((x) => { if (x._traced) x._traced.clear(); }); // 泡泡圖軌跡也清掉
          toast('已清除所有篩選');
          refresh();
        }
      };
      el.appendChild(b);
    },

    // ---- 縣市清單篩選器（可複選；全部不勾 = 全選）----
    slicerList(v, el, st) {
      el.innerHTML = '';
      const title = document.createElement('div');
      title.className = 'slicer-title'; title.style.fontSize = px(15);
      title.textContent = v.field;
      el.appendChild(title);
      const list = document.createElement('div');
      list.className = 'slicer-list';
      const all = DATA.dims[v.field];
      const mk = (label, checked, onchange) => {
        const lab = document.createElement('label');
        lab.style.fontSize = px(14);
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = checked; cb.onchange = onchange;
        lab.appendChild(cb); lab.appendChild(document.createTextNode(' ' + label));
        list.appendChild(lab);
      };
      mk('全選', st.county.size === 0, () => { st.county = new Set(); refresh(); });
      all.forEach((c) => mk(c, st.county.has(c), (e) => {
        e.target.checked ? st.county.add(c) : st.county.delete(c);
        if (st.county.size === all.length) st.county = new Set(); // 全部勾 = 全選
        refresh();
      }));
      el.appendChild(list);
    },

    // ---- 年份區間篩選器（雙滑桿）----
    slicerRange(v, el, st) {
      el.innerHTML = '';
      const title = document.createElement('div');
      title.className = 'slicer-title'; title.style.fontSize = px(15);
      title.textContent = v.field;
      const nums = document.createElement('div');
      nums.className = 'range-nums'; nums.style.fontSize = px(15);
      nums.innerHTML = `<span>${st.year[0]}</span><span>${st.year[1]}</span>`;
      const wrap = document.createElement('div');
      wrap.className = 'range-wrap';
      const mk = (idx) => {
        const r = document.createElement('input');
        r.type = 'range'; r.min = MIN_YEAR; r.max = MAX_YEAR; r.step = 1; r.value = st.year[idx];
        r.oninput = () => {
          let val = +r.value;
          if (idx === 0) val = Math.min(val, st.year[1]); else val = Math.max(val, st.year[0]);
          r.value = val;
          nums.children[idx].textContent = val;
        };
        r.onchange = () => { st.year[idx] = +r.value; refresh(); };
        return r;
      };
      wrap.appendChild(mk(0)); wrap.appendChild(mk(1));
      // 兩個滑桿之間的色條
      const fill = document.createElement('div');
      fill.className = 'range-fill';
      fill.style.left = ((st.year[0] - MIN_YEAR) / (MAX_YEAR - MIN_YEAR) * 100) + '%';
      fill.style.right = ((MAX_YEAR - st.year[1]) / (MAX_YEAR - MIN_YEAR) * 100) + '%';
      wrap.prepend(fill);
      el.append(title, nums, wrap);
    },

    // ---- 數字卡片 ----
    card(v, el, st) {
      const val = measure(v.measure, buildFilters(st, v));
      el.innerHTML = `<div class="card-value" style="font-size:${px(40)}">${fmt(val, fmtOf(v.measure))}</div>
                      <div class="card-label" style="font-size:${px(16)}">${v.label || labelOf(v.measure)}</div>`;
    },

    // ---- 長條 + 折線組合圖（折線用右側座標軸）----
    combo(v, el, st) {
      const chart = chartOf(v, el);
      const { cats, values } = seriesByCategory(v.category, [v.bar, v.line], st, v);
      const opt = baseOption(v);
      opt.tooltip.valueFormatter = undefined;
      opt.tooltip.formatter = (ps) => ps[0].axisValue + '<br>' + ps.map((p) =>
        `${p.marker}${p.seriesName}：<b>${fmt(p.value, fmtOf(p.seriesIndex === 0 ? v.bar : v.line))}</b>`).join('<br>');
      opt.xAxis = { type: 'category', data: cats, axisLabel: { hideOverlap: true } };
      opt.yAxis = [
        { type: 'value', axisLabel: { formatter: axisNum(v.barAxisUnit, v.barAxisUnitLabel || '') }, splitLine: { lineStyle: { type: 'dashed' } } },
        { type: 'value', axisLabel: { formatter: axisNum() }, splitLine: { show: false }, scale: true },
      ];
      opt.series = [
        { name: labelOf(v.bar), type: 'bar', data: values[0],
          itemStyle: { color: THEME.barColor, opacity: 0.85 },
          // 被交叉篩選選中的那一根以外，其他調淡
          ...(st.cross && st.cross.source === v ? { data: values[0].map((val, i) => ({ value: val, itemStyle: { opacity: cats[i] == st.cross.value ? 0.9 : 0.25 } })) } : {}) },
        { name: labelOf(v.line), type: 'line', yAxisIndex: 1, data: values[1], showSymbol: false, symbolSize: 7, connectNulls: true,
          color: THEME.lineColor, lineStyle: { width: 3 } },
      ];
      chart.setOption(opt, true);
      chart.off('click');
      chart.on('click', (p) => setCross(v, v.category, v.category === '年份' ? +p.name : p.name));
    },

    // ---- 折線圖 ----
    line(v, el, st) {
      const chart = chartOf(v, el);
      const opt = baseOption(v);
      let cats, series;
      if (v.series) {
        // 每個縣市一條線
        cats = categories(v.category, st);
        const groups = categories(v.series, st).filter((g) => !(st.cross && st.cross.source !== v && st.cross.field === v.series && st.cross.value !== g));
        series = groups.map((g) => ({
          name: g, type: 'line', showSymbol: false, symbolSize: 6, lineStyle: { width: 2.5 }, connectNulls: true,
          data: cats.map((c) => measure(v.measure, buildFilters(st, v, [
            { field: v.category, type: 'eq', value: c }, { field: v.series, type: 'eq', value: g }]))),
        }));
        // 拿掉全部空白的類別
        const keepIdx = cats.map((_, i) => series.some((s) => s.data[i] != null));
        cats = cats.filter((_, i) => keepIdx[i]);
        series.forEach((s) => { s.data = s.data.filter((_, i) => keepIdx[i]); });
        opt.yAxis = { type: 'value', scale: true, axisLabel: { formatter: axisNum() } };
        opt.tooltip.formatter = (ps) => ps[0].axisValue + '<br>' + ps.map((p) => `${p.marker}${p.seriesName}：<b>${fmt(p.value, fmtOf(v.measure))}</b>`).join('<br>');
      } else {
        // 多個量值，第 2 條起用右側座標軸
        const r = seriesByCategory(v.category, v.lines, st, v);
        cats = r.cats;
        series = v.lines.map((m, i) => ({ name: labelOf(m), type: 'line', showSymbol: false, symbolSize: 6, lineStyle: { width: 2.5 }, connectNulls: true, yAxisIndex: i === 0 ? 0 : 1, data: r.values[i] }));
        opt.yAxis = [
          { type: 'value', scale: true, axisLabel: { formatter: axisNum() } },
          { type: 'value', scale: true, axisLabel: { formatter: axisNum() }, splitLine: { show: false } },
        ];
        opt.tooltip.formatter = (ps) => ps[0].axisValue + '<br>' + ps.map((p) => `${p.marker}${p.seriesName}：<b>${fmt(p.value, fmtOf(v.lines[p.seriesIndex]))}</b>`).join('<br>');
      }
      opt.xAxis = { type: 'category', data: cats, boundaryGap: false, axisLabel: { hideOverlap: true } };
      opt.series = series;
      chart.setOption(opt, true);
      chart.off('click');
      chart.on('click', (p) => {
        if (v.series) setCross(v, v.series, p.seriesName);
        else setCross(v, v.category, p.name);
      });
    },

    // ---- 橫條圖（依量值排序）----
    bar(v, el, st) {
      const chart = chartOf(v, el);
      const r = seriesByCategory(v.category, [v.measure], st, v);
      let pairs = r.cats.map((c, i) => [c, r.values[0][i]]);
      if (v.sort) pairs.sort((a, b) => (v.sort === 'desc' ? 1 : -1) * ((b[1] ?? -Infinity) - (a[1] ?? -Infinity)));
      const opt = baseOption(v);
      opt.legend = undefined;
      opt.grid.top -= 28 * scaleNow() * 1.4; // 橫條圖沒有圖例，圖表區往上移（保留標題換行的空間）
      opt.grid.right = 56 * scaleNow() * 1.4; // 右邊留空間給長條末端的數字
      opt.tooltip = { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true,
        formatter: (ps) => `${ps[0].name}<br>${labelOf(v.measure)}：<b>${fmt(ps[0].value, fmtOf(v.measure))}</b>` };
      opt.yAxis = { type: 'category', data: pairs.map((p) => p[0]), inverse: true };
      opt.xAxis = { type: 'value', axisLabel: { formatter: axisNum() } };
      opt.series = [{ type: 'bar', data: pairs.map((p) => p[1]),
        label: { show: true, position: 'right', color: THEME.text, formatter: (p) => fmt(p.value, fmtOf(v.measure)) },
        barMaxWidth: 34,
        itemStyle: { color: (p) => (st.cross && st.cross.source === v && st.cross.value !== p.name) ? 'rgba(46,74,98,0.25)' : (p.dataIndex === 0 ? THEME.lineColor : THEME.barColor) } }];
      chart.setOption(opt, true);
      chart.off('click');
      chart.on('click', (p) => setCross(v, v.category, p.name));
    },

    // ---- 泡泡圖 + 播放軸 ----
    scatter(v, el, st) {
      const chart = chartOf(v, el);
      const s = scaleNow();
      const lo = Math.max(st.year[0], v.yearRange ? v.yearRange[0] : MIN_YEAR);
      const hi = Math.min(st.year[1], v.yearRange ? v.yearRange[1] : MAX_YEAR);
      const years = YEARS.filter((y) => y >= lo && y <= hi);
      const groups = categories(v.series, st).filter((g) => !(st.cross && st.cross.source !== v && st.cross.field === v.series && st.cross.value !== g));

      // 先把每一年、每個縣市的 x / y / 大小都算好
      const frames = years.map((y) => groups.map((g) => {
        const f = buildFilters(st, v, [{ field: '年份', type: 'eq', value: y }, { field: v.series, type: 'eq', value: g }]);
        return [measure(v.xMeasure, f), measure(v.yMeasure, f), measure(v.size, f), g];
      }));
      // 所有年份共用同一個座標範圍，播放時泡泡的移動才有意義
      const all = frames.flat().filter((d) => d[0] != null && d[1] != null);
      const maxSize = Math.max(1, ...all.map((d) => d[2] || 0));
      // 上下留一點空間，並取整到好讀的刻度（避免出現 2,560.539 這種軸端數字）
      const pad = (a, b) => {
        const d = (b - a) * 0.08 || 1;
        const step = Math.pow(10, Math.floor(Math.log10(b - a || 1))) / 2;
        return [Math.floor((a - d) / step) * step, Math.ceil((b + d) / step) * step];
      };
      const [x0, x1] = pad(Math.min(...all.map((d) => d[0])), Math.max(...all.map((d) => d[0])));
      const [y0, y1] = pad(Math.min(...all.map((d) => d[1])), Math.max(...all.map((d) => d[1])));

      // 被點選、要顯示軌跡的縣市（存在這張圖上，切頁回來還在）
      if (!v._traced) v._traced = new Set();
      const traced = v._traced;
      const startIndex = (v._tlIndex != null && v._tlIndex < years.length) ? v._tlIndex : years.length - 1;

      const base = baseOption(v);
      const option = {
        baseOption: {
          ...base,
          timeline: {
            axisType: 'category', data: years, autoPlay: false, playInterval: 900, loop: false,
            currentIndex: startIndex, bottom: 0, left: 20 * s, right: 20 * s, height: 40 * s * 1.4,
            label: { fontSize: 11 * s * 1.4 }, symbolSize: 8 * s * 1.4,
          },
          tooltip: { trigger: 'item', confine: true, formatter: (p) =>
            `<b>${p.value[3]}（${p.value[4]}）</b><br>${labelOf(v.xMeasure)}：${fmt(p.value[0], fmtOf(v.xMeasure))}<br>${labelOf(v.yMeasure)}：${fmt(p.value[1], fmtOf(v.yMeasure))}<br>${labelOf(v.size)}：${fmt(p.value[2], fmtOf(v.size))}` },
          grid: { left: 40 * s * 1.4, right: 40 * s, top: base.grid.top, bottom: 100 * s * 1.4, containLabel: true },
          xAxis: { type: 'value', name: labelOf(v.xMeasure), nameLocation: 'middle', nameGap: 24 * s * 1.4, min: x0, max: x1,
            nameTextStyle: { fontSize: 12 * s * 1.4, color: THEME.subText },
            axisLabel: { formatter: axisNum(v.xAxisUnit, v.xAxisUnitLabel || '') }, splitLine: { lineStyle: { type: 'dashed' } } },
          yAxis: { type: 'value', name: labelOf(v.yMeasure), nameLocation: 'middle', nameRotate: 90, nameGap: 50 * s * 1.4,
            nameTextStyle: { fontSize: 12 * s * 1.4, color: THEME.subText },
            min: y0, max: y1, axisLabel: { formatter: axisNum() }, splitLine: { lineStyle: { type: 'dashed' } } },
          graphic: [], // 年份大字放在 options 裡
          // 每個縣市有三個系列（同名，圖例點一下會一起隱藏）：
          //   1. 軌跡連線  2. 過去年份的泡泡（淡色、保留當年大小）  3. 目前年份的泡泡
          series: groups.flatMap((g, i) => {
            const color = THEME.dataColors[i % THEME.dataColors.length];
            const size = (d) => 10 * s + 90 * s * Math.sqrt((d[2] || 0) / maxSize);
            return [
              { name: g, type: 'line', color, z: 1, symbol: 'none', silent: true, tooltip: { show: false },
                lineStyle: { width: 2.5 * s * 1.4, opacity: 0.9 } },
              { name: g, type: 'scatter', color, z: 2, symbolSize: size,
                itemStyle: { opacity: 0.3, borderColor: color, borderWidth: 1 },
                label: { show: true, formatter: (p) => p.value[4], position: 'inside', fontSize: 10 * s * 1.4, color: '#333' } },
              { name: g, type: 'scatter', color, z: 3, symbolSize: size,
                itemStyle: { opacity: 0.85, borderColor: '#fff', borderWidth: 1 },
                label: { show: true, formatter: (p) => p.value[3], position: 'top', fontSize: 12 * s * 1.4 } },
            ];
          }),
        },
        options: frames.map((frame, fi) => ({
          graphic: [{ type: 'text', right: 50 * s, bottom: 90 * s, z: -1,
            style: { text: String(years[fi]), fontSize: 90 * s, fontWeight: 700, fill: 'rgba(0,0,0,0.08)' } }],
          series: groups.flatMap((g, i) => {
            const ok = (d) => d[0] != null && d[1] != null;
            const cur = ok(frame[i]) ? [[...frame[i], years[fi]]] : [];
            if (!traced.has(g)) {
              // 有其他縣市被選取時，沒被選的調淡（跟 Power BI 一樣）
              const dim = traced.size ? cur.map((d) => ({ value: d, itemStyle: { opacity: 0.2 }, label: { opacity: 0.4 } })) : cur;
              return [{ data: [] }, { data: [] }, { data: dim }];
            }
            // 被點選的縣市：畫出從第一年到目前這一年的軌跡
            const past = [];
            for (let k = 0; k < fi; k++) if (ok(frames[k][i])) past.push([...frames[k][i], years[k]]);
            const path = past.concat(cur).map((d) => [d[0], d[1]]);
            return [{ data: path }, { data: past }, { data: cur }];
          }),
        })),
      };
      chart.setOption(option, true);
      // 記住目前播放到哪一年，重畫時（例如點泡泡）不會跳回最後一年
      chart.off('timelinechanged');
      chart.on('timelinechanged', (e) => { v._tlIndex = e.currentIndex; });
      chart.off('click');
      chart.on('click', (p) => {
        if (p.componentType !== 'series') return;
        const g = p.seriesName;
        // 點泡泡 → 顯示/取消這個縣市的軌跡，同時交叉篩選其他圖表
        traced.has(g) ? traced.delete(g) : traced.add(g);
        setCross(v, v.series, g);
      });
    },

    // ---- 資料表 ----
    table(v, el, st) {
      let rows = DATA.tables[v.table].filter((r) => rowPass(r, buildFilters(st, v)));
      if (v.sort) {
        const k = v.sort.col, dir = v.sort.dir === 'desc' ? -1 : 1;
        rows = rows.slice().sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * dir);
      }
      const head = v.columns.map((c) => `<th>${c}</th>`).join('');
      const body = rows.map((r) => '<tr>' + v.columns.map((c) => `<td>${r[c] ?? ''}</td>`).join('') + '</tr>').join('');
      el.innerHTML = `${v.title ? `<div class="table-title" style="font-size:${px(15)}">${v.title}</div>` : ''}
        <div class="table-scroll" style="font-size:${px(13)}"><table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${v.columns.length}">（無資料）</td></tr>`}</tbody></table></div>`;
    },
  };

  /* ----------------------------------------------------------
   * 五、啟動：依網址 #頁面id 顯示頁面
   * ---------------------------------------------------------- */
  window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    // 視窗大小改變時重畫，讓字體跟著縮放
    // 視窗大小改變（或手機轉向）時整頁重建，篩選狀態會保留
    resizeTimer = setTimeout(() => { if (currentPage) showPage(currentPage.id); }, 150);
  });
  showPage(location.hash.slice(1));
})();
