# 3. Trivy + Checkov quét Helm chart Kubernetes

📚 Chủ đề: [DevSecOps](../) · ▶️ Video: sắp ra

Chart linkngan chạy tốt qua 8 bài Kubernetes, nhưng **chạy được không có nghĩa là an toàn**: container chạy root, ghi được ổ gốc,
giữ capability của Linux, có sẵn token gọi API Kubernetes. Bài này dùng **Trivy** và **Checkov** quét Helm chart (không cần cluster),
sửa `securityContext`, cài thử trên k3s để thấy **3 lỗi thật** khi gia cố, rồi thêm job `iac` vào GitHub Actions.
Mọi lệnh và số đo đã chạy thật ngày 15/12/2026: Trivy 0.77.0, Checkov 3.4.15, Helm v4.3.3, k3s v1.37.3.

```
03-trivy-checkov/
  linkngan/        chart 0.3.0: chart bài Kubernetes 8 + securityContext, resources, probe
  .trivyignore     lỗi Trivy bỏ qua, mỗi dòng có lý do
  .checkov.yaml    lỗi Checkov bỏ qua, mỗi dòng có lý do
.github/workflows/linkngan-ci.yml   job iac: Trivy (HIGH, CRITICAL) + Checkov, build cần iac xanh
```

## Bạn cần
- Trivy, Checkov: `brew install trivy checkov` (macOS). Trên Linux: bản phát hành Trivy từ GitHub, Checkov bằng `pipx install checkov`.
- Helm, cluster k3s ([Kubernetes bài 2](../../kubernetes/02-cai-k3s)) để cài thử.

## Các bước

### 1. Quét chart gốc
```bash
trivy config ../../kubernetes/08-rolling-update-hpa/linkngan
checkov -d ../../kubernetes/08-rolling-update-hpa/linkngan --framework helm --compact
```
Trivy tự render chart rồi quét từng template, 2 giây:

| Template | Lỗi | HIGH |
|---|---|---|
| api.yaml | 28 | 5 |
| worker.yaml | 32 | 5 |
| postgres.yaml | 17 | 3 |
| redis.yaml | 17 | 3 |
| **Tổng** | **94** | **16** (18 MEDIUM, 0 CRITICAL) |

16 HIGH chỉ có 2 loại: `KSV-0014` (ổ gốc không chỉ đọc) và `KSV-0118` (securityContext mặc định, chạy root được).
Checkov: 276 đạt, **80 trượt**, 4,5 giây. Phần lớn trùng Trivy, nhưng Checkov còn báo thiếu liveness/readiness probe
(`CKV_K8S_8`, `CKV_K8S_9`) và mật khẩu truyền qua biến môi trường (`CKV_K8S_35`).

### 2. Thêm securityContext
Hai helper trong [templates/_helpers.tpl](linkngan/templates/_helpers.tpl), dùng cho mọi workload:
```yaml
# pod
automountServiceAccountToken: false
securityContext:
  runAsNonRoot: true
  runAsUser: 1000        # số, lấy từ values uid.*
  runAsGroup: 1000
  fsGroup: 1000
  seccompProfile:
    type: RuntimeDefault
# container
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop: ["ALL"]
```

### 3. Cài thử: 3 lỗi thật
```bash
kubectl create ns hard
kubectl -n hard create secret generic linkngan-db --from-literal=password=$(openssl rand -hex 12)
helm install linkngan ./linkngan -n hard --set hpa.enabled=false --wait
```

| Lỗi | Thấy gì | Sửa |
|---|---|---|
| 1. Chỉ có `runAsNonRoot`, chưa có `runAsUser` | 5/5 pod `CreateContainerConfigError`: `container has runAsNonRoot and image will run as root` (busybox, postgres, redis) | Ghi UID **dạng số**: node 1000, postgres 70, redis 999 ([values.yaml](linkngan/values.yaml) `uid:`). Image ghi tên user thì kubelet không kiểm được |
| 2. Ổ gốc chỉ đọc | postgres `CrashLoopBackOff`: `could not create lock file "/run/postgresql/.s.PGSQL.5432.lock": Read-only file system` | `emptyDir` cho `/run/postgresql`, `/tmp` (postgres) và `/data` (redis). StatefulSet không tự thay pod hỏng: `kubectl delete pod linkngan-postgres-0` |
| 3. Volume dở dang | api: `database "linkngan" does not exist`; postgres: `Database directory appears to contain a database; Skipping initialization` | Lần chạy hỏng đã initdb dở trên PVC. Lab: `helm uninstall` + `kubectl -n hard delete pvc --all`, cài lại |

