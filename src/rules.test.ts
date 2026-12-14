import { describe, expect, it } from 'vitest'
import { MAX_AVERAGE_VALUE, parseValues, render, validate } from './ccluster'
import { simulate, traffic } from './sim'

describe('chart rules (scaling.go, scaled-object.yaml)', () => {
  it('ships autoscaling off: one copy, threshold 2^53, 1800 s cooldown', () => {
    const r = render({})
    expect([r.minReplicaCount, r.maxReplicaCount, r.threshold, r.cooldownPeriod]).toEqual([1, 1, MAX_AVERAGE_VALUE, 1800])
  })
  it('renders cooldownPeriod 0 as 1800', () => {
    expect(render({ minReplicas: 0, cooldownPeriod: 0 }).cooldownPeriod).toBe(1800)
  })
  it('validates with the Go messages', () => {
    expect(validate({ minReplicas: 2 })).toEqual(['invalid value: hpa.maxReplicas 1 is below hpa.minReplicas 2'])
    expect(validate({ averageValue: 0 })[0]).toBe(`invalid value: hpa.averageValue 0 is outside 1-${MAX_AVERAGE_VALUE}`)
    expect(validate({ cooldownPeriod: -1 })[0]).toBe('invalid value: hpa.cooldownPeriod -1 is negative')
  })
  it('parses a values.yaml hpa block', () => {
    expect(parseValues('hpa:\n  minReplicas: 0\n  maxReplicas: 2').hpa).toEqual({ minReplicas: 0, maxReplicas: 2 })
    expect(parseValues('hpa:\n  minReplica: 0').errors[0]).toMatch(/not a field/)
  })
})

describe('wake from zero', () => {
  const base = { wakeSeconds: 60, retrySeconds: 20, replySeconds: [6, 20] as [number, number], nginxPods: 4 }
  const sleepy = render({ minReplicas: 0, cooldownPeriod: 1800 })

  it('one message after an nginx restart never wakes the model', () => {
    const res = simulate({ ...base, rendered: sleepy, arrivals: [9 * 3600], retrySeconds: 1e9, nginxRestartAt: 3 * 3600 })
    expect(res.wakes).toBe(0)
    expect(res.uncounted).toBe(1)
  })
  it('the same single message wakes it when nginx has seen errors before', () => {
    const res = simulate({ ...base, rendered: sleepy, arrivals: [9 * 3600], retrySeconds: 1e9, nginxRestartAt: null })
    expect(res.wakes).toBe(1)
  })
  it('the chart default never sleeps and never bounces a message', () => {
    const res = simulate({ ...base, rendered: render({}), arrivals: traffic('office', []), nginxRestartAt: null })
    expect(res.hits.every((h) => h.ok)).toBe(true)
  })
})
