# 修仙 RPG（1–50 級・武俠轉修仙雙軌）即時 ARPG 技能樹與屬性資料包

本資料包為 **即時制／俯視角 ARPG（Action RPG）** 修仙遊戲量身設計，包含完整的 **Lv.1–50 升級境界體系、六維屬性與公式、十屬性五行生剋、24 種異常狀態、14 大流派門派共 280 招獨立原創技能（近戰／遠程／被動／Buff 各 70 招）、32 組四槽位連攜羈絆、16 套實戰 BD 配裝**，以及完整的 **128 件修仙服飾裝備（8 槽位 × 16 件＋16 套裝＋40 詞條＋+0~+15 祭煉）、64 種丹藥（含丹毒與耐藥性）、64 種天材地寶、64 種日常戰術物品與 60 條煉丹煉器配方**。

所有資料皆採用 **單一資料來源 (Single Source of Truth)** 管理，保證 JSON、UTF-8 BOM CSV 與 Markdown 企劃圖鑑 100% 數值同步且通過 DAG 拓撲與數值平衡驗證。

---

## 目錄結構導覽

```text
XianxiaRPG_DataPack/
├── README.md                              # 本總覽與引擎匯入指引
├── docs/
│   ├── 01_世界觀與1-50級境界體系.md          # Lv.1-50 雙軌境界、經驗表與「以武入道」規則
│   ├── 02_角色屬性與即時ARPG戰鬥公式.md       # 六維屬性換算、傷害/CDR/護盾公式、五行與24異常
│   ├── 03_四槽位裝配與連攜機制.md            # 近戰/遠程/被動/Buff 四槽機制、32羈絆與16套BD解析
│   ├── 04_門派與流派技能樹總覽.md            # 14 大流派介紹 + Mermaid DAG 技能樹拓撲圖
│   ├── 05_百科全書_全280招技能圖鑑.md        # 全 280 招參數總覽與背景圖鑑
│   ├── 06_修仙裝備服飾與套裝祭煉系統.md      # 8 槽位裝備服飾、16 套裝、+0~+15 祭煉與 40 詞條
│   ├── 07_丹藥體系與天材地寶煉丹煉器手冊.md   # 丹毒/耐藥規則、突破丹與 60 條煉丹煉器配方
│   ├── 08_百科全書_128件修仙服飾與法寶圖鑑.md  # 全 128 件裝備與法衣完整圖鑑
│   ├── 09_百科全書_192件丹藥天材地寶與物品圖鑑.md # 64 丹藥 + 64 天材地寶 + 64 物品完整圖鑑
│   └── 10_AI圖像生成視覺提示詞指南.md         # 全 600 筆雙語 AI 生圖指南與 ComfyUI 參數建議
├── data/
│   ├── json/                              # 遊戲引擎直接載入用結構化 JSON + Schema
│   │   ├── schema.json
│   │   ├── realms_levels.json
│   │   ├── attributes_formulas.json
│   │   ├── factions_trees.json
│   │   ├── skills_catalog.json
│   │   ├── synergies.json
│   │   ├── build_presets.json
│   │   ├── equipment_catalog.json         # 128 件修仙裝備與服飾
│   │   ├── equipment_sets.json            # 16 套門派／五行套裝
│   │   ├── equipment_affixes_upgrade.json # 6 品階 + +0~+15 強化曲線 + 40 隨機詞條
│   │   ├── pills_catalog.json             # 64 種丹藥 + 丹毒規則
│   │   ├── treasures_catalog.json         # 64 種天材地寶
│   │   ├── items_catalog.json             # 64 種符陣/爐鼎/雜物/靈石憑證
│   │   ├── crafting_recipes.json          # 60 條煉丹與煉器縫製配方
│   │   └── visual_prompts_all.json        # 600 筆集中 AI 圖像生成批次清單
│   └── csv/                               # UTF-8 with BOM，Excel / Google Sheets 零亂碼
│       ├── realms_levels.csv
│       ├── attributes_config.csv
│       ├── status_effects.csv
│       ├── factions_trees.csv
│       ├── skills_all.csv
│       ├── skills_melee.csv
│       ├── skills_ranged.csv
│       ├── skills_passive.csv
│       ├── skills_buff.csv
│       ├── skill_tree_edges.csv
│       ├── synergies.csv
│       ├── equipment_all.csv
│       ├── equipment_sets.csv
│       ├── equipment_affixes.csv
│       ├── equipment_upgrade_curve.csv
│       ├── pills_all.csv
│       ├── treasures_all.csv
│       ├── items_all.csv
│       ├── crafting_recipes.csv
│       └── visual_prompts_all.csv         # 600 筆集中 AI 圖像生成批次表
└── scripts/
    ├── catalog/                           # 模組化原始資料定義
    ├── generate_dataset.py                # 重新匯出 JSON / CSV / Markdown 圖鑑
    └── validate_dataset.py                # 7 大類自動化資料品質與數值模擬審計
```

