import {isAdmin} from './admins.js'
import {parseStake} from './games.js'
import {formatFC} from './amounts.js'

const ticket=4, fox=2
function random(n){
  const buffer=new Uint32Array(1),limit=2**32-(2**32%n)
  do{crypto.getRandomValues(buffer)}while(buffer[0]>=limit)
  return buffer[0]%n
}
const ticketFaces=16
const weights=[0,0,0,1,3,9]
function bestRun(row,bonus){
 let length=0,start=0
 for(let i=0;i<=2;i++){
   let symbol=null,j=i
   for(;j<5;j++){
     const v=row[j]
     if(v===ticket)break
     if(bonus&&v===fox)continue
     if(symbol!==null&&v!==symbol)break
     symbol=v
   }
   if(j-i>length){length=j-i;start=i}
 }
 return {length,start}
}
// Enumerate every five-symbol row once for each distribution, including sticky wilds.
function expectation(prob,bonus){
 let total=0
 function visit(row,p){
   if(row.length===5){total+=p*weights[bestRun(row,bonus).length];return}
   prob.forEach((chance,symbol)=>{if(chance)visit([...row,symbol],p*chance)})
 }
 visit([],1)
 return 3*total
}
const q=1/ticketFaces,ordinary=(1-q)/4
const bonusChance=1-(1-q)**15-15*q*(1-q)**14-105*q*q*(1-q)**13
let expected=expectation([ordinary,ordinary,ordinary,ordinary,q],false)
for(let spin=1;spin<=5;spin++){
 const wild=1-(11/12)**spin,plain=(1-wild)/3
 expected+=bonusChance*expectation([plain,plain,wild,plain],true)
}
const scale=.90/expected
export function drawPolar(stake,bonus,sticky=[],rand=random){
 const cells=Array.from({length:15},(_,i)=>{
   if(!bonus)return rand(ticketFaces)===0?ticket:rand(4)
   if(sticky.includes(i)||rand(12)===0)return fox
   return [0,1,3][rand(3)]
 })
 const lines=[]
 let units=0
 for(let row=0;row<3;row++){
   const {length,start}=bestRun(cells.slice(row*5,row*5+5),bonus)
   if(length>=3){units+=weights[length];lines.push([row,length,start])}
 }
 return {cells,lines,payout:Math.floor(stake*units*scale),sticky:bonus?cells.flatMap((v,i)=>v===fox?[i]:[]):[],trigger:!bonus&&cells.filter(v=>v===ticket).length>=3}
}
export async function polar(db,uid,c){
 if(!isAdmin(uid))return {error:'Только для администраторов.'}
 const row=await db.prepare('SELECT data FROM winvex_v2 WHERE uid=?').bind(uid).first()
 if(!row)return {error:'Откройте кошелёк WINVEX.'}
 const wallet=JSON.parse(row.data),bank=wallet.practice??={score:0}
 const snapshot=()=>({rev:bank.polar?.rev||0,score:formatFC(bank.score||0),round:bank.polar||null})
 if(c.op==='view')return snapshot()
 const prev=bank.polar,free=(prev?.left||0)>0
 if(c.rev!==(prev?.rev||0)||c.op!==(free?'free':'spin'))return {error:'Раунд изменился. Обновите слот.'}
 const stake=free?prev.stake:parseStake(c.amount)
 if(!Number.isSafeInteger(stake)||stake<1||stake>1e12||(!free&&stake>bank.score)||bank.game)return {error:'Проверьте тестовый баланс, сумму (до 1 млн FC) и завершите активную тестовую игру.'}
 const result=drawPolar(stake,free,prev?.sticky)
 const next=(bank.score||0)-(free?0:stake)+result.payout
 if(!Number.isSafeInteger(next))return {error:'Превышена точность тестового баланса.'}
 bank.score=next
 bank.polar={...result,stake,left:free?prev.left-1:result.trigger?5:0,rev:c.rev+1,free}
 wallet.version++
 const changed=await db.prepare('UPDATE winvex_v2 SET data=? WHERE uid=? AND data=?').bind(JSON.stringify(wallet),uid,row.data).run()
 return changed.meta.changes?snapshot():{error:'Кошелёк обновился. Обновите слот.'}
}
