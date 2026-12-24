// Tải đều trong SEC giây: mỗi vòng tạo 1 link rồi mở nó 3 lần, nghỉ 200 ms. In tổng kết theo mã trạng thái.
const SEC = Number(process.argv[2] || 600), B = 'http://linkngan-api.app';
const stat = {}; const add = (k) => (stat[k] = (stat[k] || 0) + 1);
(async () => {
  const end = Date.now() + SEC * 1000;
  while (Date.now() < end) {
    try {
      const r = await fetch(`${B}/api/links`, { method: 'POST', body: JSON.stringify({ url: `https://example.com/${Date.now()}` }) });
      add(`POST ${r.status}`);
      const { code } = r.ok ? await r.json() : {};
      for (let i = 0; i < 3 && code; i++) add(`GET ${(await fetch(`${B}/${code}`, { redirect: 'manual' })).status}`);
    } catch (e) { add(`lỗi ${e.cause?.code || e.message}`); }
    await new Promise((s) => setTimeout(s, 200));
  }
  console.log(JSON.stringify(stat));
})();
