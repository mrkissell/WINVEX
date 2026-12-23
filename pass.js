import {changeBalance,displayFC,formatFC} from './amounts.js'
import {parseMineStake} from './amounts.js'
import {passPay} from './public/proof.js'

export function mountain(s,c,now,event,limits){
  if(c.action==='pass'){
    const stake=typeof c.stake==='string'&&c.stake.length<=17?Number(parseMineStake(c.stake)):0,width=c.width
    if(s.game||s.banned||s.version!==c.version||c.test!==false||!event.rand||
      ![2,3,4].includes(width)||!stake||BigInt(stake)>BigInt(s.score)||
      !Number.isSafeInteger(stake*58)||BigInt(s.score)+BigInt(stake)*57n>9007199254740991n){
      event.error='Проверьте баланс, ставку и активный раунд.'
      return null
    }
    if(!limits?.mines.enabled||limits.revision!==c.limitRevision){
      event.error='Приём на паузе или условия изменились.'
      return null
    }
    const traps=Array.from({length:6},()=>event.rand(width))
    event.risk={revision:limits.revision}
    event.start=true
    event.round=s.game={id:crypto.randomUUID(),kind:'pass',start:now,stake,width,opened:[],traps,proof:event.proof,rtp:90,exposure:passPay(stake,width,6)}
    changeBalance(s,-stake)
    s.version++
    s.result=''
  }
  const g=s.game,{id,width,stake,opened}=g
  let lost=false
  if(['passStep','cash'].includes(c.action)){
    if(c.roundId!==id||c.version!==s.version||c.action==='cash'&&!opened.length){
      event.error='Обновите раунд.'
      return null
    }
    if(c.action==='passStep'){
      if(!Number.isInteger(c.cell)||c.cell<0||c.cell>=width){event.error='Выберите мостик';return null}
      lost=g.traps[opened.length]===c.cell
      if(!lost)opened.push(c.cell)
    }
    s.version++
  }
  const payout=lost?0:passPay(stake,width,opened.length)
  if(!lost&&opened.length<6&&c.action!=='cash')
    return {kind:'pass',id,width,opened,stake:displayFC(stake),payout:displayFC(payout),hash:g.proof.hash}
  changeBalance(s,payout)
  event.round=g
  event.payout=payout
  event.x=lost?0:Math.round(90*(width/(width-1))**opened.length)
  s.lastRound={kind:'pass',id,at:now,width,stake,opened,traps:g.traps,hit:lost?c.cell:null,lost,payout,x:event.x}
  s.result=lost?'Мостик обрушился · −'+formatFC(stake)+' FC':'Получено '+formatFC(payout)+' FC'
  s.game=null
  return null
}
