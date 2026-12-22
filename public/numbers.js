(()=>{
const root=$('numbers')
root.innerHTML=`
<div class="nHead"><button id="nBack" aria-label="Игры">←</button>Больше или меньше<button id="nMusic" aria-label="Музыка">♫</button></div>
<div id="nRecent"></div>
<div id="nScene"><strong id="nLabel" aria-live="polite"></strong><div id="nDigits"></div></div>
<fieldset id="nControls">
<div class="nGlass"><label for="nRange">Граница <b id="nCut"></b></label>
<input id="nRange" type="range" min="1" max="99" value="50"><small>0 <span>999 999</span></small></div>
<div class="nSides"><button id="nLow">↓ Меньше<span></span></button><button id="nHigh">↑ Больше<span></span></button></div>
<div class="nGlass"><div><span id="nChance"></span><span id="nFactor"></span></div>
<label for="nBet">Ставка, FC <button type="button" id="nBank"></button></label>
<div class="nInput"><input id="nBet" inputmode="decimal" autocomplete="off" value="1" maxlength="17"><button id="nHalf">½</button><button id="nDouble">×2</button><button id="nMax">Макс</button></div></div>
<small style="display:block;text-align:center;color:#ffe0a8;font:12px/1.3 system-ui;margin:4px 0">Второй шанс · при нулевой выплате шанс 3% получить 1,05× ставки</small><button id="nGo">Сделать ставку</button><output id="nHint"></output></fieldset>`
const range=$('nRange'),bet=$('nBet'),go=$('nGo'),hint=$('nHint')
const fmt=v=>String(v).padStart(6,'0').replace(/^(...)/,'$1 ')
const fc=v=>(v/1e6).toFixed(6).replace(/\.?0+$/,'')
const amount=()=>/^\d{1,10}([.,]\d{1,6})?$/.test(bet.value)?Math.round(Number(bet.value.replace(',','.'))*1e6):0
let high=true,locked=false
function digits(value,animate){
 const els=[...String(value??'––––––').padStart(6,'0')].map(c=>make('b','',c))
 $('nDigits').replaceChildren(...els)
 if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches)els.forEach((el,i)=>{
   el.animate([{transform:'perspective(220px) rotateX(-86deg)',opacity:.2},{transform:'perspective(220px) rotateX(8deg)',offset:.76},{transform:'none'}],{duration:320,delay:i*85,fill:'backwards'})
 })
}
function history(){
 const rows=(recentRounds.get('number'+testMode)||[]).slice(0,4)
 $('nRecent').replaceChildren(...rows.map(r=>make('span',r.lost?'':'nGold',fmt(r.value))))
 const last=rows[0]
 digits(last?.value,false)
 $('nLabel').textContent=last?'Последнее число':'Первый розыгрыш'
}
function quote(){
 const cut=+range.value
 const chance=high?100-cut:cut
 const x=Math.floor(6000/chance)
 const rule=testMode?null:state.limits.quick
 const available=Math.round(balance()*1e6)
 const max=Math.min(available,rule?.stake??available,Number(BigInt(rule?.payout??Number.MAX_SAFE_INTEGER)*100n/BigInt(x)))
 return {chance,x,max,rule,available}
}
function paint(){
 if(page!=='numbers'||locked)return
 const {chance,x,max,rule,available}=quote(),cut=+range.value*10000
 $('nCut').textContent=fmt(cut).replace(/^0/,'')
 range.style.setProperty('--cut',range.value+'%')
 $('nLow').lastChild.textContent='0 – '+fmt(cut-1)
 $('nHigh').lastChild.textContent=fmt(cut)+' – 999 999'
 $('nLow').setAttribute('aria-pressed',!high)
 $('nHigh').setAttribute('aria-pressed',high)
 $('nChance').textContent='Шанс '+chance+'%'
 $('nFactor').textContent='Коэффициент '+(x/100).toFixed(2).replace('.',',')+'×'
 $('nBank').textContent=(leagueUI.useBonus()?'Бонусный ⇄ ':'Основной ⇄ ')+fc(available)+' FC'
 $('nBank').disabled=locked
 const stake=amount(),wallet=!testMode&&!available
 const error=state.banned?'Ставки недоступны':!testMode&&!rule?.enabled?'Основные ставки на паузе':!available?'Недостаточно FC':!stake?'Введите ставку':stake>max?'Доступно до '+fc(max)+' FC':''
 go.disabled=!!error&&!wallet
 go.textContent=wallet?'Открыть кошелёк':testMode?'Тестовая ставка':'Сделать ставку'
 hint.textContent=error||'Возможная выплата '+fc(Number(BigInt(stake)*BigInt(x)/100n))+' FC'
}
function switchSide(next){
 high=next
 range.value=high?Math.max(41,+range.value):Math.min(59,+range.value)
 paint()
}
range.oninput=()=>{if(+range.value<41)high=false;if(+range.value>59)high=true;paint()}
$('nHigh').onclick=()=>switchSide(true)
$('nLow').onclick=()=>switchSide(false)
bet.oninput=paint
for(const [id,f] of [['nHalf',.5],['nDouble',2],['nMax',Infinity]])$(id).onclick=()=>{
 bet.value=fc(id==='nMax'?quote().max:Math.min(quote().max,Math.floor(amount()*f)));paint()
}
$('nBank').onclick=()=>{if(!locked){leagueUI.toggle(!leagueUI.useBonus());history();paint()}}
$('nMusic').onclick=()=>{$('menuMusic').click();$('nMusic').textContent=$('menuMusic').getAttribute('aria-pressed')==='true'?'♫':'♩̸'}
$('nBack').onclick=()=>tab('arcade')
go.onclick=async()=>{
 if(locked||busy||polling||go.disabled)return
 if(!testMode&&!balance())return tab('wallet')
 const old=state.lastRound?.id
 locked=true;$('nControls').disabled=true
 go.textContent='Розыгрыш…';hint.textContent=''
 try{
  await api('number',undefined,{gameVersion:'lake1',chance:quote().chance,side:high?'high':'low',stake:bet.value.replace(',','.'),test:testMode,client:crypto.randomUUID(),commit:state.commit,expectedHash:state.commit,limitRevision:state.limits.revision})
  const r=state.lastRound
  if(!r||r.id===old||r.kind!=='number'){
    $('nLabel').textContent=$('notice').textContent||'Обновите баланс'
    return
  }
  digits(r.value,true)
  $('nLabel').textContent='Выпало число'
  await new Promise(resolve=>setTimeout(resolve,760))
  history()
  $('nLabel').textContent=r.rescued?'Второй шанс · 1,05× · '+fc(r.payout)+' FC':r.lost?'Ставка проиграна':'Выплата '+fc(r.payout)+' FC'
 }finally{locked=false;$('nControls').disabled=false;paint()}
}
function enter(){
 if(!state||locked)return
 if(state.game)return resumeRound()
 mode='number';testMode=false;tab('numbers');history();paint()
 $('nMusic').textContent=$('menuMusic').getAttribute('aria-pressed')==='true'?'♫':'♩̸'
}
$('enterNumbers').onclick=enter
$('enterNumbers').onkeydown=e=>{if(['Enter',' '].includes(e.key))enter()}
window.numberGame={paint}
})()
