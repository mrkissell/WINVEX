import {parseMineStake} from './amounts.js'
import {isAdmin} from './admins.js'
import {ensure,dashboard} from './management.js'
import {capacity,setupRisk} from './risk.js'
import {parseStake,instantKinds} from './games.js'
import {generator,prepare} from './public/proof.js'
const day=86400000
const real="payout IS NOT NULL AND instr(kind,':')=0"
export const changes=['grantBonus','grantTest','scenario','ban','fundReserve','setRate','setLuck','setRisk','pauseAll']
async function logTable(db){
  await db.prepare('CREATE TABLE IF NOT EXISTS staff_actions(id INTEGER PRIMARY KEY,uid INTEGER,at INTEGER,action TEXT,detail TEXT,status TEXT)').run()
}
export async function logged(db,uid,c,fn){
  if(!changes.includes(c.action))return fn()
  await logTable(db)
  const fields=['target','kind','choice','amount','banned','rate','enabled','chance','reserve','mines','crash','quick']
  const detail=JSON.stringify(Object.fromEntries(fields.filter(k=>k in c).map(k=>[k,c[k]]))).slice(0,1500)
  const id=(await db.prepare("INSERT INTO staff_actions(uid,at,action,detail,status) VALUES(?,?,?,?, 'pending') RETURNING id").bind(uid,Date.now(),c.action,detail).first()).id
  const result=await fn()
  await db.prepare('UPDATE staff_actions SET status=? WHERE id=?').bind(result.error?'rejected':'ok',id).run()
  return result
}
export async function report(db,days){
  await ensure(db);await setupRisk(db);await logTable(db)
  const now=Date.now(),span=[1,7,30].includes(days)?days:7,from=now-span*day,step=span===1?3600000:day
  const query=async(sql,...args)=>(await db.prepare(sql).bind(...args).all()).results
  // Compare by stake volume, not by averaging individual multipliers.
  const windows=await query(`WITH recent AS (
      SELECT stake,payout,started,rowid AS seq FROM winvex_bets WHERE ${real} ORDER BY started DESC,rowid DESC LIMIT 1000
    ), numbered AS (SELECT stake,payout,row_number() OVER (ORDER BY started DESC,seq DESC) AS pos FROM recent),
    sizes(n) AS (VALUES (100),(500),(1000))
    SELECT n,count(pos) rounds,total(stake) stakes,total(payout) payouts
    FROM sizes LEFT JOIN numbered ON pos<=n GROUP BY n ORDER BY n`)
  const daily=await db.prepare(`SELECT count(*) rounds,total(stake) stakes,total(payout) payouts
    FROM winvex_bets WHERE ${real} AND started>=?`).bind(now-day).first()
  const games=await query('SELECT kind,count(*) rounds,total(stake) stakes,total(payout) payouts FROM winvex_bets WHERE '+real+' AND started>=? GROUP BY kind ORDER BY rounds DESC',from)
  const series=await query('SELECT CAST((started-?)/? AS INTEGER) slot,total(stake) stakes,total(payout) payouts FROM winvex_bets WHERE '+real+' AND started>=? GROUP BY 1',from,step,from)
  const flow=await query(`WITH movements AS (
    SELECT json_extract(j.value,'$[1]')*1000 at, cast(json_extract(j.value,'$[0]') AS REAL) credit,0 debit FROM winvex_v2 u,json_each(u.data,'$.receipts') j
    UNION ALL SELECT json_extract(j.value,'$[0]'),0,json_extract(j.value,'$[1]') FROM winvex_v2 u,json_each(u.data,'$.paidArchive') j
    UNION ALL SELECT json_extract(j.value,'$.finished'),0,json_extract(j.value,'$.amount') FROM winvex_v2 u,json_each(u.data,'$.withdrawals') j WHERE json_extract(j.value,'$.status')='paid')
    SELECT CAST((at-?)/? AS INTEGER) slot,sum(credit) credit,sum(debit) debit FROM movements WHERE at>=? GROUP BY 1`,from,step,from)
  const flags=await query(`SELECT uid,count(*) n,'Частые ставки за минуту' reason FROM winvex_bets WHERE started>=? AND instr(kind,':')=0 GROUP BY uid HAVING count(*)>=30
    UNION ALL SELECT uid,count(*),'Неудачные выводы за сутки' FROM winvex_v2 u,json_each(u.data,'$.withdrawals') j WHERE json_extract(j.value,'$.finished')>=? AND json_extract(j.value,'$.status') IN ('empty','rejected') GROUP BY uid HAVING count(*)>=3 LIMIT 30`,now-60000,now-day)
  const logs=await query('SELECT * FROM staff_actions ORDER BY id DESC LIMIT ?',100)
  const r=await capacity(db)
  return {games,series,flow,from,step,span,logs,flags,daily,windows,exposure:r.unknown?null:r.exposure,reason:r.reason,wallets:r.wallets,pending:r.pending,balance:r.balance,held:r.held,free:r.free}
}
export async function room(db){
  await ensure(db)
  const flights=(await db.prepare('SELECT id,start,stop FROM crash_flights ORDER BY id DESC LIMIT 13').all()).results
  const now=Date.now(),latest=flights[0]
  if(!latest)return {players:[],history:[]}
  const players=(await db.prepare("SELECT username,stake,payout,multiplier FROM winvex_bets WHERE started=? AND kind='crash' ORDER BY stake DESC LIMIT 50").bind(latest.start).all()).results
  return {id:latest.id,players:players.map(b=>({...b,username:b.username?'@'+b.username.slice(0,3)+'•••':'Игрок'})),history:flights.filter(f=>now>=f.start+100*(Math.min(1000,f.stop)-100)).map(f=>({id:f.id,x:Math.min(f.stop,1000)}))}
}
export async function ownRound(db,uid,id){
  await ensure(db)
  if(typeof id!=='string'||!await db.prepare("SELECT 1 FROM winvex_bets WHERE id=? AND uid=? AND payout IS NOT NULL AND (?=1 OR instr(kind,':')=0)").bind(id,uid,Number(isAdmin(uid))).first())return {error:'Раунд недоступен'}
  const result=await dashboard(db,{action:'audit',bet:id})
  const end=result.events.at(-1)?.detail
  if(end?.flight){
    const f=await db.prepare('SELECT f.*,d.proof FROM crash_flights f JOIN flight_draw d ON d.id=f.id WHERE f.id=?').bind(end.flight).first()
    if(f&&Date.now()>=f.start+100*(Math.min(f.stop,1000)-100))end.proof={...JSON.parse(f.proof),rate:f.rate,stop:f.stop}
  }
  return result
}
export async function beforePlay(s,c,now,ev){
  if(c.action==='personalLimits'){
    const stake=c.stakeLimit===''?0:parseStake(c.stakeLimit),loss=c.lossLimit===''?0:parseStake(c.lossLimit)
    if(s.version!==c.version||(!stake&&c.stakeLimit!=='')||(!loss&&c.lossLimit!==''))return 'Проверьте суммы и обновите данные.'
    s.personal={stake,loss};s.version++
  }
  if(s.game||s.practice?.game||c.test===true)return
  if(!s.nextDraw)s.nextDraw=await prepare()
  if(!['pass','mines','crash',...instantKinds].includes(c.action)||s.version!==c.version)return
  const today=Math.floor((now+18000000)/day)
  if(s.daily?.day!==today)s.daily={day:today,loss:0}
  const amount=c.action==='mines'?parseMineStake(c.stake):parseStake(c.stake)
  if(s.personal?.stake&&BigInt(amount)>BigInt(s.personal.stake))return 'Превышен личный лимит ставки.'
  if(s.personal?.loss&&BigInt(amount)+BigInt(s.daily.loss)>BigInt(s.personal.loss))return 'Ставка превышает остаток дневного лимита проигрышей.'
  if(c.action==='crash')return
  if(c.commit!==s.nextDraw.hash||typeof c.client!=='string'||!/^[-a-zA-Z0-9]{12,80}$/.test(c.client))return 'Обновите WINVEX для проверки розыгрыша. Средства не списаны.'
  ev.proof={...s.nextDraw,client:c.client,kind:c.action}
  ev.rand=await generator(ev.proof)
  s.nextDraw=await prepare()
}
