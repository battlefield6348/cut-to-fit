import { curvesOf, flatten, tangentAt } from '../geometry/primitives'
import { area, components, difference, intersection, offset, simplify, strip, type Region } from '../geometry/region'
import { add, scale, type Vec } from '../geometry/vec'
import { splitByRegion, type Doc, type Piece, type Stroke } from './drawing'

/** 分割用的極細鋸縫；裁切後會補回，不影響成品尺寸。 */
const KERF = 0.004
/** 線端延伸量，吸收未完全畫到邊緣的微小空隙。 */
const OVERCUT = 0.04
const MIN_FACE = 0.01
/** 斜接上限，足以還原約 12° 以上的尖角。 */
const SHARP = 10

export interface Face { pieceId: number; region: Region; keep: boolean }

/** 依正式裁切線將材料分割成數個區域；線條未能分割材料時回傳空陣列。 */
export function computeFaces(piece: Piece): Face[] {
  const cuts = piece.strokes.filter((s) => s.kind === 'cut' && s.geom.t !== 'mark')
  if (!cuts.length) return []
  const kerf = strip(cuts.map(extended), KERF)
  const parts = components(difference(piece.region, kerf)).filter((r) => area(r) > MIN_FACE)
  if (parts.length < 2) return []
  // 外擴 3/4、內縮 1/4 鋸縫：補回半個鋸縫，同時封閉未切穿的細縫
  const restore = (r: Region) => simplify(intersection(offset(offset(r, KERF * 0.75, SHARP), -KERF * 0.25, SHARP), piece.region), 1e-4)
  return parts.map((r) => ({ pieceId: piece.id, region: restore(r), keep: false }))
}

function extended({ geom }: Stroke): Vec[] {
  const pts = flatten(geom)
  const curves = curvesOf(geom)
  const [first, last] = [curves[0], curves[curves.length - 1]]
  return [add(pts[0], scale(tangentAt(first, 0), -OVERCUT)), ...pts, add(pts[pts.length - 1], scale(tangentAt(last, 1), OVERCUT))]
}

/** 執行裁切：保留的每個區域成為獨立材料，其餘移除。 */
export function applyCut(doc: Doc, faces: Face[]): Doc {
  let nextId = doc.nextId
  const pieces = doc.pieces.flatMap((piece) => {
    const mine = faces.filter((f) => f.pieceId === piece.id)
    if (!mine.length) return [piece]
    return mine.filter((f) => f.keep).map((f): Piece => ({
      ...piece,
      id: nextId++,
      region: f.region,
      strokes: piece.strokes
        .filter((s) => s.kind === 'aux')
        .flatMap((s) => splitByRegion(s.geom, f.region).inside.map((geom) => ({ ...s, id: nextId++, geom }))),
    }))
  })
  return { ...doc, pieces, nextId, cuts: doc.cuts + 1 }
}
