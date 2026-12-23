import {isAdmin} from './admins.js'
import {pack} from './amounts.js'
import {normalizeName} from './profiles.js'
import {revisionGuard} from './risk.js'
import {parseStake} from './games.js'
let ready
export async function ensure(db){
  if(ready===db)return
  await db.prepare('CREATE TABLE IF NOT EXISTS winvex_bets(id TEXT PRIMARY KEY,uid INTEGER,username TEXT,kind TEXT,stake INTEGER,mines INTEGER,started INTEGER,payout INTEGER,multiplier INTEGER)').run()
  await db.prepare('CREATE INDEX IF NOT EXISTS bet_time ON winvex_bets(started DESC)').run()
  await db.prepare('CREATE INDEX IF NOT EXISTS personal_bets ON winvex_bets(uid,started)').run()
  await db.prepare('CREATE TABLE IF NOT EXISTS round_events(seq INTEGER PRIMARY KEY,bet TEXT NOT NULL,uid INTEGER NOT NULL,at INTEGER NOT NULL,detail TEXT NOT NULL)').run()
  await db.prepare('CREATE INDEX IF NOT EXISTS round_lookup ON round_events(bet,seq)').run()
  ready=db
}
export async function save(db,uid,row,s,event){
  if(event.payout!=null&&!event.test&&!event.round?.bonus){
    const day=Math.floor(((event.at||Date.now())+18000000)/86400000)
    if(s.daily?.day!==day)s.daily={day,loss:0}
    const loss=BigInt(event.round.stake)-BigInt(event.payout)
    if(loss>0n)s.daily.loss=pack(BigInt(s.daily.loss)+loss)
  }
  const data=JSON.stringify(s)
  if(data===row.data)return true
  const before=JSON.parse(row.data)
  const active=before.game||before.practice?.game
  const move=!event.round&&['pass','mines'].includes(active?.kind)&&s.version!==before.version&&
    (s.game||s.practice?.game)?.opened?.length>active.opened.length
  const g=event.round||(move?(s.game||s.practice.game):null)
  const checkRate=g?.kind!=='pass'&&event.start&&!g?.flightId
  let guard=checkRate?' AND (SELECT rate FROM winvex_rates WHERE kind=? ORDER BY id DESC LIMIT 1)=?':''
  const params=checkRate?[g.kind,g.rtp]:[]
  if(event.checkLuck){
    guard+=' AND (SELECT chance FROM real_mines_luck WHERE id=1 AND enabled=1) IS ?'
    params.push(g.luck??null)
    if(event.luckRevision!=null){
      guard+=' AND (SELECT revision FROM real_mines_luck WHERE id=1)=?'
      params.push(event.luckRevision)
    }
  }
  if(event.start&&g.flightId){
    guard+=" AND CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)<?"
    params.push(g.start)
  }
  if(event.risk){
    guard+=revisionGuard
    params.push(event.risk.revision)
  }
  const update=db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?'+guard).bind(data,uid,row.data,...params)
  if(!g)return (await update.run()).meta.changes>0
  await ensure(db)
  const test=!!event.test||!!(move&&before.practice?.game)
  const bank=v=>g.bonus?(v===before?v.prizes[0].left:(s.bonusHistory?.[0]?.finished===event.at?s.bonusHistory[0].left:s.prizes?.[0]?.left||0)):test?v.practice?.score||0:v.score
  const closed=event.payout!=null
  const audit={action:['view','settle','open','cash','mines','crash','plinko','number','darts'].includes(event.action)?event.action:(move?'open':event.start?'start':'finish'),
    version:s.version,before:bank(before),after:bank(s),test,stake:g.stake,kind:g.kind,
    flight:g.flightId,auto:g.auto,ceiling:g.ceiling,steps:g.steps,rate:g.rtp,
    width:g.width,opened:g.opened,cell:event.cell,scenario:g.scenario,bonus:g.luck,firstChance:g.firstChance,protectedFirst:g.protectedFirst,
    ...(closed?{proof:g.proof,outcome:s.lastRound,bombs:g.bombs,payout:event.payout}:{}),
    ...(closed&&g.kind==='crash'?{elapsed:Math.max(0,(event.at||Date.now())-g.start)}:{})}
  const journal=db.prepare(`INSERT INTO round_events(bet,uid,at,detail)
    SELECT ?,?,?,? FROM winvex_v2 WHERE uid=? AND data=?${guard}`)
    .bind(g.id||'legacy-'+uid+'-'+g.start,uid,event.at||Date.now(),JSON.stringify(audit),uid,row.data,...params)
  const log=db.prepare(`INSERT INTO winvex_bets(id,uid,username,kind,stake,mines,started,payout,multiplier)
    SELECT ?,?,?,?,?,?,?,?,? FROM winvex_v2 WHERE uid=? AND data=?${guard}
    ON CONFLICT(id) DO UPDATE SET payout=excluded.payout,multiplier=excluded.multiplier`)
    .bind(g.id||'legacy-'+uid+'-'+g.start,uid,s.username||'',test?'test:'+g.kind:g.bonus?'bonus:'+g.kind:g.kind,g.stake||10000000,g.bombs?.length??null,g.start,event.payout??null,event.x??null,uid,row.data,...params)
  const result=await db.batch(move?[journal,update]:[journal,log,update])
  return result.at(-1).meta.changes>0
}
// D1 cannot return oversized SQLite integers as JS numbers. Large values
// are already recorded as decimal strings in the atomic round journal.
export const betAmounts=['stake','payout'].map(k=>`CASE WHEN b.${k}>9007199254740991
  THEN coalesce((SELECT json_extract(detail,'$.${k}') FROM round_events WHERE bet=b.id ORDER BY seq DESC LIMIT 1),
  cast(b.${k} AS TEXT)) ELSE b.${k} END AS ${k}`).join(',')
