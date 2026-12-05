/* ============================================================
 * config.js —— 整個報表的「設定檔」
 *
 * 想新增頁面、新增或修改圖表，大多只要改這個檔案。
 * 檔案分成三段：
 *   1. THEME    顏色、字型
 *   2. MEASURES 量值（相當於 Power BI 的「欄位加總/平均」和 DAX 量值）
 *   3. PAGES    每一頁有哪些視覺效果、放在哪裡
 *
 * 版面座標沿用 Power BI 的 1920 x 1080 畫布：
 *   x, y = 左上角位置；w, h = 寬高（單位都是 Power BI 的像素）
 *   網頁會自動等比例縮放到瀏覽器大小。
 * ============================================================ */

/* ------------------------------------------------------------
 * 1. THEME：配色
 *    dataColors 是 Power BI Fluent 2 主題的預設資料色彩，
 *    圖表會依序使用。
 * ------------------------------------------------------------ */
const THEME = {
  // 設計主題：「心電圖紙」——淡粉紅格線底、深紅墨水的心跳線
  // 多條線（例如各縣市）依序使用這組顏色
  dataColors: ['#A8102B', '#2E4A62', '#2B7A78', '#C08A1E', '#6E4A86', '#8C5A3C'],
  barColor: '#2E4A62',      // 組合圖、橫條圖的長條（灰藍）
  lineColor: '#A8102B',     // 組合圖的折線（心電圖深紅）
  text: '#2A2224',          // 主要文字
  subText: '#7B6A6D',       // 次要文字、座標軸
  gridLine: '#F0E0DC',      // 圖表裡的格線
  font: '"Noto Sans TC", "Noto Sans CJK TC", "Microsoft JhengHei", "PingFang TC", sans-serif',
  serif: '"Noto Serif TC", "Noto Serif CJK TC", "Source Han Serif TC", "PMingLiU", serif',
};

/* ------------------------------------------------------------
 * 2. MEASURES：量值
 *
 * 寫法一：直接對某張表的某個欄位做彙總
 *   { table: '表格名稱', field: '欄位名稱', agg: 'sum' | 'avg' | 'wavg' }
 *     sum  = 加總（件數、人數用這個，多個縣市直接相加就是正確答案）
 *     avg  = 簡單平均（每一筆一樣重要）
 *     wavg = 加權平均，要再給 weight：{ table, field, keys }
 *     wsum = 只算權重的總和（配合 wavg 使用）
 *            例如用「同縣市、同一季的成交量」當權重，成交越多的縣市影響越大
 *   表格名稱對應 scripts/build_data.py 裡 TABLES 的左邊。
 *
 * 寫法二：用其他量值計算（相當於 DAX 量值）
 *   { calc: (m) => div(m('量值A'), m('量值B')) }
 *   m('名稱') 會取得「目前篩選條件下」另一個量值的值。
 *   請用下面的 div / sub / mul，遇到沒有資料時會回傳空值，不會算出錯誤的 0。
 *
 *   calc 的第二個參數 g 可以「先分組、各組算完再加權平均」：
 *   g.weightedMean(表, [分組欄位], (mm) => 每組的值, (mm) => 每組的權重)
 *
 * fmt：數字格式。'int' = 整數加千分位；數字 n = 小數 n 位
 * label：圖例和滑鼠提示顯示的名稱（數字卡片的說明文字在 PAGES 裡另外寫）
 *
 * ── 為什麼要加權？──
 * 資料裡每個縣市每一季只有一個「平均值」。選兩個以上縣市時，
 * 如果直接把平均值再平均，等於把成交 2,656 筆的台北和成交 542 筆的新竹縣當成一樣重要，
 * 合併出來的數字會偏掉。依成交量加權，才接近「這些縣市所有交易合起來」的平均。
 * ------------------------------------------------------------ */
const div = (a, b) => (a == null || b == null || b === 0) ? null : a / b;
const sub = (a, b) => (a == null || b == null) ? null : a - b;
const mul = (a, k) => (a == null) ? null : a * k;

// 權重：同一個縣市、同一季的住宅買賣移轉筆數（成交量）
const BY_VOLUME = { table: '移轉筆數', field: '住宅買賣移轉筆數', keys: ['縣市', '年季'] };

