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
 room.replaceChildren()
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
  const fox=el('img','','pet fox');fox.src='fox.png';fox.alt='Спящий лисёнок';room.append(fox)
 }else room.append(el('span',pets[h.pet],'pet'))
 if(h.xp>=1400)room.append(el('div','','aurora'))
 room.append(el('span',h.xp>=2900?'Легенда леса':'Ур. '+Math.min(30,1+Math.floor(h.xp/100)),'badge'))
 if(h.gold||h.trophies?.some(t=>t.endsWith('-1')))room.style.boxShadow='inset 0 0 0 3px #ffd477';else room.style.boxShadow=''
 if(!guest)room.append(button(h.snow?'❄ Снег включён':'❄ Включить снег',()=>load({op:'snow',on:!h.snow}),'snow'))
}
function render(){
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
 headings.forEach((t,i)=>nav.append(button(t,()=>{tab=i;msg.textContent='';render()},i===tab?'on':'')))
 if(tab===0){
  content.append(el('h3','Дела на сегодня'),el('p','По 20 XP за дело. Обновление в 00:00 МСК.'))
  ;['Покормить лесных птиц','Подложить дрова','Сходить на рыбалку','Украсить комнату','Найти шишку'].forEach((t,i)=>{
   const done=h.tasks.includes(i)
   const b=button(t,()=>{
    if(i===3&&h.decorDay!==h.day){tab=1;render();msg.textContent='Измените декор, затем вернитесь в задания.';return}
    if(i===4){hunt();return}
    if(i===2){fish();return}
    finish(i)
   },'task')
   b.disabled=done;b.append(el('b',done?'✓':'+'+[20,30,50,25,100][i]));content.append(b)
  })
 }else if(tab===1){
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
  const gifts=['Звёздная гирлянда','Лисёнок','Сапфировый ковёр','Северное сияние','Фонари','Белый волк','Легенда леса']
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
function finish(task){return load({op:'task',task,day:data.home.day})}
function hunt(){
 const grid=el('div','','catalog'),pick=crypto.getRandomValues(new Uint8Array(1))[0]%9
 for(let i=0;i<9;i++)grid.append(button('🌲',e=>{if(i===pick)finish(4);else{e.currentTarget.disabled=true;e.currentTarget.textContent='·'}}))
 content.replaceChildren(el('h3','Под какой елью шишка?'),grid)
}
function fish(){
 const cast=button('Поплавок на воде…',()=>finish(2),'gold')
 cast.disabled=true;content.replaceChildren(el('h3','Рыбалка на озере'),cast)
 setTimeout(()=>{cast.textContent='Клюёт! Подсечь';cast.disabled=false},1600)
}
async function load(args={}){
 if(loading)return
 loading=true;msg.textContent='Секунду…'
 try{
  const r=await extraRequest('cabin',args)
  data=r.ok?await extraRequest('cabin'):r
  if(guest)guest=data.gallery.find(g=>g.key===guest.key)
  msg.textContent=args.op==='task'?'Готово · +20 XP':args.op==='settings'?'Сохранено':''
  render()
 }catch(e){msg.textContent=e.message}finally{loading=false}
}
back.onclick=()=>guest?leave():dlg.close()
music.onclick=()=>$('menuMusic').click()
dlg.onclose=()=>{if(!busy&&!polling)api('view')}
window.openCabin=async(admin=false,visit=null)=>{
 tab=admin?4:0;guest=null;dlg.showModal();dlg.scrollTop=0;await load();if(visit&&data){guest=data.gallery.find(g=>g.key===visit);if(guest)render();else msg.textContent="Хозяин закрыл домик"}
}
$('cabinAdmin').onclick=()=>window.openCabin(true)
})()
