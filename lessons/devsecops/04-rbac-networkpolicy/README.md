# 4. Kubernetes RBAC, NetworkPolicy và Pod Security

📚 Chủ đề: [DevSecOps](../) · ▶️ Video: sắp ra

Bài 3 làm cho từng container an toàn hơn. Bài này khoá phần còn lại quanh chúng, với ba lớp:
**Pod Security Admission** (namespace không nhận pod chạy root, privileged), **NetworkPolicy** (pod chỉ nói chuyện được với đúng pod cần),
**RBAC** (tài khoản CI chỉ deploy được, không đọc được Secret). Lab có 3 lỗi thật: chặn egress làm hỏng luôn DNS,
Helm cần quyền đọc Secret, `--wait` cần quyền xem ReplicaSet.
Mọi lệnh và kết quả đã chạy thật ngày 19/12/2026: k3s v1.37.3, Helm v4.3.3, Trivy 0.77.0, Checkov 3.4.15.

```
04-rbac-networkpolicy/
  linkngan/                 chart 0.4.0 = chart bài 3 + templates/networkpolicy.yaml
  rbac-ci-deployer.yaml     ServiceAccount + Role + RoleBinding cho CI
  .trivyignore, .checkov.yaml   giống bài 3, thêm KSV-0056 và bỏ skip CKV2_K8S_6
.github/workflows/linkngan-ci.yml   job iac quét chart này và file RBAC
```

## Bạn cần
- Cluster k3s ([Kubernetes bài 2](../../kubernetes/02-cai-k3s)). k3s có sẵn bộ thực thi NetworkPolicy (kube-router).
  Cluster dùng CNI không hỗ trợ NetworkPolicy (flannel đứng một mình) sẽ **nhận policy mà không chặn gì**, không báo lỗi.
- Helm, kubectl, image linkngan như bài 3.

## Các bước

### 1. Pod Security Admission: namespace chỉ nhận pod đã gia cố
Không cần cài gì thêm, chỉ cần gắn nhãn cho namespace:
```bash
kubectl create ns app
kubectl label ns app pod-security.kubernetes.io/enforce=restricted
kubectl -n app create secret generic linkngan-db --from-literal=password="$(openssl rand -hex 12)"
```
Cài thử chart gốc (bài Kubernetes 8) vào một namespace `restricted` khác: Helm báo `deployed`, nhưng **không có pod nào**:
```
Warning: would violate PodSecurity "restricted:latest": allowPrivilegeEscalation != false (container "redis" ...
STATUS: deployed
replicaset.apps/linkngan-api-7878b6f87       2         0         0       16s
Error creating: pods "linkngan-api-7878b6f87-vt6hw" is forbidden: violates PodSecurity "restricted:latest" ...
```
Chart bài 3 chạy đủ 5 pod sau 19 giây:
```bash
helm install linkngan ./linkngan -n app --set hpa.enabled=false --wait
```
> Pod bị chặn ở ReplicaSet, không phải ở `helm install`. Luôn xem `kubectl get events` khi `READY 0` mà không có pod.

### 2. NetworkPolicy: chặn hết rồi mở từng đường
Trước khi có policy, một pod ở namespace `default` gọi thẳng được Postgres và Redis của app:
```
linkngan-postgres.app:5432 OPEN
linkngan-redis.app:6379 OPEN
+PONG                          # Redis trả lời người lạ
```
[templates/networkpolicy.yaml](linkngan/templates/networkpolicy.yaml) có 6 policy:

| Policy | Chọn pod | Cho phép |
|---|---|---|
| default-deny | tất cả | không gì cả (Ingress + Egress) |
| allow-dns | tất cả | ra CoreDNS `kube-system`, UDP/TCP 53 |
| app-egress | api, worker | ra postgres:5432, redis:6379 |
| postgres-ingress | postgres | vào từ api, worker, cổng 5432 |
| redis-ingress | redis | vào từ api, worker, cổng 6379 |
| api-ingress | api | vào cổng 3000 từ mọi nơi (Ingress controller) |

