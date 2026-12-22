(()=>{
const dlg=document.createElement('dialog')
dlg.id='cabin'
dlg.innerHTML='<header><button aria-label="Закрыть">←</button><b>Мой домик</b><button aria-label="Музыка">♫</button></header><div class="room"></div><section></section><nav></nav><output role="status"></output><article></article>'
document.body.append(dlg)
const [back,music]=dlg.querySelectorAll('header button')
const [room,summary,nav,msg,content]=[...dlg.children].slice(1)
const levels=[1,1,2,5,10,15,20,25,30,Infinity]
const decor={light:['Без гирлянды','Янтарь','Звёзды','Иней','Закат','Сияние','Фонари','Луна','Золото','Праздник'],rug:['Шерсть','Терракота','Шалфей','Сапфир','Сирень','Вишня','Хвоя','Графит','Мёд','Бархат'],pet:['Без питомца','Кот','Щенок','Лисёнок','Заяц','Сова','Енот','Волк','Олень','Дракон']}
const pets=['','🐈','🐕','🦊','🐇','🦉','🦝','🐺','🦌','🐉']
const colors=['transparent','#ffc36b','#fff8b0','#b5ecff','#ff985e','#77eabb','#ffc580','#ded5ff','#ffbf32','#feb7ee']
const mats=['transparent','#aa4025','#609278','#26458b','#7d4d88','#893037','#284f43','#232c38','#b77819','#84305b']
const tabs=['Задания','Декор','Соседи','Призы']
const el=(tag,text,cls='')=>make(tag,cls,text)
function button(text,fn,cls=''){
 const b=el('button',text,cls);b.onclick=fn;return b
}
let data,tab=0,guest=null,loading=false,slot='light'
const name=g=>g.name?'@'+g.name:'Домик у озера'
function scene(h){
 room.replaceChildren();room.className='room'
 room.classList.toggle('lit',h.care?.fireUntil>data.serverNow)
 const snow=el('div','','flakes')
 if(h.snow){
  for(let i=0;i<22;i++){
   const f=el('i','·');f.style.cssText='left:'+((i*47)%100)+'%;animation-delay:-'+i*.62+'s;animation-duration:'+(3+i%5)+'s';snow.append(f)
  }
  room.append(snow)
 }
 if(h.light){
  const lights=el('div','','lights')
  lights.style.color=colors[h.light]
  for(let i=0;i<11;i++){
   const b=el('i',h.light%2?'●':'✦')
   b.style.cssText='top:'+Math.sin(i*Math.PI/10)*48+'%;animation-delay:-'+i*.31+'s'
   lights.append(b)
  }
  room.append(lights)
 }
 const mat=el('div','','mat');mat.style.background=mats[h.rug]
 room.append(mat)
 if(h.pet===3){
  const fox=el('img','','pet fox');const nap=guest||data.vitals.sleep
  fox.src=nap?'fox.png':'fox-awake.png';fox.alt=nap?'Спящий лисёнок':'Лисёнок'
  fox.classList.toggle('awake',!nap);fox.draggable=false
  if(!guest){
   fox.onclick=()=>{if(!loading){room.append(el('b','♥','heart'));load({op:'stroke'})}}
   fox.onpointermove=e=>{if(e.buttons===1&&!loading)fox.click()}
  }
  room.append(fox)
 }else room.append(el('span',pets[h.pet],'pet'))
 if(h.xp>=1400)room.append(el('div','','aurora'))
 room.append(el('span',h.xp>=2900?'Легенда леса':'Ур. '+Math.min(30,1+Math.floor(h.xp/100)),'badge'))
 if(h.gold||h.trophies?.some(t=>t.endsWith('-1')))room.style.boxShadow='inset 0 0 0 3px #ffd477';else room.style.boxShadow=''
 if(!guest)room.append(button(h.snow?'❄ Снег включён':'❄ Включить снег',()=>load({op:'snow',on:!h.snow}),'snow'))
}
function render(){
 cancelAnimationFrame(timer)
 dlg.querySelector('.petStats')?.remove()
 const d=data,h=d.home
 dlg.querySelector('header b').textContent=guest?name(guest):'Мой домик'
 scene(guest||h)
 summary.replaceChildren()
 content.replaceChildren()
 nav.replaceChildren()
 if(guest){
  const vote=button(d.voted?'Голос уже отдан':'♥ Голосовать',()=>load({op:'vote',key:guest.key}),'gold')
  vote.disabled=d.voted||guest.me||d.staff
  content.append(el('h3','Голосов за неделю · '+guest.votes),vote,button('К соседям',leave))
  return
 }
 const progress=el('progress','');progress.max=100;progress.value=d.level===30?100:h.xp%100
 summary.append(el('b',h.cones+' шишек'),progress,el('small',d.level===30?'Максимум':progress.value+' / 100 XP'))
 const headings=d.admin?[...tabs,'Бюджет']:tabs
 headings.forEach((t,i)=>nav.append(button(t,()=>{tab=i;screen='home';msg.textContent='';render()},i===tab?'on':'')))
 if(tab===0){carePanel(h)}else if(tab===1){
  const group=el('div','','options')
  for(const [key,label] of Object.entries({light:'Гирлянды',rug:'Ковры',pet:'Питомцы'}))group.append(button(label,()=>{slot=key;render()},slot===key?'on':''))
  content.append(group)
  const grid=el('div','','catalog')
  decor[slot].forEach((label,i)=>{
   const owned=!i||h.owned.includes(slot+i),active=h[slot]===i
   const b=button('',()=>{scene({...h,[slot]:i});msg.replaceChildren(button(owned?'Применить · '+label:'Купить за '+i*25+' шишек',()=>load({op:'decor',slot,item:i}),'gold'),button('Отмена',()=>{msg.textContent='';scene(h)}))})
   const icon=el('b',slot==='pet'?pets[i]||'–':i?slot==='rug'?'▰':'✦':'–')
   if(i&&slot!=='pet')icon.style.color=(slot==='rug'?mats:colors)[i]
   b.append(icon,el('span',label),el('small',active?'✓ Выбрано':owned?'Открыто':i===9?'Конкурс':levels[i]>d.level?'Ур. '+levels[i]:i*25+' шишек'))
   b.disabled=active||(!owned&&levels[i]>d.level);grid.append(b)
  })
  content.append(grid)
 }else if(tab===2){
  content.append(el('h3','Домик недели'),el('p','Понедельник, 00:00 МСК · '+d.amounts.slice(7).join(' / ')+' FC. Один голос за неделю со 2 уровня через сутки после регистрации. При равенстве побеждает тот, кто собрал голоса раньше.'))
  content.append(el('p','1 место — дракон и корона. 2 место — бархатный ковёр и 1 000 шишек. 3 место — гирлянда и 500 шишек.'))
  if(!d.staff)content.append(button(d.visible?'Скрыть домик':'Показать мой домик и ник соседям',()=>load({op:'share',on:!d.visible}),'gold'))
  if(!d.gallery.length)content.append(el('p','Пока никто не открыл домик для гостей.'))
  for(const g of d.gallery){
   const b=button((g.gold?"♛ ":"")+name(g),()=>{guest=g;render();dlg.scrollTop=0},'task')
   b.append(el('b','♥ '+g.votes));content.append(b)
  }
 }else if(tab===3){
  content.append(el('h3','Награды за уровни'),el('p',d.staff?'Администраторы не участвуют в выдаче наград.':'На основной баланс без отыгрыша. При нехватке бюджета или резерва начисление ждёт пополнения.'))
  const gifts=['Звёздная гирлянда','Сапфировый ковёр','Сиреневый ковёр','Северное сияние','Фонари','Белый волк','Легенда леса']
  d.levels.forEach((n,i)=>{
   const r=d.rewards.find(r=>r.reason==='level-'+n)
   content.append(el('p','Ур. '+n+' · '+gifts[i]+(d.staff?'':' · '+(r?.amount??d.amounts[i])+' FC')+(r?r.paid?' · Получено':' · Ожидает выплаты':''),'task'))
  })
  for(const r of d.rewards.filter(r=>r.reason.startsWith('week-')))content.append(el('p','Конкурс · '+r.amount+' FC · '+(r.paid?'Получено':'В очереди')))
 }else if(d.admin){
  const a=d.admin
  content.append(el('h3','Выдано '+a.spent+' из '+a.budget+' FC'),el('p','Общий лимит за всё время. Изменения сумм действуют только на новые награды.'))
  const toggle=el('input','');toggle.type='checkbox';toggle.checked=!!d.enabled
  const line=el('label','Выплаты включены');line.append(toggle);content.append(line)
  const inputs=[a.budget,...d.amounts].map((value,i)=>{
   const row=el('label',!i?'Общий бюджет':i<=7?'Уровень '+d.levels[i-1]:'Место '+(i-7))
   const input=el('input','');input.inputMode='numeric';input.value=value;row.append(input);content.append(row);return input
  })
  content.append(button('Сохранить',async()=>{
   const [budget,...amounts]=inputs.map(v=>Number(v.value))
   if(await adminReview('Домик',budget+' FC','Сохранить','Общий бюджет · выплаты '+(toggle.checked?'включены':'выключены')))load({op:'settings',enabled:toggle.checked,amounts,budget,rev:a.rev})
  },'gold'),el('h3','Последние 30 наград'))
  for(const r of a.log)content.append(el('p','ID '+r.uid+' · '+r.reason+' · '+r.amount+' FC · '+(r.paid?'Выдано':'Ожидает')))
 }
 if(!d.enabled&&!msg.textContent)msg.textContent='Выдача FC приостановлена'
}
function leave(){guest=null;msg.textContent='';render()}
let screen='home',timer,chosen='',since=0
const items={meat:'🍖 Мясо',fish:'🐟 Рыба',wood:'🪵 Дрова',bait:'🪱 Наживка'}
const tools={feed:'Миска',fish:'Озеро',axe:'Двор',fire:'Камин',forest:'Лес',bag:'Рюкзак'}
function go(dest){
 screen=dest;tab=0;chosen='';msg.textContent='';render();dlg.scrollTop=0
}
function carePanel(h){
 const p=h.care,v=data.vitals,bag=p.bag,j=p.job
 const bar=el('div','','petStats')
 const petTitle=button(p.name,()=>go('bag'),'petTitle')
 bar.append(petTitle)
 for(const [label,n] of [['Сытость',v.food],['Настроение',v.mood],['Энергия',v.energy]]){
  const b=el('div',label+' '+n+'%'),g=el('progress','');g.max=100;g.value=n;b.append(g);bar.append(b)
 }
 summary.after(bar)
 const add=(...nodes)=>content.append(...nodes)
 const task=(text,fn)=>button(text,fn,'task')
 const start=(kind,food)=>load({op:'start',kind,food})
 const finish=(extra={})=>load({op:'finish',key:j.key,...extra})
 if(screen==='home'){
  const menu=el('div','','places')
  for(const k of ['bag','feed','fish','forest','axe','fire'])menu.append(button(tools[k],()=>go(k)))
  add(menu,el('h3','Дела на сегодня'),el('p','По 20 XP за дело · обновление в 00:00 МСК'))
  ;['Покормить питомца','Разжечь камин','Поймать рыбу','Изменить свет или ковёр','Найти шишку'].forEach((t,i)=>{
   const b=task(t,()=>{if(i===3){slot='light';tab=1;render()}else go(['feed','fire','fish','','forest'][i])})
   b.append(el('b',h.tasks.includes(i)?'✓':'+'+[20,30,50,25,100][i]+' шишек'));add(b)
  })
  return
 }
 add(button('‹ В комнату',()=>go('home')),el('h3',tools[screen]))
 const food=k=>button(items[k]+' × '+bag[k],()=>select(k),'supply')
 if(screen==='bag'){
  const row=el('div','','places')
  for(const k in items)row.append(button(items[k]+' × '+bag[k],()=>go(k==='wood'?'fire':k==='bait'?'fish':'feed')))
  const input=el('input','');input.value=p.name;input.maxLength=18;input.setAttribute('aria-label','Имя питомца')
  const nameRow=el('label','Имя');nameRow.append(input,button('Сохранить',()=>load({op:'name',name:input.value})))
  add(row,nameRow,task('🧶 Поиграть с клубком · −10 энергии',()=>{room.classList.add('playing');setTimeout(()=>load({op:'play'}),1300)}),task(v.sleep?'Разбудить':'Уложить спать',()=>load({op:'sleep'})),el('p','Запас мяса, дров и наживки пополняется ежедневно. Энергия восстанавливается сама.'))
  return
 }
 if(screen==='feed'||screen==='fire'){
  const fire=screen==='fire'
  if(!fire&&!h.pet){add(task('Позвать лисёнка',()=>load({op:'decor',slot:'pet',item:3})));return}
  const target=button(fire?'🔥 Положить в камин':'🥣 Положить в миску',deliver,'drop')
  const choices=el('div','','options')
  function select(k){
   chosen=k
   for(const b of choices.children)b.classList.toggle('on',b.dataset.item===k)
   target.classList.add('ready')
  }
  function deliver(){
   if(!chosen||loading)return
   target.disabled=true
   start(screen,chosen)
  }
  for(const k of fire?['wood']:['meat','fish']){
   const b=food(k);b.dataset.item=k;b.disabled=!bag[k]
   b.onpointerdown=e=>{if(!b.disabled){select(k);b.setPointerCapture(e.pointerId)}}
   b.onpointermove=e=>{if(b.hasPointerCapture(e.pointerId)){
    const r=choices.getBoundingClientRect()
    b.style.transform='translate('+(e.clientX-r.left-b.offsetLeft+choices.offsetLeft-b.offsetWidth/2)+'px,'+(e.clientY-r.top-r.height/2)+'px)'
    b.style.pointerEvents='none'
   }}
   b.onpointercancel=()=>b.removeAttribute('style')
   b.onpointerup=e=>{b.removeAttribute('style');if(target.contains(document.elementFromPoint(e.clientX,e.clientY)))deliver()}
   choices.append(b)
  }
  add(el('p','Перетащите предмет или нажмите на него, затем на цель.'),choices,target)
  if(fire)add(task('Во двор за дровами',()=>go('axe')))
  else add(task('За рыбой на озеро',()=>go('fish')))
  return
 }
 room.classList.add(screen)
 if(!j||j.kind!==screen||data.serverNow-j.at>120000){
  if(screen==='fish'&&!bag.bait){add(task('Найти наживку в лесу',()=>go('forest')));return}
  add(button(({axe:'Поставить полено',fish:'Закинуть удочку · наживка × '+bag.bait,forest:'Начать поиск'})[screen],()=>start(screen),'gold'))
  return
 }
 if(screen==='forest'){
  const grid=el('div','','catalog trees')
  for(let i=0;i<9;i++){
   const b=button('🌲',()=>finish({tree:i}));b.disabled=j.seen.includes(i);if(b.disabled)b.textContent='·'
   grid.append(b)
  }
  room.append(grid);add(el('p','Под какой елью спрятана шишка?'))
  return
 }
 const fish=screen==='fish'
 const effect=el('div',fish?'🎣':'🪵','marker')
 const hit=button(fish?'Ждите поклёвку…':'Рубить',()=>finish(),'gold')
 room.append(effect)
 add(el('p',fish?'Подсекайте, когда поплавок нырнёт.':'Нажмите «Рубить», пока метка в золотой зоне.'),hit)
 const tick=()=>{
  const ms=data.serverNow-j.at+performance.now()-since
  if(fish){
   const bite=ms>=j.delay
   effect.classList.toggle('bite',bite)
   hit.disabled=!bite;hit.textContent=bite?'Клюёт! Подсечь':'Ждите поклёвку…'
  }else effect.style.setProperty('--pos',ms%3000/30+'%')
  if(ms>(fish?j.delay+3500:120000)){
   hit.disabled=false;hit.textContent='Ещё раз';hit.onclick=()=>start(screen);return
  }
  timer=requestAnimationFrame(tick)
 }
 tick()
}

async function load(args={}){
 if(loading)return
 loading=true;msg.textContent='Секунду…'
 try{
  const t=performance.now()
  const r=await extraRequest('cabin',{rev:data?.home?.care?.rev,day:data?.home?.day,...args})
  since=(performance.now()+t)/2
  if(args.op==='start'&&['feed','fire'].includes(args.kind)){
   data=r
   const feed=args.kind==='feed'
   dlg.scrollTop=0
   const fox=room.querySelector('.fox')
   if(feed&&fox){fox.src='fox-awake.png';fox.alt='Лисёнок';fox.classList.add('awake')}
   room.classList.add(feed?'eating':'lit')
   if(feed)room.append(el('span',args.food==='fish'?'🐟':'🍖','dish'))
   msg.textContent=feed?'Питомец ест…':'Камин разгорается…'
   await new Promise(resolve=>setTimeout(resolve,feed?2000:900))
   loading=false
   screen='home'
   return await load({op:'finish',key:r.home.care.job.key})
  }
  data=r.ok?await extraRequest('cabin'):r
  if(guest)guest=data.gallery.find(g=>g.key===guest.key)
  if(args.op==='finish'&&!r.home.care.job)screen='home'
  msg.textContent=r.notice||(args.op==='settings'?'Сохранено':'')
  render()
 }catch(e){if(data)render();msg.textContent=e.message}finally{loading=false}
}
back.onclick=()=>guest?leave():screen!=='home'?go('home'):dlg.close()
music.onclick=()=>$('menuMusic').click()
dlg.onclose=()=>{cancelAnimationFrame(timer);if(!busy&&!polling)api('view')}
window.openCabin=async(admin=false,visit=null)=>{
 screen='home';tab=admin?4:0;guest=null;dlg.showModal();dlg.scrollTop=0;await load();if(visit&&data){guest=data.gallery.find(g=>g.key===visit);if(guest)render();else msg.textContent="Хозяин закрыл домик"}
}
$('cabinAdmin').onclick=()=>window.openCabin(true)
})()