---

## 核心統計數據

| 項目 | 數量／規格 |
| :--- | :--- |
| **等級與境界跨度** | **Lv.1–50**（6 大境界 / 18 小層，Lv.20「開靈脈・踏仙途」雙軌銜接） |
| **技能總數** | **280 招**（每招獨立名稱、機制、判定幾何形狀、成長曲線與小說典故） |
| **四槽位配額** | `melee` (70) / `ranged` (70) / `passive` (70) / `buff` (70) |
| **流派／門派體系** | **14 棵技能樹**（江湖武學 4 + 通用仙法 3 + 仙門七宗 7，每派固定 20 招） |
| **屬性與異常狀態** | 6 大基礎屬性、10 種傷害與抗性元素、24 種異常/增益狀態 |
| **連攜與配裝範例** | 32 組四槽位共振羈絆 + 16 套 Lv.10–50 實戰 BD |
| **修仙服飾與裝備** | **128 件**（8 槽位各 16 件）+ 16 套裝 (2/4 件套) + 40 詞條 + `+0~+15` 祭煉 |
| **丹藥與丹毒體系** | **64 種丹藥**（突破/回復/增益/永久/洗毒）+ 丹毒 (`0-100`) 與耐藥上限 |
| **天材地寶與物品** | **64 種天材地寶** + **64 種日常/符陣/靈石物品** + **60 條煉丹煉器配方** |
| **AI 圖像提示詞** | **600 筆中英雙語視覺提詞**（280 技能 + 320 物品裝備）+ `negative_prompt` + 批次檔 |

---

## 快速欄位字典 (`skills_catalog.json` / `skills_all.csv`)

| 欄位名稱 | 型別 | 說明 |
| :--- | :--- | :--- |
| `skill_id` | string | 唯一識別碼，格式 `<派系雙字碼>_<m\|r\|p\|b>_<01..05>`（如 `sw_m_05`） |
| `slot` | enum | 四槽位歸屬：`melee`（近戰）、`ranged`（遠程）、`passive`（被動）、`buff`（增益） |
| `realm_tier` / `unlock_level` | int | 1–6 大境界階層與角色解鎖等級 (1–50) |
| `element` | enum | `physical`, `metal`, `wood`, `water`, `fire`, `earth`, `lightning`, `ice`, `poison_yin`, `holy_zen` |
| `prereq_skill_ids` | array | 技能樹前置父節點清單（嚴格有向無環 DAG） |
| `cooldown_sec` / `cast_time_sec` / `recovery_sec` | float | 即時 ARPG 冷卻秒數、施法前搖與動作後搖秒數 |
| `can_move_while_casting` / `super_armor_level` | bool / int | 是否支援移動施法與霸體抗打斷等級 (0–3) |
| `range_meters` / `hitbox_shape` / `hitbox_params` | float / str / obj | 射程公尺數與俯視角判定幾何（`arc_cone`, `line_pierce`, `circle_aoe`, `dash_strike`, `projectile`, `multi_projectile`, `homing`, `ground_zone`, `ring`, `self_aura`, `none`） |
| `damage_multiplier` / `hit_count` | float / int | 1 級基礎倍率與總判定段數 |
| `scaling_stats` | object | 六維屬性傷害權重比例（如 `{"spirit": 0.9, "perception": 0.5}`） |
| `martial_to_immortal_ascend` | object \| null | Lv.1–20 江湖武學專屬：踏入 Lv.21 仙途後觸發的靈力灌注強化詞條 |

---

## 引擎快速匯入範例

### Godot 4 (GDScript)
```gdscript
# 讀取 skills_catalog.json 至全域技能庫
var file = FileAccess.open("res://data/json/skills_catalog.json", FileAccess.READ)
var parsed = JSON.parse_string(file.get_as_text())
var skill_db: Dictionary = {}
for s in parsed["skills"]:
    skill_db[s["skill_id"]] = s
```

### Unity (C# / Newtonsoft.Json)
```csharp
var jsonText = Resources.Load<TextAsset>("json/skills_catalog").text;
var catalog = JsonConvert.DeserializeObject<SkillCatalogRoot>(jsonText);
Dictionary<string, SkillData> db = catalog.skills.ToDictionary(s => s.skill_id);
```

---

## 重新生成與品管驗證

修改 `scripts/catalog/` 後，執行以下命令即可同步更新全套資料並驗證：
```powershell
python .\scripts\generate_dataset.py
python .\scripts\validate_dataset.py
```