export async function dashboard(db,c,owner){
  await ensure(db)
  if(c.action==='audit'){
    if(typeof c.bet!=='string'||c.bet.length>120)return {error:'Укажите ID раунда.'}
    const bet=await db.prepare(`SELECT id,uid,username,kind,mines,started,multiplier,${betAmounts} FROM winvex_bets b WHERE id=?`).bind(c.bet).first()
    if(!bet)return {error:'Раунд не найден.'}
    const {results}=await db.prepare('SELECT seq,at,detail FROM round_events WHERE bet=? ORDER BY seq').bind(c.bet).all()
    const events=results.map(e=>({...e,detail:JSON.parse(e.detail)}))
    return {bet,events}
  }
  if(c.action==='scenario'){
    const choices=c.kind==='mines'?['normal','safe','bomb']:c.kind==='crash'?['normal','120','200','500']:[]
    if(!Number.isSafeInteger(c.target)||!choices.includes(c.choice))return {error:'Проверьте сценарий.'}
    const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(c.target).first()
    if(!row)return {error:'Игрок не найден.'}
    const s=JSON.parse(row.data)
    const bank=s.practice??={score:0}
    bank.scenarios??={}
    bank.scenarios[c.kind]=c.choice
    const write=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(s),c.target,row.data).run()
    if(!write.meta.changes)return {error:'Игрок обновил данные. Повторите выбор.'}
  }
  if(c.action==='grantBonus'){
    const amount=parseStake(c.amount)
    if(!Number.isSafeInteger(c.target)||!Number.isSafeInteger(c.revision)||!amount||!Number.isSafeInteger(amount*2))
      return {error:'Проверьте получателя и сумму бонуса.'}
    const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(c.target).first()
    if(!row)return {error:'Игрок не найден.'}
    const player=JSON.parse(row.data)
    if((player.giftRevision??0)!==c.revision)return {error:'Бонусы изменились. Обновите список игроков.'}
    player.giftRevision=c.revision+1
    const at=Math.max(Date.now(),(player.lastGiftAt||0)+1,(player.joined||0)+1)
    player.lastGiftAt=at
    player.prizes??=[]
    player.prizes.push({period:'gift',at,amount,left:amount})
    const update=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(player),c.target,row.data).run()
    if(!update.meta.changes)return {error:'Данные изменились. Обновите список игроков.'}
  }
  if(c.action==='grantTest'){
    const amount=parseStake(c.amount)
    if(!Number.isSafeInteger(c.target)||!amount||!Number.isSafeInteger(c.revision))return {error:'Проверьте сумму тестовых FC.'}
    const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(c.target).first()
    if(!row)return {error:'Игрок не найден.'}
    const s=JSON.parse(row.data)
    const bank=s.practice??={score:0}
    if(bank.game)return {error:'Дождитесь окончания тестового раунда.'}
    if(c.revision!==(bank.revision||0))return {error:'Список устарел. Обновите игроков.'}
    if(!Number.isSafeInteger(bank.score+amount))return {error:'Слишком большая сумма.'}
    bank.score+=amount
    bank.revision=c.revision+1
    bank.lastGrant={amount,at:Date.now()}
    const write=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(s),c.target,row.data).run()
    if(!write.meta.changes)return {error:'Данные изменились. Обновите список.'}
  }
  if(c.action==='ban'){
    if(!Number.isSafeInteger(c.target)||c.target===owner||typeof c.banned!=='boolean')return {error:'Недопустимый пользователь'}
    const result=await db.prepare("UPDATE winvex_v2 SET data=json_set(data,'$.banned',json(?)) WHERE uid=?").bind(String(c.banned),c.target).run()
    if(!result.meta.changes)return {error:'Игрок не найден'}
  }
  const term=normalizeName(c.search)
  const offset=Number.isSafeInteger(c.offset)&&c.offset>=0?c.offset:0
  const bets=c.section==='bets'
  const sql=bets?
    `SELECT b.id,b.uid,coalesce(nullif(b.username,''),json_extract(u.data,'$.username')) username,${betAmounts},b.kind,b.mines,b.started,b.multiplier
     FROM winvex_bets b JOIN winvex_v2 u ON u.uid=b.uid
     WHERE instr(lower(b.username),?) OR instr(lower(json_extract(u.data,'$.username')),?) OR cast(b.uid AS TEXT)=? OR b.id=? OR ?=''
     ORDER BY b.started DESC,b.id LIMIT 21 OFFSET ?`:
    `SELECT uid,json_extract(data,'$.username') username,json_extract(data,'$.practice.scenarios.mines') mineMode,json_extract(data,'$.practice.scenarios.crash') crashMode,json_extract(data,'$.practice.score') testScore,coalesce(json_extract(data,'$.giftRevision'),0) giftRevision,json_array_length(data,'$.prizes') giftCount,json_extract(data,'$.prizes[0].left') bonusScore,json_extract(data,'$.practice.revision') revision,json_extract(data,'$.score') score,json_extract(data,'$.pending.amount') held,json_extract(data,'$.banned') banned
     FROM winvex_v2 WHERE instr(lower(json_extract(data,'$.username')),?) OR cast(uid AS TEXT)=? OR ?=''
     ORDER BY uid LIMIT 21 OFFSET ?`
  const query=db.prepare(sql)
  const {results}=await (bets?query.bind(term,term,term,term,term,offset):query.bind(term,term,term,offset)).all()
  const counts=await db.prepare("SELECT count(*) n,count(coalesce(json_extract(data,'$.game'),json_extract(data,'$.practice.game'))) active,sum(json_array_length(data,'$.receipts')) payments,sum(json_extract(data,'$.total')) total FROM winvex_v2").first()
  return {rows:results.slice(0,20),more:results.length>20,offset,bets,counts}
}

