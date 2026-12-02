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
  dataColors: ['#118DFF', '#12239E', '#E66C37', '#6B007B', '#E044A7', '#744EC2',
               '#D9B300', '#D64550', '#197278', '#1AAB40'],
  pageBackground: '#E6E6E6',   // 頁面背景（白色調暗 10%）
  visualBackground: '#FFFFFF', // 每張卡片/圖表的底色
  text: '#242424',
  subText: '#616161',
  font: '"Segoe UI", "Microsoft JhengHei", "PingFang TC", sans-serif',
};

/* ------------------------------------------------------------
 * 2. MEASURES：量值
 *
 * 寫法一：直接對某張表的某個欄位做彙總
 *   { table: '表格名稱', field: '欄位名稱', agg: 'sum' 或 'avg' }
 *   表格名稱對應 scripts/build_data.py 裡 TABLES 的左邊。
 *
 * 寫法二：用其他量值計算（相當於 DAX 量值）
 *   { calc: (m) => div(m('量值A'), m('量值B')) }
 *   m('名稱') 會取得「目前篩選條件下」另一個量值的值。
 *   請用下面的 div / sub / mul，遇到沒有資料時會回傳空值，
 *   不會算出錯誤的 0。
 *
 * fmt：數字格式。'int' = 整數加千分位；數字 n = 小數 n 位
 * label：滑鼠移上去時顯示的名稱
 * ------------------------------------------------------------ */
const div = (a, b) => (a == null || b == null || b === 0) ? null : a / b;
const sub = (a, b) => (a == null || b == null) ? null : a - b;
const mul = (a, k) => (a == null) ? null : a * k;

const MEASURES = {
  // ---- 交易量、房價 ----
  成交量:     { table: '移轉筆數', field: '住宅買賣移轉筆數', agg: 'sum', fmt: 'int', label: '住宅買賣移轉筆數 的總和' },
  平均總價:   { table: '平均總價', field: '買賣契約價格平均總價', agg: 'avg', fmt: 2, label: '買賣契約價格平均總價(萬元)' },
  平均單價:   { table: '平均單價', field: '買賣契約價格平均單價', agg: 'avg', fmt: 2, label: '買賣契約價格平均單價(萬元/坪)' },

  // ---- 房貸 ----
  房貸利率:   { table: '房貸利率', field: '本季新增購置住宅貸款平均利率(%)', agg: 'avg', fmt: 2, label: '平均房貸利率 (%)' },
  貸款成數:   { table: '貸款成數', field: '本季新增購置住宅貸款平均貸款成數', agg: 'avg', fmt: 2, label: '平均貸款成數 (%)' },
  貸款期數:   { table: '貸款期數', field: '本季新增購置住宅貸款平均貸款期數', agg: 'avg', fmt: 2, label: '平均貸款期數 (月)' },

  // ---- 人口、所得、物價 ----
  遷入人數:   { table: '遷入人數', field: '遷入人數', agg: 'sum', fmt: 'int', label: '遷入人數' },
  遷出人數:   { table: '遷出人數', field: '遷出人數', agg: 'sum', fmt: 'int', label: '遷出人數' },
  社會增加率: { table: '社會增加率', field: '人口增價率 ‰', agg: 'avg', fmt: 2, label: '人口社會增加率 ‰ 的平均' },
  可支配所得: { table: '可支配所得', field: '每戶可支配所得_元', agg: 'avg', fmt: 'int', label: '每戶可支配所得(元)' },
  月薪:       { table: '薪資', field: '薪資總計', agg: 'avg', fmt: 'int', label: '全台平均月薪 (元)' },
  CPI:        { table: 'CPI', field: '總指數', agg: 'avg', fmt: 2, label: '消費者物價指數 (CPI)' },

  // ---- 自訂量值（原本的 DAX 量值）----
  // ⚠ 以下三個公式是從 .pbix 推測的（DAX 原文在壓縮的資料模型裡讀不到），
  //   如果跟你在 Power BI 寫的不一樣，改這裡就好。
  淨遷徙人數:   { calc: (m) => sub(m('遷入人數'), m('遷出人數')), fmt: 'int', label: '淨遷徙人數 (人)' },
  房價所得比:   { calc: (m) => div(mul(m('平均總價'), 10000), m('可支配所得')), fmt: 2, label: '房價所得比 (倍)' },
  推估購屋坪數: { calc: (m) => div(m('平均總價'), m('平均單價')), fmt: 2, label: '推估購屋坪數' },
};