const MEASURES = {
  // ---- 交易量、房價 ----
  成交量:     { table: '移轉筆數', field: '住宅買賣移轉筆數', agg: 'sum', fmt: 'int', label: '住宅買賣移轉筆數（總和）' },
  // 「有房價資料的那幾季」的成交量（當權重用）。成交量資料比房價多了 2009Q1~Q3 和 2026Q2，
  // 如果直接用全部成交量當權重，2009 年只有一季房價卻會被算成四季的份量。
  房價成交量: { table: '平均總價', field: '買賣契約價格平均總價', agg: 'wsum', weight: BY_VOLUME, fmt: 'int', label: '有房價資料的成交量' },
  // 房價：依成交量加權（資料裡有成交量，所以算得出正確的合併平均）
  平均總價:   { table: '平均總價', field: '買賣契約價格平均總價', agg: 'wavg', weight: BY_VOLUME, fmt: 2, label: '平均總價（萬元）' },
  平均單價:   { table: '平均單價', field: '買賣契約價格平均單價', agg: 'wavg', weight: BY_VOLUME, fmt: 2, label: '平均單價（萬元/坪）' },

  // ---- 房貸 ----
  // 理想上要用「貸款件數」加權，但資料裡沒有，改用成交量當近似權重
  房貸利率:   { table: '房貸利率', field: '本季新增購置住宅貸款平均利率(%)', agg: 'wavg', weight: BY_VOLUME, fmt: 2, label: '平均房貸利率（%）' },
  貸款成數:   { table: '貸款成數', field: '本季新增購置住宅貸款平均貸款成數', agg: 'wavg', weight: BY_VOLUME, fmt: 2, label: '平均貸款成數（%）' },
  貸款期數:   { table: '貸款期數', field: '本季新增購置住宅貸款平均貸款期數', agg: 'wavg', weight: BY_VOLUME, fmt: 2, label: '平均貸款期數（月）' },

  // ---- 人口、所得、物價 ----
  遷入人數:   { table: '遷入人數', field: '遷入人數', agg: 'sum', fmt: 'int', label: '遷入人數' },
  遷出人數:   { table: '遷出人數', field: '遷出人數', agg: 'sum', fmt: 'int', label: '遷出人數' },
  // 正確合併需要各縣市人口數，資料裡沒有，所以是簡單平均（標示「未加權」）
  社會增加率: { table: '社會增加率', field: '人口增價率 ‰', agg: 'avg', fmt: 2, label: '人口社會增加率（‰）' },
  // 所得只在「單一縣市」的情況下使用（泡泡圖、房價所得比都是先分縣市算）
  可支配所得: { table: '可支配所得', field: '每戶可支配所得_元', agg: 'avg', fmt: 'int', label: '每戶可支配所得（元）' },
  月薪:       { table: '薪資', field: '薪資總計', agg: 'avg', fmt: 'int', label: '全台平均月薪（元）' },
  CPI:        { table: 'CPI', field: '總指數', agg: 'avg', fmt: 2, label: '消費者物價指數（CPI）' },

  // ---- 自訂量值 ----
  淨遷徙人數:   { calc: (m) => sub(m('遷入人數'), m('遷出人數')), fmt: 'int', label: '淨遷徙人數（人）' },
  // 房價所得比：每個縣市、每一年各自算「平均總價 ÷ 每戶可支配所得」，
  // 再依當年成交量加權平均。這樣房價和所得一定是同一個縣市、同一年，不會錯配。
  房價所得比: {
    calc: (m, g) => g.weightedMean('可支配所得', ['縣市', '年份'],
      (mm) => div(mul(mm('平均總價'), 10000), mm('可支配所得')),
      (mm) => mm('房價成交量')),
    fmt: 2, label: '房價所得比（倍）' },
  // 推估購屋坪數 = 平均總價 ÷ 平均單價（兩者都依成交量加權）
  推估購屋坪數: { calc: (m) => div(m('平均總價'), m('平均單價')), fmt: 2, label: '推估購屋坪數（坪）' },
};

/* ------------------------------------------------------------
 * 3. PAGES：頁面
 *
 * 每一頁：{ id, name, visuals: [...] }
 *   id   用在網址（例如 index.html#p1），英數字即可
 *   name 顯示在底部頁籤上的名稱
 *
 * 可用的視覺效果 type：
 *   text        一般文字        { text, fontSize, align: 'left'|'center', weight, color }
 *   heading     大標題(宋體)    { text, fontSize, number(可省略，章節編號), weight, color }
 *   ecg         封面心跳線      { measure, category: '年季', unit, caption }
 *   chapter     封面章節按鈕    { number, text, desc, page }
 *   button      按鈕            { text, variant: 'solid'|'outline', action: 'goto' + page: '頁面id'，或 action: 'clear'（清除篩選）}
 *   slicerList  縣市清單篩選器  { field: '縣市', default: [] }   ← default 空陣列 = 全選
 *   slicerRange 年份區間篩選器  { field: '年份', default: [起, 迄] }  ← null = 不限
 *   card        數字卡片        { measure, label }
 *   combo       長條+折線組合圖 { category: '年季' 或 '年份', bar: 量值, line: 量值 }
 *   line        折線圖          { category, series: '縣市', measure }   ← 每個縣市一條線
 *                               或 { category, lines: [量值A, 量值B] }  ← 第二條線用右側座標軸
 *   bar         橫條圖          { category: '縣市', measure, sort: 'desc' | 'asc' }
 *   scatter     泡泡圖(可播放)  { play: '年份', series: '縣市', xMeasure, yMeasure, size, yearRange: [起, 迄] }
 *   table       資料表          { table, columns: [...], sort: { col, dir: 'desc' } }
 *
 * 每個視覺效果都要有 x, y, w, h；title 可省略。
 * 想新增一張圖：複製一個現有的 { ... } 改 type、量值和位置就好。
 * ------------------------------------------------------------ */

