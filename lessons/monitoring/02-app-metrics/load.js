// tạo N link rồi mở mỗi link 1 lần qua Service linkngan-api
const N = Number(process.argv[2] || 300), B = 'http://linkngan-api.app';
(async () => {
  let made = 0, red = 0;
  for (let i = 0; i < N; i++) {
    const r = await fetch(`${B}/api/links`, { method: 'POST', body: JSON.stringify({ url: `https://example.com/p/${i}` }) });
    const { code } = await r.json(); made++;
    const g = await fetch(`${B}/${code}`, { redirect: 'manual' }); if (g.status === 302) red++;
  }
  console.log(`tạo ${made} link, chuyển hướng ${red} lần`);
})();
