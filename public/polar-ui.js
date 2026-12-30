(()=>{
const dlg=document.createElement('dialog')
dlg.id='polarRoom'
dlg.innerHTML=`<div class="polarTitle"><button aria-label="Назад">←</button><strong>Полярный экспресс</strong></div><div class="polarView"></div><div class="polarGrid"></div><h3>Последняя станция</h3><output aria-live="polite"></output><div class="polarWallet"><label>Основной баланс<b></b></label><label>Ставка, FC<input inputmode="decimal" value="1" maxlength="17"></label></div><button class="polarSpin">Крутить</button><button class="polarBonus">Бонусная игра · 9 спинов</button><small>3–5 одинаковых подряд с любого места в горизонтальном ряду. за ряд 2,15× / 6,45× / 19,35×. Сбор по полю: 5 / 6 / 7 / 8+ одинаковых дают 1× / 2× / 4× / 8×. Призы складываются. 3 билета открывают 9 бесплатных спинов по ставке запуска.</small>`
document.body.append(dlg)
const get=q=>dlg.querySelector(q),spin=get('.polarSpin'),input=get('input'),out=get('output')
let data=null,working=false
const names=['Часы','Ключ','Лиса','Фонарь','Билет','Паровоз','Шапка','Компас','Свисток']
const tiles=Array.from({length:15},()=>get('.polarGrid').appendChild(document.createElement('img')))
function render(){
 const r=data?.round,left=r?.left||0
 tiles.forEach((t,i)=>{const v=r?.cells[i]??(i%4);t.src='/polar-'+v+'.webp';t.alt=names[v];t.className=r?.lines.some(([row,n,start=0])=>row===Math.floor(i/5)&&i%5>=start&&i%5<start+n)||r?.collect?.includes(v)||r?.trigger&&v===4?'lit':''})
 get('label b').textContent=(data?.score||'0')+' FC'
 input.disabled=working||!!left
 if(left)input.value=String(r.stake/1e6)
 get('.polarBonus').disabled=working||!left;get('.polarBonus').textContent=left?'Бонусная игра · осталось '+left:'Бонусная игра · нужно 3 билета';spin.hidden=!!left;spin.disabled=working
 spin.textContent=!data?'Обновить':left?(r.trigger?'Начать бонус':'Бесплатное вращение'):'Крутить за '+(input.value||'0')+' FC'
 out.textContent=[r?.collect?.length?'Сбор · '+r.collect.map(v=>names[v]+' ×'+r.cells.filter(c=>c===v).length).join(', '):'',left?'Бесплатных вращений · '+left:'',r?.payout?'Выигрыш · '+r.payout/1e6+' FC':r&&!left?'Раунд завершён':''].filter(Boolean).join(' · ')||'Ставки на основные FC'
}
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const snow=document.createElement('div')
snow.className='polarSnow'
snow.setAttribute('aria-hidden','true')
get('.polarView').append(snow)
for(let i=0;i<48;i++){
 const flake=document.createElement('i'),near=i%3
 flake.style.cssText='left:'+((i*47)%125)+'%;width:'+(1+near)+'px;height:'+(1+near)+'px;opacity:'+(0.35+.2*near)+';animation-duration:'+(4.8-near*1.35)+'s;animation-delay:-'+((i*1.71)%6)+'s'
 snow.append(flake)
}
function symbol(v){
 const img=document.createElement('img')
 img.src='/polar-'+v+'.webp';img.alt=''
 return img
}
function startReels(){
 const grid=get('.polarGrid'),base=grid.getBoundingClientRect()
 const reels=[]
 for(let col=0;col<5;col++){
  const top=tiles[col].getBoundingClientRect(),bottom=tiles[col+10].getBoundingClientRect()
  const pitch=(bottom.top-top.top)/2
  const mask=document.createElement('div'),strip=document.createElement('div')
  mask.className='polarReel';mask.setAttribute('aria-hidden','true')
  mask.style.cssText='left:'+(top.left-base.left-grid.clientLeft)+'px;top:'+(top.top-base.top-grid.clientTop)+'px;width:'+top.width+'px;height:'+(bottom.bottom-top.top)+'px'
  strip.className='polarStrip';mask.append(strip);grid.append(mask)
  const cycle=Array.from({length:8},(_,j)=>j<3?(data.round?.cells[col+5*j]??((col+5*j)%4)):Math.floor(Math.random()*9))
  for(const v of [...cycle,...cycle,...cycle])strip.append(symbol(v))
  strip.style.setProperty('--pitch',pitch+'px')
  strip.style.setProperty('--tileHeight',top.height+'px')
  if(data.round?.left)for(const i of data.round.sticky||[]){
   if(i%5!==col)continue
   const pin=symbol(2);pin.className='polarPin';pin.style.top=Math.floor(i/5)*pitch+'px';mask.append(pin)
  }
  const loop=strip.animate([{transform:'translateY(0)'},{transform:'translateY('+(-8*pitch)+'px)'}],{duration:580,iterations:Infinity})
  reels.push({mask,strip,loop,pitch,col})
 }
 return reels
}
async function stopReels(reels,result){
 await Promise.all(reels.map(async({strip,loop,pitch,col})=>{
  const y=new DOMMatrix(getComputedStyle(strip).transform).m42
  loop.cancel()
  const end=Math.ceil(-y/pitch)+5+col*2
  for(let i=0;i<3;i++)strip.children[end+i].src='/polar-'+result.cells[i*5+col]+'.webp'
  const last=-end*pitch
  await strip.animate([
   {transform:'translateY('+y+'px)',easing:'cubic-bezier(.15, .48, .35, 1)'},
   {transform:'translateY('+(last-2)+'px)',offset:.94},
   {transform:'translateY('+last+'px)'}
  ],{duration:610+col*150,fill:'forwards'}).finished
 }))
}
async function request(view){
 if(working)return
 working=true;spin.disabled=true;input.disabled=true
 const reels=!view&&data&&!reduced.matches?startReels():[]
 if(reels.length)out.textContent='Барабаны вращаются…'
 try{
   const op=view||!data?'view':data.round?.left?'free':'spin'
   const response=await submitAdminOperation('express',{rules:'express9',op,amount:input.value,rev:data?.rev})
   if(reels.length)await stopReels(reels,response.round)
   data=response;working=false;render()
 }catch(e){working=false;data=null;render();out.textContent=e.message}finally{for(const {mask,loop} of reels){loop.cancel();mask.remove()}}
}
input.oninput=()=>{if(!working)spin.textContent='Крутить за '+(input.value||'0')+' FC'}
get('.polarBonus').onclick=()=>request(false)
spin.onclick=()=>request(false)
get('.polarTitle button').onclick=()=>dlg.close()
window.polarMenu=()=>{
 if(!state||document.getElementById('enterPolar'))return
 const card=make('article','','Полярный экспресс');card.id='enterPolar';card.tabIndex=0;card.setAttribute('role','button')
 card.onclick=()=>{dlg.showModal();request(true)}
 card.onkeydown=e=>{if(e.key==='Enter')card.click()}
 document.querySelector('#collection .covers').append(card)
}
})()

