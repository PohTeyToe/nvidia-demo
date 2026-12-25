import { describe, expect, it } from 'vitest'
import { MAX_AVERAGE_VALUE, parseValues, render, validate, type Hpa } from './ccluster'
import { noWaitWords, simulate, traffic } from './sim'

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
  it('keeps big integers exact and enforces the Go field widths', () => {
    expect(parseValues('averageValue: 9007199254740993').errors).toEqual([
      `invalid value: hpa.averageValue 9007199254740993 is outside 1-${MAX_AVERAGE_VALUE}`,
    ])
    expect(parseValues('maxReplicas: 2147483648').errors[0]).toMatch(/int32/)
    expect(parseValues('maxReplicas: 2147483647').errors).toEqual([])
    expect(parseValues('cooldownPeriod: 9007199254740993').errors[0]).toMatch(/int32/)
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
  it('two messages through one fresh nginx pod before a scrape still never wake it', () => {
    // nginx pods restart at 03:00; both land on the same door before Prometheus scrapes
    const one = simulate({ ...base, nginxPods: 1, rendered: sleepy, arrivals: [9 * 3600 + 1, 9 * 3600 + 6], retrySeconds: 1e9, nginxRestartAt: 3 * 3600 })
    expect(one.wakes).toBe(0)
  })
  it('a second message after the first was scraped wakes it', () => {
    const one = simulate({ ...base, nginxPods: 1, rendered: sleepy, arrivals: [9 * 3600 + 1, 9 * 3600 + 120], retrySeconds: 1e9, nginxRestartAt: 3 * 3600 })
    expect(one.wakes).toBe(1)
  })
  it('lists people who hit an error in the order they wrote, not the order they were served', () => {
    // the model is ready at 09:01:30, when the second person retries; the first retries at 09:01:40
    const res = simulate({ ...base, nginxPods: 1, rendered: sleepy, arrivals: [9 * 3600, 9 * 3600 + 10], nginxRestartAt: null })
    expect(res.turned.map((w) => w.t)).toEqual([9 * 3600, 9 * 3600 + 10])
  })
  it('maxReplicas 0 never starts a copy', () => {
    const res = simulate({ ...base, rendered: render({ minReplicas: 0, maxReplicas: 0 }), arrivals: [9 * 3600], nginxRestartAt: null })
    expect(res.wakes).toBe(0)
    expect(res.onSeconds).toBe(0)
  })
  it('the chart default never sleeps and never bounces a message', () => {
    const res = simulate({ ...base, rendered: render({}), arrivals: traffic('office', []), nginxRestartAt: null })
    expect(res.hits.every((h) => h.ok)).toBe(true)
  })
  it('says "it never slept" only when it never slept', () => {
    const words = (hpa: Hpa, arrivals: number[]) =>
      noWaitWords(simulate({ ...base, rendered: render(hpa), arrivals, nginxRestartAt: 3 * 3600 }))
    expect(words({ minReplicas: 0 }, [])).toBe('nobody wrote')
    expect(words({ minReplicas: 0, maxReplicas: 0 }, [9 * 3600])).toBe('')
    expect(words({}, [])).toBe('it never slept')
  })
})
