import { describe, expect, it } from 'vitest'
import { intersect } from '../src/geometry/intersections'
import { arcFromBulge, circle, curveLength, flatten, line, nearestOn, pointAt, subCurve, toLocalGeom, transform, type Arc } from '../src/geometry/primitives'
import { area, components, contains, corners, difference, intersection, makeRegion, offset, union } from '../src/geometry/region'
import { dist, toLocal, toWorld, vec } from '../src/geometry/vec'

const square = (x: number, y: number, s: number) => makeRegion([vec(x, y), vec(x + s, y), vec(x + s, y + s), vec(x, y + s)])

describe('交點', () => {
  it('線段與線段', () => {
    const [h] = intersect(line(vec(0, 0), vec(4, 4)), line(vec(0, 4), vec(4, 0)))
    expect(h.p.x).toBeCloseTo(2)
    expect(h.ua).toBeCloseTo(0.5)
    expect(intersect(line(vec(0, 0), vec(1, 0)), line(vec(0, 1), vec(1, 1)))).toEqual([])
    expect(intersect(line(vec(0, 0), vec(1, 1)), line(vec(3, 0), vec(3, 9)))).toEqual([])
  })
  it('直線與圓：相交、相切、相離', () => {
    const c = circle(vec(0, 0), 5)
    expect(intersect(line(vec(-9, 3), vec(9, 3)), c).map((h) => h.p.x).sort((a, b) => a - b)).toEqual([-4, 4])
    expect(intersect(line(vec(-9, 5), vec(9, 5)), c)).toHaveLength(1)
    expect(intersect(line(vec(-9, 6), vec(9, 6)), c)).toHaveLength(0)
  })
  it('圓與圓，且受圓弧範圍限制', () => {
    const hits = intersect(circle(vec(0, 0), 5), circle(vec(6, 0), 5))
    expect(hits.map((h) => h.p.y).sort((a, b) => a - b)[1]).toBeCloseTo(4)
    const half: Arc = { t: 'arc', c: vec(0, 0), r: 5, start: 0, sweep: Math.PI }
    expect(intersect(half, circle(vec(6, 0), 5))).toHaveLength(1)
  })
})

describe('旋轉與圓弧', () => {
  it('任意角度旋轉後可還原', () => {
    for (const deg of [17.3, 43.7, 78.2, 113.6, 157.9, -201.4]) {
      const pose = { pos: vec(3.1, -7.7), rot: (deg * Math.PI) / 180 }
      const p = vec(1.23, 4.56)
      expect(dist(toLocal(pose, toWorld(pose, p)), p)).toBeLessThan(1e-12)
      const arc: Arc = { t: 'arc', c: vec(1, 2), r: 3, start: 0.4, sweep: -2 }
      const back = toLocalGeom(transform(arc, pose), pose)
      expect(dist(pointAt(back, 0.3), pointAt(arc, 0.3))).toBeLessThan(1e-12)
    }
  })
  it('弦高建立的圓弧通過兩端與弧頂', () => {
    for (const s of [0.5, -0.5, 3, -3]) {
      const arc = arcFromBulge(vec(0, 0), vec(4, 0), s) as Arc
      expect(dist(pointAt(arc, 0), vec(0, 0))).toBeLessThan(1e-9)
      expect(dist(pointAt(arc, 1), vec(4, 0))).toBeLessThan(1e-9)
      expect(dist(pointAt(arc, 0.5), vec(2, s))).toBeLessThan(1e-9)
    }
  })
  it('子弧長、最近點與近似誤差', () => {
    const arc: Arc = { t: 'arc', c: vec(0, 0), r: 5, start: 1, sweep: -2 }
    expect(curveLength(subCurve(arc, 0.25, 0.75))).toBeCloseTo(5)
    expect(nearestOn(arc, vec(9, 0)).d).toBeCloseTo(4)
    const pts = flatten(arc)
    for (let i = 1; i < pts.length; i++) {
      const mid = vec((pts[i].x + pts[i - 1].x) / 2, (pts[i].y + pts[i - 1].y) / 2)
      expect(5 - Math.hypot(mid.x, mid.y)).toBeLessThan(0.00101)
    }
  })
})

describe('多邊形', () => {
  it('布林運算與面積', () => {
    const [a, b] = [square(0, 0, 4), square(2, 2, 4)]
    expect(area(intersection(a, b))).toBeCloseTo(4)
    expect(area(union(a, b))).toBeCloseTo(28)
    expect(area(difference(a, b))).toBeCloseTo(12)
    expect(area(offset(a, 1))).toBeCloseTo(36)
  })
  it('孔洞與島嶼分離', () => {
    const ring = difference(square(0, 0, 6), square(1, 1, 4))
    const parts = components(union(ring, square(2, 2, 1)))
    expect(parts.map((p) => Math.round(area(p))).sort((x, y) => x - y)).toEqual([1, 20])
    expect(contains(ring, vec(3, 3))).toBe(false)
    expect(contains(ring, vec(0.5, 3))).toBe(true)
  })
  it('圓的近似不產生轉角', () => {
    expect(corners([flatten(circle(vec(0, 0), 2)).slice(1)])).toHaveLength(0)
    expect(corners(square(0, 0, 1))).toHaveLength(4)
  })
})
