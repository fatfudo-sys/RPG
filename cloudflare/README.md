# 雲夢問道 — Cloudflare 多人連線後端部署說明

使用 **Cloudflare Workers + Durable Objects（SQLite 免費方案相容）+ WebSocket Hibernation API** 實作，無需額外 npm 套件即可部署。

## 核心設計：唯一名字 = ID 記錄
- 每位玩家的道號會正規化（`NFKC` + 去頭尾空白 + 小寫，`2～16` 字）作為 `PlayerRecord` Durable Object 的唯一鍵 `idFromName(normName)`。
- 首次註冊時簽發隨機 `token` 並保存於瀏覽器 `localStorage`，防止他人冒用同一個道號；所有進度與 `XX.save.data` 雲端存檔皆綁定在該唯一 ID 上。
- 同一個頻道（如 `global`、`yunmeng`、`qingzhou`）由 `WorldRoom` Durable Object 負責即時位置同步、聊天與技能特效廣播。

## 一鍵部署步驟
```bash
cd cloudflare
npx wrangler login
npx wrangler deploy
```
部署完成後會取得類似以下的網址：
```
https://yunmeng-mp.<你的帳號>.workers.dev
```

## 遊戲內連線方式
1. 開啟遊戲後按 **`M` 鍵**，或點擊右下角 **`連線 (M)`** 按鈕。
2. 填入剛才部署的 Worker 網址（會自動記住）。
3. 輸入你的**唯一道號**（名字即 ID）並選擇頻道，按下 **「連線並讀取雲端存檔」** 即可一起遊玩！

> 提示：你也可以在載入遊戲前預先指定全域變數 `window.XX_MP_URL = 'https://yunmeng-mp.<你的帳號>.workers.dev';`，玩家進入後只需輸入道號即可直接連線。
