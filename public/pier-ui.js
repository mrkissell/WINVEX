import {targets,pierPayout,microStake} from './pier-terms.js'
const room=document.createElement('dialog')
room.id='coinPier'
room.innerHTML=`<div class="pierScene"><div class="pierHead"><button aria-label="Назад">←</button><strong>Монетный причал</strong><button aria-label="Музыка">♫</button></div><b class="pierBank"></b><div class="pierLake"><div class="pierAim"></div><i class="pierCoin">W</i><b class="pierInfo"></b></div><div class="pierSheet"><output aria-live="polite"></output><label>Ставка, FC<input inputmode="decimal" value="1" maxlength="14"></label><button class="pierThrow">Бросить</button><div class="pierQuick"><button>½</button><button>×2</button><button>Макс</button></div><small>При попадании <b></b></small></div></div>`
document.body.append(room)
const get=q=>room.querySelector(q),lake=get('.pierLake'),coin=get('.pierCoin'),input=get('input'),submit=get('.pierThrow'),out=get('output')
const positions=[[12,63],[31,58],[50,54],[69,49],[88,45]]
let selected=2,wallet=null,pending=false
const fc=m=>(m/1e6).toLocaleString('ru-RU',{maximumFractionDigits:6})
const docks=targets.map((t,i)=>{
 const b=document.createElement('button');b.className='pierDock';b.setAttribute('aria-label',t.name)
 b.style.cssText='--tone:'+t.color+';left:'+positions[i][0]+'%;top:'+positions[i][1]+'%'
 b.onclick=()=>{if(!pending){selected=i;out.textContent='';paint()}}
 lake.append(b);return b
})
function paint(){
 const t=targets[selected],[x,y]=positions[selected],stake=microStake(input.value)
 docks.forEach((b,i)=>{b.setAttribute('aria-pressed',i===selected);b.disabled=pending})
 const info=get('.pierInfo')
 info.style.left=Math.max(25,Math.min(75,x))+'%';info.style.top=y+'%'
 info.textContent=t.name+' · '+(t.permille/10).toLocaleString('ru-RU')+'% · '+(900/t.permille).toLocaleString('ru-RU')+'×'
 get('.pierBank').textContent=(wallet?Number(wallet.score).toLocaleString('ru-RU',{maximumFractionDigits:6}):'…')+' FC'
 get('.pierSheet small b').textContent=fc(pierPayout(stake,selected))+' FC'
 input.disabled=pending
 submit.textContent=wallet?'Бросить':'Обновить'
 submit.disabled=pending||!!wallet&&(!stake||stake>Number(wallet.score)*1e6+.001)
 get('.pierAim').style.cssText='width:'+Math.hypot((x-13)*lake.clientWidth/100,(y-83)*lake.clientHeight/100)+'px;transform:rotate('+Math.atan2((y-83)*lake.clientHeight,(x-13)*lake.clientWidth)+'rad)'
}
async function flight(r){
 const [x,y]=positions[r.target],dx=((r.lost?Math.min(97,x+8):x)-13)*lake.clientWidth/100,dy=((r.lost?y+8:y)-83)*lake.clientHeight/100
 const frames=Array.from({length:37},(_,i)=>{const p=i/36;return {transform:'translate('+dx*p+'px,'+(dy*p-4*p*(1-p)*lake.clientHeight*.23)+'px) rotateY('+p*1080+'deg) scale('+(1-p*.52)+')'}})
 const anim=coin.animate(frames,{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?0:1100,fill:'forwards'})
 await anim.finished
 const ring=document.createElement('i');ring.className='pierRipple';ring.style.left='calc(13% + '+dx+'px)';ring.style.top='calc(83% + '+dy+'px)';lake.append(ring)
 setTimeout(()=>ring.remove(),850);anim.cancel()
}
async function run(view=false){
 if(pending)return
 pending=true;input.blur();out.textContent='';paint()
 try{
 const result=await submitAdminOperation('pier',{op:view||!wallet?'view':'throw',rules:'pier1',target:selected,amount:input.value,rev:wallet?.rev})
 const shot=!view&&wallet
 wallet=result
 if(shot)await flight(result.last)
 if(result.last)out.textContent=(shot?'':'Прошлый бросок · ')+(result.last.lost?'Монета упала в воду':'Попадание · '+fc(result.last.payout)+' FC')
 }catch(e){wallet=null;out.textContent=e.message}finally{pending=false;paint()}
}
get('.pierHead button').onclick=()=>room.close()
get('.pierHead button:last-child').onclick=()=>document.getElementById('menuMusic')?.click()
input.oninput=paint;input.onkeydown=e=>{if(e.key==='Enter')input.blur()}
submit.onclick=()=>run()
Array.from(get('.pierQuick').children).forEach((b,i)=>b.onclick=()=>{if(pending||!wallet)return;const a=microStake(input.value),max=Math.min(1e12,Math.round(Number(wallet.score)*1e6));input.value=String(Math.min(max,[Math.floor(a/2),a*2,max][i])/1e6);paint()})
new ResizeObserver(()=>{if(room.open)paint()}).observe(lake)
const card=document.createElement('article')
card.id='enterPier';card.tabIndex=0;card.setAttribute('role','button');card.textContent='Монетный причал'
card.onclick=()=>{if(!state||pending)return;room.showModal();run(true)}
card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();card.click()}}
document.querySelector('#collection .covers').append(card)

