import {UNIT,parseStake,mineQuote,boundedRound} from './games.js'

const quickDefault={enabled:false,stake:UNIT,payout:12*UNIT}
const defaults={reserve:10*UNIT,crash:{enabled:false,stake:UNIT,payout:3*UNIT},mines:{enabled:false,stake:UNIT,payout:3*UNIT}}
let initialized
export async function setupRisk(db){
  if(initialized===db)return
  await db.prepare('CREATE TABLE IF NOT EXISTS winvex_limits(id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, config TEXT NOT NULL)').run()
  await db.prepare('INSERT OR IGNORE INTO winvex_limits VALUES(1,1,?)').bind(JSON.stringify(defaults)).run()
  await db.prepare('CREATE TABLE IF NOT EXISTS winvex_treasury(id INTEGER PRIMARY KEY,balance REAL NOT NULL,hold REAL NOT NULL,stamp INTEGER NOT NULL)').run()
  initialized=db
}

// Read all amounts in micro-FC. A pending payment has already left the player's wallet.
// Do not release a completed payment against a snapshot that could predate it.
const obligations=`SELECT
  coalesce(sum(json_extract(data,'$.score')),0) wallets,
  coalesce(sum(json_extract(data,'$.pending.amount')*1000000),0) pending,
  coalesce(sum(json_extract(data,'$.game.exposure')),0) exposure,
  count(CASE WHEN json_extract(data,'$.game') IS NOT NULL AND json_extract(data,'$.game.exposure') IS NULL THEN 1 END) unknown,
  coalesce(max(json_extract(data,'$.lastPaid')),0) lastPaid
  FROM winvex_v2`
const snapshot=`SELECT a.*,t.stamp,cast(t.balance*1000000 AS INTEGER) balance,
  max(0,cast(t.hold*1000000 AS INTEGER)) held,l.revision,l.config,
  cast(t.balance*1000000 AS INTEGER)-max(0,cast(t.hold*1000000 AS INTEGER))-a.wallets-a.pending-a.exposure-json_extract(l.config,'$.reserve') free
  FROM (${obligations}) a CROSS JOIN winvex_limits l LEFT JOIN winvex_treasury t ON t.id=1 WHERE l.id=1`

// Evaluated inside the same D1 transaction as BOTH the bet log and user write.
export const capacityGuard=` AND EXISTS(SELECT 1 FROM (${snapshot})
  WHERE revision=? AND unknown=0 AND stamp BETWEEN ? AND ? AND stamp>lastPaid+15000 AND free>=?)`
export const guardArgs=(revision,needed,now)=>[revision,now-65000,now+5000,needed]

export function clientLimits(config,revision){
  const {crash,mines,quick=quickDefault}=JSON.parse(config)
  return {revision,crash,mines,quick}
}
export async function capacity(db){
  const row=await db.prepare(snapshot).first()
  const now=Date.now()
  let reason=''
  if(!row.stamp||now-row.stamp>65000||row.stamp>now+5000)reason='Нет свежих данных казны.'
  else if(row.stamp<=row.lastPaid+15000)reason='Ожидается сверка после выплаты.'
  else if(row.unknown)reason='Есть старые раунды без расчёта резерва.'
  else if(row.free<=0)reason='Свободного резерва нет.'
  return {...row,config:{quick:quickDefault,...JSON.parse(row.config)},reason}
}
// A stake releases its own amount from wallet obligations in the same transaction.
export function mineOffer(snapshot,stake,mines,rate,requestedSteps){
  if(snapshot.reason){
    if(snapshot.stamp&&snapshot.stamp<=snapshot.lastPaid+15000&&Date.now()-snapshot.stamp<=65000)
      return {error:'После вывода ждём обновления FoxCoin. Обычно до 40 секунд. Проверим автоматически.'}
    return {error:snapshot.reason+' Приём ставок временно недоступен.'}
  }
  const rule=snapshot.config.mines
  if(!rule.enabled||!Number.isSafeInteger(stake)||stake<=0||stake>rule.stake||
     !Number.isInteger(mines)||mines<1||mines>24||!Number.isInteger(rate)||rate<1||rate>100)
    return {error:'Проверьте ставку, число мин и лимиты игры.'}
  const payout=Math.min(rule.payout,stake+snapshot.free)
  const available=boundedRound('mines',stake,mines,rate,{payout})
  if(available.exposure<=stake)return {error:'Резерва не хватает даже на первый прибыльный шаг. Уменьшите ставку или попробуйте позже.'}
  if(requestedSteps===undefined)return available
  if(!Number.isInteger(requestedSteps)||requestedSteps<1||requestedSteps>available.steps)
    return {error:'Резерв изменился. Проверьте новую автовыплату. FC не списаны.'}
  // Keep the displayed terms even if more capacity becomes available.
  const exposure=mineQuote(25,mines,requestedSteps,rate,stake).payout
  if(exposure<=stake)return {error:'Проверьте условия автовыплаты.'}
  return {steps:requestedSteps,exposure}
}
async function priceLegacy(db){
  const {results}=await db.prepare("SELECT uid,data FROM winvex_v2 WHERE json_extract(data,'$.game') IS NOT NULL AND json_extract(data,'$.game.exposure') IS NULL LIMIT 20").all()
  for(const row of results){
    const g=JSON.parse(row.data).game,stake=g.stake??10*UNIT,size=g.size??16
    const exposure=g.kind==='crash'?10*stake:mineQuote(size,g.bombs.length,size-g.bombs.length,g.rtp??97,stake).payout
    if(Number.isSafeInteger(exposure)&&exposure>=0)
      await db.prepare("UPDATE winvex_v2 SET data=json_set(data,'$.game.exposure',?) WHERE uid=? AND data=?").bind(exposure,row.uid,row.data).run()
  }
}
export async function riskPanel(db,c){
  await setupRisk(db)
  if(c.action==='pauseAll'){
    // Atomically disable only new real bets, independent of the open editor.
    const row=await db.prepare(`UPDATE winvex_limits
      SET config=json_set(config,'$.crash.enabled',json('false'),'$.mines.enabled',json('false'),'$.quick',json_set(coalesce(json_extract(config,'$.quick'),json('{"stake":1000000,"payout":12000000}')),'$.enabled',json('false'))),
          revision=revision+1 WHERE id=1 RETURNING revision,config`).first()
    if(!row)throw Error('Limits unavailable')
    return {paused:true,revision:row.revision,config:JSON.parse(row.config)}
  }
  if(c.action==='setRisk'){
    const config={reserve:parseStake(c.reserve)}
    if(!config.reserve||!Number.isSafeInteger(c.revision))return {error:'Укажите положительный минимальный резерв.'}
    for(const k of (c.quick?['crash','mines','quick']:['crash','mines'])){
      const {stake,payout,enabled}=c[k]||{}
      const rule=config[k]={stake:parseStake(stake),payout:parseStake(payout),enabled}
      if(typeof enabled!=='boolean'||!rule.stake||rule.payout<=rule.stake)
        return {error:'Лимит ставки должен быть положительным, а выплата — больше ставки.'}
    }
    const saved=await db.prepare('UPDATE winvex_limits SET config=?,revision=revision+1 WHERE id=1 AND revision=?').bind(JSON.stringify(config),c.revision).run()
    if(!saved.meta.changes)return {error:'Лимиты уже изменены. Откройте раздел заново.'}
  }
  await priceLegacy(db)
  return {risk:await capacity(db)}
}
