import type { ReactNode } from 'react'
import { drawFullCircle } from '../game/controller'
import {
  beginCut, cancelCut, canConfirmCut, canMerge, clearDrawing, confirmCut, merge, redo, resetView, selectTool, setCompassMode, setPencilMode, submit, undo, useGame,
  type CompassMode, type PencilMode, type Tool,
} from '../game/store'
import { icons } from './icons'

const TOOLS: { id: Tool; label: string; key: string }[] = [
  { id: 'hand', label: '移動', key: '1' },
  { id: 'ruler', label: '直尺', key: '2' },
  { id: 'compass', label: '圓規', key: '3' },
  { id: 'pencil', label: '鉛筆', key: '4' },
]

const COMPASS_MODES: Record<CompassMode, [label: string, hint: string]> = {
  open: ['開口', '拖曳綠圈針腳移動圓規，拖曳紅圈筆腳調整開口'],
  arc: ['畫弧', '從圓周任一處拖曳畫弧；移動圓規時開口不變'],
  trace: ['輪廓轉印', '針腳放在放樣圖的線上，拖曳筆腳沿輪廓移動'],
}
const PENCIL_MODES: Record<PencilMode, [label: string, hint: string]> = {
  aux: ['輔助線', '沿直尺邊緣拖曳畫直線，點一下標記定位點'],
  cut: ['裁切線', '畫下的線直接作為正式裁切線'],
  assign: ['指定裁切', '點選已畫好的線段作為裁切線，再點一次取消'],
  erase: ['橡皮擦', '點選要擦掉的線'],
}

function Modes<T extends string>({ label, modes, value, onPick }: { label: string; modes: Record<T, [string, string]>; value: T; onPick: (m: T) => void }) {
  return (
    <div className="modes" role="group" aria-label={label}>
      {(Object.keys(modes) as T[]).map((m) => (
        <button key={m} aria-pressed={m === value} onClick={() => onPick(m)}>{modes[m][0]}</button>
      ))}
    </div>
  )
}

function ContextBar() {
  const { tool, pencilMode, compassMode, faces, outcome, merging, level, doc } = useGame()
  if (merging) return <Context hint="合併中…" />
  if (outcome) return <Context hint="紅色為缺口，藍色為多餘材料；可拖曳與縮放檢視細節" />
  if (faces) {
    return (
      <Context hint="點選要保留的區域（綠色），其餘將移除">
        <button onClick={cancelCut}>取消</button>
        <button className="primary" disabled={!canConfirmCut(faces)} onClick={confirmCut}>確認裁切</button>
      </Context>
    )
  }
  switch (tool) {
    case 'hand':
      if (canMerge({ level, doc })) {
        return (
          <Context hint="兩片都切過了：合併看看接縫，也可以繼續修或自己拖到中間">
            <button className="primary" onClick={merge}>合併</button>
            <button onClick={resetView}>重置視野</button>
          </Context>
        )
      }
      return (
        <Context hint="拖曳材料移動，點選後可用上方圓鈕旋轉；拖曳空白處平移">
          <button onClick={resetView}>重置視野</button>
          <button onClick={clearDrawing}>清除畫線</button>
        </Context>
      )
    case 'ruler':
      return <Context hint="拖曳尺身移動，角度不變；拖曳兩端黃銅鈕旋轉" />
    case 'compass':
      return (
        <Context hint={COMPASS_MODES[compassMode][1]}>
          <Modes label="圓規模式" modes={COMPASS_MODES} value={compassMode} onPick={setCompassMode} />
          <button onClick={drawFullCircle}>畫整圓</button>
        </Context>
      )
    case 'pencil':
      return (
        <Context hint={PENCIL_MODES[pencilMode][1]}>
          <Modes label="鉛筆模式" modes={PENCIL_MODES} value={pencilMode} onPick={setPencilMode} />
        </Context>
      )
  }
}

const Context = ({ hint, children }: { hint: string; children?: ReactNode }) => (
  <div className="context"><p>{hint}</p>{children}</div>
)

export function Toolbar() {
  const { tool, past, future, faces, outcome, merging } = useGame()
  const locked = merging || faces !== null || outcome !== null
  return (
    <footer className="dock">
      <ContextBar />
      <div className="toolbar" role="toolbar" aria-label="工具列">
        <button className="square" disabled={locked || !past.length} onClick={undo} aria-label="復原" title="復原 (Ctrl+Z)">{icons.undo}</button>
        <button className="square" disabled={locked || !future.length} onClick={redo} aria-label="重做" title="重做 (Ctrl+Y)">{icons.redo}</button>
        <span className="divider" />
        {TOOLS.map((t) => (
          <button key={t.id} className="tool" disabled={locked} aria-pressed={tool === t.id} onClick={() => selectTool(t.id)} title={`${t.label} (${t.key})`}>
            {icons[t.id]}<span>{t.label}</span>
          </button>
        ))}
        <span className="divider" />
        <button className="tool cut" disabled={locked} onClick={beginCut}>{icons.cut}<span>裁切</span></button>
        <button className="tool submit" disabled={locked} onClick={submit}>{icons.check}<span>提交</span></button>
      </div>
    </footer>
  )
}
