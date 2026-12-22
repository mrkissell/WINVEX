import {ensure} from './management.js'
const DAY=86400000, OFFSET=10800000
export function boundary(now,week=false){
 const day=Math.floor((now+OFFSET)/DAY)
 return (day-(week?(day+3)%7:0))*DAY-OFFSET
}
// Date of settlement, including rounds opened before midnight.
const rounds=`SELECT b.uid,b.kind,b.payout,b.stake,
 coalesce((SELECT at FROM round_events WHERE bet=b.id ORDER BY seq DESC LIMIT 1),b.started) settled
 FROM winvex_bets b WHERE b.payout IS NOT NULL AND instr(b.kind,':')=0`
async function table(db,start,end,all=false){
 const {results}=await db.prepare(`WITH played AS (${rounds})
 SELECT uid,total(payout-stake) net FROM played WHERE settled>=? AND settled<?
 GROUP BY uid ${all?'':'HAVING total(payout-stake)>0'} ORDER BY net DESC,uid`).bind(start,end).all()
 return results
}
export async function awards(db,now){
 await db.prepare('CREATE TABLE IF NOT EXISTS league_done(period TEXT PRIMARY KEY,until INTEGER)').run()
 for(const week of [false,true]){
   const key=week?'week':'day',span=week?7*DAY:DAY,end=boundary(now,week)
   const mark=await db.prepare('SELECT until FROM league_done WHERE period=?').bind(key).first()
   if(!mark){
     await db.prepare('INSERT OR IGNORE INTO league_done VALUES(?,?)').bind(key,end).run()
     continue
   }
   // Extend the last UTC+5 period once, without paying a two-hour mini-period.
   const until=boundary(mark.until+span+2*3600000,week)
   if(until>end)continue
   await ensure(db)
   const winners=(await table(db,mark.until,until)).slice(0,3)
   const guard='(SELECT until FROM league_done WHERE period=?)=?'
   const writes=winners.map(({uid},i)=>{
     const amount=[1000,500,250][i]*(week?10:1)*1e6
     const prize={period:key,at:until,place:i+1,amount,left:amount}
     return db.prepare(`UPDATE winvex_v2 SET data=json_insert(json_insert(data,'$.prizes',json('[]')),'$.prizes[#]',json(?))
       WHERE uid=? AND ${guard}`).bind(JSON.stringify(prize),uid,key,mark.until)
   })
   writes.push(db.prepare('UPDATE league_done SET until=? WHERE period=? AND until=?').bind(until,key,mark.until))
   await db.batch(writes)
 }
}
export function photo(url){
 try{
   const u=new URL(url)
   const telegram=u.hostname==='t.me'&&u.pathname.startsWith('/i/userpic/')||u.hostname.endsWith('.telegram.org')
   if(telegram&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port)return u.href
 }catch{}
 return ''
}
function player(row){
 const name=/^[a-zA-Z0-9_]{1,32}$/.test(row.name||'')?row.name:''
 return {name,photo:photo(row.photo),key:row.key}
}
export async function league(db,uid,c,now){
 await ensure(db)
 const period=c.period
 if(!['day','week','all'].includes(period))return {error:'Неизвестный период'}
 let start=period==='all'?0:boundary(now,period==='week')
 if(period!=='all'&&await db.prepare("SELECT name FROM sqlite_master WHERE name='league_done'").first()){
   const mark=await db.prepare('SELECT until FROM league_done WHERE period=?').bind(period).first()
   if(mark&&boundary(mark.until,period==='week')!==mark.until){
     const close=mark.until+(period==='week'?7:1)*DAY+2*3600000
     if(now>=mark.until&&now<close)start=mark.until
   }
 }
 const fields="uid,json_extract(data,'$.username') name,json_extract(data,'$.photo') photo,json_extract(data,'$.leagueKey') key"
 if(c.action==='playerCard'){
   if(typeof c.key!=='string'||c.key.length!==36)return {error:'Профиль недоступен'}
   const row=await db.prepare('SELECT '+fields+" FROM winvex_v2 WHERE json_extract(data,'$.leagueKey')=?").bind(c.key).first()
   if(!row)return {error:'Профиль недоступен'}
   const {results}=await db.prepare(`WITH played AS (${rounds})
     SELECT kind,cast((settled+${OFFSET})/86400000 AS INTEGER) day,count(*) n,
       sum(payout>stake) wins,sum(payout<stake) losses,total(payout-stake) net
     FROM played WHERE uid=? AND settled>=? AND settled<? GROUP BY day,kind ORDER BY day`).bind(row.uid,start,now).all()
   const stats={n:0,wins:0,losses:0,net:0},games={},days={}
   for(const r of results){
     for(const k in stats)stats[k]+=r[k]
     games[r.kind]=(games[r.kind]||0)+r.n
     days[r.day]=(days[r.day]||0)+r.net
   }
   const series=[0];for(const v of Object.values(days))series.push(series.at(-1)+v)
   const place=(await table(db,start,now)).findIndex(x=>x.uid===row.uid)+1
   return {...player(row),stats,place,series,favorite:Object.keys(games).sort((a,b)=>games[b]-games[a])[0]}
 }
 const list=await table(db,start,now,true)
 const lifetime=start&&list.length?await table(db,0,now,true):list
 const totals=new Map(lifetime.map(r=>[r.uid,r.net]))
 const ids=JSON.stringify(list.map(r=>r.uid))
 const scope=" WHERE uid IN (SELECT value FROM json_each(?))"
 const profiles=async()=>list.length?(await db.prepare('SELECT '+fields+' FROM winvex_v2'+scope).bind(ids).all()).results:[]
 let users=await profiles()
 if(users.some(r=>!r.key)){
   await db.prepare("UPDATE winvex_v2 SET data=json_set(data,'$.leagueKey',lower(hex(randomblob(18))))"+scope+" AND json_extract(data,'$.leagueKey') IS NULL").bind(ids).run()
   users=await profiles()
 }
 const byId=new Map(users.map(u=>[u.uid,u]))
 const entries=list.map((r,i)=>({...player(byId.get(r.uid)||{}),place:r.net>0?i+1:null,net:r.net,lifetimeNet:totals.get(r.uid)??r.net,me:r.uid===uid}))
 const eligible=entries.filter(r=>r.place)
 const participants=entries.sort((a,b)=>b.lifetimeNet-a.lifetimeNet||b.net-a.net).map((r,i)=>({...r,position:i+1}))
 return {rows:eligible.slice(0,50),me:eligible.find(r=>r.me),participants}
}
