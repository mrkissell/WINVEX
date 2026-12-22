import {DatabaseSync} from 'node:sqlite'
import {cabin,cabinTick} from './cabin.js'
import {boundary} from './league.js'
import {OWNER} from './admins.js'
import test from 'node:test'
import assert from 'node:assert/strict'
test('cabins: level, ledger, weekly votes, budget and restart',async()=>{
 const sql=new DatabaseSync(':memory:')
 const db={prepare(q){
  const s=()=>sql.prepare(q)
  const bind=(...v)=>({first:()=>s().get(...v),all:()=>({results:s().all(...v)}),run:()=>({meta:s().run(...v)})})
  return {bind,...bind()}
 },batch:qs=>qs.map(q=>q.run())}
 sql.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
 for(const id of [1,2,3,OWNER])sql.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(id,JSON.stringify({score:0,version:0,joined:123}))
 const now=Date.now(),day=boundary(now)
 const call=(uid,args={})=>cabin(db,uid,args,now)
 const score=uid=>JSON.parse(sql.prepare('SELECT data FROM winvex_v2 WHERE uid=?').get(uid).data).score
 const first=await call(1)
 assert.equal(first.level,1)
 const funds=t=>sql.prepare('INSERT OR REPLACE INTO winvex_treasury VALUES(1,6000,0,?)').run(t)
 for(const id of [1,2]){
  for(const task of [0,1,2,4])assert.ok(!(await call(id,{op:'task',day,task})).error)
  assert.ok((await call(id,{op:'task',day,task:0})).error)
  await call(id,{op:'decor',slot:'light',item:1})
  const r=await call(id,{op:'task',day,task:3})
  assert.equal(r.level,2)
  assert.equal(r.rewards.length,1)
  assert.equal(score(id),0)
 }
 funds(now)
 await cabinTick(db,now)
 await cabinTick(db,now)
 assert.equal(score(1),2e6)
 const host=await call(1,{op:'share',on:true})
 const key=host.gallery[0].key
 assert.ok((await call(1,{op:'vote',key})).error)
 assert.equal((await call(2,{op:'vote',key})).voted,true)
 assert.ok((await call(2,{op:'vote',key})).error)
 const settings={op:'settings',budget:4,rev:1,amounts:first.amounts,enabled:true}
 assert.ok((await call(2,settings)).error)
 assert.ok((await call(OWNER,settings)).ok)
 const monday=boundary(now,true)+604800000
 funds(monday)
 await cabinTick(db,monday)
 assert.equal(score(1),2e6)
 assert.ok((await call(OWNER,{...settings,budget:5000,rev:2})).ok)
 await cabinTick(db,monday)
 await cabinTick(db,monday)
 assert.equal(score(1),102e6)
 const award=await cabin(db,1,{},monday)
 assert.ok(award.home.owned.includes('pet9'))
 assert.equal((await cabin(db,1,{},monday)).home.trophies.length,1)
 assert.equal((await cabin(db,1,{op:'decor',slot:'pet',item:9},monday)).home.pet,9)
 assert.ok((await cabin(db,2,{op:'decor',slot:'pet',item:9},monday)).error)
 assert.equal((await call(OWNER)).admin.spent,104)
 sql.close()
})
