// Public deterministic draws. Counter blocks are SHA-256 in big-endian order.
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const sha=async text=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))
export const digest=async text=>hex(await sha(text))
export function passPay(stake,width,n){
  if(!n)return 0
  return Number(BigInt(stake)*9n*BigInt(width)**BigInt(n)/(10n*BigInt(width-1)**BigInt(n)))
}
export async function prepare(){
  const secret=hex(crypto.getRandomValues(new Uint8Array(32)))
  return {secret,hash:await digest(secret)}
}
export async function generator(proof){
  const {secret,client,kind}=proof
  const blocks=await Promise.all(Array.from({length:kind==='aurora'?10:6},(_,i)=>sha([secret,client,kind,i].join(':'))))
  let i=0
  return n=>{
    let x
    do{
      const b=blocks[i>>3]
      if(!b)throw Error('Draw exhausted')
      x=new DataView(b.buffer).getUint32(i++%8*4)
    }while(x>=Math.floor(4294967296/n)*n)
    return x%n
  }
}
export function diceOdds(target){
  return Number.isInteger(target)&&target>=2&&target<=12?2160/(6-Math.abs(7-target)):0
}
export const wheel=[0,100,0,50,0,300,0,150,0,0]
export const routes={tower:3,ladder:2,sweeper:6}
export function routeOdds(kind,route,level){
  if(kind==='wheel')return 300
  const width=routes[kind]
  if(!Number.isInteger(width)||!Array.isArray(route)||route.length<2||route.length>4||
    route.some(i=>!Number.isInteger(i)||i<0||i>=width))return 0
  if(kind==='sweeper'){
    if(![1,2,3].includes(level)||level===1&&route.length<3||new Set(route).size!==route.length||route.length>6-level)return 0
    let a=60,b=1
    for(let i=0;i<route.length;i++){a*=6-i;b*=6-level-i}
    return Math.floor(a/b)
  }
  return Math.floor(60*width**route.length/(width-1)**route.length)
}
export function routeResult(kind,route,level,rand){
  if(kind==='wheel'){
    const sector=rand(10)
    return {sector,x:wheel[sector]}
  }
  const bad=[],pool=[0,1,2,3,4,5]
  if(kind==='sweeper')for(let i=0;i<level;i++)bad.push(pool.splice(rand(pool.length),1)[0])
  else for(let i=0;i<route.length;i++)bad.push(rand(routes[kind]))
  const hit=route.findIndex((c,i)=>kind==='sweeper'?bad.includes(c):bad[i]===c)
  return {route,bad,hit,level,x:hit<0?routeOdds(kind,route,level):0}
}
export function layout(n,rand){
  const pool=Array.from({length:25},(_,i)=>i)
  return Array.from({length:n},()=>pool.splice(rand(pool.length),1)[0])
}
// Position 0 denotes the first pick. The remaining positions are uniform offsets.
export function firstPickLayout(n,chance,rand){
  if(!Number.isInteger(chance)||chance<20||chance>100)throw Error('Invalid first pick probability')
  const offsets=rand(100)<chance?[]:[0]
  const rest=Array.from({length:24},(_,i)=>i+1)
  while(offsets.length<n)offsets.push(rest.splice(rand(rest.length),1)[0])
  return offsets
}
export const placeOffsets=(offsets,first)=>offsets.map(x=>(first+x)%25)
// Column-major grid. Only the longest left-to-right match pays per spin.
export const auroraLines=[[0,0,0,0,0],[1,1,1,1,1],[2,2,2,2,2],[0,1,2,1,0],[2,1,0,1,2]]
export function slotPeak(slot='classic'){
  return slot==='classic'?1150:slot==='bonus'?480:slot==='plus'?780:0
}
export function aurora(rand,slot='classic'){
  if(!slotPeak(slot))throw Error('Invalid slot mode')
  const lights=slot==='classic'?rand(16):0,spins=[]
  let x=lights===15?100:0
  const length=slot==='plus'?5:slot==='bonus'||lights===15?3:1
  const pays=slot==='plus'?[0,0,0,25,45,130]:slot==='bonus'?[0,0,0,60,90,160]:[0,0,0,150,200,350]
  for(let i=0;i<length;i++){
    const grid=Array.from({length:15},()=>rand(4))
    let line=-1,count=2
    auroraLines.forEach((rows,j)=>{
      let n=1
      while(n<5&&grid[n*3+rows[n]]===grid[rows[0]])n++
      if(n>count){count=n;line=j}
    })
    const win=pays[count]*(slot==='plus'&&i===4?2:1)
    spins.push({grid,line,count:line<0?0:count,win})
    x+=win
  }
  return {lights,spins,x,slot}
}
// Solve p*x + (1-p)*0.03*1.05 = target, rounded to one number.
export function numberCut(x,rate=90){
  return Math.round((rate*100-315)*1e6/(100*x-315))
}
export function flightStop(rate,roll){
  return Math.max(100,Math.min(1001,1+Math.floor(((rate*100-315)*1e6+315*roll)/(100*roll))))
}
export async function secondChance(p,id){
  const draw=await generator({...p,kind:p.kind+"-second-v1",client:p.client+":"+id})
  return draw(100)<3
}
export async function verify(bet,detail){
  const p=detail.proof,r=detail.outcome,k=bet.kind
  if(!p||!r||k!==p.kind||r.kind&&r.kind!==k)return false
  if(await digest(k==='crash'?[p.secret,p.client,p.rate,...(p.total?['total']:[])].join(':'):p.secret)!==p.hash)return false
  const pay=x=>Number(BigInt(bet.stake)*BigInt(x)/100n)
  const eligible=r.second===1
  const hit=eligible&&await secondChance(p,r.id)
  if(eligible&&bet.id&&bet.id!==r.id)return false
  const match=x=>x===r.x&&pay(x)===bet.payout
  const rand=await generator(p)
  if(k==='pass'){
    const w=r.width,n=r.opened.length
    if(![2,3,4].includes(w)||n>6||r.traps.length!==6||r.traps.some(v=>v!==rand(w))||
      r.opened.some((v,i)=>!Number.isInteger(v)||v<0||v>=w||v===r.traps[i]))return false
    return r.lost?n<6&&r.hit===r.traps[n]&&bet.payout===0:n>0&&r.hit===null&&bet.payout===passPay(bet.stake,w,n)
  }
  if(k==='crash'){
    const stop=p.total?flightStop(p.rate,1+rand(1000000)):Math.max(100,Math.min(1001,1+Math.floor(p.rate*1000000/(1+rand(1000000)))))
    if(r.rescued||r.lost&&eligible)return p.client===String(r.flightId)&&stop===p.stop&&(hit?r.rescued===true&&!r.lost&&match(105):!r.rescued&&r.lost&&r.x===stop&&bet.payout===0)
    return p.client===String(r.flightId)&&stop===p.stop&&(r.lost?r.x===stop&&bet.payout===0:r.x<stop&&match(r.x))
  }
  if(k==='mines'){
    const first=r.opened[0]??r.hit
    const direct=detail.firstChance!=null
    if(direct&&(!Number.isInteger(detail.firstChance)||detail.firstChance<20||detail.firstChance>100))return false
    const bombs=direct?placeOffsets(firstPickLayout(bet.mines,detail.firstChance,rand),first):layout(bet.mines,rand)
    const protectedFirst=!direct&&rand(100)<(detail.bonus||0)
    if(protectedFirst&&bombs.includes(first)){
      const safe=Array.from({length:25},(_,i)=>i).filter(i=>!bombs.includes(i))
      bombs[bombs.indexOf(first)]=safe[rand(safe.length)]
    }
    let a=BigInt(detail.rate)*BigInt(bet.stake),b=100n
    if(direct){a*=100n;b*=BigInt(detail.firstChance)}
    for(let i=direct?1:0;i<r.opened.length;i++){a*=BigInt(25-i);b*=BigInt(25-bet.mines-i)}
    if(r.total){
      a=(a/BigInt(detail.rate))*(BigInt(detail.rate)*100n-315n)*100n+315n*b*BigInt(bet.stake)
      b*=10000n
    }
    const failure=r.hit!=null
    if(failure&&(!bombs.includes(r.hit)||!!r.rescued!==hit)||!failure&&r.rescued||!!r.lost!==(failure&&!hit))return false
    return BigInt(bet.payout)===(failure?(hit?BigInt(bet.stake)*105n/100n:0n):a/b)&&JSON.stringify(bombs)===JSON.stringify(detail.bombs)&&r.opened.every(i=>!bombs.includes(i))&&(!r.lost||bombs.includes(r.hit))
  }
  if(k==='aurora'){
    if(!slotPeak(r.slot))return false
    const rolled=aurora(rand,r.slot)
    return match(rolled.x)&&r.lights===rolled.lights&&JSON.stringify(rolled.spins)===JSON.stringify(r.spins)
  }
  if(k==='dice'){
    const a=rand(6)+1,b=rand(6)+1
    return !!diceOdds(r.target)&&r.dice.length===2&&a===r.dice[0]&&b===r.dice[1]&&match(a+b===r.target?diceOdds(r.target):0)
  }
  if(k==='plinko'){
    const board={low:[170,125,105,45,30],medium:[470,210,110,30,22],high:[1010,300,90,25,10]}[r.risk]
    const i=r.path.reduce((a,b)=>a+b,0)
    return r.path.length===8&&r.path.every(v=>v===rand(2))&&match(board[Math.min(i,8-i)])
  }
  if(k==='darts')return r.radius===rand(10000)&&r.angle===rand(360)&&match(r.radius<400?500:r.radius<1600?200:r.radius<4800?50:0)
  if(k==='number'){
    const modern=r.step!=null
    if(modern&&(!eligible||!Number.isInteger(r.step)||r.step<1||r.step>59||!['low','high'].includes(r.side)))return false
    const factor=Math.floor(6000/(modern?r.step:r.chance))
    const cut=modern?numberCut(factor,r.total?90:80):r.chance*10000
    if(modern&&cut!==r.cut)return false
    const win=r.side==='low'?r.value<cut:r.value>=1000000-cut
    return !!r.rescued===(!win&&hit)&&r.value===rand(1000000)&&match(win?factor:hit?105:0)
  }
  const check=routeResult(k,r.route,r.level,rand)
  return match(check.x)&&Object.keys(check).every(key=>JSON.stringify(check[key])===JSON.stringify(r[key]))
}
