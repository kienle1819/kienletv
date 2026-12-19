{{/* Tên đầy đủ: <release>-linkngan, hoặc chỉ <release> nếu release đã chứa "linkngan" */}}
{{- define "linkngan.fullname" -}}
{{- if contains .Chart.Name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "linkngan.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}

{{- define "linkngan.image" -}}
{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}
{{- end -}}

{{/* Bảo mật cho pod: không chạy root, seccomp mặc định của runtime, không gắn token ServiceAccount */}}
{{/* Gọi: include "linkngan.podSecurity" .Values.uid.api (UID số, image chỉ ghi tên user thì kubelet không kiểm được) */}}
{{- define "linkngan.podSecurity" -}}
automountServiceAccountToken: false
securityContext:
  runAsNonRoot: true
  runAsUser: {{ . }}
  runAsGroup: {{ . }}
  fsGroup: {{ . }}
  seccompProfile:
    type: RuntimeDefault
{{- end -}}

{{/* Bảo mật cho container: không leo quyền, bỏ mọi capability, ổ gốc chỉ đọc */}}
{{- define "linkngan.containerSecurity" -}}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop: ["ALL"]
{{- end -}}