export async function personalStats(db,uid,now){
  await ensure(db)
  return db.prepare(`SELECT
    coalesce(total(max(0,stake-payout)),0) losses,
    coalesce(total(CASE WHEN started>=? THEN max(0,stake-payout) ELSE 0 END),0) week,
    coalesce(total(payout-stake),0) net,count(*) rounds
    FROM winvex_bets WHERE uid=? AND payout IS NOT NULL AND instr(kind,':')=0`)
    .bind(now-604800000,uid).first()
}

const real="payout IS NOT NULL AND instr(kind,':')=0"
export async function overview(db,uid,now){
  const stats=await personalStats(db,uid,now)
  const midnight=Math.floor((now+10800000)/86400000)*86400000-10800000
  const {results:days}=await db.prepare(`SELECT
    CASE WHEN started>=? THEN 1 ELSE 0 END today,
    count(*) rounds,total(payout-stake) net,sum(payout>stake) wins
    FROM winvex_bets WHERE uid=? AND ${real} AND started>=? GROUP BY 1`).bind(midnight,uid,now-604800000).all()
  const period=rows=>rows.reduce((a,d)=>({rounds:a.rounds+d.rounds,net:a.net+d.net,wins:a.wins+d.wins}),{rounds:0,net:0,wins:0})
  const {results:popular}=await db.prepare(`SELECT kind,count(*) rounds FROM winvex_bets
    WHERE ${real} AND kind!='ladder' AND started>=? GROUP BY kind ORDER BY rounds DESC,kind LIMIT 5`).bind(now-604800000).all()
  const {results:history}=await db.prepare(`SELECT id,kind,started,${betAmounts} FROM winvex_bets b
    WHERE uid=? AND ${real} ORDER BY started DESC,id DESC LIMIT 20`).bind(uid).all()
  return {stats,today:period(days.filter(d=>d.today)),seven:period(days),popular,history}
}
export async function leaders(db,uid,c,now){
  await ensure(db)
  const since=({day:86400000,week:604800000,month:2592000000})[c.period]
  if(!Number.isInteger(since))return {error:'Выберите период.'}
  const metric=c.metric==='wins'?'sum(payout>stake)':'cast(max(payout-stake) AS REAL)'
  const {results}=await db.prepare(`SELECT uid,max(username) nickname,${metric} value FROM winvex_bets
    WHERE ${real} AND started>=? GROUP BY uid HAVING total(payout-stake)>0 ORDER BY value DESC,uid`).bind(now-since).all()
  return {rows:results.filter(r=>!isAdmin(r.uid)).slice(0,10).map(r=>({me:r.uid===uid,name:r.nickname?'@'+r.nickname.slice(0,3)+'•••':'Игрок',value:r.value}))}
}
