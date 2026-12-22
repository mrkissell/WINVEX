window.amber=(()=>{
  let activeId,final,locked=false,fast=false,key='',timer
  const musicTracks=[
    {file:'still-waters.mp3'},
    {file:'moonlit-shore.mp3'}
  ]
  let musicOn=true,ctx,pauseTimer,revision=0,inactive=false,unlocked=false,epoch
  function fade(track,to,duration){
    if(!track.level)return
    const now=ctx.currentTime,param=track.level.gain
    const current=param.value
    param.cancelScheduledValues(now)
    param.setValueAtTime(current,now)
    param.linearRampToValueAtTime(to,now+duration)
  }
  async function syncMusic(){
    const id=++revision
    clearTimeout(pauseTimer)
    for(const button of [$('menuMusic'),$('aMusic')]){
      button.setAttribute('aria-pressed',String(musicOn))
      button.title=musicOn?'Выключить музыку':'Включить музыку'
    }
    if(!unlocked)return
    if(!musicOn||document.hidden||inactive){
      if(!ctx)return
      for(const track of musicTracks)fade(track,0,.24)
      const pause=()=>ctx.suspend().catch(()=>{})
      if(document.hidden||inactive)pause()
      else pauseTimer=setTimeout(pause,300)
      return
    }
    const track=musicTracks[page==='amber'?1:0]
    try{
      ctx??=new (window.AudioContext||window.webkitAudioContext)()
      await ctx.resume()
      if(id!==revision)return
      if(!track.level){
        track.loading??=fetch(track.file).then(r=>{
          if(!r.ok)throw Error()
          return r.arrayBuffer()
        }).then(bytes=>ctx.decodeAudioData(bytes))
        const buffer=await track.loading
        if(id!==revision)return
        const source=ctx.createBufferSource(),level=ctx.createGain()
        level.gain.value=0
        level.connect(ctx.destination)
        source.buffer=buffer
        source.loop=true
        // Both arrangements share a 96-second timeline. Skip MP3 priming.
        if(buffer.duration>96.025&&buffer.duration<96.027){
          source.loopStart=1105/44100
          source.loopEnd=source.loopStart+96
        }
        source.connect(level)
        const start=ctx.currentTime+.025
        epoch??=start
        source.start(start,source.loopStart+(start-epoch)%96)
        track.level=level
      }
      for(const t of musicTracks)fade(t,t===track ? .18 : 0,2)
    }catch{
      track.loading=null
      if(id!==revision)return
      musicOn=false
      syncMusic()
      $('notice').textContent='Музыка не загрузилась. Нажмите на ноту, чтобы повторить.'
    }
  }
  function setupMusic(){
    const menu=$('aMusic').cloneNode(true)
    menu.id='menuMusic'
    $('lakeAlerts').before(menu)
    musicOn=readPref('music:mines','1')==='1'
    menu.onclick=$('aMusic').onclick=()=>{
      unlocked=true
      musicOn=!musicOn
      pref('music:mines',musicOn?'1':'0')
      syncMusic()
    }
    function unlock(e){
      if(!e.isTrusted||!musicOn||e.target.closest?.('#menuMusic,#aMusic'))return
      if(!unlocked||ctx?.state==='suspended'){
        unlocked=true
        syncMusic()
      }
    }
    for(const name of ['pointerup','keydown','click'])document.addEventListener(name,unlock,true)
    document.addEventListener('visibilitychange',syncMusic)
    function activity(away){inactive=away;syncMusic()}
    window.addEventListener('pagehide',()=>activity(true))
    window.addEventListener('pageshow',()=>activity(false))
    tg?.onEvent?.('deactivated',()=>activity(true))
    tg?.onEvent?.('activated',()=>activity(false))
    syncMusic()
  }

  const funds=()=>String(testMode?state.testScore||0:leagueUI.bank())
  function micros(raw){
    const m=/^(\d+)(?:[.,](\d{1,6}))?$/.exec(raw)
    return m?BigInt(m[1]+(m[2]||'').padEnd(6,'0')):0n
  }
  function decimal(value){
    const n=BigInt(value),d=(n<0n?-n:n).toString().padStart(7,'0')
    return (n<0n?'-':'')+d.slice(0,-6)+('.'+d.slice(-6)).replace(/0+$/,'').replace(/\.$/,'')
  }
  function init(){
    $('enterMine').onclick=enter
    $('enterMine').onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();enter()}}
    $('collection').insertAdjacentHTML('afterend',`<section id="amber" hidden>
      <div class="roof"><button id="aBack">← Игры</button><h1>Мины</h1>
      <button id="aMusic" aria-label="Музыка"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v11a3.5 3 0 1 0 2 2V9l9-2v7a3.5 3 0 1 0 2 2V2Z"/></svg></button>
      <button id="aSound" aria-label="Эффекты"></button><button id="aHelp" aria-label="Правила">?</button></div>
      <div class="shaft"><span id="aLabel"></span><strong id="aBalance"></strong></div>
      <div id="aRules" hidden><b>Янтарная шахта</b><p>Под плитками спрятаны мины. Мина завершает раунд без выплаты. После первого кристалла можно забрать указанную сумму, включая ставку. Она может быть меньше ставки. Последний кристалл оплачивается автоматически.</p>
      <p>Чем больше мин, тем меньше шанс открыть кристалл. При заданном шансе первый ход разыгрывается отдельно. Остальные мины распределены случайно. Коэффициент первого хода учитывает показанный шанс. Выход сохраняет раунд. История и проверка доступны в профиле.</p>
      <p><span id="aTestRule" hidden>Тестовые FC нельзя вывести. </span>Вывод основных FC зависит от наличия средств в казне.</p>
      <button id="aBuzz"></button><button id="aFast"></button><button id="aClose">Понятно</button></div>
      <div class="dig"><div id="stones"></div><div id="aVerdict" hidden role="status"></div></div>
      <div id="aSetup">
      <div class="banks" hidden><button id="aMain">Основной</button><button id="aTest">Бонусный</button></div>
      <div class="amounts"><span id="betLabel">Ставка, FC</span><input inputmode="decimal" enterkeyhint="done" aria-labelledby="betLabel" id="aBet" value="1"><button id="aHalf">½</button><button id="aTwice">×2</button><button id="aMax">Макс.</button></div>
      <div class="picker"><label for="aRange" id="aCount"></label><button id="aDown" aria-label="Убрать мину">−</button><input type="range" id="aRange" min="1" max="24" value="3"><button id="aUp" aria-label="Добавить мину">+</button></div>
      <div class="presets">${[1,3,5,10,24].map(n=>'<button>'+n+'</button>').join('')}</div>
      </div>
      <div id="aPlay"><div id="aInfo"></div><div id="aOdds"></div></div>
      <div id="aHint"></div><small style="display:block;text-align:center;color:#ffe0a8;font:12px/1.3 system-ui;margin:4px 0">Второй шанс · при нулевой выплате шанс 3% получить 1,05× ставки</small><button id="aAction"></button></section>`)
    const bet=$('aBet')
    const dismiss=e=>{
      if(document.activeElement===bet&&e.target!==bet)bet.blur()
    }
    // Capture touches even on disabled board tiles without cancelling the tap.
    for(const name of ['touchstart','pointerdown','click'])
      document.addEventListener(name,dismiss,{capture:true,passive:true})
    bet.addEventListener('keydown',e=>{
      if(!e.isComposing&&e.key==='Enter'){e.preventDefault();bet.blur()}
    })
    $('aRange').value=readPref('amberCount','3')
    fast=readPref('amberFast','0')==='1'
    $('aBack').onclick=leave
    $('aHelp').onclick=$('aClose').onclick=()=>{$('aRules').hidden=!$('aRules').hidden}
    setupMusic()
    $('aSound').onclick=async()=>{await $('sound').onclick();render()}
    $('aFast').onclick=()=>{fast=!fast;pref('amberFast',+fast);render()}
    $('aBuzz').onclick=()=>{$('buzz').click();render()}
    $('aRange').oninput=()=>{pref('amberCount',$('aRange').value);render()}
    function choose(n){$('aRange').value=n;$('aRange').oninput()}
    $('aDown').onclick=()=>choose(+$('aRange').value-1)
    $('aUp').onclick=()=>choose(+$('aRange').value+1)
    for(const b of document.querySelectorAll('.presets button'))b.onclick=()=>choose(+b.textContent)
    for(const [id,f] of [['aHalf',.5],['aTwice',2],['aMax',0]]){
      $(id).onclick=()=>{
        const n=micros($('aBet').value.trim()),available=micros(funds())
        const value=f===.5?n/2n:f===2?n*2n:available
        $('aBet').value=decimal(value>available?available:value)
      }
    }
    $('aTest').onclick=$('aMain').onclick=e=>{if(!locked&&!state.game){testMode=false;leagueUI.toggle(e.target.id==='aTest');render()}}
    $('aAction').onclick=()=>{
      if(final){reset();render();return}
      if(testMode&&!state.admin)return
      if(state.game)return submit('cash')
      if(balance()<=0&&!testMode)return tab('wallet')
      const stake=$('aBet').value.trim()
      if(!micros(stake)||micros(stake)>micros(funds())){
        $('notice').textContent='Введите сумму в пределах баланса, до 6 знаков после запятой.'
        return
      }
      const client=crypto.randomUUID()
      submit('mines',undefined,{stake,mines:+$('aRange').value,test:testMode,gameVersion:'amber1',client,
        scenario:state.scenarios?.mines,commit:state.commit,expectedHash:state.commit,
        termsId:state.terms?.mines,limitRevision:state.limits?.revision,luck:state.luck,firstChance:state.firstChance,luckRevision:state.luckRevision})
    }
  }
  function reset(){clearTimeout(timer);final=null;activeId=null;key='';$('aVerdict').hidden=true}
  function enter(){
    if(!state||busy)return
    if(state.game&&state.game.kind!=='mines')return resumeRound()
    reset();mode='mines';testMode=!!state.game?.test
    updateAudio();tab('amber')
  }
  function show(name){
    $('amber').hidden=name!=='amber'
    syncMusic()
    $('aRules').hidden=true
    if(name==='amber'||name==='arcade')$('notice').textContent=''
  }
  async function submit(action,cell,extra){
    if(locked||busy||page!=='amber')return
    locked=true;render()
    try{await api(action,cell,extra)}
    finally{locked=false;render()}
  }
  function outcome(r){
    final=r
    const v=$('aVerdict'),delta=BigInt(r.payout)-BigInt(r.stake)
    v.textContent=r.rescued?'Второй шанс · 1,05×':r.lost?'GAME OVER':delta>0?'Вы победили!':'Раунд завершён'
    v.append(make('small','',(delta>0?'+':'')+decimal(delta)+' FC · Выплата '+decimal(r.payout)+' FC'))
    v.hidden=false
    timer=setTimeout(()=>{v.hidden=true},fast?900:2350)
    haptic()?.notificationOccurred?.(r.lost?'error':'success')
    tone(r.lost?155:580,300,0,r.lost?42:920)
  }
  function render(){
    if(page!=='amber'||!state)return
    const g=state.game
    if(g){
      if(activeId!==g.id){reset();activeId=g.id}
      testMode=!!g.test
    }else if(!final&&activeId&&state.lastRound?.id===activeId)outcome(state.lastRound)
    const n=g?.mines??+$('aRange').value,opened=g?.opened||final?.opened||[]
    $('aTest').parentElement.hidden=testMode;$('aTestRule').hidden=!testMode
    if(!state.admin)testMode=false
    const slow=!fast&&!reducedMotion
    $('amber').classList.toggle('quickMine',!slow)
    $('aSound').innerHTML='<svg width="23" height="23" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"><path d="M3 9h4l5-5v16l-5-5H3Z '+(soundOn?'M16 8q4 4 0 8 M19 5q7 7 0 14':'M16 9l6 6m0-6-6 6')+'"/></svg>'
    $('aSound').setAttribute('aria-pressed',soundOn)
    $('aBuzz').textContent=$('buzz').textContent
    $('aFast').textContent='Быстрый режим · '+(fast?'Вкл':'Выкл')
    $('aBalance').textContent=funds()+' FC'
    $('aLabel').textContent=testMode?'Тестовый баланс':leagueUI.useBonus()?'Бонусный баланс':'Основной баланс'
    $('aSetup').hidden=!!(g||final)
    $('aPlay').hidden=!g
    $('aMain').classList.toggle('selected',!leagueUI.useBonus())
    $('aTest').classList.toggle('selected',leagueUI.useBonus())
    $('aCount').textContent='Мины · '+n
    for(const b of document.querySelectorAll('.presets button'))b.classList.toggle('selected',+b.textContent===n)
    const k=[activeId,opened.length,final?.id].join(':')
    if(key!==k){
      key=k
      if(!g||!opened.length||!$('stones').children.length){
        $('stones').replaceChildren()
        for(let i=0;i<(g?.size||final?.size||25);i++){
          const tile=make('button')
          tile.style.setProperty('--i',i)
          tile.onclick=()=>submit('open',i)
          $('stones').append(tile)
        }
      }
      $('stones').style.gridTemplateColumns='repeat('+Math.sqrt($('stones').children.length)+',1fr)'
      Array.from($('stones').children).forEach((tile,i)=>{
        const bomb=final?.bombs?.includes(i),gem=opened.includes(i)
        tile.className=bomb?(i===final.hit?'trap hit':'trap'):gem?'amberGem':final?'amberGem dim':''
        tile.setAttribute('aria-label','Клетка '+(i+1)+(bomb?' · мина':gem||final?' · кристалл':''))
      })
      const last=final?.hit??opened.at(-1)
      if(slow&&last!=null){
        const tile=$('stones').children[last]
        for(let i=0;i<16;i++){
          const spark=make('i','spark')
          spark.style.left=tile.offsetLeft+tile.offsetWidth/2+'px'
          spark.style.top=tile.offsetTop+tile.offsetHeight/2+'px'
          tile.parentElement.parentElement.appendChild(spark)
          const a=i*Math.PI/8,d=tile.offsetWidth*(.48+i%4*.14)
          spark.animate([{transform:'scale(.2)'},{opacity:1,offset:.3},{transform:'translate('+Math.cos(a)*d+'px,'+(Math.sin(a)*d+12)+'px) rotate(220deg)',opacity:0}],{duration:420+20*i,easing:'ease-out'}).onfinish=()=>spark.remove()
        }
      }
      if(g&&opened.length){tone(420+opened.length*28,160);haptic()?.selectionChanged?.()}
    }
    Array.from($('stones').children).forEach((b,i)=>b.disabled=locked||!g||opened.includes(i))
    const btn=$('aAction'),paused=!testMode&&!state.limits?.mines?.enabled
    btn.disabled=locked||(!final&&(g?!opened.length:state.banned||paused||state.demo))
    const x=v=>Number(v).toFixed(3).replace(/0+$/,'').replace(/\.$/,'').replace('.',',')+'×'
    if(g){
      $('aInfo').textContent='Ставка '+g.stake+' FC     │     Мины '+n
      $('aOdds').textContent='Сейчас '+x(g.payout/g.stake)+'     Далее '+x(g.nextPick)
    }
    btn.textContent=locked?'Подождите…':final?'Новый раунд':g?opened.length?'Забрать '+g.payout+' FC':'Откройте клетку':state.demo?'Откройте в Telegram':state.banned?'Ставки заблокированы':paused?'Ставки на паузе':testMode?'Тестовая ставка':balance()>0?'Сделать ставку':'Открыть кошелёк'
    const luck=g?g.luck:state.luck
    const direct=testMode?null:g?g.firstChance:state.firstChance
    const risk=opened.length?100*n/(25-opened.length):direct!=null?100-direct:4*n*(1-(testMode?0:luck||0)/100)
    const pct=v=>v.toLocaleString('ru-RU',{maximumFractionDigits:2})+'%'
    const odds='Кристалл '+pct(100-risk)+' · Мина '+pct(risk)
    const quote=direct!=null?state.firstQuote:state.firstPicks?.[n-1]
    const preset={safe:'Первый ход безопасен',bomb:'Мина на первом ходу'}[state.scenarios?.mines]
    if(!g&&!final){
      $('aCount').append(make('small','','Риск '+pct(testMode&&preset?(state.scenarios.mines==='bomb'?100:0):risk)))
      $('betLabel').textContent='Ставка, FC'
      $('betLabel').append(make('small','','1-й ход '+x(quote??0)))
      $('betLabel').classList.toggle('belowStake',quote<1)
    }
    $('aHint').textContent=final?state.result:g?(testMode&&g.scenario!=='normal'&&!opened.length?'Тестовый сценарий':odds):testMode&&preset?preset:n===24&&quote<1?'Даже при успехе вернётся меньше ставки':''
  }
  return {init,enter,show,render}
})()