// 每一頁頂端都一樣的「清除篩選」和「回首頁」按鈕，寫成共用的
const COMMON_BUTTONS = [
  { type: 'button', variant: 'outline', text: '清除所有篩選', action: 'clear', x: 200, y: 128, w: 200, h: 62, fontSize: 20 },
  { type: 'button', variant: 'solid', text: '回首頁', action: 'goto', page: 'cover', x: 1712, y: 128, w: 170, h: 62, fontSize: 22 },
];

const PAGES = [
  // ========== 封面 ==========
  {
    id: 'cover',
    name: '封面',
    visuals: [
      // heading：大標題（宋體），align 可以是 left / center
      { type: 'heading', text: '買房好艱難！', fontSize: 120, x: 140, y: 70, w: 1100, h: 160 },
      { type: 'heading', text: '北北桃竹房市心電圖', fontSize: 52, weight: 700, color: '#7B6A6D', x: 146, y: 225, w: 1100, h: 80 },
      // ecg：用真實資料畫的「心跳線」（這裡是五縣市平均住宅總價，依年季）
      { type: 'ecg', measure: '平均總價', category: '年季', unit: '萬元',
        caption: '北北桃竹平均住宅總價（萬元，依各縣市成交量加權），每一季一個點',
        x: 140, y: 330, w: 1640, h: 330 },
      // chapter：封面的章節按鈕（number 是章節編號，desc 是一句說明）
      { type: 'chapter', number: 1, text: '房市量價與政策脈動', desc: '成交量、房價和歷次政策放在同一條時間軸上',
        page: 'p1', x: 140, y: 720, w: 392, h: 230 },
      { type: 'chapter', number: 2, text: '房貸槓桿真相', desc: '房貸利率、貸款成數和年限一路怎麼變',
        page: 'p2', x: 556, y: 720, w: 392, h: 230 },
      { type: 'chapter', number: 3, text: '買房壓力與脫北潮', desc: '所得追不追得上房價，人又往哪裡搬',
        page: 'p3', x: 972, y: 720, w: 392, h: 230 },
      { type: 'chapter', number: 4, text: '薪資通膨與房價', desc: '月薪、物價和房價，誰漲得比較快',
        page: 'p4', x: 1388, y: 720, w: 392, h: 230 },
      { type: 'text', text: '資料來源：政府開放資料（住宅價格、移轉筆數、房貸、家庭所得、人口遷徙、物價、薪資）', fontSize: 18,
        align: 'left', weight: 400, color: '#7B6A6D', x: 140, y: 968, w: 1640, h: 36 },
      { type: 'text', text: '計算方式：選多個縣市時，房價與房貸指標依各縣市成交量加權平均；人口社會增加率因缺人口數，為各縣市簡單平均。', fontSize: 18,
        align: 'left', weight: 400, color: '#7B6A6D', x: 140, y: 1004, w: 1640, h: 36 },
    ],
  },

  // ========== 第 1 頁：房市量價與政策脈動 ==========
  {
    id: 'p1',
    name: '房市量價與政策脈動',
    visuals: [
      { type: 'heading', number: 1, text: '房市量價與政策脈動', fontSize: 46, x: 440, y: 122, w: 1240, h: 76 },
      { type: 'slicerList',  field: '縣市', default: [], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [null, null], x: 193, y: 0, w: 410, h: 113 },
      { type: 'card', measure: '成交量',   label: '住宅買賣移轉筆數（總和）', x: 648, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '平均總價', label: '平均總價（萬元，依成交量加權）', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '平均單價', label: '平均單價（萬元/坪，依成交量加權）', x: 1440, y: 0, w: 396, h: 114 },
      ...COMMON_BUTTONS,
      { type: 'combo', title: '住宅買賣移轉筆數 與 買賣契約價格平均總價 (依 年季)',
        category: '年季', bar: '成交量', line: '平均總價', x: 38, y: 228, w: 1402, h: 796 },
      { type: 'table', table: '政策事件', columns: ['日期', '政策事件', '分類'],
        sort: { col: '日期', dir: 'desc' }, x: 1480, y: 227, w: 400, h: 230 },
      { type: 'line', title: '推估購屋坪數 (依 年季 和 縣市)',
        category: '年季', series: '縣市', measure: '推估購屋坪數', x: 1440, y: 470, w: 480, h: 552 },
    ],
  },

  // ========== 第 2 頁：房貸槓桿真相 ==========
  {
    id: 'p2',
    name: '房貸槓桿真相',
    visuals: [
      { type: 'heading', number: 2, text: '房貸槓桿真相', fontSize: 46, x: 440, y: 122, w: 1240, h: 76 },
      // 這頁在 Power BI 存檔時，篩選器停在「新北市、2017 年以後」，這裡照著設成預設值
      { type: 'slicerList',  field: '縣市', default: ['新北市'], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [2017, null], x: 193, y: 0, w: 410, h: 113 },
      { type: 'card', measure: '房貸利率', label: '平均房貸利率（%，依成交量加權）', x: 648, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '貸款成數', label: '平均貸款成數（%，依成交量加權）', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '貸款期數', label: '平均貸款期數（月，依成交量加權）', x: 1440, y: 0, w: 396, h: 114 },
      ...COMMON_BUTTONS,
      { type: 'combo', title: '住宅買賣移轉筆數 與 平均房貸利率(%) (依 年季)',
        category: '年季', bar: '成交量', line: '房貸利率', x: 38, y: 228, w: 1402, h: 796 },
      { type: 'table', table: '政策事件', columns: ['日期', '政策事件', '分類'],
        sort: { col: '日期', dir: 'desc' }, x: 1480, y: 227, w: 400, h: 230 },
      { type: 'line', title: '平均貸款期數 與 平均貸款成數 (依 年季)',
        category: '年季', lines: ['貸款期數', '貸款成數'], x: 1440, y: 470, w: 480, h: 552 },
    ],
  },

  // ========== 第 3 頁：買房壓力與脫北潮 ==========
  {
    id: 'p3',
    name: '買房壓力與脫北潮',
    visuals: [
      { type: 'heading', number: 3, text: '買房壓力與脫北潮', fontSize: 46, x: 440, y: 122, w: 1240, h: 76 },
      { type: 'slicerList',  field: '縣市', default: [], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [null, null], x: 220, y: 0, w: 385, h: 112 },
      { type: 'card', measure: '房價所得比', label: '房價所得比（倍，依成交量加權）', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '淨遷徙人數', label: '淨遷徙人數（人）', x: 1440, y: 0, w: 396, h: 114 },
      ...COMMON_BUTTONS,
      { type: 'scatter', title: '各縣市家庭所得與房價動態演變 (泡泡大小 = 成交量)',
        play: '年份', series: '縣市', xMeasure: '可支配所得', yMeasure: '平均總價', size: '成交量',
        yearRange: [2009, 2025],  // Power BI 裡這張圖有「2009~2025 年」的視覺效果篩選
        xAxisUnit: 1e6, xAxisUnitLabel: '百萬',
        x: 38, y: 252, w: 1205, h: 780 },
      { type: 'bar', title: '各縣市房價所得比排行 (不吃不喝幾年買房)',
        category: '縣市', measure: '房價所得比', sort: 'desc', x: 1282, y: 252, w: 562, h: 390 },
      { type: 'combo', title: '淨遷徙人數 與 人口社會增加率（‰，未加權）',
        category: '年份', bar: '淨遷徙人數', line: '社會增加率', barAxisUnit: 1000, barAxisUnitLabel: '千',
        x: 1282, y: 642, w: 562, h: 390 },
    ],
  },

  // ========== 第 4 頁：薪資通膨與房價 ==========
  {
    id: 'p4',
    name: '薪資通膨與房價',
    visuals: [
      { type: 'heading', number: 4, text: '薪資通膨與房價', fontSize: 46, x: 440, y: 122, w: 1240, h: 76 },
      { type: 'slicerList',  field: '縣市', default: [], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [2017, null], x: 193, y: 0, w: 410, h: 113 },
      { type: 'card', measure: '月薪',     label: '全台平均月薪（元）', x: 648, y: 0, w: 396, h: 114 },
      { type: 'card', measure: 'CPI',      label: '消費者物價指數（CPI）', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '平均單價', label: '平均單價（萬元/坪，依成交量加權）', x: 1440, y: 0, w: 396, h: 114 },
      ...COMMON_BUTTONS,
      { type: 'combo', title: '全台平均月薪 與 房價平均單價比較',
        category: '年季', bar: '月薪', line: '平均單價', x: 35, y: 255, w: 882, h: 770 },
      { type: 'line', title: '物價指數 (CPI) 與 房價平均總價趨勢',
        category: '年季', lines: ['CPI', '平均總價'], x: 960, y: 255, w: 915, h: 770 },
    ],
  },
];
