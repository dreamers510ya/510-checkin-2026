/* 依環境載入資料連線：本機預覽用模擬資料，正式網站用 Firebase */
const mod = window.CK.useMock ? await import("./store-mock.js?v=5") : await import("./store-firebase.js?v=4");
window.CKStore = mod.default;
window.__ckStoreResolve(mod.default);
