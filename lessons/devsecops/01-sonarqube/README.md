# 1. Pipeline DevSecOps: SonarQube chấm chất lượng code

📚 Chủ đề: [DevSecOps](../) · ▶️ Video: sắp ra

Pipeline của [series CI/CD](../../cicd) đang là test → build → deploy. Bài này chèn thêm một cửa: **SonarQube** quét code
và **Quality Gate** quyết định có cho build hay không. Code có mật khẩu viết cứng, hoặc coverage tụt dưới 80%, thì pipeline dừng.
Mọi lệnh và số đo đã chạy thật ngày 14/12/2026: SonarQube Community Build 26.12.0.136340 (image `sonarqube:community`, arm64) trong Docker,
scanner `npx @sonar/scan`, Node 26, app [linkngan](../../../apps/linkngan) api.

```
01-sonarqube/
  sonar-setup.sh   chuẩn bị server SonarQube mới: mật khẩu admin ngẫu nhiên, project, Quality Gate "linkngan-ci", token
apps/linkngan/api/
  sonar-project.properties   cấu hình quét (nguồn, loại trừ, file coverage lcov.info, chờ Quality Gate)
  package.json               thêm script test:coverage (xuất lcov.info)
.github/workflows/linkngan-ci.yml   job quality: SonarQube chạy làm service container, gate FAILED thì không build
```

## Bạn cần
- Docker, Node 22+.
- RAM trống: SonarQube ăn **2,17 GB** ngay khi vừa chạy. VPS 2 GB không chạy nổi; trên máy cá nhân hoặc trong CI thì ổn.
- Postgres + Redis để chạy test của linkngan (như [CI/CD bài 1](../../cicd/01-github-actions-ci)):
  ```bash
  docker run -d --name pg -e POSTGRES_USER=linkngan -e POSTGRES_PASSWORD=test -e POSTGRES_DB=linkngan -p 5432:5432 postgres:17-alpine
  docker run -d --name rd -p 6379:6379 redis:7-alpine
  ```

## Các bước

### 1. Chạy SonarQube
```bash
docker run -d --name sonarqube -p 9000:9000 sonarqube:community
curl -s localhost:9000/api/system/status     # chờ tới "status":"UP": 45 giây
```
Lần đầu đăng nhập `admin`/`admin` thì SonarQube bắt đổi mật khẩu. Trong lab và CI, `sonar-setup.sh` làm bước này
(mật khẩu ngẫu nhiên, không in ra), rồi tạo project và một token để quét:
```bash
bash lessons/devsecops/01-sonarqube/sonar-setup.sh      # in ra SONAR_TOKEN=sqa_...
export SONAR_TOKEN=sqa_...   SONAR_HOST_URL=http://localhost:9000
```

### 2. Quét lần đầu
```bash
cd apps/linkngan/api
npx @sonar/scan            # đọc sonar-project.properties; lần đầu tự tải JRE từ chính server SonarQube
```
24 giây, 8 file. Kết quả (120 dòng code):

| Loại | Số | Chi tiết |
|---|---|---|
| Bug | 1 BLOCKER | `worker.js:11` `'stopping' is not modified in this loop` (S2189) |
| Vulnerability | 1 MINOR | `server.js:31` `Using http protocol is insecure` (S5332) |
| Coverage | 0,0% | chưa có báo cáo coverage |

Cả hai đều là **báo nhầm**: `stopping` được đổi trong handler `SIGTERM` (vòng lặp có `await` nên handler chạy được), còn `http://x`
chỉ là base giả để `new URL()` tách path. Đừng tắt rule: đánh dấu **False Positive** kèm lý do trên giao diện, hoặc ghi
`// NOSONAR: <lý do>` ngay dòng đó (repo này dùng cách thứ hai, vì server SonarQube trong CI không nhớ gì giữa các lần chạy).

### 3. Coverage: test chạy server ở tiến trình con
```bash
npm run test:coverage      # node --test --experimental-test-coverage, xuất lcov.info
```
Lần đầu báo cáo **trống**: test khởi động `server.js` bằng `spawn` rồi `kill()` (SIGTERM). Tiến trình con chết ngay,
không kịp ghi dữ liệu coverage. Thêm một dòng vào `server.js` để thoát êm (Kubernetes cũng gửi SIGTERM khi tắt pod):
```js
process.on('SIGTERM', () => process.exit(0));
```
Chạy lại: **94,69%** số dòng (`server.js` 92,86%, chưa test nhánh lỗi dòng 74–79). Quét lại kèm `lcov.info`: SonarQube tính
**81,8%** (nó tính cả `worker.js`, file chưa có test).

