// Konfigurasi runtime frontend. Tidak perlu build ulang untuk mengganti alamat.
//
// Default: backend Zyhuka sendiri (VPS, di balik Cloudflare).
//   Frontend : https://zyhuka.my.id (Vercel)
//   API      : https://api.zyhuka.my.id (VPS 192.53.168.36)
//   WS       : wss://api.zyhuka.my.id/ws
//
// Override tanpa deploy ulang:
//   /monitor?backend=https://zyhukav2.akaa.dev
//   ?spec=...  ?ws=...  ?api=...
// Untuk melihat katalog referensi lama: ?backend=https://api.siputzx.my.id
(function () {
  var params = new URLSearchParams(window.location.search);
  var backend = params.get("backend");
  var defaults = {
    specUrl: "https://api.zyhuka.my.id/api/openapi.json",
    websocketUrl: "wss://api.zyhuka.my.id/ws",
    // Kosongkan untuk mengikuti servers[0].url di spesifikasi OpenAPI.
    apiBaseUrl: "",
    // Katalog cadangan disimpan saat proyek dibuat; eksekusi API tetap online.
    catalogFallback: true,
  };
  if (backend) {
    try {
      var base = new URL(backend, window.location.origin);
      defaults.apiBaseUrl = base.origin;
      defaults.specUrl = base.origin + "/api/openapi.json";
      defaults.websocketUrl = base.origin.replace(/^http/, "ws") + "/ws";
    } catch (error) {
      console.warn("Parameter backend tidak valid, memakai alamat default.", error);
    }
  }
  if (params.get("spec")) defaults.specUrl = params.get("spec");
  if (params.get("ws")) defaults.websocketUrl = params.get("ws");
  if (params.get("api")) defaults.apiBaseUrl = params.get("api");
  window.ZYHUKA_CONFIG = Object.freeze(defaults);
})();
