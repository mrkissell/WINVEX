import {changeBalance,formatFC} from './amounts.js'
import {save} from './management.js'
import {setupRisk} from './risk.js'
import {targets,pierPayout,microStake} from './public/pier-terms.js'
function draw(){
 const buffer=new Uint32Array(1)
 do{crypto.getRandomValues(buffer)}while(buffer[0]>=4294967000)
 return buffer[0]%1000
}
export async function pier(db,uid,c){
 const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(uid).first()
 if(!row)return {error:'Откройте кошелёк.'}
 const wallet=JSON.parse(row.data)
 const snapshot=()=>({score:formatFC(wallet.score),rev:wallet.pier?.rev||0,last:wallet.pier||null})
 if(c.op==='view')return snapshot()
 if(c.op!=='throw'||c.rules!=='pier1'||!Number.isInteger(c.target)||!targets[c.target]||c.rev!==(wallet.pier?.rev||0))return {error:'Обновите условия броска.'}
 const stake=microStake(c.amount)
 if(!stake||wallet.banned||wallet.game||wallet.practice?.game||BigInt(stake)>BigInt(wallet.score))return {error:'Проверьте ставку, баланс и активную игру.'}
 await setupRisk(db)
 const limit=await db.prepare('SELECT config,revision FROM winvex_limits WHERE id=1').first()
 const now=Date.now(),day=Math.floor((now+18000000)/86400000)
 const loss=wallet.daily?.day===day?BigInt(wallet.daily.loss):0n
 if(!JSON.parse(limit.config).mines.enabled||wallet.personal?.stake&&BigInt(stake)>BigInt(wallet.personal.stake)||wallet.personal?.loss&&loss+BigInt(stake)>BigInt(wallet.personal.loss))return {error:'Приём на паузе или превышен личный лимит.'}
 const won=draw()<targets[c.target].permille,payout=won?pierPayout(stake,c.target):0
 const id=crypto.randomUUID()
 changeBalance(wallet,BigInt(payout)-BigInt(stake))
 wallet.version++
 wallet.pier={rev:c.rev+1,id,at:now,kind:'pier',stake,payout,target:c.target,lost:!won,x:won?90000/targets[c.target].permille:0}
 wallet.lastRound=wallet.pier
 const ok=await save(db,uid,row,wallet,{at:now,round:{id,kind:'pier',stake,start:now,rtp:90},payout,x:wallet.pier.x,risk:{revision:limit.revision}})
 return ok?snapshot():{error:'Кошелёк изменился. Обновите игру.'}
}