Redis thiếu `/data` vẫn khởi động được, nhưng lần lưu dump đầu tiên sẽ lỗi rồi Redis từ chối lệnh ghi: test nhanh không thấy.

Cài lại sạch: `--wait` 19 giây, 5/5 Running.
```
api      uid=1000(node)      worker uid=1000(node)
redis    uid=999(redis)      postgres uid=70(postgres)
$ kubectl -n hard exec deploy/linkngan-api -c api -- touch /x
touch: /x: Read-only file system
POST /api/links → GET /<code> → 302   (app vẫn chạy đúng)
```

### 4. Quét lại, bỏ qua có lý do
- Trivy: 94 → 36 lỗi, **0 HIGH**. Thêm `resources` cho worker, postgres, redis, wait-db → còn 3 loại LOW.
- Checkov: 80 → 28. Thêm liveness probe cho postgres (`pg_isready`), readiness + liveness cho redis (`redis-cli ping`).
  Worker không mở cổng HTTP: bỏ qua `CKV_K8S_8`, `CKV_K8S_9` bằng annotation `checkov.io/skip1` trên Deployment.
- Phần còn lại ghi vào [.trivyignore](.trivyignore) và [.checkov.yaml](.checkov.yaml), **mỗi dòng có lý do**
  (UID có sẵn trong image, namespace chọn lúc cài, app đọc mật khẩu từ biến môi trường…).

```bash
trivy config --ignorefile .trivyignore --severity HIGH,CRITICAL --exit-code 1 linkngan   # exit 0
checkov -d linkngan --config-file .checkov.yaml                                         # 330 đạt, 0 trượt
```

### 5. Job iac trong GitHub Actions
Xem [.github/workflows/linkngan-ci.yml](../../../.github/workflows/linkngan-ci.yml):
- Tải Trivy 0.77.0 và **kiểm tra checksum** trước khi chạy; `--severity HIGH,CRITICAL --exit-code 1`.
- `pipx install checkov==3.4.15` rồi `checkov -d linkngan --config-file .checkov.yaml`.
- `build` có `needs: [test, quality, secrets, iac]`.

Chạy thật ngày 15/12/2026:

| Nhánh | iac | Kết quả |
|---|---|---|
| nhánh thử, api không có securityContext | 6 giây: Trivy `templates/api.yaml` 5 lỗi HIGH (`KSV-0014`, `KSV-0118`), exit 1 | build, release, deploy **skipped** |
| main (lần đầu) | Trivy sạch; Checkov **330 đạt, 4 trượt**: `CKV2_K8S_6` pod không có NetworkPolicy | build skipped |

**Máy xanh, CI đỏ:** cùng Checkov 3.4.15, bản brew trên máy (Python 3.15) không chạy các kiểm tra dạng graph `CKV2_*`,
bản pipx trên CI (Python 3.12) thì có. CI mới là nơi quyết định. NetworkPolicy là [bài 4](../), nên `CKV2_K8S_6` được bỏ qua có lý do.
Nhánh thử đã xoá sau khi chạy.

## Giới hạn
- Trivy config và Checkov **chỉ đọc YAML**: không biết app có cần ghi ổ gốc không. Chart sạch lỗi vẫn sập khi chạy (như 3 lỗi ở bước 3).
  Quét để biết phải sửa gì, cài thử để biết sửa vậy có chạy không.
- Đừng thử gia cố thẳng trên production có dữ liệu thật: lỗi 3 cho thấy một lần chạy hỏng có thể để lại volume dở dang.

## Dọn dẹp
```bash
helm uninstall linkngan -n hard && kubectl delete ns hard
```
