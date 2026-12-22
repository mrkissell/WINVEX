;(()=>{
const c=$('eSky').querySelector('canvas').getContext('2d'),{sin,cos,exp,PI}=Math
// Reuse radial sprites rather than allocating a gradient for every ripple.
const lights=new Map()
function spot(x,y,w,h,col,a){
 if(a<.008||y-h>1600||y+h<0||x+w<0||x-w>900)return
 const key=col+(w>110?'large':'small')
 let sprite=lights.get(key)
 if(!sprite){
   const n=w>110?128:24
   sprite=document.createElement('canvas')
   sprite.width=sprite.height=n*2
   const ctx=sprite.getContext('2d'),g=ctx.createRadialGradient(n,n,0,n,n,n)
   g.addColorStop(0,col);g.addColorStop(1,'transparent')
   ctx.fillStyle=g;ctx.fillRect(0,0,n*2,n*2)
   lights.set(key,sprite)
 }
 c.globalAlpha=Math.min(1,a)
 c.drawImage(sprite,x-w,y-h,2*w,2*h)
}
const scene=$('eSky')
scene.style.overflow='hidden'
const plate=document.createElement('div')
plate.style.cssText='position:absolute;inset:0;background:'+getComputedStyle(scene).backgroundImage+' center/cover;mask-image:linear-gradient(transparent,#000 20%);transform-origin:50% 50%'
scene.prepend(plate)
scene.style.background='radial-gradient(ellipse at 70% 25%,#123459,#020e21 65%)'
const smooth=q=>(q=Math.max(0,Math.min(1,q)),q*q*(3-2*q))
const path=t=>[-110+125*t-4*t*t+15*sin(t*1.6),91+93*t+8*t*t,1400-249*t+27*t*t]
const stars=Array.from({length:650},(_,j)=>[(sin(j*43.51)*989.31%1)*.96,(j*.618034%1)*2.7+.22])
let compact=false
function resizeSky(){
 const w=Math.min(800,Math.round(scene.clientWidth*Math.min(devicePixelRatio,1.6)))
 if(!w||c.canvas.width===w)return
 c.canvas.width=w;c.canvas.height=Math.round(w*16/9)
 c.setTransform(w/900,0,0,c.canvas.height/1600,0,0)
 compact=w<660
}
window.addEventListener('resize',()=>{if(page==='ember')resizeSky()})
function draw(t,clock,ended){
 const [X,Y,Z]=path(t),follow=smooth((t-2)/4),yaw=.155*follow+.055*sin(t*.95)*follow,pitch=(Math.atan2(Y,Z)-.19-.015*t)*smooth((t-.85)/3.3)
 const sy=sin(yaw),cy=cos(yaw),sp=sin(pitch),cp=cos(pitch)
 function project(a,b,d){
 let l=d*cy+a*sy,k=950/(l*cp+b*sp)
 return [450+(a*cy-d*sy)*k,785+(l*sp-b*cp)*k,k]
 }
 const [x,y,s]=project(X,Y,Z),f=.88+.08*sin(11*clock)+.04*cos(19*clock)
 const zoom=1+.52*follow,dx=-yaw*940,dy=950*Math.tan(pitch)
 plate.style.transform='translate('+dx/9+'%,'+dy/16+'%) scale('+zoom+')'
 c.globalAlpha=1;c.clearRect(0,0,900,1600);c.globalCompositeOperation='lighter'
 for(let j=1;j<(compact?430:stars.length);j++){
 let [a,b]=project(stars[j][0],stars[j][1],1)
 if(a<0||b<0||a>900||b>560+dy)continue
 let k=(.5+.5*sin(3*clock+j))**3
 spot(a,b,2+k,2+k,'#dff4ff',.3+.7*k)
 if(j%7===0){spot(a,b,17,17,'#66baff',k*.65);spot(a,b,2,13,'#ffffff',k);spot(a,b,10,2,'#ffffff',k)}
 }
 c.save();c.translate(450+dx,800+dy);c.scale(zoom,zoom);c.translate(-450,-800)
 {
 const x=450+950*X/Z
 spot(x,1130,140,550,'#ff600e',.34*f)
 const ripples=compact?104:170
 for(let j=0;j<ripples;j++){
 let d=j/ripples,z=d*d,b=787+810*z,shift=(5+24*d)*(sin(83*d-clock*3)+.6*sin(211*d+clock*4)),w=12+60*d
 let a=.5+.5*sin(320*d-clock*4+sin(91*d+t))
 let b2=b+4*d*sin(63*d-clock*2)
 spot(x+shift,b2,w*(1+a),1+4*d,'#ff650c',(.2+a)*f)
 spot(x+shift*1.2,b2,w*a+.5,1+2*d,'#ffe183',a*a*f)
 spot(210+shift,b2,w,2,'#ff9023',a*(1-d)*.75)
 spot(420+shift,b2,w*.7,2,'#ffe69b',a*(1-d)*.6)
 spot(900*(j*.618%1)+shift,b2,120*d+20,1+d*2,'#4499cf',.42*a)
 }
 
 }
 c.restore()
 if(ended){
   const age=Math.max(0,Math.min(1,(clock-endAt/1000)/1.6))
   for(let i=0;i<70;i++){
     let d=age*(80+i%9*19)
     spot(x+d*cos(i*4),y-60+d*sin(i*4)+100*age*age,9,9,'#ffab44',1-age)
   }
   return
 }
 for(let i=0;i<(compact?52:78);i++){
 let p=(i*.618+clock*.44)%1,[A,B,D]=path(Math.max(0,t-p*2.2)),[a,b]=project(A+p*56*sin(i*23+t),B-60*p-p*p*92,D+32*cos(i))
 spot(a,b,10,10,'#ff7018',1-p);spot(a,b,3,4,'#ffea89',1-p)
 }
 spot(x,y-83*s,264*s,255*s,'#ff6411',.6*f)
 const roll=.12*sin(t*1.65+clock*.7)-.14,spin=clock*.42+follow*.8
 function vertex(i,j){
 let a=i*PI/12+spin,r=[75,90,120,123,110,90][j],h=[0,56,156,208,239,250][j],w=r*cos(a)
 return project(X+w*cos(roll)-h*sin(roll),Y+h*cos(roll)+w*sin(roll),Z+r*sin(a))
 }
 function poly(v,color,line){
 c.beginPath();for(let p of v)c.lineTo(p[0],p[1]);c.closePath();c.fillStyle=color;c.fill()
 c.strokeStyle=line;c.lineWidth=1.25;c.stroke()
 }
 c.globalCompositeOperation='source-over';c.globalAlpha=1
 const depth=Array.from({length:24},(_,i)=>vertex(i+.5,2)[2])
 const strips=Array.from(depth,(_,i)=>i).sort((i,j)=>depth[i]-depth[j])
 for(let i of strips){
 let pts=[],a=vertex(i+.5,0),b=vertex(i+.5,5),g=c.createLinearGradient(a[0],a[1],b[0],b[1])
 ;['#ffdb55','#ffa21b','#ff650c','#e73f0d','#b32d13','#712027'].forEach((v,k)=>g.addColorStop(k/5,v))
 for(let j=0;j<=5;j++)pts.push(vertex(i,j))
 for(let j=5;j>=0;j--)pts.push(vertex(i+1,j))
 poly(pts,g,'#b84617')
 poly(pts,'rgba(68,6,2,'+(.09+.075*cos(spin+i*.262)+.05*sin(i*7))+')','#79220440')
 }
 poly(strips.map((_,i)=>vertex(i,0)),'#ed6309','#ffd655')
 c.globalCompositeOperation='lighter'
 spot(x,y,90*s,65*s,'#ffae08',f);spot(x,y-9*s,24*s,35*s,'#ffffb8',f)
}
let flight,endAt=0,stamp=0,frame,timer,serial=0,practice=false,sending=false,lastDraw=-100,lastPaint=-200
const format=x=>(x/100).toFixed(2)+'×'
const amount=()=>Number($('eStake').value.replace(',','.'))
const target=()=>Number($('eAuto').value.replace(',','.'))
const sheet=$('autoSheet'),draft=$('autoDraft')
const shown=x=>format(x).replace('.',',')
function units(){
 const m=/^(\d{1,10})(?:[.,](\d{1,6}))?$/.exec($('eStake').value)
 return m?BigInt(m[1]+(m[2]||'').padEnd(6,'0')):0n
}
function ceiling(){
 const stake=units(),cap=state.limits?.crash?.payout
 return practice||!stake||cap==null?1000:Math.min(1000,Number(BigInt(cap)*100n/stake))
}
function payout(x){
 const n=units()*BigInt(x)/100n
 return String(n/1000000n)+(','+String(n%1000000n).padStart(6,'0')).replace(/0+$/,'').replace(/,$/,'')
}
function readDraft(){
 return /^\d{1,2}([.,]\d{1,2})?$/.test(draft.value)?Math.round(Number(draft.value.replace(',','.'))*100):NaN
}
function preview(){
 const x=readDraft(),max=ceiling(),ok=x>=101&&x<=max
 $('autoRange').textContent=max<101?'Уменьшите ставку':'1,01× – '+shown(max)
 $('autoMinus').disabled=!(x>101)
 $('autoPlus').disabled=!(x<max)
 for(const b of $('autoChoices').children){
   b.disabled=+b.value>max
   b.classList.toggle('picked',+b.value===x)
 }
 $('autoStake').textContent=units()?$('eStake').value+' FC':'—'
 $('autoHint').textContent=ok?'Выплата при '+shown(x):'Проверьте коэффициент'
 $('autoResult').textContent=ok&&units()?payout(x)+' FC':'—'
 $('autoSave').disabled=!ok
 $('autoSave').textContent=ok?'Сохранить '+shown(x):'Сохранить'
 return ok
}
function setDraft(x){
 draft.value=shown(x).slice(0,-1)
 preview()
}
for(const x of [125,150,200,300,500]){
 const b=make('button','',x%100?shown(x):x/100+'×')
 b.type='button';b.value=x;b.onclick=()=>setDraft(x)
 $('autoChoices').append(b)
}
draft.oninput=preview
draft.onfocus=()=>draft.select()
$('autoMinus').onclick=()=>setDraft(readDraft()-1)
$('autoPlus').onclick=()=>setDraft(readDraft()+1)
$('autoClose').onclick=()=>sheet.close()
sheet.onclick=e=>{if(e.target===sheet)sheet.close()}
$('eAuto').onclick=()=>{
 if(state.game||sending||sheet.open)return
 setDraft(Math.round(target()*100))
 sheet.showModal()
}
$('eOn').onchange=()=>{
 if($('eOn').checked){
  $('eOn').checked=false
  $('eAuto').click()
 }
 paint()
}
$('autoForm').onsubmit=e=>{
 e.preventDefault()
 if(!preview()||sending||state.game)return
 $('eAuto').value=(readDraft()/100).toFixed(2)
 $('eOn').checked=true
 $('notice').textContent=''
 sheet.close()
 paint()
}
const proof=$('eProof')
$('eHash').onclick=()=>{
 if(!flight?.hash||performance.now()-stamp>=1700)return
 $('eProofTitle').textContent='Полёт №'+flight.id
 $('eDigest').textContent=flight.hash
 $('eCopy').textContent='Скопировать хеш'
 proof.showModal()
}
$('eDismiss').onclick=()=>proof.close()
proof.onclick=e=>{if(e.target===proof)proof.close()}
$('eCopy').onclick=async()=>{
 try{
   await navigator.clipboard.writeText($('eDigest').textContent)
   $('eCopy').textContent='Хеш скопирован'
 }catch{
   const range=document.createRange();range.selectNodeContents($('eDigest'))
   const selection=getSelection();selection.removeAllRanges();selection.addRange(range)
   $('eCopy').textContent='Скопируйте выделенный хеш'
 }
}
function paint(){
 if(page!=='ember'||!state)return
 const g=state.game,r=flight,age=performance.now()-stamp
 const fresh=r&&age<1700,waiting=fresh&&r.phase==='boarding',ended=fresh&&r.phase==='ended'
 $('eHash').disabled=!fresh||!r.hash
 const remaining=waiting?Math.max(0,r.start-r.now-age):0
 const mine=g?.kind==='crash'&&g.flightId===r?.id
 const test=g?!!g.test:practice,bank=test?state.testScore:leagueUI.bank()
 const paused=!test&&!state.limits?.crash?.enabled
 const done=r&&state.lastFlight===r.id&&!g
 const label=!fresh?'Соединение…':waiting?'До старта':ended?'Полёт завершён':'В полёте'
 $('ePhase').textContent='●  '+label
 $('eFactor').textContent=!fresh?'—':waiting?(remaining/1000).toFixed(1)+' с':format(r.x)
 $('eBank').textContent=(test?'Тест · ':leagueUI.useBonus()?'Бонусный ⇄ ':'Основной ⇄ ')+bank+' FC'
 $('eBank').disabled=!!g||sending
 for(const id of ['eStake','eOn','eAuto'])$(id).disabled=!!g||sending
 const auto=$('eOn').checked
 if(g&&sheet.open)sheet.close()
 const limit=g?.ceiling??ceiling(),x=Math.round(target()*100)
 $('eAuto').textContent=shown(x)
 $('eQuote').textContent=g?'Ставка '+g.stake+' FC · до '+format(limit):auto&&x>limit?'Уменьшите ставку или коэффициент':auto&&units()?'При '+shown(x)+' · '+payout(x)+' FC':'Ручной вывод · до '+format(limit)
 const cash=mine&&fresh&&r.phase==='flying'&&r.x<limit
 const go=$('eGo')
 go.disabled=sending||!fresh||!(cash||(!g&&!done&&waiting&&remaining>0&&!paused))
 go.textContent=sending?'Подтверждение…':!fresh?'Подключение…':cash?'Забрать '+money(Math.floor(g.stake*r.x*1e4)/1e6)+' FC':g&&waiting?'Ставка принята':done||!waiting||!remaining?'Ждём следующий полёт':paused?'Ставки на паузе':+bank<=0&&!test?'Открыть кошелёк':'Поставить '+(amount()||0)+' FC'
 $('eNote').textContent=$('notice').textContent||(done?state.result:'')||(test?'Тестовые FC · без вывода':'Возможен мгновенный краш. Ручной вывод по времени получения запроса сервером.')
}
let visualMs=0,lastTick=0
async function poll(id){
 if(id!==serial||page!=='ember')return
 if(!document.hidden)try{
  const started=performance.now()
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'flight',auth:tg?.initData||'',history:!flight||flight.phase==='ended'}),signal:AbortSignal.timeout?.(4500)})
  const r=await res.json()
  if(id!==serial||page!=='ember')return
  if(!r.id||!r.phase||performance.now()-started>1700)throw Error()
  if(r.phase==='ended'&&flight?.phase!=='ended')endAt=performance.now()
  if(flight&&flight.id!==r.id&&!r.history)r.history=[flight.x]
  if(!flight||flight.id!==r.id){visualMs=Math.max(0,r.now-r.start);lastTick=0}
  flight=r;stamp=performance.now()
  if(r.history)$('ePast').replaceChildren(...r.history.map(x=>make('b','',format(x))))
  paint()
 }catch{if(id===serial)stamp=-Infinity}
 if(id===serial)timer=setTimeout(()=>poll(id),flight?.phase==='flying'?180:650,id)
}
function tick(now){
 if(page!=='ember')return
 if(now-lastDraw>=(reducedMotion?180:15)&&!document.hidden&&!proof.open&&!sheet.open){
  lastDraw=now
  // Keep camera time separate from server-only odds and cashout.
  const r=flight,dt=Math.max(0,Math.min(65,now-lastTick))
  lastTick=now
  if(r&&r.phase==='flying'&&now-stamp<1700){
    const goal=r.now-r.start+Math.max(0,now-stamp)
    const diff=goal-visualMs
    visualMs=diff>1800?goal:visualMs+Math.min(Math.max(0,diff),dt*(1+Math.max(0,diff-dt)/320))
  }
  const elapsed=visualMs/1000
  const t=elapsed<6?elapsed:6+3*(1-exp(-(elapsed-6)/3))
  draw(t+(elapsed>9 ? .13*sin((elapsed-9)*.55):0),now/1000,r?.phase==='ended')
 }
 if(now-lastPaint>110&&(flight?.phase==='boarding'||now-stamp>=1700)){
   lastPaint=now;paint()
 }
 frame=requestAnimationFrame(tick)
}
function show(name){
 if(proof.open)proof.close()
 if(sheet.open)sheet.close()
 serial++;clearTimeout(timer);cancelAnimationFrame(frame)
 $('ember').hidden=name!=='ember'
 if(name!=='ember')return
 resizeSky();visualMs=0;lastTick=0;flight=null;$('notice').textContent='';$('ePast').replaceChildren()
 paint();poll(serial);frame=requestAnimationFrame(tick)
}
function enter(){
 if(state.game&&state.game.kind!=='crash')return resumeRound()
 mode='crash';practice=!!state.game?.test
 if(state.game){
   $('eStake').value=state.game.stake
   $('eOn').checked=!!state.game.auto
   if(state.game.auto)$('eAuto').value=(state.game.auto/100).toFixed(2)
 }
 tab('ember')
}
$('enterFire').onclick=enter
$('enterFire').onkeydown=e=>{if(['Enter',' '].includes(e.key))enter()}
$('eExit').onclick=()=>tab('arcade')
$('eMusic').onclick=()=>{$('menuMusic').click();$('eMusic').textContent=$('menuMusic').getAttribute('aria-pressed')==='true'?'♫':'♩̸'}
$('eBank').onclick=()=>{if(!state.game&&!sending){practice=false;leagueUI.toggle(!leagueUI.useBonus());paint()}}
$('eStake').oninput=()=>{$('notice').textContent='';paint()}
$('eGo').onclick=async()=>{
 if(sending||busy||!flight||$('eGo').disabled)return
 paint()
 if($('eGo').disabled)return
 const g=state.game
 if(!g&&!practice&&+leagueUI.bank()<=0)return tab('wallet')
 const autoX=$('eOn').checked?Math.round(target()*100):null
 if(!g&&autoX!==null&&autoX>ceiling())return $('eAuto').click()
 if(!g&&(!(amount()>0)||!Number.isFinite(amount())||autoX!==null&&(!Number.isInteger(autoX)||autoX<101||autoX>1000||Math.abs(target()*100-autoX)>.00001))){
  $('notice').textContent='Проверьте ставку и автовывод от 1,01× до 10×';paint();return
 }
 sending=true;paint()
 try{
  if(g)await api('cash',undefined,{roundId:g.id,test:!!g.test})
  else await api('crash',undefined,{gameVersion:'ember1',stake:$('eStake').value.replace(',','.'),test:practice,flightId:flight.id,autoX,limitRevision:state.limits?.revision,termsId:state.terms.crash,expectedHash:flight.hash})
 }finally{sending=false;paint()}
}
document.addEventListener('visibilitychange',()=>{
 if(page!=='ember')return
 stamp=-Infinity;clearTimeout(timer);serial++
 if(!document.hidden){paint();poll(serial)}
})
window.ember={enter,show,paint}
})()