**Lỗi thật 1: quên DNS.** Cài với `--set networkPolicy.allowDns=false` rồi khởi động lại api: pod mới kẹt ở init,
vì `default-deny` chặn luôn gói DNS ra CoreDNS:
```
linkngan-api-7975f7fd44-v95r9      0/1     Init:0/1
nc: bad address 'linkngan-postgres'
nslookup: write to '10.43.0.10': Connection refused
```
Pod cũ vẫn chạy (`/healthz` ok) vì kết nối đã mở từ trước: lỗi chỉ lộ khi pod khởi động lại. Bật lại `allowDns` thì rollout xong ngay. Kiểm tra:
```
{"ok":true,"version":"dev"}                     # api vẫn tới được postgres, redis
internet BLOCKED                                 # api không gọi ra ngoài được
from default -> linkngan-postgres.app:5432 CLOSED
from default -> linkngan-redis.app:6379 CLOSED
from default -> linkngan-api.app:80 OPEN
```
Tạo link rồi bấm thử, sau vài giây `clicks: 1`: worker vẫn đọc Redis, ghi Postgres.

### 3. RBAC: tài khoản cho CI
[rbac-ci-deployer.yaml](rbac-ci-deployer.yaml) tạo ServiceAccount `ci-deployer` với Role trong namespace `app`. Tạo kubeconfig dùng token của nó:
```bash
kubectl apply -f rbac-ci-deployer.yaml
TOKEN=$(kubectl -n app create token ci-deployer --duration=1h)
```
**Lỗi thật 2: Helm đọc Secret.** Helm lưu lịch sử release trong Secret `sh.helm.release.v1.*`:
```
Error: UPGRADE FAILED: query: failed to query with labels: secrets is forbidden: User "system:serviceaccount:app:ci-deployer" cannot list resource "secrets"
```
Cấp quyền Secret thì CI đọc được luôn mật khẩu DB. Cách khác: bảo Helm lưu lịch sử vào ConfigMap.
```bash
HELM_DRIVER=configmap helm upgrade --install linkngan ./linkngan -n app --set hpa.enabled=false --wait
```
> Đổi driver thì Helm không thấy release cũ nằm trong Secret: gỡ một lần bằng quyền admin (`helm uninstall`) rồi cài lại. PVC và Secret `linkngan-db` không thuộc chart nên vẫn còn.

**Lỗi thật 3: `--wait` không thấy gì.** Pod đã chạy hết nhưng Helm 4 vẫn báo lỗi sau 3 phút:
```
Error: resource Deployment/app/linkngan-api not ready. status: Unknown, message:
```
`kubectl auth can-i list replicasets.apps --as=system:serviceaccount:app:ci-deployer` trả `no`. Thêm quyền chỉ đọc ReplicaSet, Pod, Event là xong:
```
STATUS: deployed
REVISION: 2
```
Kiểm tra quyền bằng `kubectl auth can-i ... --as=system:serviceaccount:app:ci-deployer`:
```
get secrets -n app                     no
list secrets -n app                    no
create pods/exec -n app                no
delete pods -n app                     no
create rolebindings -n app             no
get pods -n kube-system                no
patch deployments -n app               yes
patch deployments -n kube-system       no
patch namespaces                       no     # không gỡ được nhãn Pod Security
```
Nếu token CI bị lộ và kẻ tấn công tạo Deployment `privileged: true`, Deployment vẫn được tạo, nhưng Pod Security chặn pod:
```
deployment.apps/dao-coin created
dao-coin   0/1     0            0           4s
Error creating: pods "dao-coin-..." is forbidden: violates PodSecurity "restricted:latest": privileged ...
```

### 4. Quét lại và CI
```bash
trivy config --ignorefile .trivyignore --severity HIGH,CRITICAL --exit-code 1 linkngan
trivy config --ignorefile .trivyignore --severity HIGH,CRITICAL --exit-code 1 rbac-ci-deployer.yaml
checkov -d linkngan --config-file .checkov.yaml --compact
```
- `.checkov.yaml` bỏ skip `CKV2_K8S_6` (pod không có NetworkPolicy) vì chart đã có policy.
- Trivy báo `KSV-0056` (HIGH) cho file RBAC: Role sửa, xoá được Service, NetworkPolicy, Ingress.
  Helm cần quyền đó để deploy chart, nên bỏ qua có lý do trong `.trivyignore`. Rủi ro: token CI lộ thì xoá được NetworkPolicy.
  Giảm rủi ro bằng review PR và token ngắn hạn. Pod Security nằm ở nhãn namespace, CI không sửa được.
- Job `iac` trong [linkngan-ci.yml](../../../.github/workflows/linkngan-ci.yml) giờ quét thư mục bài này.

## Dọn dẹp
```bash
HELM_DRIVER=configmap helm -n app uninstall linkngan
kubectl delete ns app
```

## Tiếp theo
Bài 5: [Sealed Secrets](../05-sealed-secrets), giữ Secret an toàn ngay trong Git thay vì tạo tay bằng `kubectl create secret`.