/* ------------------------------------------------------------
 * 3. PAGES：頁面
 *
 * 每一頁：{ id, name, visuals: [...] }
 *   id   用在網址（例如 index.html#p1），英數字即可
 *   name 顯示在底部頁籤上的名稱
 *
 * 可用的視覺效果 type：
 *   text        文字標題        { text, fontSize }
 *   button      按鈕            { text, action: 'goto' + page: '頁面id'，或 action: 'clear'（清除篩選）}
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
  { type: 'button', text: '一鍵清除篩選', action: 'clear', x: 190, y: 115, w: 210, h: 85, fontSize: 20, color: '#717BC5' },
  { type: 'button', text: '回首頁', action: 'goto', page: 'cover', x: 1715, y: 115, w: 205, h: 85, fontSize: 30, color: '#C7B8E7' },
];

const PAGES = [
  // ========== 封面 ==========
  {
    id: 'cover',
    name: '封面',
    visuals: [
      { type: 'text', text: '買房好艱難！', fontSize: 60, x: 630, y: 30, w: 485, h: 125 },
      { type: 'text', text: '─ 北北桃竹房市心電圖', fontSize: 60, x: 470, y: 155, w: 798, h: 117 },
      { type: 'button', text: '房市量價與政策脈動', action: 'goto', page: 'p1', fontSize: 40, x: 186, y: 368, w: 565, h: 204 },
      { type: 'button', text: '房貸槓桿真相',       action: 'goto', page: 'p2', fontSize: 40, x: 1115, y: 368, w: 565, h: 204 },
      { type: 'button', text: '買房壓力與脫北潮',   action: 'goto', page: 'p3', fontSize: 40, x: 185, y: 715, w: 565, h: 204 },
      { type: 'button', text: '薪資通膨與房價',     action: 'goto', page: 'p4', fontSize: 40, x: 1115, y: 710, w: 565, h: 204 },
    ],
  },

  // ========== 第 1 頁：房市量價與政策脈動 ==========
  {
    id: 'p1',
    name: '房市量價與政策脈動',
    visuals: [
      { type: 'slicerList',  field: '縣市', default: [], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [null, null], x: 193, y: 0, w: 410, h: 113 },
      { type: 'card', measure: '成交量',   label: '住宅買賣移轉筆數 的總和', x: 648, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '平均總價', label: '買賣契約價格平均總價(萬元) 的平均', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '平均單價', label: '買賣契約價格平均單價(萬元) 的平均', x: 1440, y: 0, w: 396, h: 114 },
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
      // 這頁在 Power BI 存檔時，篩選器停在「新北市、2017 年以後」，這裡照著設成預設值
      { type: 'slicerList',  field: '縣市', default: ['新北市'], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [2017, null], x: 193, y: 0, w: 410, h: 113 },
      { type: 'card', measure: '房貸利率', label: '平均房貸利率 (%)', x: 648, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '貸款成數', label: '平均貸款成數 (%)', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '貸款期數', label: '平均貸款期數 (月)', x: 1440, y: 0, w: 396, h: 114 },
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
      { type: 'slicerList',  field: '縣市', default: [], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [null, null], x: 220, y: 0, w: 385, h: 112 },
      { type: 'card', measure: '房價所得比', label: '房價所得比 (倍)', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '淨遷徙人數', label: '淨遷徙人數 (人)', x: 1440, y: 0, w: 396, h: 114 },
      ...COMMON_BUTTONS,
      { type: 'scatter', title: '各縣市家庭所得與房價動態演變 (泡泡大小 = 成交量)',
        play: '年份', series: '縣市', xMeasure: '可支配所得', yMeasure: '平均總價', size: '成交量',
        yearRange: [2009, 2025],  // Power BI 裡這張圖有「2009~2025 年」的視覺效果篩選
        xAxisUnit: 1e6, xAxisUnitLabel: '百萬',
        x: 38, y: 252, w: 1205, h: 780 },
      { type: 'bar', title: '各縣市房價所得比排行 (不吃不喝幾年買房)',
        category: '縣市', measure: '房價所得比', sort: 'desc', x: 1282, y: 252, w: 562, h: 390 },
      { type: 'combo', title: '淨遷徙人數 與 人口社會增加率 (‰)',
        category: '年份', bar: '淨遷徙人數', line: '社會增加率', barAxisUnit: 1000, barAxisUnitLabel: '千',
        x: 1282, y: 642, w: 562, h: 390 },
    ],
  },

  // ========== 第 4 頁：薪資通膨與房價 ==========
  {
    id: 'p4',
    name: '薪資通膨與房價',
    visuals: [
      { type: 'slicerList',  field: '縣市', default: [], x: 36, y: 0, w: 156, h: 228 },
      { type: 'slicerRange', field: '年份', default: [2017, null], x: 193, y: 0, w: 410, h: 113 },
      { type: 'card', measure: '月薪',     label: '全台平均月薪 (元)', x: 648, y: 0, w: 396, h: 114 },
      { type: 'card', measure: 'CPI',      label: '消費者物價指數 (CPI)', x: 1044, y: 0, w: 396, h: 114 },
      { type: 'card', measure: '平均單價', label: '買賣契約價格平均單價', x: 1440, y: 0, w: 396, h: 114 },
      ...COMMON_BUTTONS,
      { type: 'combo', title: '全台平均月薪 與 房價平均單價比較',
        category: '年季', bar: '月薪', line: '平均單價', x: 35, y: 255, w: 882, h: 770 },
      { type: 'line', title: '物價指數 (CPI) 與 房價平均總價趨勢',
        category: '年季', lines: ['CPI', '平均總價'], x: 960, y: 255, w: 915, h: 770 },
    ],
  },
];
