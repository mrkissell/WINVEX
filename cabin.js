import {prepareCare,activity,vitals} from './care.js'
import {boundary} from './league.js'
import {isAdmin,OWNER} from './admins.js'
import {setupRisk,snapshot} from './risk.js'
const levels=[2,5,10,15,20,25,30],defaultAwards=[2,5,10,15,25,35,50,100,50,25]
const weekMs=604800000
let ready
async function setup(db){
 if(ready===db)return
 await setupRisk(db)
 const sql=[
 'CREATE TABLE IF NOT EXISTS cabins(uid INTEGER PRIMARY KEY, key TEXT UNIQUE, data TEXT NOT NULL, public INTEGER DEFAULT 0)',
 'CREATE TABLE IF NOT EXISTS cabin_votes(week INTEGER,voter INTEGER,host INTEGER,at INTEGER,PRIMARY KEY(week,voter))',
 'CREATE TABLE IF NOT EXISTS cabin_config(id INTEGER PRIMARY KEY,enabled INTEGER,budget INTEGER,amounts TEXT,rev INTEGER)',
 "INSERT OR IGNORE INTO cabin_config VALUES(1,1,5000,'["+defaultAwards.join(',')+"]',1)",
 'CREATE TABLE IF NOT EXISTS cabin_rewards(uid INTEGER,reason TEXT,amount INTEGER,earned INTEGER,paid INTEGER,PRIMARY KEY(uid,reason))',
 'CREATE INDEX IF NOT EXISTS cabin_queue ON cabin_rewards(paid,earned)',
 `CREATE TRIGGER IF NOT EXISTS cabin_credit AFTER UPDATE OF paid ON cabin_rewards
 WHEN OLD.paid IS NULL AND NEW.paid IS NOT NULL BEGIN
 UPDATE winvex_v2 SET data=json_set(data,'$.score',json_extract(data,'$.score')+NEW.amount*1000000,'$.version',coalesce(json_extract(data,'$.version'),0)+1) WHERE uid=NEW.uid;
 END`]
 await db.batch(sql.map(s=>db.prepare(s)))
 ready=db
}
const level=h=>Math.min(30,1+Math.floor(h.xp/100))
const tier=(h,i)=>[1,1,2,5,10,15,20,25,30][i]<=level(h)
const rankSql=`SELECT host,count(*) votes FROM cabin_votes WHERE week=? GROUP BY host ORDER BY votes DESC,max(at),host LIMIT 3`
async function pay(db,now){
 const first=await db.prepare("SELECT r.uid,r.reason FROM cabin_rewards r JOIN winvex_v2 u ON u.uid=r.uid WHERE paid IS NULL AND coalesce(json_extract(u.data,'$.banned'),0)=0 AND amount<=(SELECT budget-coalesce((SELECT sum(amount) FROM cabin_rewards WHERE paid IS NOT NULL),0) FROM cabin_config WHERE enabled=1) ORDER BY earned,r.rowid LIMIT 5").all()
 for(const r of first.results){
  await db.prepare(`UPDATE cabin_rewards SET paid=? WHERE uid=? AND reason=? AND paid IS NULL AND
    amount <= (SELECT budget-coalesce((SELECT sum(amount) FROM cabin_rewards WHERE paid IS NOT NULL),0) FROM cabin_config WHERE enabled=1)
    AND EXISTS(SELECT 1 FROM winvex_v2 WHERE uid=cabin_rewards.uid AND coalesce(json_extract(data,'$.banned'),0)=0 AND typeof(json_extract(data,'$.score'))='integer' AND json_extract(data,'$.score')<=9007199254740991-amount*1000000)
    AND EXISTS(SELECT 1 FROM (${snapshot}) WHERE unknown=0 AND stamp BETWEEN ? AND ? AND stamp>lastPaid+15000 AND free>=cabin_rewards.amount*1000000)`).bind(now,r.uid,r.reason,now-65000,now+5000).run()
 }
}
export async function cabinTick(db,now){
 if(!await db.prepare("SELECT name FROM sqlite_master WHERE name='cabin_config'").first())return
 const week=boundary(now,true)
 const config=await db.prepare('SELECT * FROM cabin_config').first()

 const amounts=JSON.parse(config.amounts)
 const wins=(await db.prepare(rankSql).bind(week-weekMs).all()).results
 for(const [i,w] of wins.entries()){
  if(!isAdmin(w.host))await db.prepare('INSERT OR IGNORE INTO cabin_rewards(uid,reason,amount,earned) VALUES(?,?,?,?)').bind(w.host,'week-'+week+'-'+(i+1),amounts[7+i],week).run()
 }
 await pay(db,now)
}
export async function cabin(db,uid,c,now=Date.now()){
 await setup(db)
 const q=(sql,...args)=>db.prepare(sql).bind(...args)
 const day=boundary(now),week=boundary(now,true)
 const account=await q("SELECT json_extract(data,'$.banned') banned,json_extract(data,'$.joined') joined FROM winvex_v2 WHERE uid=?",uid).first()
 if(!account||account.banned)return {error:'Домик недоступен'}
 const config=await db.prepare('SELECT * FROM cabin_config').first()
 const amounts=JSON.parse(config.amounts)
 if(c.op==='settings'){
  if(uid!==OWNER)return {error:'Только для владельца'}
  if(typeof c.enabled!=='boolean'||!Number.isSafeInteger(c.budget)||c.budget<0||c.budget>100000000||!Array.isArray(c.amounts)||c.amounts.length!==10||!c.amounts.every(n=>Number.isSafeInteger(n)&&n>0&&n<=1000000))return {error:'Проверьте суммы в целых FC'}
  const result=await q('UPDATE cabin_config SET budget=?,enabled=?,amounts=?,rev=rev+1 WHERE rev=? AND ? >= coalesce((SELECT sum(amount) FROM cabin_rewards WHERE paid IS NOT NULL),0)',c.budget,+c.enabled,JSON.stringify(c.amounts),c.rev,c.budget).run()
  if(!result.meta.changes)return {error:'Проверьте уже выданную сумму и обновите настройки'}
  return {ok:true}
 }
 const initial={xp:0,cones:0,day,tasks:[],light:0,pet:0,rug:0,snow:true,owned:[]}
 await q('INSERT OR IGNORE INTO cabins(uid,key,data) VALUES(?,?,?)',uid,crypto.randomUUID(),JSON.stringify(initial)).run()
 const row=await q('SELECT * FROM cabins WHERE uid=?',uid).first()
 const h=JSON.parse(row.data)
 prepareCare(h,day,now)
 const trophies=(await q("SELECT reason FROM cabin_rewards WHERE uid=? AND reason LIKE 'week-%'",uid).all()).results
 const fresh=trophies.filter(t=>!(h.trophies||[]).includes(t.reason))
 if(fresh.length){
  h.trophies??=[]
  for(const {reason} of fresh){
   const place=Number(reason.slice(-1))
   h.trophies.push(reason)
   h.cones+=[0,1000,500][place-1]
   const gift=['pet9','rug9','light9'][place-1]
   if(!h.owned.includes(gift))h.owned.push(gift)
  }
  const saved=await q('UPDATE cabins SET data=? WHERE uid=? AND data=?',JSON.stringify(h),uid,row.data).run()
  if(!saved.meta.changes)return {error:'Обновите домик'}
  row.data=JSON.stringify(h)
 }
 let visible=row.public
 let result={}
 if(c.op==='task')return {error:'Обновите домик и выполните задание'}
 if(['start','finish','name','sleep','play','stroke'].includes(c.op)){
  result=activity(h,c,now)
  if(result.error)return result
 }else if(c.op==='decor'){
  if(!['light','pet','rug'].includes(c.slot)||!Number.isInteger(c.item)||(!tier(h,c.item)&&!h.owned.includes(c.slot+c.item)))return {error:'Предмет пока закрыт'}
  const key=c.slot+c.item,cost=c.item*25
  if(c.item&&!h.owned.includes(key)){
   if(h.cones<cost)return {error:'Недостаточно шишек'}
   h.cones-=cost;h.owned.push(key)
  }
  if(h[c.slot]===c.item)return {error:'Этот предмет уже выбран'}
  h[c.slot]=c.item
  if(c.slot!=='pet')result.task=3
 }else if(c.op==='snow')h.snow=!!c.on
 else if(c.op==='share')visible=+!!c.on
 else if(c.op==='vote'){
  const target=await q('SELECT uid FROM cabins WHERE key=? AND public=1',c.key).first()
  if(!target||target.uid===uid||isAdmin(uid)||isAdmin(target.uid)||level(h)<2||!account.joined||now-account.joined<86400000)return {error:'Голосование доступно со второго уровня через сутки после регистрации. Нельзя голосовать за свой домик или администратора.'}
  const vote=await q('INSERT OR IGNORE INTO cabin_votes VALUES(?,?,?,?)',week,uid,target.uid,now).run()
  if(!vote.meta.changes)return {error:'Голос на этой неделе уже отдан'}
 }
 const task=result.task
 if(task!=null&&!h.tasks.includes(task)){
  h.tasks.push(task);h.xp+=20;h.cones+=[20,30,50,25,100][task]
  result.notice=(result.notice||'Комната украшена')+' · +20 XP'
  const gift=({2:'light2',5:'rug3',10:'rug4',20:'light6',25:'pet7'})[level(h)]
  if(gift&&!h.owned.includes(gift))h.owned.push(gift)
 }
 if(JSON.stringify(h)!==row.data||visible!==row.public){
  const update=await q('UPDATE cabins SET data=?,public=? WHERE uid=? AND data=? AND public=?',JSON.stringify(h),visible,uid,row.data,row.public).run()
  if(!update.meta.changes)return {error:'Домик изменился. Откройте его заново'}
 }
 const earned=levels.filter(n=>level(h)>=n)
 if(earned.length&&!isAdmin(uid)){
  const missing=earned.filter(n=>!(h.issued||[]).includes(n))
  if(missing.length){
   const writes=missing.map(n=>q('INSERT OR IGNORE INTO cabin_rewards(uid,reason,amount,earned) VALUES(?,?,?,?)',uid,'level-'+n,amounts[levels.indexOf(n)],now))
   writes.push(q("UPDATE cabins SET data=json_set(data,'$.issued',json(?)) WHERE uid=? AND json_extract(data,'$.xp')=?",JSON.stringify(earned),uid,h.xp))
   await db.batch(writes)
   await pay(db,now)
  }
 }
 const rewards=(await q('SELECT reason,amount,earned,paid FROM cabin_rewards WHERE uid=? ORDER BY earned DESC',uid).all()).results
 const gallery=(await q(`SELECT c.key,c.uid,json_extract(u.data,'$.username') name,c.data,count(v.voter) votes FROM cabins c JOIN winvex_v2 u ON u.uid=c.uid LEFT JOIN cabin_votes v ON v.host=c.uid AND v.week=? WHERE c.public=1 AND coalesce(json_extract(u.data,'$.banned'),0)=0 GROUP BY c.uid ORDER BY votes DESC,max(v.at),c.uid`,week).all()).results.filter(r=>!isAdmin(r.uid)).map(r=>{
  const {pet,light,rug,snow,xp,trophies}=JSON.parse(r.data)
  return {key:r.key,name:r.name,votes:r.votes,me:r.uid===uid,gold:trophies?.some(t=>t.endsWith("-1")),pet,light,rug,snow,xp}
 })
 const vote=await q('SELECT host FROM cabin_votes WHERE week=? AND voter=?',week,uid).first()
 let admin
 if(uid===OWNER){
  const {spent}=await db.prepare('SELECT coalesce(sum(amount),0) spent FROM cabin_rewards WHERE paid IS NOT NULL').first()
  const log=(await db.prepare('SELECT * FROM cabin_rewards ORDER BY earned DESC LIMIT 30').all()).results
  admin={spent,log,budget:config.budget,rev:config.rev}
 }
 if(h.care.job)delete h.care.job.pick
 return {serverNow:now,vitals:vitals(h.care,now),notice:result.notice,home:h,visible,level:level(h),levels,amounts,rewards,gallery,voted:!!vote,enabled:config.enabled,admin,staff:isAdmin(uid)}
}
