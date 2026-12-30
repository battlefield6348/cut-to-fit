import { nextLevel, resetLevel, resumeWork, useGame, type Outcome } from '../game/store'
import { copyShareUrl } from './Dialogs'

const COMMENTS = { S: '嚴絲合縫', A: '精湛手藝', B: '相當貼合', C: '還有縫隙', D: '再量一次' }

const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function ResultPanel({ outcome }: { outcome: Outcome }) {
  const { level, doc } = useGame.getState()
  const rows: [string, string][] = [
    ['縫隙面積', `${outcome.gapArea.toFixed(2)} cm²`],
    ['超出放樣圖', `${outcome.excessArea.toFixed(2)} cm²`],
    ['最大邊界偏差', `${(outcome.maxDeviation * 10).toFixed(1)} mm`],
    ...(outcome.seam === null ? [] : [['最大接縫', `${(outcome.seam * 10).toFixed(1)} mm`] as [string, string]]),
    ['材料浪費率', `${outcome.waste.toFixed(1)}%`],
    ['作圖／裁切', `${doc.draws}／${doc.cuts} 次`],
    ['完成時間', time(outcome.seconds)],
  ]
  return (
    <aside className="result" role="dialog" aria-label="評分結果">
      <div className={`grade grade-${outcome.grade}`}>{outcome.grade}</div>
      <p className="fit">{outcome.fit.toFixed(2)}<small>% 契合度</small></p>
      <p className="comment">
        {outcome.jammed ? '卡住了，合不起來' : outcome.installed ? COMMENTS[outcome.grade] : '左右兩片都要放到中間合併'}
        {outcome.record && <em>新紀錄</em>}
      </p>
      {outcome.jammed && <p className="warn">標示處多留了木料，頂住了對方。按「繼續修改」再修一下。</p>}
      <p className="legend"><i className="gap" />縫隙{outcome.jammed && <><i className="contact" />卡住處</>}</p>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="actions">
        <button className="primary" autoFocus onClick={nextLevel}>下一關</button>
        <button onClick={resetLevel}>重試</button>
        <button onClick={resumeWork}>繼續修改</button>
        <button onClick={() => copyShareUrl(level.code)}>分享此關</button>
      </div>
    </aside>
  )
}
