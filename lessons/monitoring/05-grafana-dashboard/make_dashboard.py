# Sinh linkngan.json (dashboard Grafana). Chạy: python3 make_dashboard.py v1|v2
import json, sys
V = sys.argv[1] if len(sys.argv) > 1 else 'v2'
DS = {'type': 'prometheus', 'uid': 'prometheus'}   # uid của datasource do kube-prometheus-stack tạo
H = 'linkngan_http_request_duration_seconds'
APP = 'job="linkngan-api",route!~"/metrics|/healthz"'   # v2: bỏ request của Prometheus và kubelet

def panel(id, title, kind, expr, x, y, w=6, h=6, unit=None, legend=None, thresholds=None, decimals=None):
    d = dict(unit=unit) if unit else {}
    if decimals is not None: d['decimals'] = decimals   # increase() ngoại suy nên ra số lẻ (8,3 thay vì 8)
    if thresholds:   # [(màu, từ giá trị)]: stat đổi màu theo ngưỡng
        d['thresholds'] = dict(mode='absolute', steps=[dict(color=c, value=v) for c, v in thresholds])
        d['color'] = dict(mode='thresholds')
    return dict(id=id, title=title, type=kind, datasource=DS, gridPos=dict(x=x, y=y, w=w, h=h),
                targets=[dict(refId='A', datasource=DS, expr=expr, legendFormat=legend or '__auto')],
                fieldConfig=dict(defaults=d, overrides=[]), options={})

if V == 'v1':   # bản 1: viết theo thói quen
    panels = [
        panel(1, 'Request/giây', 'stat', 'sum(rate(linkngan_http_requests_total[5m]))', 0, 0, unit='reqps'),
        panel(2, 'Tỉ lệ lỗi 5xx', 'stat', f'sum(rate({H}_count{{status=~"5.."}}[5m])) / sum(rate({H}_count[5m]))', 6, 0, unit='percentunit'),
        panel(3, 'Pod api đang chạy', 'stat', 'sum(up{job="linkngan-api"})', 12, 0),
        panel(4, 'p95 theo route', 'timeseries', f'histogram_quantile(0.95, rate({H}_bucket[5m]))', 0, 6, w=18, h=8, unit='s'),
    ]
else:          # bản 2: đã sửa (xem README)
    panels = [
        panel(1, 'Request/giây', 'stat', f'sum(rate({H}_count{{{APP}}}[2m]))', 0, 0, unit='reqps'),
        panel(2, 'Tỉ lệ lỗi 5xx', 'stat', f'(sum(rate({H}_count{{{APP},status=~"5.."}}[2m])) or vector(0)) / sum(rate({H}_count{{{APP}}}[2m]))', 6, 0, unit='percentunit'),
        panel(3, 'Pod api đang chạy', 'stat', 'sum(up{job="linkngan-api"}) or vector(0)', 12, 0, thresholds=[('red', None), ('green', 2)]),
        panel(5, 'Khởi động lại (15 phút)', 'stat', 'sum(increase(kube_pod_container_status_restarts_total{namespace="app",container="api"}[15m]))', 18, 0,
              thresholds=[('green', None), ('red', 1)], decimals=0),
        panel(4, 'p95 theo route', 'timeseries', f'histogram_quantile(0.95, sum by (le, route) (rate({H}_bucket{{{APP}}}[2m])))', 0, 6, w=24, h=8, unit='s', legend='{{route}}'),
    ]
json.dump(dict(uid='linkngan', title='linkngan: app có khoẻ không?', tags=['linkngan'], timezone='browser', refresh='30s',
               time={'from': 'now-30m', 'to': 'now'}, schemaVersion=41, panels=panels), open('linkngan.json', 'w'), ensure_ascii=False, indent=2)
print('linkngan.json', V, len(panels), 'panel')