### 4. Quality Gate chặn code xấu
Thử thêm API xoá link cho admin, mật khẩu viết thẳng trong code:
```js
const ADMIN_PASSWORD = 'linkngan-2027';
if (req.headers['x-admin-password'] != ADMIN_PASSWORD) return send(res, 403, { error: 'cấm' });
```
```
QUALITY GATE STATUS: FAILED          # 14 giây, scanner thoát mã 1 → bước sau trong pipeline không chạy
MAJOR VULNERABILITY javascript:S2068 server.js:77  Review this potentially hard-coded password.
```
Sửa: đọc từ biến môi trường (trên Kubernetes là một Secret), so sánh bằng `!==`:
```js
const admin = process.env.ADMIN_PASSWORD;
if (!admin || req.headers['x-admin-password'] !== admin) return send(res, 403, { error: 'cấm' });
```
Quét lại: **PASSED**. (Thay đổi này chỉ để thử, không đưa vào app.)

Để ý: gate mặc định **Sonar way** đòi coverage của *code mới* ≥ 80%, nhưng đoạn trên chỉ có 9 dòng mới, coverage 27,3% mà vẫn OK.
SonarQube bỏ qua điều kiện coverage và trùng lặp khi code mới **dưới 20 dòng**.

### 5. Bẫy: server tạm trong CI luôn PASSED
Sonar way chỉ xét **code mới** so với lần quét trước. Quét code có mật khẩu viết cứng vào một project **mới tinh**:
```
QUALITY GATE STATUS: PASSED          # dù có 1 bug và 2 vulnerability
```
Lần quét đầu không có "code mới", nên mọi điều kiện bị bỏ qua. Server SonarQube chạy làm service container trong GitHub Actions
lần nào cũng là lần đầu. Vì vậy `sonar-setup.sh` tạo gate riêng **linkngan-ci** xét **toàn bộ** code:

| Điều kiện | Ngưỡng lỗi |
|---|---|
| `violations` (mọi issue còn mở) | > 0 |
| `coverage` | < 80% |
| `security_hotspots_reviewed` | < 100% |

Với gate này, code tốt: PASSED. Code có mật khẩu viết cứng: **FAILED**, vì `violations` 1 > 0 và `coverage` 78,2% < 80
(API mới chưa có test).

### 6. Đưa vào pipeline
Job `quality` trong `.github/workflows/linkngan-ci.yml` nằm giữa `test` và `build`:
1. `test` chạy `npm run test:coverage`, đẩy `lcov.info` lên làm artifact.
2. `quality` bật `sonarqube:community` làm service container, chạy `sonar-setup.sh` (token ghi vào `GITHUB_ENV` và được che trong log), rồi `npx @sonar/scan`.
3. `build` có `needs: [test, quality]`: gate FAILED thì không build image, không release, không deploy.

Chạy thật trên GitHub Actions ngày 14/12/2026 (runner ubuntu-24.04):

| | main (code tốt) | nhánh thử, mật khẩu viết cứng |
|---|---|---|
| test (kèm coverage) | 21 giây | 18 giây |
| quality: bật SonarQube (Initialize containers) | 14 giây | 29 giây |
| quality: `sonar-setup.sh` (chờ UP + cấu hình) | 27 giây | 41 giây |
| quality: quét + chờ gate | 20 giây, **PASSED** | 23 giây, **FAILED** |
| build | 37 giây, chạy | **bỏ qua** (skipped) |

Cả job quality mất khoảng 1 phút rưỡi. Token SonarQube trong log hiện là `***`.

Server có lưu lịch sử (dùng chung cho cả team) thì gate "code mới" mới phát huy; khi đó chạy SonarQube trên một máy riêng,
có Postgres, và đặt `SONAR_HOST_URL` + `SONAR_TOKEN` trong Secrets của repo.

## Dọn dẹp
```bash
docker rm -f sonarqube pg rd
```

## Lỗi hay gặp
| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Coverage trên SonarQube 0% | Không có `lcov.info`, hoặc tiến trình bị `kill` trước khi ghi coverage | `sonar.javascript.lcov.reportPaths=lcov.info`; app thoát êm khi nhận SIGTERM |
| Gate PASSED dù code có lỗi | Gate chỉ xét code mới, server không có lịch sử | Gate xét toàn bộ code (`violations`, `coverage`) cho server tạm |
| Coverage code mới thấp mà vẫn OK | Dưới 20 dòng mới thì bỏ qua điều kiện coverage | Bình thường; viết test cho API mới |
| Issue báo nhầm (BLOCKER S2189) | Rule không thấy biến đổi trong handler bất đồng bộ | False Positive kèm lý do, hoặc `// NOSONAR: lý do` |
| `Missing blame information` | File đang sửa chưa commit | Commit trước khi quét |
