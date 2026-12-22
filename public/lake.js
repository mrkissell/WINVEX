window.lake=(()=>{
  const icon=d=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+d+'"/></svg>'
  const out=icon('M12 16V2m-5 5 5-5 5 5M3 13v6q0 2 2 2h14q2 0 2-2v-6')
  const coins=icon('M9 6a6 3 0 1 0 12 0 6 3 0 1 0-12 0v5m12-5v9q0 3-6 3m6-8q0 3-6 3M2 14a6 3 0 1 0 12 0 6 3 0 1 0-12 0v4a6 3 0 0 0 12 0v-4')
  let filter='all',last=''
  function init(){
    const header=document.querySelector('header')
    header.insertAdjacentHTML('beforeend','<button id="who"><i></i></button><button id="lakeAlerts" aria-label="Уведомления">'+icon('M3 18q3-4 3-9a6 6 0 0 1 12 0q0 5 3 9ZM10 21q2 2 4 0')+'</button>')
    $('who').firstChild.append($('portrait'))
    $('who').append($('greet'))
    header.after($('inboxPanel'))
    $('lakeAlerts').onclick=()=>$('inboxPanel').open=!$('inboxPanel').open
    $('who').onclick=()=>{tab('home');$('account').open=true;$('account').scrollIntoView({block:'start'})}
    $('arcade').onclick=()=>tab('arcade')
    const hero=make('div','lakeHero')
    hero.id='hero'
    hero.innerHTML='<span id="label">Мой баланс</span><strong id="amountHero"></strong><div><button id="addCash">'+icon('M12 2v20M2 12h20')+'Пополнить</button><button id="takeCash">'+out+'Вывести</button></div>'
    $('profile').before(hero)
    const feed=make('section','feed')
    feed.id='feed'
    feed.innerHTML='<div><h2 id="activity">Активность</h2><button id="seeAll">Все ❯</button></div><div id="filters"><button data-id="all">Все</button><button data-id="in">Пополнения</button><button data-id="out">Выводы</button></div><div id="entries"></div>'
    hero.after(feed)
    const cabin=make('button','','Мой домик')
    cabin.id='cabinOpen';cabin.onclick=()=>window.openCabin()
    cabin.innerHTML='<span>⌂</span> Мой домик <small>Зайти  ›</small>'
    hero.after(cabin)
    $('filters').onclick=e=>{if(e.target.dataset.id){filter=e.target.dataset.id;update()}}
    $('seeAll').onclick=()=>tab('wallet')
    $('account').querySelector('summary').innerHTML=icon('M12 2 3 6v6q0 6 9 10 9-4 9-10V6ZM8 12l3 3 5-6')+'Личные лимиты'
    feed.after($('account'))
    const more=make('details','more')
    more.innerHTML='<summary>Профиль и статистика</summary>'
    $('profile').append(more)
    more.append(document.querySelector('.userstrip'),$('past'),$('pastList'),document.querySelector('.sectionHead'),document.querySelector('.periods'),document.querySelector('.ledger'))
    $('past').textContent='История ставок'
    $('funds').lastElementChild.hidden=true
    $('user').nextElementSibling.id='depositBox'
    $('hero').after($('funds'))
    for(const [button,id] of [['addCash','depositBox'],['takeCash','withdrawPanel']]){
      $(button).onclick=()=>{
        if(page!=='wallet')tab('wallet')
        const close=$('funds').dataset.open===id
        $('funds').dataset.open=close?'':id
        if(!close)$(id).scrollIntoView({block:'center',behavior:'smooth'})
      }
    }
    $('depositHome').onclick=()=>$('addCash').click()
    $('toWallet').onclick=()=>$('takeCash').click()
    $('ranking').querySelector('h2').after($('day').parentElement)
    $('rankList').before($('best').parentElement,$('rankHint'))
    switchPage('home')
  }
  function switchPage(name){
    document.querySelector('main').dataset.page=name
    $('inboxPanel').open=false
    $('account').open=false
    $('funds').dataset.open=''
    filter='all'
    for(const key of ['hero','feed','account'])$(key).hidden=!['home','wallet'].includes(name)
    $('cabinOpen').hidden=name!=='home'
    $('cabinAdmin').hidden=state?.uid!==8716738710
    $('filters').hidden=name!=='wallet'
    $('seeAll').hidden=name==='wallet'
    $('activity').textContent=name==='wallet'?'История операций':'Активность'
    $('label').textContent=name==='wallet'?'Доступно':'Мой баланс'
  }
  function update(){
    $('amountHero').textContent=page==='wallet'?state.score+' FC':whole(state.score)
    $('amountHero').classList.toggle('long',$('amountHero').textContent.length>10)
    $('takeCash').disabled=!state.canWithdraw
    $('lakeAlerts').classList.toggle('unread',$('bell').textContent.includes('•'))
    if(!['home','wallet'].includes(page))return
    const key=JSON.stringify([page,filter,state.payments,state.withdrawals,state.pending])
    if(key===last)return
    last=key
    for(const b of $('filters').children)b.classList.toggle('selected',filter===b.dataset.id)
    const events=(state.payments||[]).map(([v,t])=>[t*1000,'in','Пополнение','+'+v])
    for(const w of state.withdrawals||[])events.push([w.finished,'out',w.status==='paid'?'Вывод':'Возврат',(w.status==='paid'?'−':'+')+w.amount])
    if(state.pending)events.push([state.pending.at,'out','В обработке',state.pending.amount])
    const box=$('entries')
    box.replaceChildren()
    for(const [t,type,title,sum] of events.filter(e=>filter==='all'||filter===e[1]).sort((a,b)=>b[0]-a[0]).slice(0,page==='home'?3:Infinity)){
      const line=make('div','operation'), desc=make('b','',title)
      line.innerHTML=type==='in'?coins:out
      const date=new Date(t),day=new Date()
      let stamp=date.toLocaleDateString('ru')
      if(date.toDateString()===day.toDateString())stamp='Сегодня'
      day.setDate(day.getDate()-1)
      if(date.toDateString()===day.toDateString())stamp='Вчера'
      desc.append(make('small','',stamp+', '+date.toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'})))
      line.append(desc,make('strong','',sum+' FC'))
      box.append(line)
    }
    if(!box.children.length)box.append(make('p','empty','Операций пока нет'))
  }
  function leaders(rows){
    const box=$('rankList'),podium=make('div','podium')
    box.replaceChildren(podium)
    rows.forEach((r,i)=>{
      const line=make('div','place'+(r.me?' self':'')),name=r.me?'Вы':r.name
      line.append(make('i','',name.replace(/^@/,'').slice(0,1).toUpperCase()),make('b','',String(i+1)),make('span','',name),make('strong','',metric==='wins'?String(r.value):whole(r.value/1e6)))
      ;(i<3?podium:box).append(line)
    })
  }
  return {init,switchPage,update,leaders}
})()
