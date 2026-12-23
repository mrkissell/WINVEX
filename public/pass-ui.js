import {passPay} from './proof.js?v=pass1'
const panel=document.createElement('dialog')
panel.id='summit'
panel.innerHTML=`<div class="ridge"><div class="passHead"><button aria-label="Назад">←</button>Лунный перевал<button aria-label="Музыка">♫</button></div>
<div class="bridges"></div><div class="passSheet"><output aria-live="polite"></output>
<div class="passSetup">
<div class="passLine"><strong>Параметры ставки</strong><button id="pBank"></button></div>
<div class="passModes"><button>Прогулка</button><button>Подъём</button><button>Экстрим</button></div>
<div id="pHint"></div><label for="pStake">Ставка, FC</label>
<div class="pAmount"><button>−</button><input id="pStake" inputmode="decimal" value="1" maxlength="17" autocomplete="off"><button>+</button></div>
<div class="passAdjust"><button>½</button><button>×2</button><button>Макс</button></div>
<div class="passLine">Первый этаж <b id="pOffer"></b></div></div>
<div id="pRound"></div><button id="pSubmit"></button></div></div>`
document.body.append(panel)
const find=q=>panel.querySelector(q),board=find('.bridges'),input=find('input'),submit=find('#pSubmit'),msg=find('output')
let width=3,locked=false,lastKey='',end=null
const fmt=n=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:6})
const odds=(w,n)=>(Math.round(90*(w/(w-1))**n)/100).toFixed(2).replace('.',',')+'×'
const units=()=>{const m=/^(\d{1,10})(?:[.,](\d{1,6}))?$/.exec(input.value.trim());return m?Number(m[1])*1e6+Number((m[2]||'').padEnd(6,'0')):0}
function offer(){
 const a=units()
 find('#pOffer').textContent=odds(width,1)+' · '+fmt(passPay(a,width,1)/1e6)+' FC'
 submit.disabled=locked||!a||a>Math.round(Number(leagueUI.bank())*1e6)||state.banned
}
function paint(){
 if(!panel.open)return
 const g=state.game
 if(locked&&!g&&lastKey&&!end)return
 if(g&&g.kind!=='pass'){panel.close();return}
 if(g){width=g.width;end=null}
 const path=g?.opened||end?.opened||[],n=path.length
 const key=JSON.stringify([g?.id,end?.id,width,n])
 if(key!==lastKey){
  lastKey=key
  const old=board.querySelector('img')?.getBoundingClientRect()
  board.replaceChildren()
  board.style.setProperty('--cols',width)
  panel.classList.toggle('climbing',!!g||!!end)
  for(let i=5;i>=0;i--){
   const line=document.createElement('div')
   for(let j=0;j<width;j++){
    const b=document.createElement('button')
    b.setAttribute('aria-label','Этаж '+(i+1)+', мостик '+(j+1))
    b.disabled=!g||i!==n
    b.onclick=()=>act('passStep',j)
    if(path[i]===j)b.textContent='🐾'
    if(end?.traps[i]===j)b.className=end.lost&&i===n?'broken':'trap'
    line.append(b)
   }
   const x=document.createElement('b');x.textContent=odds(width,i+1);line.append(x)
   board.append(line)
  }
  const fox=document.createElement('img');fox.src='fox-awake.png';fox.alt='Лисёнок'
  const target=n?board.children[6-n].children[path[n-1]]:board
  target.append(fox)
  if(n&&old&&!end&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const box=fox.getBoundingClientRect(),dx=old.left-box.left,dy=old.top-box.top
   fox.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'translate('+dx/2+'px,'+(dy/2-35)+'px)'},{transform:'none'}],{duration:460,easing:'ease-out'})
  }
 }
 find('.passSetup').hidden=!!g||!!end
 if(end){find('#pRound').hidden=true;submit.textContent='К ставке';submit.disabled=locked;return}
 find('#pRound').hidden=!g
 if(g){
  find('#pRound').textContent='Ставка '+fmt(g.stake)+' FC  ·  Этаж '+n+' из 6 · Далее '+fmt(passPay(Math.round(Number(g.stake)*1e6),width,n+1)/1e6)+' FC'
  submit.textContent=n?'Забрать '+fmt(g.payout)+' FC':'Выберите мостик'
  submit.disabled=!n||locked
 }else{
  find('#pBank').textContent=(leagueUI.useBonus()?'Бонусный':'Основной')+' · '+fmt(leagueUI.bank())+' FC ⇄'
  find('#pHint').textContent='6 этажей · 1 ловушка из '+width
  ;[...find('.passModes').children].forEach((b,i)=>b.setAttribute('aria-pressed',4-i===width))
  submit.textContent='Сделать ставку'
  offer()
 }
}
async function act(action,cell){
 if(locked||busy)return
 locked=true;submit.disabled=true;msg.textContent='';panel.classList.add('pending')
 const old=state.game
 if(action==='pass'&&old){locked=false;panel.classList.remove('pending');paint();return}
 try{
  await api(action,cell,old?{roundId:old.id}:{gameVersion:'pass1',stake:input.value.trim(),width,test:false,client:crypto.randomUUID(),expectedHash:state.commit,commit:state.commit,limitRevision:state.limits.revision})
  if(old&&!state.game&&state.lastRound?.id===old.id){end=state.lastRound;msg.textContent=state.result}
  else msg.textContent=$('notice').textContent
 }finally{locked=false;panel.classList.remove('pending');paint()}
}
function enter(){
 if(!state||busy)return
 if(state.game&&state.game.kind!=='pass')return resumeRound()
 end=null;lastKey='';msg.textContent=''
 panel.showModal();tg?.BackButton?.show?.();paint()
}
find('.passHead button').onclick=()=>panel.close()
panel.onclose=()=>{tg?.BackButton?.hide?.();tab('arcade')}
find('.passHead button:last-child').onclick=e=>{$('menuMusic').click();e.currentTarget.textContent=$('menuMusic').getAttribute('aria-pressed')==='true'?'♫':'♩̸'}
find('#pBank').onclick=()=>{leagueUI.toggle(!leagueUI.useBonus());paint()}
input.oninput=offer
input.onkeydown=e=>{if(e.key==='Enter')input.blur()}
panel.addEventListener('pointerdown',e=>{if(e.target!==input)input.blur()})
;[...find('.passModes').children].forEach((b,i)=>b.onclick=()=>{width=4-i;end=null;msg.textContent='';paint()})
;[...panel.querySelectorAll('.pAmount button,.passAdjust button')].forEach((b,i)=>b.onclick=()=>{
 const a=units(),max=Math.round(Number(leagueUI.bank())*1e6)
 input.value=(Math.max(0,Math.min(max,[a-1e6,a+1e6,Math.floor(a/2),a*2,max][i]))/1e6).toFixed(6).replace(/\.?0+$/,'')
 offer()
})
submit.onclick=()=>{if(end){end=null;msg.textContent='';paint()}else act(state.game?'cash':'pass')}
$('enterPass').onclick=enter
$('enterPass').onkeydown=e=>{if(e.key==='Enter'||e.key===' ')enter()}
window.summitUI={paint,enter}

