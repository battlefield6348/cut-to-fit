import type { ReactNode } from 'react'
import { drawFullCircle } from '../game/controller'
import {
  beginCut, cancelCut, canConfirmCut, clearDrawing, confirmCut, redo, resetView, selectTool, setCompassMode, setPencilMode, submit, undo, useGame,
  type CompassMode, type PencilMode, type Tool,
} from '../game/store'
import { icons } from './icons'

const TOOLS: { id: Exclude<Tool, 'hand'>; label: string; key: string }[] = [
  { id: 'ruler', label: '直尺', key: '2' },
  { id: 'compass', label: '圓規', key: '3' },
  { id: 'pencil', label: '鉛筆', key: '4' },
]

const COMPASS_MODES: Record<CompassMode, [label: string, hint: string]> = {
  arc: ['畫弧', '綠圈移動、紅圈調開口、黃鈕畫弧'],
  trace: ['輪廓轉印', '針腳放在放樣圖線上，拖曳黃鈕描形'],
}
const PENCIL_MODES: Record<PencilMode, [label: string, hint: string]> = {
  aux: ['輔助線', '徒手畫線，點一下標記定位點'],
  cut: ['裁切線', '畫下的線直接作為正式裁切線'],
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
  const { tool, pencilMode, compassMode, faces, outcome, merging } = useGame()
  if (merging) return <Context hint="合併中…" />
  if (outcome) return <Context hint="紅色為縫隙，橘色為卡住的地方；可拖曳與縮放檢視" />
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
      return (
        <Context hint="拖木條移動、拖圓鈕旋轉；點畫好的線設為裁切線">
          <button onClick={resetView}>重置視野</button>
          <button onClick={clearDrawing}>清除畫線</button>
        </Context>
      )
    case 'ruler':
      return <Context hint="拖尺邊畫線，拖尺身移動，拖兩端銅鈕旋轉" />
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
          <button key={t.id} className="tool" disabled={locked} aria-pressed={tool === t.id} onClick={() => selectTool(t.id === 'pencil' && tool === 'pencil' ? 'hand' : t.id)} title={`${t.label} (${t.key})`}>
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
