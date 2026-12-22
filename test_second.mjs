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

test('Lake 80: all slider positions, both boundaries, rescue included',()=>{
 for(let step=1;step<=59;step++){
  const x=Math.floor(6000/step)
  const p=(.8-.03*1.05)/(x/100-.03*1.05)
  const cut=Math.round(p*1e6)
  assert.ok(Math.abs(cut/1e6*x/100+(1-cut/1e6)*.03*1.05-.8)<.000031)
  for(const side of ['low','high'])for(const win of [true,false])for(const second of [true,false]){
   const value=side==='low'?cut-Number(win):1000000-cut-Number(!win)
   const s={score:1000000,version:0},event={second,rand:()=>value}
   play(s,{version:0,stake:'1',action:'number',gameVersion:'lake80',step,side},1,event)
   assert.equal(s.lastRound.cut,cut)
   assert.equal(s.score,win?x*10000:second?1050000:0)
  }
 }
})
