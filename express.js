import {changeBalance,formatFC} from './amounts.js'
import {parseStake} from './games.js'
import {save} from './management.js'
import {setupRisk} from './risk.js'

const ordinary=[0,1,2,3,5,6,7,8],ticket=4
function roll(n){
 const b=new Uint32Array(1),limit=2**32-2**32%n
 do{crypto.getRandomValues(b)}while(b[0]>=limit)
 return b[0]%n
}
export function expressDraw(stake,free,rand=roll){
 const cells=Array.from({length:15},()=>!free&&rand(16)===0?ticket:ordinary[rand(8)])
 const lines=[],collect=[]
 let lineUnits=0,scatterUnits=0
 for(let row=0;row<3;row++){
   for(let start=0;start<5;){
     const v=cells[5*row+start]
     let n=1
     while(start+n<5&&cells[5*row+start+n]===v)n++
     if(v!==ticket&&n>=3){lines.push([row,n,start]);lineUnits+=[1,3,9][n-3]}
     start+=n
   }
 }
 for(const v of ordinary){
   const count=cells.filter(s=>s===v).length
   if(count>=5){collect.push(v);scatterUnits+=count>=8?8:[1,2,4][count-5]}
 }
 // Expected return includes nine ticket-free bonus draws per trigger.
 const payout=Number(BigInt(stake)*(2150091n*BigInt(lineUnits)+1000000n*BigInt(scatterUnits))/1000000n)
 return {cells,lines,collect,payout,trigger:!free&&cells.filter(v=>v===ticket).length>=3}
}
export async function express(db,uid,c){
 const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(uid).first()
 if(!row)return {error:'Сначала откройте кошелёк.'}
 const s=JSON.parse(row.data),prev=s.express
 const state=()=>({rev:s.express?.rev||0,score:formatFC(s.score),round:s.express||null})
 if(c.op==='view')return state()
 const free=!!prev?.left
 if(c.rev!==(prev?.rev||0)||c.op!==(free?'free':'spin')||c.rules!=='express9')return {error:'Обновите условия раунда.'}
 const stake=free?prev.stake:parseStake(c.amount),now=Date.now()
 if(s.banned||s.game||s.practice?.game||!stake||stake>1e12||(!free&&BigInt(s.score)<BigInt(stake)))return {error:'Проверьте баланс и сумму до 1 000 000 FC, завершите активную игру.'}
 await setupRisk(db)
 const limits=await db.prepare('SELECT config,revision FROM winvex_limits WHERE id=1').first()
 const day=Math.floor((now+18000000)/86400000)
 const loss=s.daily?.day===day?BigInt(s.daily.loss):0n
 if(!free&&(!JSON.parse(limits.config).mines.enabled||s.personal?.stake&&BigInt(stake)>BigInt(s.personal.stake)||s.personal?.loss&&loss+BigInt(stake)>BigInt(s.personal.loss)))return {error:'Ставки на паузе или превышен личный лимит.'}
 const result=expressDraw(stake,free),cost=free?0:stake
 changeBalance(s,BigInt(result.payout)-BigInt(cost))
 s.express={...result,stake,free,left:free?prev.left-1:result.trigger?9:0,rev:c.rev+1}
 s.version++
 const id=crypto.randomUUID()
 s.lastRound={...s.express,id,kind:'express',at:now,lost:!result.payout}
 const ok=await save(db,uid,row,s,{round:{id,kind:'express',start:now,stake:cost,rtp:90},at:now,payout:result.payout,x:Math.floor(result.payout*100/stake),...(!free?{risk:{revision:limits.revision}}:{})})
 return ok?state():{error:'Данные изменились. Обновите слот.'}
}
