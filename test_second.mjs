import test from 'node:test'
import assert from 'node:assert/strict'
import {play} from './games.js'
import {secondChance,verify,prepare,generator} from './public/proof.js'
for(const bonus of [false,true])for(const action of ['mines','number','crash']){
 test(action+' second chance, bonus='+bonus,()=>{
  const s={score:10000000,version:0,prizes:[{amount:5000000,left:5000000,at:1,period:'day'}]}
  const event={second:true,betId:'round',rand:n=>n-1}
  const c={action,version:0,stake:'1',bonus,prizeAt:1,prizePeriod:'day',mines:3,flightId:4,chance:50,side:'low'}
  play(s,c,1,event,undefined,undefined,null,{id:4,start:100,stop:100,rate:60})
  if(action!=='number')play(s,{action:'open',version:s.version,cell:s.game.bombs?.[0]},101,{})
  assert.equal(s.lastRound.rescued,true)
  assert.equal(s.lastRound.payout,1050000)
  play(s,{action:'view'},200,{})
  assert.equal(s.score,bonus?10000000:10050000)
  assert.equal(s.prizes[0].left,bonus?5050000:5000000)
 })
}
test('proof verifies only earned second payouts',async()=>{
 const p={...await prepare(),client:'client',kind:'number'}
 const value=(await generator(p))(1000000)
 for(const hit of [false,true]){
  let id
  do{id=crypto.randomUUID()}while(await secondChance(p,id)!==hit)
  const outcome={id,kind:p.kind,value,side:value<500000?'high':'low',chance:50,second:1,rescued:hit,x:hit?105:0}
  const bet={id,kind:p.kind,stake:1000000,payout:hit?1050000:0}
  assert.ok(await verify(bet,{proof:p,outcome}))
  outcome.rescued=!hit
  assert.equal(await verify(bet,{proof:p,outcome}),false)
 }
})

test('Lake 90: all slider positions, both boundaries, rescue included',()=>{
 for(let step=1;step<=59;step++){
  const x=Math.floor(6000/step)
  const p=(.9-.03*1.05)/(x/100-.03*1.05)
  const cut=Math.round(p*1e6)
  assert.ok(Math.abs(cut/1e6*x/100+(1-cut/1e6)*.03*1.05-.9)<.000031)
  for(const side of ['low','high'])for(const win of [true,false])for(const second of [true,false]){
   const value=side==='low'?cut-Number(win):1000000-cut-Number(!win)
   const s={score:1000000,version:0},event={second,rand:()=>value}
   play(s,{version:0,stake:'1',action:'number',gameVersion:'lake90',step,side},1,event)
   assert.equal(s.lastRound.cut,cut)
   assert.equal(s.score,win?x*10000:second?1050000:0)
  }
 }
})
import {mineQuote} from './games.js'
import {flightStop} from './public/proof.js'
test('90% including rescue at every depth and crash target',()=>{
 for(let m=1;m<=24;m++)for(const first of [null,20,80,100]){
  let p=1
  for(let n=1;n<=25-m;n++){
   p*=n===1&&first?first/100:(26-n-m)/(26-n)
   const q=mineQuote(25,m,n,90,1e6,first,true)
   assert.ok(Math.abs(p*q.payout/1e6+(1-p)*.0315-.9)<1.01e-6)
  }
 }
 for(let x=100;x<=1000;x++){
  const last=Math.floor(8685e6/(100*x-315))
  assert.ok(flightStop(90,last)>x)
  assert.ok(flightStop(90,last+1)<=x)
  assert.ok(Math.abs(last/1e6*x/100+(1-last/1e6)*.0315-.9)<.00001)
 }
})
import {DatabaseSync} from 'node:sqlite'
import {setupRates} from './rates.js'
test('existing settings migrate once, later edits survive restarts',async()=>{
 const sql=new DatabaseSync(':memory:')
 sql.exec("CREATE TABLE winvex_rates(id INTEGER PRIMARY KEY,kind TEXT,rate INTEGER,since INTEGER);INSERT INTO winvex_rates VALUES(1,'mines',80,0),(2,'crash',60,0)")
 const db={prepare(q){
 const s=sql.prepare(q)
 const bind=(...args)=>({first:()=>s.get(...args),run:()=>s.run(...args)})
 return {bind,...bind()}
 },batch:a=>a.map(q=>q.run())}
 await setupRates(db)
 const rates=()=>sql.prepare('SELECT rate FROM winvex_rates ORDER BY id').all().map(r=>r.rate)
 assert.deepEqual(rates(),[80,60,90,90])
 sql.exec("INSERT INTO winvex_rates VALUES(5,'mines',89,1)")
 await setupRates({...db})
 assert.deepEqual(rates(),[80,60,90,90,89])
 sql.close()
})
