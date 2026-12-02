# -*- coding: utf-8 -*-
"""
把 dataset/ 資料夾裡的 Excel 轉成網頁要讀的 docs/data/data.js

用法（在 repo 根目錄執行）：
    python scripts/build_data.py

資料有更新時：把新的 xlsx 覆蓋到 dataset/，重新跑一次這支程式，
再把 docs/data/data.js 一起 commit 上去就好。
需要的套件：pandas、openpyxl（pip install pandas openpyxl）
"""
import json
from pathlib import Path

import pandas as pd

# repo 根目錄（這支程式放在 scripts/ 底下，所以往上一層）
ROOT = Path(__file__).resolve().parent.parent
DATASET = ROOT / "dataset"
OUT = ROOT / "docs" / "data" / "data.js"

# ------------------------------------------------------------
# 檔案 → 網頁裡使用的「表格名稱」
# 網頁的 config.js 會用這裡左邊的名稱來找資料。
# 新增一個資料檔時：把 xlsx 放進 dataset/，然後在這裡加一行。
# ------------------------------------------------------------
TABLES = {
    "移轉筆數":   "交易課稅_住宅買賣_住宅買賣移轉筆數.xlsx",
    "遷入人數":   "人口家戶_人口數量變動_遷入人數.xlsx",
    "遷出人數":   "人口家戶_人口數量變動_遷出人數.xlsx",
    "平均單價":   "住宅價格_住宅買賣_買賣契約價格平均單價.xlsx",
    "平均總價":   "住宅價格_住宅買賣_買賣契約價格平均總價.xlsx",
    "房貸利率":   "住宅金融_購置住宅貸款利率_本季新增購置住宅貸款平均利率.xlsx",
    "貸款成數":   "住宅金融_購置住宅貸款利率_本季新增購置住宅貸款平均貸款成數.xlsx",
    "貸款期數":   "住宅金融_購置住宅貸款利率_本季新增購置住宅貸款平均貸款期數.xlsx",
    "政策事件":   "政策與金融事件.xlsx",
    "CPI":        "消費者物價指數_總計.xlsx",
    "社會增加率": "縣市人口社會增加率.xlsx",
    "可支配所得": "縣市家庭可支配所得.xlsx",
    "薪資":       "薪資統計表.xlsx",
}


def clean_value(v):
    """把 pandas 的值轉成 JSON 能存的格式（日期轉字串、空值轉 None）"""
    if pd.isna(v):
        return None
    if isinstance(v, pd.Timestamp):
        return v.strftime("%Y-%m-%d")
    if hasattr(v, "item"):  # numpy 數字 → 一般 Python 數字
        return v.item()
    return v


def read_table(filename):
    """讀一個 xlsx 的第一個工作表，回傳 list[dict]，每一列是一筆資料"""
    df = pd.read_excel(DATASET / filename, sheet_name=0)
    df.columns = [str(c).strip() for c in df.columns]  # 欄名去掉前後空白
    rows = []
    for rec in df.to_dict(orient="records"):
        rows.append({k: clean_value(v) for k, v in rec.items()})
    return rows


def main():
    data = {"tables": {}, "dims": {}}

    # 1. 讀每一張事實表
    for name, filename in TABLES.items():
        rows = read_table(filename)
        data["tables"][name] = rows
        print(f"{name:<6} ← {filename}  ({len(rows)} 筆)")

    # 2. 維度表：縣市清單、年份清單、年季清單（篩選器和 X 軸會用到）
    data["dims"]["縣市"] = [r["縣市"] for r in read_table("地區維度表.xlsx")]
    data["dims"]["年份"] = sorted(int(r["年份"]) for r in read_table("時間維度表.xlsx"))
    data["dims"]["年季"] = sorted(r["年季"] for r in read_table("年季維度表.xlsx"))

    # 3. 輸出成 .js 檔（不是 .json），這樣直接雙擊 index.html 也能讀到資料，
    #    不用架本機伺服器。ensure_ascii=False 讓中文直接存，檔案比較小。
    OUT.parent.mkdir(parents=True, exist_ok=True)
    js = "window.DASHBOARD_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    OUT.write_text(js, encoding="utf-8")
    print(f"\n已輸出 {OUT}（{OUT.stat().st_size / 1024:.0f} KB）")


if __name__ == "__main__":
    main()
