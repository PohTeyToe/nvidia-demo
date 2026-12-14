#!/usr/bin/env bash
# Back to the plain quickstart (no sidecar label), chart-default cooldown (hpa.cooldownPeriod omitted),
# then one wake + scale-down tail run.
. "$(dirname "$0")/lib.sh"
until grep -q "T5 run 3 NO QWEN" $LOGS/markers.log; do sleep 5; done
kubectl label ns qwen istio-injection- && mark "VARIANT sidecar removed: unlabeled namespace qwen"
helm upgrade qwen $ROOT/ccluster/examples/quickstart/helm/componentset -n ccluster-quickstart \
  -f $ROOT/values/qwen-values-default-cooldown.yaml --set infraPlane=ccluster-local \
  --set domain=ccluster-local.ccluster-quickstart.example.com >/dev/null && mark "HELM upgraded qwen set without hpa.cooldownPeriod"
until [ "$(kubectl -n qwen get scaledobject qwen-scaledobject -o jsonpath='{.spec.cooldownPeriod}')" = 1800 ]; do sleep 5; done
mark "ScaledObject now cooldownPeriod=$(kubectl -n qwen get scaledobject qwen-scaledobject -o jsonpath='{.spec.cooldownPeriod}') initialCooldownPeriod=$(kubectl -n qwen get scaledobject qwen-scaledobject -o jsonpath='{.spec.initialCooldownPeriod}')"
kubectl -n qwen get scaledobject qwen-scaledobject -o yaml > $LOGS/rendered-scaledobject-default-cooldown.yaml
$ROOT/evidence/scripts/t3.sh d1 > $LOGS/t3-d1.out 2>&1
