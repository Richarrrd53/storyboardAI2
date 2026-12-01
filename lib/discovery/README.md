# 熱門短影音搜尋與自動分析

入口：`/discovery`。輸入頻道名稱、`@handle`、頻道 ID 或單一 `#hashtag`，選擇平台、SKILL、發布時間與 1–20 支影片後送出。

目前開通 YouTube；TikTok、Instagram 尚未串接，介面不可選。YouTube 先解析頻道再搜尋，不會把頻道名稱當影片關鍵字。Hashtag 必須出現在標題或說明。候選按觀看數排序，分頁最多查 200 筆，再篩選 180 秒內影片；Data API 不提供直式 Shorts 判定，結果可能含一般短片，也可能少於要求數量。

## 設定

從帳戶選單的「設定 → API 設定」，或搜尋頁的狀態按鈕，進入 `/discovery/settings`。可分別填入 OpenAI、YouTube Data API 與 Google AI Studio 的 Gemini API Key；搜尋與影片分析仍需 YouTube 與 Gemini。OpenAI 儲存後可在「設定 → AI 模型」選用。

所有設定、探索及 AI 入口均要求登入。後端以 JWT 驗證後的帳號 ID 讀取資料庫中的加密金鑰。更新金鑰時需要驗證帳號密碼及服務連線。各執行個體使用相同且至少 32 字元的 `API_KEYS_ENCRYPTION_SECRET`。

搜尋和分析優先使用登入帳號自己的金鑰。若帳號尚未綁定金鑰且網站服務已啟用，YouTube 搜尋使用網站的 `YOUTUBE_API_KEY`，Gemini 影片分析使用網站的 Vertex AI 憑證。OpenAI 需要個人金鑰。

網站影片分析預設使用 `gemini-4-hydrogen`，可透過 `VERTEX_DISCOVERY_GEMINI_MODEL` 覆寫。個人 Gemini Developer API 預設使用 `gemini-3.8-flash`，可透過 `DISCOVERY_GEMINI_MODEL` 覆寫。兩條路徑均預設使用 MEDIUM thinking，所選模型需支援影片輸入。

`POST /api/discovery/search` 回傳真實影片與資料來源；瀏覽器接著逐支呼叫 `POST /api/discovery/analyze`，將 YouTube URL 作為 `fileData` 傳給 Gemini，分析畫面與語音，回傳開場、問題、解法、結尾及時間戳。單支失敗不影響其他影片，可個別重試；不會以示範資料或標題推測取代失敗結果。分析需使用 API 配額，20 支影片可能需數分鐘。結果目前只保留在頁面中。

## 驗證

`node --test tests/discovery.test.js`：不連網的搜尋篩選、分頁、頻道解析、錯誤與影片輸入測試。

`node tests/discovery-live.js`：使用現有憑證搜尋 YouTube 官方頻道 1 支影片並呼叫 Gemini，會使用真實 API 配額。

參考：[YouTube 搜尋 API](https://developers.google.com/youtube/v3/docs/search/list)、[Vertex AI 影片輸入](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/video-understanding)。
