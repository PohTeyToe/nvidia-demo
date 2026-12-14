# Sourced by every script.
export ROOT=$HOME/work/ccluster-scale-test
export PATH=$ROOT/bin:$PATH KUBECONFIG=$ROOT/kubeconfig.yaml
export LOGS=$ROOT/evidence/logs
export HOST=qwen.nginx.ccluster-local.ccluster-quickstart.example.com
export INGRESS=172.18.0.3
# Wake query, copied verbatim from the rendered ScaledObject (trigger 2):
export WAKE_Q='clamp_max( sum( rate( nginx_ingress_controller_requests{ exported_namespace="qwen", ingress="qwen", }[5m] ) ), 1 ) or on() vector(0)'
# Trigger 1 query, copied from the rendered ScaledObject:
export INFLIGHT_Q='sum( max by (pod) ( envoy_http_downstream_rq_active{ namespace="qwen", deployment_id="qwen", http_conn_manager_prefix="inbound_0.0.0.0_8080" } ) ) or on() vector(0)'
export RAW_Q='nginx_ingress_controller_requests{exported_namespace="qwen",ingress="qwen"}'
utc() { date -u +%Y-%m-%dT%H:%M:%S.%3NZ; }
promq() { # instant query via the API server's service proxy; prints JSON
  local q; q=$(python3 -I -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$1")
  kubectl get --raw "/api/v1/namespaces/prometheus/services/prometheus-op-kube-prometh-prometheus:9090/proxy/api/v1/query?query=$q"
}
