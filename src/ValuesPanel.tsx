import { useState } from 'react'
import { parseValues, render, renderYaml, validate, type Hpa, type Rendered } from './ccluster'
import { LINKS } from './facts'
import type { Summary } from './sim'

const EXAMPLE = `hpa:
  minReplicas: 0
  maxReplicas: 3
  averageValue: 4
  cooldownPeriod: 0`

interface Props {
  onApply: (h: Hpa) => void
  onReset: () => void
  applied: boolean
  summary: Summary
  rendered: Rendered
}

export function ValuesPanel({ onApply, onReset, applied, summary, rendered }: Props) {
  const [text, setText] = useState(EXAMPLE)
  const [errors, setErrors] = useState<string[]>([])
  const [goErrors, setGoErrors] = useState<string[]>([])
  const [maxDefault, setMaxDefault] = useState(false)
  const [showYaml, setShowYaml] = useState(false)

  const run = () => {
    const p = parseValues(text)
    const go = p.hpa ? validate(p.hpa) : []
    const keda = p.hpa?.maxReplicas === 0 ? ["CCluster's validator accepts maxReplicas 0, but KEDA rejects it. Choose maxReplicas of at least 1."] : []
    setErrors([...p.errors, ...keda])
    setGoErrors(go)
    setMaxDefault(!!p.hpa && p.hpa.maxReplicas === undefined && go.some((e) => e.includes('maxReplicas')))
    if (p.hpa && p.errors.length + keda.length === 0 && go.length === 0) onApply(p.hpa)
  }
  const preview = (() => {
    const p = parseValues(text)
    return p.hpa && p.errors.length === 0 && validate(p.hpa).length === 0 && p.hpa.maxReplicas !== 0 ? render(p.hpa) : null
  })()

  return (
    <section className="panel" id="values">
      <div className="panel-head">
        <h2>Paste your own values</h2>
        <p>
          Paste the <code>hpa</code> block of an <code>inference_deployment</code>. The page checks it with the
          chart's own rules, renders the ScaledObject the chart would install, and replays the week above with it.
        </p>
      </div>
      <div className="values-grid">
        <div>
          <label htmlFor="vals" className="label">values.yaml</label>
          <textarea id="vals" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} rows={7} />
          <div className="btns">
            <button type="button" className="primary" onClick={run}>Run my values</button>
            {applied && (
              <button type="button" onClick={onReset}>Back to the buttons</button>
            )}
          </div>
          {errors.length + goErrors.length > 0 && (
            <ul className="errors" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
              {goErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
              {goErrors.length > 0 && (
                <li className="small">
                  {maxDefault && 'maxReplicas defaults to 1 when you leave it out. '}
                  Messages as written in <a href={LINKS.scaling}>scaling.go</a>.
                </li>
              )}
            </ul>
          )}
          {preview && preview.notes.length > 0 && (
            <ul className="notes">
              {preview.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="result-card">
            <span className="label">{applied ? 'Your values, same week as above' : 'The buttons above, right now'}</span>
            <dl>
              <dt>Copies running</dt>
              <dd>{summary.onHoursWeek.toFixed(0)} copy-hours a week</dd>
              <dt>On with nobody using it</dt>
              <dd>{summary.quietHoursWeek.toFixed(0)} copy-hours a week</dd>
              <dt>Woke up</dt>
              <dd>{summary.wakesWeek} times</dd>
              <dt>Error replies (502)</dt>
              <dd>{summary.bouncedWeek}</dd>
              <dt>Messages that hit an error first</dt>
              <dd>{summary.turnedWeek} of {summary.servedWeek}</dd>
              <dt>Naps after</dt>
              <dd>{rendered.minReplicaCount === 0 ? `${rendered.cooldownPeriod} s quiet, plus up to 5 min for the request rate to fall to zero` : 'never (minReplicas is not 0)'}</dd>
            </dl>
          </div>
          <button type="button" className="link" onClick={() => setShowYaml((s) => !s)} aria-expanded={showYaml}>
            {showYaml ? 'Hide' : 'Show'} the ScaledObject the chart renders, named like the quickstart's qwen model
          </button>
          {showYaml && <pre className="yaml">{renderYaml('qwen', rendered)}</pre>}
        </div>
      </div>
    </section>
  )
}
