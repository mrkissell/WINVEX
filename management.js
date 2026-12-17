import {normalizeName} from './profiles.js'
import {capacityGuard,guardArgs} from './risk.js'
import {parseStake} from './games.js'
let ready
export async function ensure(db){
  if(ready===db)return
  await db.prepare('CREATE TABLE IF NOT EXISTS winvex_bets(id TEXT PRIMARY KEY,uid INTEGER,username TEXT,kind TEXT,stake INTEGER,mines INTEGER,started INTEGER,payout INTEGER,multiplier INTEGER)').run()
  await db.prepare('CREATE INDEX IF NOT EXISTS bet_time ON winvex_bets(started DESC)').run()
  await db.prepare('CREATE INDEX IF NOT EXISTS personal_bets ON winvex_bets(uid,started)').run()
  ready=db
}
export async function save(db,uid,row,s,event){
  const data=JSON.stringify(s)
  if(data===row.data)return true
  const g=event.round
  let guard=event.start?' AND (SELECT rate FROM winvex_rates WHERE kind=? ORDER BY id DESC LIMIT 1)=?':''
  const params=event.start?[g.kind,g.rtp]:[]
  if(event.risk){
    guard+=capacityGuard
    params.push(...guardArgs(event.risk.revision,event.risk.needed,Date.now()))
  }
  const update=db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?'+guard).bind(data,uid,row.data,...params)
  if(!g)return (await update.run()).meta.changes>0
  await ensure(db)
  const log=db.prepare(`INSERT INTO winvex_bets(id,uid,username,kind,stake,mines,started,payout,multiplier)
    SELECT ?,?,?,?,?,?,?,?,? FROM winvex_v2 WHERE uid=? AND data=?${guard}
    ON CONFLICT(id) DO UPDATE SET payout=excluded.payout,multiplier=excluded.multiplier`)
    .bind(g.id||'legacy-'+uid+'-'+g.start,uid,s.username||'',event.test?'test:'+g.kind:g.kind,g.stake||10000000,g.bombs?.length??null,g.start,event.payout??null,event.x??null,uid,row.data,...params)
  const result=await db.batch([log,update])
  return result[1].meta.changes>0
}
export async function dashboard(db,c,owner){
  await ensure(db)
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
    `SELECT b.uid,coalesce(nullif(b.username,''),json_extract(u.data,'$.username')) username,b.stake,b.kind,b.mines,b.started,b.payout,b.multiplier
     FROM winvex_bets b JOIN winvex_v2 u ON u.uid=b.uid
     WHERE instr(lower(b.username),?) OR instr(lower(json_extract(u.data,'$.username')),?) OR cast(b.uid AS TEXT)=? OR ?=''
     ORDER BY b.started DESC,b.id LIMIT 21 OFFSET ?`:
    `SELECT uid,json_extract(data,'$.username') username,json_extract(data,'$.practice.scenarios.mines') mineMode,json_extract(data,'$.practice.scenarios.crash') crashMode,json_extract(data,'$.practice.score') testScore,json_extract(data,'$.practice.revision') revision,json_extract(data,'$.score') score,json_extract(data,'$.pending.amount') held,json_extract(data,'$.banned') banned
     FROM winvex_v2 WHERE instr(lower(json_extract(data,'$.username')),?) OR cast(uid AS TEXT)=? OR ?=''
     ORDER BY uid LIMIT 21 OFFSET ?`
  const query=db.prepare(sql)
  const {results}=await (bets?query.bind(term,term,term,term,offset):query.bind(term,term,term,offset)).all()
  const counts=await db.prepare("SELECT count(*) n,count(coalesce(json_extract(data,'$.game'),json_extract(data,'$.practice.game'))) active,sum(json_array_length(data,'$.receipts')) payments,sum(json_extract(data,'$.total')) total FROM winvex_v2").first()
  return {rows:results.slice(0,20),more:results.length>20,offset,bets,counts}
}

export async function personalStats(db,uid,now){
  await ensure(db)
  return db.prepare(`SELECT
    coalesce(sum(max(0,stake-payout)),0) losses,
    coalesce(sum(CASE WHEN started>=? THEN max(0,stake-payout) ELSE 0 END),0) week,
    coalesce(sum(payout-stake),0) net,count(*) rounds
    FROM winvex_bets WHERE uid=? AND payout IS NOT NULL AND kind NOT LIKE 'test:%'`)
    .bind(now-604800000,uid).first()
}
