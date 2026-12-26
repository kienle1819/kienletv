# 7. GitLab CI/CD 2026: test, build, deploy lên VPS qua SSH

Năm 2024 kênh có video "Triển khai ứng dụng tự động với GitLab CI/CD". Bài này chạy lại **nguyên file `.gitlab-ci.yml` của video đó**
trên GitLab.com năm 2026, với runner thật trên một VPS DigitalOcean, và sửa từng lỗi thật cho tới khi mỗi lần `git push` tự test, build image
và deploy lên VPS.

Kết quả bên dưới là output thật, ngày 26/12/2026, giờ Việt Nam. IP của VPS được thay bằng `VPS_IP`.

| Thành phần | Phiên bản |
|---|---|
| GitLab.com, project public `tonykien2012/gitlab-cicd-2026` | |
| GitLab Runner (Docker executor) trên VPS 1 vCPU, 2 GB, Ubuntu 24.04 | 19.4.0 |
| Docker trên VPS | 29.8.1 |
| App Flask 3.1.2 + gunicorn 23.0.0, Python 3.12 | |

```
07-gitlab-cicd-vps/
  app/                  app Flask (/ và /healthz), pytest, makefile, Dockerfile
  gitlab-ci-2024.yml    file của video 2024 (chỉ đổi Docker Hub sang GitLab Container Registry)
  gitlab-ci.yml         file 2026 sau khi sửa 5 lỗi
  runner-config.toml    cấu hình runner trên VPS (đã bỏ token)
```

## Pipeline

```
git push (main)
  → test     python:3.12-slim, make test (pytest)
  → build    docker:27 + docker:27-dind, push image lên registry.gitlab.com
  → deploy   alpine:3.22, ssh deploy@VPS_IP: pull, thay container demo-app, kiểm tra /healthz
```

Image lưu ở **GitLab Container Registry** của project. Job dùng biến có sẵn `CI_REGISTRY_USER` / `CI_REGISTRY_PASSWORD`,
nên không cần tạo tài khoản hay token Docker Hub.

## Chuẩn bị

**1. Runner riêng trên VPS.** Tạo runner trong *Settings → CI/CD → Runners → New project runner*, rồi trên VPS:

```bash
docker run --rm -v /srv/gitlab-runner-lab:/etc/gitlab-runner gitlab/gitlab-runner:latest register \
  --non-interactive --url https://gitlab.com --token <runner-token> \
  --executor docker --docker-image docker:latest --description vps-do-runner01-lab

docker run -d --name gitlab-runner-lab --restart always \
  -v /srv/gitlab-runner-lab:/etc/gitlab-runner \
  -v /var/run/docker.sock:/var/run/docker.sock \
  gitlab/gitlab-runner:latest
```

Tắt *Instance runners* của GitLab.com trong project để job chỉ chạy trên runner của mình.
Runner dùng 24 MiB RAM khi rảnh.

**2. User deploy trên VPS.** Không SSH bằng `root`:

```bash
useradd -m -s /bin/bash -G docker deploy
# public key của cặp key riêng cho GitLab → /home/deploy/.ssh/authorized_keys
```

**3. Biến trong *Settings → CI/CD → Variables*.**

| Biến | Giá trị | Loại |
|---|---|---|
| `SSH_KEY` | private key của cặp key trên | **File** |
| `DEPLOY_IP` | IP của VPS | Variable, **Masked** |

Loại **File**: GitLab ghi key ra file tạm, `$SSH_KEY` là đường dẫn tới file đó, đúng thứ `ssh -i` cần.
`DEPLOY_IP` để Masked thì log của project public hiện `[MASKED]` thay vì IP thật.

## Chạy lại file 2024: 5 lỗi thật

Push app cùng [gitlab-ci-2024.yml](gitlab-ci-2024.yml) lúc 18:37:20.

### Lỗi 1: `python:3.9-slim-buster` không còn cài được gì

```
$ apt-get update && apt-get install make
Err:4 http://deb.debian.org/debian buster Release
  404  Not Found
E: The repository 'http://deb.debian.org/debian buster Release' does not have a Release file.
$ make test
/bin/bash: line 184: make: command not found
ERROR: Job failed: exit code 127
```

Debian 10 (buster) đã bị gỡ khỏi `deb.debian.org`, nên `apt-get update` lỗi 404. Sửa: `image: python:3.12-slim`. Job test xanh sau 29 giây: `2 passed in 0.22s`.

### Lỗi 2: `Cannot connect to the Docker daemon at tcp://docker:2375`

```
*** WARNING: Service ...-docker-0 probably didn't start properly.
mount: permission denied (are you root?)
Could not mount /sys/kernel/security.
$ docker build -t $IMAGE_NAME:v1.0.0-$CI_COMMIT_SHA .
Cannot connect to the Docker daemon at tcp://docker:2375. Is the docker daemon running?
```

