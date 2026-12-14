/* =========================================================
 *  2026 微型社福饗宴 報到系統 — 設定檔
 *  一般只需要改這個檔案。
 * ========================================================= */
window.CK_CONFIG = {
  // 活動代號：報到資料存在 checkin/{eventId} 底下（和互動網站的資料完全分開）
  eventId: "main",

  title: "一起夢想 · 作伙迎春團圓",
  subtitle: "2026 微型社福饗宴",

  // 兩個場次
  sessions: {
    lunch: { name: "午宴", time: "" },
    pm:    { name: "下午大聚", time: "" }
  },

  // 下午大聚的三個主題小組（名稱要和 Excel 一模一樣）
  // color = 卡片主色，soft = 卡片淡底色
  groups: [
    { name: "營運工具", color: "#b8321f", soft: "#fbe7e0" },
    { name: "服務實務", color: "#a8640f", soft: "#f9edd6" },
    { name: "心靈充電", color: "#a83a5f", soft: "#f9e3ea" }
  ],

  // 歡迎小卡上的信（{name} 會自動換成賓客姓名；空一行 = 分段；結尾的愛心是程式畫的）
  letters: {
    lunch: "親愛的 {name}，過去一年辛苦了！\n謝謝你在每一個平凡的日子裡，\n做著不平凡的事。\n\n或許經歷了許多不容易的時刻，\n有忙不完的工作，也有說不完的故事；\n但謝謝你依然堅守崗位，\n用一點一滴的付出，溫暖了許多人的生命。\n\n平時，你用心照顧著別人；\n今天，換我們好好款待你。\n放下忙碌，好好吃飯、盡情歡笑，\n享受這場微型社福的團圓時光。\n\n很開心，今天有你在",
    performer: "{name}，歡迎你！\n謝謝你帶著用心準備的表演，\n來到今天的團圓饗宴。\n\n今天，把舞台留給最重要的你們！\n期待你們自在地展現自己，\n享受舞台上的每一刻，\n為自己鼓鼓掌，也為彼此喝采！",
    pm: "很開心，下午還能與 {name} 繼續相聚！\n第一線服務的酸甜苦辣，\n有些經歷，只有彼此才懂。\n\n讓我們聊聊服務中的大小事，\n分享一路走來的經驗與智慧。\n\n或許，你正在尋找的答案，\n就在另一位夥伴的經驗裡；\n而你的經驗，也可能成為別人的一盞燈。\n\n期待今天的交流，\n讓彼此多一份繼續前行的力量。"
  },
  // 哪幾封信結尾要加紅色愛心
  letterHeart: { lunch: true, performer: false, pm: false },

  // 葷素的選項（名稱要和 Excel 一模一樣）
  diets: ["葷", "素", "蛋奶素"],

  // 身分的選項
  roles: ["夥伴", "表演者"],

  // 賓客報到頁網址（說明圖上的 QR Code 會指向這裡；留空 = 自動用同一個網站的首頁）
  guestUrl: "",

  // 報到後台：共用的工作人員帳號（登入時只要輸入 checkin，系統自動補上 @510.org.tw）
  // 這個帳號要在 Firebase「Authentication → Users」建立
  staffAccount: "checkin",
  staffDomain: "510.org.tw",

  // Firebase 設定（和互動網站同一個專案）
  firebase: {
    apiKey: "AIzaSyAxLZt7SmFUNPatlVFDxexr-RnFQkP2ARg",
    authDomain: "dream510-spring-2026.firebaseapp.com",
    projectId: "dream510-spring-2026",
    storageBucket: "dream510-spring-2026.firebasestorage.app",
    messagingSenderId: "820410477964",
    appId: "1:820410477964:web:eec5b886cbce2fc0d73aa9"
  }
};
