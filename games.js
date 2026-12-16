export const UNIT=1e6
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
export function multiplier(size,bombs,n){
  if(!n)return 100
  let a=97n,b=1n
  for(let i=0;i<n;i++){a*=BigInt(size-i);b*=BigInt(size-bombs-i)}
  return Number(a/b)
}
export function play(s,c,now,event={}){
  // Keep practice rounds out of the payout wallet, even for legacy clients.
  const test=!!s.practice?.game||(!s.game&&c.test===true)
  if(!test)return round(s,c,now,event)
  const bank=s.practice??={score:0}
  const local={score:bank.score,game:bank.game,banned:s.banned,version:s.version}
  const starting=!bank.game&&['crash','mines'].includes(c.action)&&c.version===s.version
  const preset=starting?bank.scenarios?.[c.action]||'normal':'normal'
  if(starting&&preset!==(c.scenario||'normal')){
    event.error='Тестовый сценарий изменился. Обновите игру и проверьте условия.'
    return null
  }
  const visible=round(local,c,now,event,preset)
  if(starting&&event.round&&bank.scenarios)delete bank.scenarios[c.action]
  bank.score=local.score
  bank.game=local.game||null
  s.version=local.version
  if(local.result!==undefined)s.result=local.result?'Тест · '+local.result:''
  if(local.lastRound)s.lastRound=local.lastRound
  if(event.round)event.test=true
  return visible?{...visible,test:true,scenario:local.game?.scenario||'normal'}:null
}
function round(s,c,now,event={},preset='normal'){
  const valid=s.version===c.version, a=c.action
  if(!s.game&&valid&&['crash','mines'].includes(a)){
    if(s.banned){event.error='Новые ставки заблокированы.';return null}
    const stake=parseStake(c.stake)
    const mines=c.mines
    if(!stake||stake>s.score){ event.error='Укажите ставку в пределах баланса.';return null }
    if(a==='mines'&&(!Number.isInteger(mines)||mines<1||mines>24)){
      event.error='Выберите от 1 до 24 мин.';return null
    }
    const max=a==='crash'?1000:multiplier(25,mines,25-mines)
    if(!Number.isSafeInteger(s.score-stake+Number(BigInt(stake)*BigInt(max)/100n))){
      event.error='Уменьшите ставку или измените число мин.';return null
    }
    s.score-=stake
    s.result=''
    s.version++
    const g=s.game={id:crypto.randomUUID(),stake,kind:a,start:now,opened:[]}
    if(preset!=='normal')g.scenario=preset
    if(a==='crash')g.limit=['120','200','500'].includes(preset)?Number(preset):Math.max(100,Math.min(1000,Math.floor(97000000/(1+random(1000000)))))
    else{
      g.size=25
      g.bombs=[]
      while(g.bombs.length<mines){
        const i=random(25)
        if(!g.bombs.includes(i))g.bombs.push(i)
      }
    }
    event.round=g
  }
  const g=s.game
  if(!g)return null
  const flying=g.kind==='crash',i=c.cell,size=g.size||16,stake=g.stake||10*UNIT
  let lost=false
  if(!flying&&valid&&a==='open'&&Number.isInteger(i)&&i>=0&&i<size&&!g.opened.includes(i)){
    if(!g.opened.length&&['safe','bomb'].includes(g.scenario)){
      const hit=g.bombs.includes(i)
      if(hit&&g.scenario==='safe'){
        const safe=Array.from({length:size},(_,j)=>j).filter(j=>!g.bombs.includes(j))
        g.bombs[g.bombs.indexOf(i)]=safe[random(safe.length)]
      }else if(!hit&&g.scenario==='bomb')g.bombs[random(g.bombs.length)]=i
      delete g.scenario
    }
    lost=g.bombs.includes(i)
    if(!lost){g.opened.push(i);s.version++}
  }
  const n=g.opened.length,elapsed=Math.max(0,now-g.start)
  const x=flying?100+Math.floor(elapsed/100):multiplier(size,g.bombs.length,n)
  if(flying)lost=x>=g.limit
  const payout=lost?0:Number(BigInt(stake)*BigInt(x)/100n)
  if(lost)s.result=(flying?'Краш на '+(g.limit/100).toFixed(2)+'×':'Мина')+' · −'+stake/UNIT+' FC'
  else if((!flying&&n===size-g.bombs.length)||(valid&&a==='cash'&&(flying||n))){
    if(!Number.isSafeInteger(s.score+payout))throw Error('Balance overflow')
    s.score+=payout
    s.result='Забрали '+payout/UNIT+' FC при '+(x/100).toFixed(2)+'×'
  }else return {kind:g.kind,x,opened:g.opened,size,mines:g.bombs?.length,stake:stake/UNIT,elapsed,payout:payout/UNIT}
  event.round=g
  event.payout=payout
  event.x=lost&&flying?g.limit:x
  s.lastRound={kind:g.kind,lost,x:event.x,at:now}
  s.game=null
  s.version++
  return null
}
