window.leagueUI=(()=>{
 let seq=0,period='day',bonus=false,walletBonus=false,last='',card=null
 const fmt=n=>Number(n/1e6).toLocaleString('ru',{maximumFractionDigits:6})+' FC'
 const signed=n=>(n>0?'+':'')+fmt(n)
 const btn=(label,fn,cls='')=>{const b=make('button',cls,label);b.onclick=fn;return b}
 const name=r=>r.name?'@'+r.name:'Игрок'
 function face(r){
  const el=make('span','lFace',(r.name||'И')[0].toUpperCase())
  if(r.photo){
   const img=new Image();img.alt='';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();img.src=r.photo;el.append(img)
  }
  return el
 }
 function tabs(labels,selected,onClick){
  const bar=make('div','lTabs')
  labels.forEach((label,i)=>bar.append(btn(label,()=>onClick(i),i===selected?'active':'')))
  return bar
 }
 function init(){
  const el=make('section','league');el.id='lTop';el.hidden=true;$('ranking').after(el)
  const wallet=make('section','league');wallet.id='lWallet';wallet.hidden=true;$('hero').before(wallet)
  $('ranking').style.setProperty('display','none','important')
 }
 function show(pageName){
  seq++;card=null
  $('lTop').hidden=pageName!=='topNav'
  $('lWallet').hidden=pageName!=='wallet'
  walletBonus=false;last=''
  document.body.classList.remove('bonusOpen')
  if(pageName==='wallet')wallet()
 }
 const scroll=()=>{document.querySelector('main').scrollTop=0}
 function selectWallet(i){
  walletBonus=!!i;last='';wallet();scroll()
 }
 function wallet(){
  if(page!=='wallet'||!state)return
  const prizes=state.prizes||[],p=prizes[0],history=state.bonusHistory||[]
  const k=JSON.stringify([walletBonus,prizes,history]);if(k===last)return
  last=k
  document.body.classList.toggle('bonusOpen',walletBonus)
  const box=$('lWallet')
  box.replaceChildren(tabs(['Основной','Бонусный'],+walletBonus,selectWallet))
  if(!walletBonus)return
  const target=(p?.amount||0)*2,value=p?.left||0
  const pct=target?Math.min(100,Math.floor(value*100/target)):0
  const hero=make('div','lChest')
  hero.innerHTML='<h1>Бонусный баланс</h1><div class="lRing"></div><div class="lPanel lAmount"><strong></strong><div>Цель <b></b></div><div>До цели <b></b></div></div>'
  hero.style.setProperty('--pct',pct+'%')
  hero.querySelector('.lRing').textContent=pct+'%'
  hero.querySelector('strong').textContent=fmt(value)
  hero.querySelectorAll('b').forEach((b,i)=>b.textContent=p?fmt(i?target-value:target):'—')
  const award=r=>r.period==='gift'?'Подарок WINVEX · '+fmt(r.amount):(r.period==='week'?'Топ недели':'Топ дня')+' · '+r.place+' место · '+fmt(r.amount)
  const banner=make('div','lPanel lAward',p?(p.period==='gift'?'🎁 ':'🏆 ')+award(p):'Бонусов пока нет')
  const rules=make('div','lPanel lRules')
  rules.innerHTML='<h3>Как это работает</h3><p>Удвойте сумму награды в любой игре. Важен остаток на бонусном балансе, а не сумма ставок.</p><p>При достижении цели весь остаток автоматически перейдёт на основной баланс. При нуле бонус сгорает.</p><p>Пополнить бонусный баланс с основного нельзя. Награды отыгрываются по очереди.</p>'
  const log=make('details','lPanel');log.append(make('summary','','История бонусов'))
  for(const r of [...prizes,...history])log.append(make('p','',new Date(r.at).toLocaleDateString('ru',{timeZone:'Europe/Moscow'})+' · '+award(r)+' · '+(r.finished?(r.left?'Переведено '+fmt(r.left):'Исчерпан'):r===p?'Активен':'В очереди')))
  if(!prizes.length&&!history.length)log.append(make('p','','Начислений пока нет'))
  box.append(hero,banner,rules,log)
 }
 function openPlayer(row){
  if(!row.key)return
  card=row.key;profile(period);scroll()
 }
 async function profile(time){
  const id=++seq,box=$('lTop')
  const back=btn('←  Рейтинг',()=>{ranking();scroll()},'lBack')
  box.replaceChildren(back,make('div','lTitle','Профиль игрока'))
  try{
   const r=await extraRequest('playerCard',{key:card,period:time})
   if(seq!==id)return
   const line=make('div','lPerson'),bio=make('div')
   bio.append(make('strong','',name(r)))
   if(r.name)bio.append(btn('Открыть в Telegram ↗',()=>{
    const url='https://t.me/'+r.name
    if(tg?.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener')
   },'lLink'))
   if(r.place)bio.append(make('span','lMedal',r.place+' место '+({day:'дня',week:'недели',all:'за всё время'})[time]))
   line.append(face(r),bio);box.append(line)
   const panel=make('div','lPanel'),keys=['day','week','all'],s=r.stats
   panel.append(make('h3','','Статистика'),tabs(['День','Неделя','Всё время'],keys.indexOf(time),i=>profile(keys[i])),make('div','','Чистый выигрыш'),make('strong','lNet',signed(s.net)))
   const a=r.series,min=Math.min(...a),span=Math.max(...a)-min||1
   const pts=a.map((n,i)=>[i*300/(a.length-1||1),92-(n-min)*84/span].join(',')).join(' ')
   if(a.length>1)panel.insertAdjacentHTML('beforeend','<svg viewBox="0 0 300 100" role="img" aria-label="Результат по игровым дням"><defs><linearGradient id="lFill" x2="0" y2="1"><stop stop-color="#ffb13f" stop-opacity=".45"/><stop offset="1" stop-color="#ffb13f" stop-opacity="0"/></linearGradient></defs><polygon points="0,100 '+pts+' 300,100" fill="url(#lFill)"/><polyline points="'+pts+'" stroke="#ffc869" stroke-width="2" fill="none"/></svg>')
   const tiles=make('div','lTiles')
   ;['Игр','Побед','Поражений','% побед'].forEach((t,i)=>{const el=make('div','',t);el.append(make('strong','',[s.n,s.wins,s.losses,s.n?Math.round(100*s.wins/s.n)+'%':'—'][i]));tiles.append(el)})
   panel.append(tiles);box.append(panel,make('div','lPanel lAward','Любимая игра · '+(titles[r.favorite]||'—')))
  }catch(e){if(seq===id)box.append(make('p','',e.message))}
 }
 function shortScore(raw,unit){
  const v=raw/1e6,a=Math.abs(v)
  const [scale,suffix]=a>=1e9?[1e9,' млрд']:a>=1e6?[1e6,' млн']:a>=1e5?[1000,' тыс.']:[1,'']
  const text=a>0&&a<0.01?'<0,01':(a/scale).toLocaleString('ru',{maximumFractionDigits:2})
  return (v<0?'−':v>0&&unit==='FC'?'+':'')+text+suffix+' '+unit
 }
 async function ranking(){
  card=null
  const id=++seq,box=$('lTop'),week=period==='week'
  box.replaceChildren(make('div','lTitle',week?'Топ недели':'Топ дня'),tabs(['День','Неделя'],+week,i=>{period=i?'week':'day';ranking()}))
  const podium=make('div','lPodium','Загрузка…'),prizes=make('div','lPanel')
  prizes.append(make('h3','','Бонусы за места'))
  const tiles=make('div','lTiles')
  ;[1000,500,250].forEach((n,i)=>{const el=make('div','', ['🥇','🥈','🥉'][i]+' '+(i+1)+' место');el.append(make('strong','',fmt(n*(week?10:1)*1e6)));tiles.append(el)})
  prizes.append(tiles);box.append(podium,prizes)
  try{
   const data=await extraRequest('league',{period})
   if(seq!==id)return
   podium.textContent=data.rows.length?'':'Пока нет игроков с положительным результатом'
   podium.classList.toggle("few",data.rows.length<3)
   for(const n of data.rows.length<3?[1,2]:[2,1,3]){
    const r=data.rows[n-1];if(!r)continue
    const b=btn('',()=>openPlayer(r),'lWinner place'+n)
    b.append(face(r),make('span','lNick',name(r)),make('strong','',String(n)),make('small','',shortScore(r.net,'FC')))
    podium.append(b)
   }
   const row=r=>{
    const m=r.me
    const b=btn('',()=>openPlayer(r),'lRow'+(m?' lMe':''))
    const nick=make('b','',name(r))
    if(m)nick.append(make('small','','Вы'))
    b.append(make('span','',String(r.position)),face(r),nick,make('strong','',shortScore(r.points??r.net,'очк.')),make('span','','›'))
    b.setAttribute('aria-label',name(r)+' · '+signed(r.net))
    b.querySelector('strong').append(make('small','',shortScore(r.net,'FC')))
    return b
   }
   box.append(make('small','lCaption','Призы получают три лидера с чистой прибылью на основных FC.'))
   const list=make('div','lPanel lRows')
   const info=make('details','lInfo')
   info.append(make('summary','','Как считаются очки?'),make('p','','Из прибыли по выигранным ставкам вычитаем 20% потерь. Призы зависят только от чистой прибыли в FC.'))
   list.append(make('h3','','Все участники'),info)
   const participants=data.participants??data.rows.map((r,i)=>({...r,position:i+1}))
   if(!participants.length)list.append(make('p','lCaption','Пока нет завершённых игр на основных FC'))
   for(const r of participants)list.append(row(r))
   box.append(list)
   box.append(make('p','lCaption','Итоги '+(week?'по понедельникам':'ежедневно')+' в 00:00 МСК'))
  }catch(e){if(id===seq)podium.textContent=e.message}
 }
 function useBonus(){return !!(state?.game?state.game.bonus:bonus)}
 function toggle(on){if(!state.game&&!busy)bonus=on}
 function bank(){return useBonus()?String((state.prizes?.[0]?.left||0)/1e6):state.score}
 function stake(){
  const p=state.prizes?.[0]
  return useBonus()?{bonus:true,prizeAt:p?.at,prizePeriod:p?.period}:{}
 }
 setInterval(()=>{if(page==='topNav'&&!card&&!document.hidden&&document.querySelector('main').scrollTop===0)ranking()},60000)
 return {resume:g=>{bonus=!!g.bonus},init,show,ranking,bank,useBonus,toggle,stake,wallet}
})()
