# 2. Chặn lộ mật khẩu trong Git bằng gitleaks

📚 Chủ đề: [DevSecOps](../) · ▶️ Video: sắp ra

Lỡ commit một token rồi xoá file, commit tiếp: token **vẫn nằm trong lịch sử Git**, ai clone repo cũng lấy lại được.
Bài này dùng **gitleaks** để tìm bí mật trong cả lịch sử, chặn ngay lúc `git commit` bằng hook pre-commit, và thêm job
`secrets` vào GitHub Actions để lộ bí mật thì không build.
Mọi lệnh và số đo đã chạy thật ngày 15/12/2026: gitleaks 8.30.1 (macOS arm64 và runner `ubuntu-24.04`).
Token trong bài đều là **token giả sinh ngẫu nhiên**, không dùng được.

```
02-gitleaks/
  pre-commit   hook pre-commit: chỉ quét phần đã git add
.github/workflows/linkngan-ci.yml   job secrets: quét toàn bộ lịch sử, build cần secrets xanh
.gitignore                          bỏ qua *.tfstate* (file state chứa bí mật dạng chữ thường)
```

## Bạn cần
- Git, gitleaks: `brew install gitleaks` (macOS) hoặc tải bản phát hành từ [github.com/gitleaks/gitleaks/releases](https://github.com/gitleaks/gitleaks/releases).
  ```bash
  gitleaks version   # 8.30.1
  ```

## Các bước

### 1. Quét lịch sử một repo
Tạo repo thử, commit file có token giả, rồi quét. Luôn dùng `--redact` để log không in chính bí mật ra.
```bash
gitleaks git --redact -v .
```
Kết quả thật (rút gọn):
```
Finding:     ...nst GITHUB_TOKEN = 'REDACTED';
RuleID:      github-pat
Entropy:     4.784184
File:        github.js
Line:        2
Commit:      237538a…
INF 2 commits scanned.
INF scanned ~4484 bytes (4.48 KB) in 52.5ms
WRN leaks found: 1
```
Có bí mật thì gitleaks thoát mã **1**: đúng thứ CI cần để làm job đỏ.

gitleaks 8.30.1 có **222 rule** mặc định ([config/gitleaks.toml](https://github.com/gitleaks/gitleaks/blob/v8.30.1/config/gitleaks.toml)):
phần lớn là mẫu cố định (`ghp_` của GitHub, `AKIA` của AWS, …), cộng rule `generic-api-key` bắt tên biến kiểu key/token/password
có giá trị đủ ngẫu nhiên (entropy cao).

### 2. Xoá file không xoá được bí mật
```bash
git rm github.js && git commit -m "xoá github.js"
gitleaks dir --redact .    # chỉ quét file đang có → no leaks found (exit 0)
gitleaks git --redact .    # quét cả lịch sử     → leaks found: 1 (exit 1)
git show 237538a:github.js | grep -c ghp_   # → 1: ai clone cũng lấy lại được
```

### 3. Lộ rồi thì làm gì
1. **Đổi / thu hồi khoá ngay.** Đây là bước duy nhất thật sự chặn được rủi ro.
2. Xem khoá đã bị dùng chưa (trang quản lý token thường có cột *last used*).
3. Repo public thì dọn lịch sử bằng [git filter-repo](https://github.com/newren/git-filter-repo), ví dụ thay mọi chuỗi bí mật bằng `CHANGE_ME`
   và xoá hẳn file state:
   ```bash
   # replace.txt: mỗi dòng  literal:<bí mật>==>CHANGE_ME   (file này chứa bí mật: để ngoài repo, xoá ngay sau khi dùng)
   git filter-repo --replace-text replace.txt --invert-paths --path-glob '*.tfstate' --path-glob '*.tfstate.backup'
   gitleaks git --redact .     # → no leaks found
   git push --force origin 'refs/heads/main:refs/heads/main' 'refs/tags/*:refs/tags/*'
   ```
   Viết lại lịch sử có giá: mọi mã commit đổi, phải force push, bản clone cũ của người khác vẫn còn bí mật.
   Vì vậy nó **không thay được** bước 1.
4. Chặn để không lặp lại: bước 4 và 6 bên dưới.

Repo bài lab này đã tự làm đúng 4 bước trên ngày 15/12/2026: 181 commit, 7 cảnh báo cũ (2023–2025), dọn bằng filter-repo trong 0,40 giây.

### 4. Hook pre-commit
```bash
cp lessons/devsecops/02-gitleaks/pre-commit .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
```
Thử commit lại token giả (kết quả thật, rút gọn):
```
RuleID:      github-pat
File:        github.js
INF scanned ~65 bytes (65 bytes) in 38.7ms
WRN leaks found: 1        → exit 1, commit không được tạo
```
Sửa đúng cách là đọc từ biến môi trường (`process.env.GITHUB_TOKEN`): commit vào bình thường.

⚠️ Hook nằm trên máy từng người: `git commit --no-verify` bỏ qua được (đã thử: exit 0, commit có token vẫn vào).
Hook là để **nhắc sớm**, CI mới là để **chặn**.

### 5. Báo nhầm
gitleaks nhìn mẫu ký tự, không biết token thật hay giả. Token giả trong file test vẫn bị bắt:
```
RuleID:      github-pat
Fingerprint: test/github.test.js:github-pat:2
```
Hai cách cho qua, đều để lại dấu vết cho người review:
```bash
echo 'test/github.test.js:github-pat:2' >> .gitleaksignore   # theo fingerprint
```
```js
const FAKE = 'ghp_…'; // gitleaks:allow                       // comment cuối dòng
```

### 6. Job `secrets` trong GitHub Actions
Xem [.github/workflows/linkngan-ci.yml](../../../.github/workflows/linkngan-ci.yml):
- `actions/checkout` với `fetch-depth: 0` để có cả lịch sử.
- Tải gitleaks 8.30.1 và **kiểm tra checksum** (`sha256sum -c`) trước khi chạy.
- `gitleaks git --redact -v .`; job `build` có `needs: [test, quality, secrets]`.

Chạy thật ngày 15/12/2026:

| Nhánh | secrets | Kết quả |
|---|---|---|
| main | 5 giây: 183 commit trong 280 ms, `no leaks found` | test ✓ · quality PASSED · build ✓ (21 giây) |
| nhánh thử có token giả | 5 giây: `github-pat`, `apps/linkngan/api/github.js` dòng 2, exit 1 | quality cũng FAILED (sau 1m33s) · build, release, deploy **skipped** |

Log CI không in token (0 lần xuất hiện nhờ `--redact`). Nhánh thử đã xoá sau khi chạy.

## Giới hạn
- **Entropy thấp thì bỏ sót.** Mật khẩu `linkngan-2027` (bài 1) viết trong code JS hay file `.env`: gitleaks báo `no leaks found`.
  Một mật khẩu 24 ký tự ngẫu nhiên thì bị bắt. SonarQube (rule S2068, [bài 1](../01-sonarqube)) lại bắt được mật khẩu viết cứng kiểu đó.
- **GitHub push protection cho qua token giả**: nó kiểm tra checksum của token thật, còn gitleaks bắt theo mẫu.
  Mỗi lớp bắt một kiểu, đừng chỉ dựa vào một lớp.
- Job `secrets` quét toàn bộ lịch sử: repo đã có bí mật cũ thì job đỏ cho tới khi dọn (hoặc đưa fingerprint vào `.gitleaksignore` sau khi đã đổi khoá).

## Dọn dẹp
```bash
rm .git/hooks/pre-commit   # nếu không muốn giữ hook
```
