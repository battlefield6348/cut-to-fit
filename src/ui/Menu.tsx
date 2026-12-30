import { startEndless, startFromCode, startLevel, useGame } from '../game/store'
import { DIFFICULTIES, type Difficulty } from '../level/types'
import { SeedForm } from './Dialogs'

const LEVELS = [1, 2, 3, 4, 5] as Difficulty[]

export function Menu() {
  const { best, lastCode, endlessBest } = useGame((s) => s.saved)
  const sCount = (d: Difficulty) => Object.entries(best).filter(([code, b]) => code.startsWith(`${d}-`) && b.grade === 'S').length
  return (
    <main className="menu">
      <h1>Craftometry<span>工匠幾何</span></h1>
      <p className="tagline">幾何 · 畫線 · 裁切 · 契合</p>
      <div className="levels">
        {LEVELS.map((d) => (
          <button key={d} className="level-card" onClick={() => startLevel(d)}>
            <small>LEVEL 0{d}</small>
            <b>{DIFFICULTIES[d].name}</b>
            <span>{DIFFICULTIES[d].hint}</span>
            {sCount(d) > 0 && <em>S 級 × {sCount(d)}</em>}
          </button>
        ))}
      </div>
      <div className="menu-row">
        <button className="primary" onClick={startEndless}>無盡模式{endlessBest > 0 && <small>最佳第 {endlessBest} 關</small>}</button>
        {lastCode && <button onClick={() => startFromCode(lastCode)}>重玩上一關<small>{lastCode}</small></button>}
      </div>
      <SeedForm />
    </main>
  )
}
