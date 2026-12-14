import { COMMIT, REPO } from './ccluster'
import { LINKS, MEASURED, PRICES } from './facts'

export function Method() {
  return (
    <section className="panel method" id="method">
      <div className="panel-head">
        <h2>How the numbers are made</h2>
      </div>
      <div className="method-grid">
        <div>
          <h3>Real</h3>
          <ul>
            <li>
              The autoscaling rules: CCluster's <a href={LINKS.scaledObject}>scaled-object.yaml</a>,{' '}
              <a href={LINKS.values}>values.yaml</a> and <a href={LINKS.scaling}>scaling.go</a> at commit{' '}
              <a href={`${REPO}/tree/${COMMIT}`}><code>{COMMIT.slice(0, 7)}</code></a>. KEDA checks every 30 s. The
              model wakes when <code>rate(nginx_ingress_controller_requests[5m])</code> is above 0 and naps{' '}
              <code>cooldownPeriod</code> seconds after the last activity.
            </li>
            <li>
              Four nginx pods: the catalog's ingress-nginx floor (<a href={LINKS.nginxValues}>values.yaml</a>). Each
              keeps its own counter per status code, and a new counter starts at 1.
            </li>
            <li>
              Kubernetes HPA defaults: a 15 s sync and a 5-minute scale-down window (<a href={LINKS.hpaDefaults}>docs</a>).
            </li>
            <li>
              Measured on a kind cluster running CCluster's operators and its <a href={LINKS.quickstart}>quickstart</a>{' '}
              model: a sleeping model answers HTTP {MEASURED.zeroStatus}; one message through a fresh nginx pod woke it
              in {MEASURED.singleWoke} of {MEASURED.singleRuns} runs; KEDA's scale-up to pod Ready took {MEASURED.wakeSeconds} s
              (median of 5). That is a 0.5B model on CPU. A large model on GPUs loads slower.
            </li>
            <li>
              GPU prices: <a href={PRICES.source}>Nebius on-demand</a>, checked {PRICES.checked}. H100 $4.50, L40S from
              $1.55 per GPU-hour.
            </li>
          </ul>
        </div>
        <div>
          <h3>Made up</h3>
          <ul>
            <li>The traffic. Each scenario is a seeded random week, so it repeats exactly.</li>
            <li>Which nginx pod takes each message: seeded random, like a load balancer.</li>
            <li>Reply length: 6 to 20 s. A person who gets an error tries again every 20 s.</li>
            <li>
              "Nobody on" means no message in the last 5 minutes and none being answered, the same window the wake
              trigger reads.
            </li>
            <li>
              The hero's "Yes" adds maxReplicas 3 and averageValue 4, so a busy hour can add copies. "No" is the
              chart default.
            </li>
          </ul>
        </div>
      </div>
    </section>
  )
}
