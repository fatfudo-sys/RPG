# 修仙遊戲（暫名：雲夢仙途）— 設計與工程總綱

單一 HTML 的 WebGL2 唯美修仙動作 RPG。以 SKYLANDS DEMO 引擎（`src/engine.html`）為底，
遊戲層放在 `src/xx/*.js`，`node build.mjs` 組成 `dist/index.html`。

## 1. 美術方向（唯美）
- 場景：雲海仙山。晨霧、柔光、遠山層疊、瀑布從崖壁落入霧中、飄落花瓣與靈光微粒；
  低飽和青綠＋暖金陽光，陰影偏青藍；秋色黃葉樹與蒼松點綴。參考圖：
  `/tmp/claude-0/s/328128479500/scratchpad/ref/ref1.png`（山崖樓閣瀑布雲海）。
- 建築：中式仙門樓閣——重檐歇山頂、翹角飛檐、灰青瓦、朱紅柱、白石台基與長階、
  牌樓山門（鳥居式門架亦可作為結界門）、涼亭、石橋、寶塔、石燈籠；夜間／霧中有暖色燈光。
- 角色：內建 Claris 模型＋漢服；配色走白、淡紫、粉（參考
  `/tmp/claude-0/s/328128479500/scratchpad/ref/ref2.png`：紫粉靈光、蓮花、花瓣、晶瑩光絲）。
  技能特效依五行屬性配色，細緻、發光、帶花瓣／光絲，不要粗糙色塊。
- UI：水墨＋鎏金。宣紙底、墨色字、朱紅印章點綴；直書境界名；字體用系統襯線
  （"Noto Serif TC","Songti TC","PMingLiU",serif）。

## 2. 玩法範圍（第一版垂直切片）
- 第三人稱動作：WASD 移動、滑鼠拖曳轉視角、滾輪縮放、Shift 奔跑、Space 跳／二段跳／
  空中再按＝御劍飛行、C 閃避（無敵幀）、左鍵普攻三連、Tab／中鍵鎖定。
- 四槽技能（資料包）：`Q` 近戰技、`E`（或右鍵）遠程技、`R` 增益技、被動常駐。
  技能書 `K`：依 14 門派瀏覽、按等級解鎖、裝備到槽位。角色面板 `B`：六維加點。
- 成長：Lv1–50、六大境界（後天→先天→宗師→煉氣→築基→金丹），經驗、突破演出。
- 敵人：妖獸與靈體（程序化剛體零件模型），分區等級，含一隻首領。掉落經驗與靈石。
- 生死：氣血歸零 → 回宗門復活。localStorage 存檔。
- 手機：沿用引擎虛擬搖桿，另加技能鈕。

## 3. 檔案與擁有權
| 檔案 | 擁有者 | 內容 |
|-|-|-|
| `src/engine.html` | foundation → world → atmosphere（依序，不可同時改） | 引擎本體＋掛鉤 |
| `src/xx/00-core-early.js` | foundation | `window.XX` 命名空間（在引擎腳本之前執行） |
| `src/xx/05-world-early.js` | world | 地形 `XX_heightFn`、`XX.world` 地點／分區資料（引擎之前執行） |
| `src/xx/10-core.js` | foundation | 掛鉤包裝、tick/draw 註冊、事件、輸入路由、存檔、碰撞註冊 |
| `src/xx/20-data.js` | combat（由 `tools/gen-data.mjs` 產生） | 技能等資料表 `XX.DB` |
| `src/xx/30-world.js` | world | 場景佈置、瀑布、植被調整 |
| `src/xx/35-atmo.js` | atmosphere | 天空霧氣調色、後製、花瓣靈光 |
| `src/xx/40-arch.js` | arch | 中式建築網格與著色器、碰撞 |
| `src/xx/50-player.js` | player | 操作手感、相機、角色外觀、技能動作 |
| `src/xx/60-combat.js` | combat | 屬性、傷害公式、狀態、技能執行、VFX、升級 |
| `src/xx/70-enemies.js` | enemies | 敵人種類、AI、繪製、刷怪、掉落 |
| `src/xx/80-hud.js` | hud | 標題畫面、HUD、技能書、角色面板、傷害數字 |

檔名數字 <10 的在引擎主腳本「之前」內嵌，其餘在「之後」。每個模組只改自己的檔案；
需要引擎新掛鉤時，寫在自己的檔案裡用包裝（rebind）方式，或回報由 engine 擁有者處理。

## 4. 鐵則
1. 引擎每幀只有一個 try/catch，例外會讓迴圈永久停止；腳本載入期的例外會中斷整段腳本。
   所有 `XX.tick/draw` 回呼由 core 個別 try/catch；模組頂層也要自我保護。
2. 不可刪除引擎既有 DOM id（綁定未設防）；要隱藏就用 CSS。
3. 新著色器用 `program(VS,FS,name)`＋`setCommon(p)`；避開 COMMON 既有名稱；
   貼圖單元 0–6、8–15 已佔用（7 為暫用）。
4. 粒子上限 3000、衝擊環 4 個；特效要節制並可隨品質降級。
5. 測試環境是軟體算繪（約 1 fps）：用 `node tools/shot.mjs` 截圖與抓錯誤，
   邏輯驗證用 `--eval` 直接呼叫函式，不要依賴即時操作。
6. Claris 模型為 CC BY-NC 4.0（gacogames），畫面上的授權字樣必須保留。
7. 所有使用者可見文字用繁體中文。
