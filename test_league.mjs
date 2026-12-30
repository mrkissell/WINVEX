import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {ensure} from './management.js'
import {league,boundary,awards} from './league.js'
import {play} from './games.js'
test('Moscow Monday, both rewards, no duplicate awards or leaked wallets',async()=>{
 const db=new DatabaseSync(':memory:')
 const d={batch:qs=>qs.map(q=>q.run()),prepare(sql){
   const stmt=db.prepare(sql)
   const bind=(...args)=>({first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)})})
   return {bind,...bind()}
 }}
 await ensure(d)
 db.exec('CREATE TABLE winvex_v2(uid INTEGER PRIMARY KEY,data TEXT)')
 const end=Date.parse('2026-12-20T21:00:00Z')
 assert.equal(boundary(end,true),end)
 await awards(d,end-1)
 // Existing day and week opened two hours earlier in Astana.
 db.exec('UPDATE league_done SET until=until-7200000')
 await awards(d,end-1)
 assert.equal(db.prepare('SELECT max(until) t FROM league_done').get().t,end-26*3600000)
 assert.equal(boundary(end-1),end-86400000)
 assert.equal(boundary(end-1,true),end-7*86400000)
 for(let i=1;i<6;i++){
  db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(i,JSON.stringify({username:'user'+i,score:1000}))
  db.prepare('INSERT INTO winvex_bets(id,uid,kind,stake,payout,started) VALUES(?,?,?,?,?,?)').run('a'+i,i,'mines',10,100-i,end-5)
 }
 for(const [kind,uid,payout] of [['bonus:crash',4,500],['test:mines',5,700],['number',1,0]]){
  db.prepare('INSERT INTO winvex_bets(id,uid,kind,stake,payout,started) VALUES(?,?,?,?,?,?)').run(kind,uid,kind,100,payout,end-3)
 }
 db.prepare('UPDATE winvex_bets SET started=? WHERE id=?').run(end-25*3600000,'a2')
 const admins=[8716738710,6036759969,5902905385]
 for(const id of [...admins,6]){
  db.prepare('INSERT INTO winvex_v2 VALUES(?,?)').run(id,JSON.stringify({username:'user'+id,leagueKey:String(id).padStart(36,'0')}))
  db.prepare('INSERT INTO winvex_bets(id,uid,kind,stake,payout,started) VALUES(?,?,?,?,?,?)').run('test'+id,id,'mines',10,id===6?10:9999,end-4)
 }
 const list=await league(d,3,{period:'day'},end-1)
 assert.equal(list.rows[0].name,'user1')
 assert.equal(list.me.place,3)
 assert.deepEqual(list.participants.map(p=>p.net),[-11,88,87,86,85,0])
 assert.equal((await league(d,admins[0],{period:'day'},end-1)).me,undefined)
 assert.ok((await league(d,1,{action:'playerCard',key:String(admins[0]).padStart(36,'0'),period:'day'},end-1)).error)
 db.prepare('INSERT INTO winvex_bets(id,uid,kind,stake,payout,started) VALUES(?,?,?,?,?,?)').run('extra',5,'number',100,0,end-2)
 db.prepare('INSERT INTO winvex_bets(id,uid,kind,stake,payout,started) VALUES(?,?,?,?,?,?)').run('old',5,'number',100,500,end-10*86400000)
 db.exec('SAVEPOINT tie')
 db.prepare('INSERT INTO winvex_bets(id,uid,kind,stake,payout,started) VALUES(?,?,?,?,?,?)').run('tie',3,'mines',10,12,end-2)
 const tied=await league(d,3,{period:'day'},end-1)
 assert.deepEqual(tied.rows.slice(0,2).map(r=>[r.name,r.peak]),[['user1',89],['user3',89]])
 db.exec('ROLLBACK TO tie; RELEASE tie')
 const week=await league(d,5,{period:'week'},end-1)
 assert.equal(week.rows.length,5)
 assert.deepEqual(week.participants.map(p=>p.position),[1,2,3,4,5,6])
 assert.equal(week.me.net,-15)
 assert.equal(week.me.position,5)
 assert.equal(week.rows.some(p=>p.me),true)
 assert.equal(week.rows[0].name,'user1')
 const person=await league(d,1,{action:'playerCard',key:list.rows[0].key,period:'week'},end-1)
 assert.equal(person.stats.n,2);assert.equal(person.score,undefined)
 await awards(d,end);await awards(d,end+30000)
 assert.deepEqual(db.prepare('SELECT until FROM league_done').all().map(r=>r.until),[end,end])
 assert.equal((await league(d,2,{period:'day'},end+1)).participants.length,0)
 const user=i=>JSON.parse(db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').get(i).data)
 for(let i=1;i<=3;i++)assert.deepEqual(user(i).prizes.map(p=>p.amount),[1e9,1e10].map(n=>n/2**(i-1)))
 for(const id of [...admins,4,5,6])assert.equal(user(id).prizes,undefined)
 db.close()
})
test('bonus doubles on actual balance only and cannot draw on personal FC',()=>{
 const s={version:1,score:100e6,prizes:[{period:'day',at:1,amount:1e6,left:1e6}]}
 const bet={action:'number',bonus:true,chance:20,side:'low',prizePeriod:'day',prizeAt:1}
 const run=stake=>{const e={rand:()=>0};play(s,{...bet,stake,version:s.version},10,e);return e}
 assert.ok(run('2').error)
 run('0.25');assert.equal(s.score,100e6);assert.equal(s.prizes[0].left,1.5e6)
 run('0.5');assert.equal(s.score,102.5e6);assert.equal(s.prizes.length,0)
 assert.ok(run('1').error)
})
test('active Mines stay with bonus even if client omits flag',()=>{
 const s={version:1,score:100e6,prizes:[{period:'week',at:1,amount:1e6,left:1e6}]}
 play(s,{action:'mines',bonus:true,stake:'1',version:1,mines:3,prizePeriod:'week',prizeAt:1},10)
 assert.equal(s.game.bonus,true)
 play(s,{action:'open',cell:s.game.bombs[0],version:s.version},20)
 assert.equal(s.score,100e6);assert.equal(s.prizes.length,0)
})
test('auto cash out credits bonus exactly once on server settlement',()=>{
 const s={version:1,score:7e6,prizes:[{period:'week',at:1,amount:1e6,left:1e6}]}
 const c={action:'crash',bonus:true,stake:'1',version:1,flightId:22,autoX:200,prizePeriod:'week',prizeAt:1}
 const flight={id:22,start:2000,stop:301,rate:80}
 play(s,c,0,{},undefined,undefined,null,flight)
 assert.equal(s.game.bonus,true)
 assert.equal(s.score,7e6)
 play(s,{action:'view'},15000)
 play(s,{action:'view'},17000)
 assert.equal(s.score,9e6)
 assert.equal(s.prizes.length,0)
 assert.equal(s.bonusHistory.length,1)
})