`docker:dind` cần chạy ở chế độ **privileged**, mà runner vừa register có `privileged = false`. Đây là lỗi ở **runner**, không ở file YAML.
Sửa trong [runner-config.toml](runner-config.toml): `privileged = true` và thêm `/certs/client` vào `volumes` (chứng chỉ TLS mà dind tạo ra, job cần để kết nối, theo tài liệu GitLab).
Khởi động lại runner, chạy lại job build: xanh sau 65 giây, image được push lên `registry.gitlab.com`.

`privileged = true` cho container của job gần như toàn quyền trên VPS. Chỉ bật trên runner riêng của mình, không dùng chung cho project lạ.

### Lỗi 3: build một tag, deploy một tag khác

```
$ ssh ... deploy@$DEPLOY_IP " docker run -d -p 5000:5000 $IMAGE_NAME:$CI_COMMIT_SHA"
Unable to find image 'registry.gitlab.com/tonykien2012/gitlab-cicd-2026:b69aed46...' locally
docker: Error response from daemon: failed to resolve reference "...:b69aed46...": not found
```

Build push `v1.0.0-$CI_COMMIT_SHA`, deploy lại chạy `$CI_COMMIT_SHA`. Sửa: một biến dùng chung `IMAGE: $CI_REGISTRY_IMAGE:$CI_COMMIT_SHORT_SHA`.
Pipeline đầu tiên xanh cả 3 job lúc 18:44:24, `http://VPS_IP:5000/` trả `{"message":"Xin chào từ GitLab CI/CD", ...}`.

### Lỗi 4: lần deploy thứ hai, `port is already allocated`

Sửa lời chào trong app và push lần hai (18:44:34):

```
docker: Error response from daemon: ... Bind for 0.0.0.0:5000 failed: port is already allocated
```

Container của lần deploy trước vẫn giữ cổng 5000. Người dùng vẫn thấy bản cũ, và trên VPS còn thừa một container `Created`:

```
ecstatic_hypatia  ...:bfbc8511  Created
crazy_almeida     ...:c24b945b  Up 2 minutes
```

Sửa trong [gitlab-ci.yml](gitlab-ci.yml): đặt tên cố định `--name demo-app`, xoá container cũ trước khi chạy cái mới (`docker rm -f demo-app || true`),
`--restart unless-stopped`, và gọi `/healthz` ngay sau khi chạy để job đỏ nếu app không lên.
Cùng lúc: `docker login --password-stdin` thay cho `-p`, `rules` thay cho `only`, image `docker:27`, `alpine:3.22` có `openssh-client`.

### Lỗi 5: file mới vẫn `port is already allocated`

```
docker: Error response from daemon: ... endpoint demo-app ...: Bind for :::5000 failed: port is already allocated
```

`docker rm -f demo-app` chỉ xoá container **tên** `demo-app`. Container không tên `crazy_almeida` của file 2024 vẫn giữ cổng.
Khi đổi cách đặt tên, phải dọn tay một lần trên VPS (18:49:54):

```bash
for c in $(docker ps -aq); do
  case $(docker inspect -f '{{.Config.Image}}' $c) in
    registry.gitlab.com/tonykien2012/gitlab-cicd-2026:*) docker rm -f $c ;;
  esac
done
```

Chạy lại job deploy: xanh, app trả `{"message":"Xin chào từ GitLab CI/CD 2026","version":"410e33e4"}`, `/healthz` trả `{"status":"ok"}`.

## Đo một lần deploy

Push thêm một commit lúc 18:50:42, gọi `/healthz` mỗi 0,5 giây từ máy mình:

```
pipeline 3249564622   test 25 s → build 56 s → deploy 23 s   tổng 103 s
18:50:42  push
18:52:27  200  410e33e4      (bản cũ)
18:52:29  000                (1 lần gọi lỗi lúc đổi container)
18:52:30  200  73d64c8f      (bản mới)
```

Từ `git push` tới bản mới: **1 phút 48 giây**. Cách deploy này **đứt khoảng 2 giây** khi đổi container:
đủ cho app nhỏ, còn muốn không đứt thì cần 2 bản chạy song song sau một reverse proxy, hoặc chuyển sang Kubernetes như [bài 6](../06-argo-rollouts).

Mỗi lần deploy để lại một image 188 MB trên VPS. Thỉnh thoảng chạy `docker image prune -a` (cẩn thận: lệnh này xoá mọi image không có container đang dùng).

*Operate → Environments* ghi lại 3 lần deploy `production`: 1 lỗi (lỗi 5), 2 thành công.

## Dọn

```bash
# trên VPS
docker rm -f demo-app gitlab-runner-lab
rm -rf /srv/gitlab-runner-lab
userdel -r deploy
```

Trên GitLab: xoá runner trong *Settings → CI/CD → Runners*, xoá project nếu không cần.
