import {mountain} from './pass.js'
import {changeBalance,pack,parseMineStake,formatFC,displayFC} from './amounts.js'
import {numberCut,aurora,slotPeak,diceOdds,layout,routeOdds,routeResult,firstPickLayout,placeOffsets} from './public/proof.js'
export const UNIT=1e6
// At 10x the final wallet is the starting balance plus nine stakes.
export function practiceCrashMax(score){
  return Math.min(score,Math.floor((Number.MAX_SAFE_INTEGER-score)/9))
}
export function parseStake(raw){
  const m=/^(\d{1,10})(?:[.,](\d{1,6}))?$/.exec(String(raw))
  if(!m)return 0
  const n=Number(m[1])*UNIT+Number((m[2]||'').padEnd(6,'0'))
  return Number.isSafeInteger(n)?n:0
}
function random(n){
  let v
  do{v=crypto.getRandomValues(new Uint32Array(1))[0]}while(v>=Math.floor(2**32/n)*n)
  return v%n
}
// Inverse probability of n safe picks, scaled by the selected return.
// Keep the rational value until rounding the payout to micro-FC.
export function mineQuote(size,bombs,n,rtp,stake,firstChance=null,total=false){
  if(!n)return {x:100,payout:stake}
  let a=BigInt(rtp),b=1n
  if(firstChance!=null){a*=100n;b*=BigInt(firstChance)}
  for(let i=firstChance==null?0:1;i<n;i++){a*=BigInt(size-i);b*=BigInt(size-bombs-i)}
  if(total){
    a=(a/BigInt(rtp))*(BigInt(rtp)*100n-315n)+315n*b
    b*=100n
  }
  return {x:Number(a/b),payout:pack(BigInt(stake)*a/(100n*b))}
}
export function multiplier(size,bombs,n,rtp=60){
  return mineQuote(size,bombs,n,rtp,0).x
}
// At x hundredths of a multiplier the player survives iff roll*x <= rtp*1e6.
export function crashLimit(rtp,roll){
  return Math.max(100,Math.min(1001,1+Math.floor(rtp*1000000/roll)))
}
// Stop on an attainable step instead of reducing an already earned payout.
export function boundedRound(kind,stake,mines,rtp,rule){
  if(kind==='crash'){
    const ceiling=Math.min(1000,Number(BigInt(rule.payout)*100n/BigInt(stake)))
    return {ceiling,exposure:Number(BigInt(stake)*BigInt(ceiling)/100n)}
  }
  let steps=0,exposure=0
  for(let n=1;n<=25-mines;n++){
    const payout=mineQuote(25,mines,n,rtp,stake).payout
    if(payout>rule.payout)break
    steps=n
    exposure=payout
  }
  return {steps,exposure}
}
// Instant rounds settle atomically. Expected returns are approximately 60% before payout rounding.
export const instantKinds=['aurora','dice','plinko','darts','number','tower','sweeper','wheel']
export const bins=[1010,300,90,25,10,25,90,300,1010]
export const boards={
  low:[170,125,105,45,30,45,105,125,170],
  medium:[470,210,110,30,22,30,110,210,470],
  high:bins
}
export function dartX(r){return r<400?500:r<1600?200:r<4800?50:0}
function instant(s,c,now,event,limits){
  const rand=event.rand||random
  if(s.banned||s.version!==c.version){event.error='Обновите игру перед ставкой.';return null}
  const stake=parseStake(c.stake),kind=c.action
  if(!stake||stake>s.score){event.error='Проверьте сумму ставки.';return null}
  const modern=kind==='number'&&c.gameVersion==='lake90'
  const chance=modern?c.step:c.chance,side=c.side
  if(kind==='number'&&(!Number.isInteger(chance)||chance<1||chance>59||!['low','high'].includes(side))){
    event.error='Проверьте диапазон.';return null
  }
  const risk=c.risk??'high'
  if(kind==='plinko'&&!['low','medium','high'].includes(risk)){event.error='Проверьте уровень риска.';return null}
  const extra=['tower','sweeper','wheel'].includes(kind)
  const level=kind==='sweeper'?c.level:1
  const max=kind==='aurora'?slotPeak(c.slot):kind==='dice'?diceOdds(c.target):extra?routeOdds(kind,c.route,level):kind==='plinko'?boards[risk][0]:kind==='darts'?500:Math.floor(6000/chance)
  const pay=x=>Number(BigInt(stake)*BigInt(x)/100n)
  if(!max){event.error=kind==='aurora'?'Выберите режим слота.':kind==='dice'?'Выберите сумму от 2 до 12.':'Проверьте маршрут.';return null}
  const peak=pay(event.second!=null?Math.max(105,max):max)
  if(!Number.isSafeInteger(peak)||!Number.isSafeInteger(s.score-stake+peak)){event.error='Уменьшите ставку.';return null}
  if(limits){
    const rule=limits.quick
    if(!rule?.enabled||limits.revision!==c.limitRevision||stake>rule.stake||peak>rule.payout){
      event.error='Проверьте лимиты и максимальную выплату.';return null
    }
    event.risk={revision:limits.revision,needed:peak-stake}
  }
  const id=event.betId||crypto.randomUUID()
  let x,detail={}
  if(kind==='aurora'){detail=aurora(rand,c.slot);x=detail.x}
  else if(kind==='dice'){
    const dice=[rand(6)+1,rand(6)+1]
    detail={dice,target:c.target}
    x=dice[0]+dice[1]===c.target?max:0
  }else if(extra){detail=routeResult(kind,c.route,level,rand);x=detail.x}
  else if(kind==='plinko'){
    detail.path=Array.from({length:8},()=>rand(2))
    detail.risk=risk
    x=boards[risk][detail.path.reduce((a,b)=>a+b,0)]
  }else if(kind==='darts'){
    detail.radius=rand(10000)
    detail.angle=rand(360)
    x=dartX(detail.radius)
  }else{
    const value=rand(1000000)
    const cut=modern?numberCut(max):chance*10000
    detail=modern?{total:true,value,step:chance,cut,side}:{value,chance,side}
    x=(side==='low'?value<cut:value>=1000000-cut)?max:0
  }
  if(kind==='number'&&event.second!=null){
    detail.second=1
    if(!x&&event.second){detail.rescued=true;x=105}
  }
  const payout=pay(x)
  event.round={kind,id,stake,start:now,rtp:modern?90:60,proof:event.proof}
  event.payout=payout
  event.x=x
  s.score=s.score-stake+payout
  s.version++
  s.lastRound={kind,id,at:now,x,payout,lost:payout<stake,...detail}
  s.result=(detail.rescued?'Второй шанс · ':'')+(x/100)+'× · Выплата '+payout/UNIT+' FC'
  return null
}
export function play(s,c,now,event={},rates={mines:60,crash:60},limits,luck=null,flight=null){
  const startBonus=!s.game&&!s.practice?.game&&c.bonus===true&&['mines','crash','number','pass'].includes(c.action)
  if(s.game?.bonus||startBonus){
    const prize=s.prizes?.[0]
    if(!prize||startBonus&&(!prize.left||c.prizeAt!==prize.at||c.prizePeriod!==prize.period)){
      event.error='Бонус изменился. Проверьте баланс.'
      return null
    }
    const main=s.score
    s.score=prize.left
    const visible=round(s,c,now,event,'normal',rates,limits,luck,flight)
    prize.left=s.score
    s.score=main
    if(s.game)s.game.bonus=true
    if(visible)visible.bonus=true
    if(event.round)event.round.bonus=true
    if(event.payout!=null){
      s.lastRound.bonus=true
      const cleared=BigInt(prize.left)>=BigInt(prize.amount)*2n
      if(cleared||!prize.left){
        if(cleared)changeBalance(s,prize.left)
        s.prizes.shift()
        s.bonusHistory=[{...prize,finished:now},...(s.bonusHistory||[])].slice(0,50)
        s.result+=cleared?' · На основной +'+formatFC(prize.left)+' FC':' · Бонус исчерпан'
      }
    }
    return visible
  }
  // Keep practice rounds out of the payout wallet, even for legacy clients.
  const test=!!s.practice?.game||(!s.game&&c.test===true)
  if(!test)return round(s,c,now,event,'normal',rates,limits,luck,flight)
  const bank=s.practice??={score:0}
  const local={lastFlight:s.lastFlight,score:bank.score,game:bank.game,banned:s.banned,version:s.version}
  const starting=!bank.game&&['crash','mines'].includes(c.action)&&c.version===s.version
  const preset=starting&&!flight?bank.scenarios?.[c.action]||'normal':'normal'
  if(starting&&preset!==(c.scenario||'normal')){
    event.error='Тестовый сценарий изменился. Обновите игру и проверьте условия.'
    return null
  }
  const visible=round(local,c,now,event,preset,rates,undefined,null,flight,false)
  if(starting&&event.round&&bank.scenarios)delete bank.scenarios[c.action]
  if(local.lastFlight)s.lastFlight=local.lastFlight
  bank.score=local.score
  bank.game=local.game||null
  s.version=local.version
  if(local.result!==undefined)s.result=local.result?'Тест · '+local.result:''
  if(local.lastRound)s.lastRound={...local.lastRound,test:true}
  if(event.round)event.test=true
  return visible?{...visible,test:true,luck:local.game?.luck,scenario:local.game?.scenario||'normal'}:null
}
function round(s,c,now,event,preset,rates,limits,luck=null,flight=null,bankIsReal=true){
  if(s.game?.kind==='pass'||!s.game&&c.action==='pass')return mountain(s,c,now,event,limits)
  const valid=s.version===c.version, a=c.action
  if(!s.game&&instantKinds.includes(a))return instant(s,c,now,event,limits)
  if(!s.game&&valid&&['crash','mines'].includes(a)){
    if(s.banned){event.error='Новые ставки заблокированы.';return null}
    const stake=a==='mines'?parseMineStake(c.stake):parseStake(c.stake)
    const mines=c.mines
    if(!stake||BigInt(stake)>BigInt(s.score)){ event.error='Укажите ставку в пределах баланса.';return null }
    if(a==='mines'&&(!Number.isInteger(mines)||mines<1||mines>24)){
      event.error='Выберите от 1 до 24 мин.';return null
    }
    const shared=a==='crash'&&flight
    const rtp=shared?flight.rate:rates[a]
    if(shared&&(c.flightId!==flight.id||now>=flight.start||s.lastFlight===flight.id)){
      event.error='Приём ставок на этот полёт закрыт.';return null
    }
    if(!Number.isInteger(rtp)||rtp<1||rtp>100)throw Error('Invalid RTP')
    let bounds={}
    if(limits){
      const rule=limits[a]
      if(!rule.enabled){event.error='Реальные ставки в этой игре на паузе.';return null}
      if(c.limitRevision!==limits.revision){event.error='Лимиты изменились. Проверьте условия и повторите ставку.';return null}
      if(BigInt(stake)>BigInt(rule.stake)){event.error='Ставка превышает лимит игры.';return null}
      bounds=boundedRound(a,stake,mines,rtp,rule)
      if(bounds.exposure<=stake){event.error=a==='crash'?'В пределах лимита выплаты Краша нет выигрышного шага. Уменьшите ставку.':'В пределах лимита нет выигрышного шага. Уменьшите ставку или измените число мин.';return null}
      event.risk={revision:limits.revision,needed:bounds.exposure-stake}
    }
    if(!limits&&a==='crash'&&stake>practiceCrashMax(s.score)){
      event.error='Краш · при выплате до 10× максимальная ставка '+practiceCrashMax(s.score)/UNIT+' FC.'
      return null
    }
    if(shared){
      if(c.autoX!=null&&(!Number.isInteger(c.autoX)||c.autoX<101||c.autoX>(bounds.ceiling||1000))){
        event.error='Автовывод должен быть от 1,01× до лимита раунда.';return null
      }
      if(c.autoX!=null){
        bounds.auto=c.autoX
        bounds.ceiling=c.autoX
        bounds.exposure=Number(BigInt(stake)*BigInt(c.autoX)/100n)
        if(event.risk)event.risk.needed=bounds.exposure-stake
      }
    }
    if(a==='crash'&&event.second!=null&&bounds.exposure!=null){
      bounds.exposure=Math.max(bounds.exposure,Number(BigInt(stake)*105n/100n))
      if(limits&&bounds.exposure>limits.crash.payout){event.error='Уменьшите ставку для выплаты 1,05×.';return null}
      if(event.risk)event.risk.needed=bounds.exposure-stake
    }
    const max=bounds.exposure??stake*10
    if(a==='crash'&&!Number.isSafeInteger(s.score-stake+max)){
      event.error='Краш · возможная выплата превысит предел баланса. Уменьшите ставку.';return null
    }
    changeBalance(s,-BigInt(stake))
    s.result=''
    s.version++
    const g=s.game={...bounds,secondDraw:event.second,id:event.betId||crypto.randomUUID(),rtp,stake,kind:a,start:now,opened:[]}
    if(a==='mines'&&rtp===90&&event.second!=null)g.total=true
    if(preset!=='normal')g.scenario=preset
    if(shared){
      g.start=flight.start
      g.flightId=flight.id
      g.limit=flight.stop
      s.lastFlight=flight.id
    }else if(a==='crash')g.limit=['120','200','500'].includes(preset)?Number(preset):crashLimit(rtp,1+random(1000000))
    else{
      if(Number.isInteger(luck)&&luck>=0&&luck<=100)g.luck=luck
      g.size=25
      if(bankIsReal&&event.firstChance!=null){
        g.firstChance=event.firstChance
        g.bombs=firstPickLayout(mines,g.firstChance,event.rand||random)
      }else g.bombs=layout(mines,event.rand||random)
      if(event.proof){
        g.proof=event.proof
        if(g.firstChance==null){
          g.shield=event.rand(100)<(g.luck||0)
          g.swap=event.rand(25-mines)
        }
      }
    }
    event.round=g
    event.start=true
  }
  const g=s.game
  if(!g)return null
  const flying=g.kind==='crash',i=c.cell,size=g.size||16,stake=g.stake||10*UNIT
  if(flying&&g.flightId&&now<g.start){
    if(a==='cash')event.error='Полёт ещё не начался.'
    return {kind:'crash',id:g.id,flightId:g.flightId,auto:g.auto,waiting:true,starts:g.start,ceiling:g.ceiling,exposure:g.exposure,rtp:g.rtp,x:100,opened:[],stake:stake/UNIT,elapsed:0,payout:stake/UNIT}
  }
  let lost=false
  if(!flying&&valid&&a==='open'&&Number.isInteger(i)&&i>=0&&i<size&&!g.opened.includes(i)){
    if(!g.opened.length&&g.firstChance!=null)g.bombs=placeOffsets(g.bombs,i)
    if(!g.opened.length&&bankIsReal&&g.luck!=null&&g.scenario==null){
      g.protectedFirst=g.shield??(random(100)<g.luck)
      if(g.protectedFirst)g.scenario='safe'
    }
    if(!g.opened.length&&['safe','bomb'].includes(g.scenario)){
      const hit=g.bombs.includes(i)
      if(hit&&g.scenario==='safe'){
        const safe=Array.from({length:size},(_,j)=>j).filter(j=>!g.bombs.includes(j))
        g.bombs[g.bombs.indexOf(i)]=safe[g.swap??random(safe.length)]
      }else if(!hit&&g.scenario==='bomb')g.bombs[random(g.bombs.length)]=i
      delete g.scenario
    }
    lost=g.bombs.includes(i)
    if(!lost){g.opened.push(i);s.version++}
  }
  const n=g.opened.length,elapsed=Math.max(0,now-g.start)
  const rtp=g.rtp??97
  const quote=flying?null:mineQuote(size,g.bombs.length,n,rtp,stake,g.firstChance,g.total)
  const x=flying?Math.min(g.ceiling??(g.rtp?1000:Infinity),100+Math.floor(elapsed/100)):quote.x
  if(flying)lost=x>=g.limit
  const rescued=lost&&g.secondDraw===true
  const payout=rescued?pack(BigInt(stake)*105n/100n):lost?0:!flying&&g.rtp?quote.payout:Number(BigInt(stake)*BigInt(x)/100n)
  if(rescued){
    changeBalance(s,payout)
    s.result='Второй шанс · 1,05× · '+formatFC(payout)+' FC'
  }else if(lost)s.result=(flying?'Краш на '+(g.limit/100).toFixed(2)+'×':'Мина')+' · −'+formatFC(stake)+' FC'
  else if((flying&&g.rtp&&x===(g.ceiling??1000))||(!flying&&n===(g.steps??(size-g.bombs.length)))||(valid&&a==='cash'&&(flying||n))){
    if(flying&&!Number.isSafeInteger(s.score+payout))throw Error('Balance overflow')
    changeBalance(s,payout)
    s.result='Забрали '+formatFC(payout)+' FC при '+(x/100).toFixed(2)+'×'
  }else return {kind:g.kind,id:g.id,hash:g.proof?.hash,luck:g.luck,firstChance:g.firstChance,flightId:g.flightId,auto:g.auto,ceiling:g.ceiling,steps:g.steps,exposure:g.exposure,rtp,x,opened:g.opened,size,mines:g.bombs?.length,stake:displayFC(stake),elapsed,payout:displayFC(payout)}
  event.round=g
  event.payout=payout
  event.x=rescued?105:lost&&flying?g.limit:x
  s.lastRound={kind:g.kind,id:g.id,total:g.total,flightId:g.flightId,lost:lost&&!rescued,...(g.secondDraw!=null?{second:1,rescued}:{}),x:event.x,at:now,payout,...(flying?{}:{stake,opened:g.opened,size,hit:lost?i:null,bombs:g.bombs})}
  s.game=null
  s.version++
  return null
}
