(()=>{
const dlg=document.createElement('dialog')
dlg.id='polarRoom'
dlg.innerHTML=`<div class="polarTitle"><button aria-label="Назад">←</button><strong>Полярный экспресс</strong></div><div class="polarView"></div><div class="polarGrid"></div><h3>Последняя станция</h3><output aria-live="polite"></output><div class="polarWallet"><label>Тестовый баланс<b></b></label><label>Ставка, FC<input inputmode="decimal" value="1" maxlength="17"></label></div><button class="polarSpin">Крутить</button><small>3 линии слева направо · 3 билета открывают 5 бесплатных вращений. В бонусе лисы заменяют символы и остаются на месте.</small>`
document.body.append(dlg)
const get=q=>dlg.querySelector(q),spin=get('.polarSpin'),input=get('input'),out=get('output')
let data=null,working=false
const names=['Часы','Ключ','Лиса','Фонарь','Билет']
const tiles=Array.from({length:15},()=>get('.polarGrid').appendChild(document.createElement('img')))
function render(){
 const r=data?.round,left=r?.left||0
 tiles.forEach((t,i)=>{const v=r?.cells[i]??(i%4);t.src='/polar-'+v+'.webp';t.alt=names[v];t.className=r?.lines.some(([row,n])=>row===Math.floor(i/5)&&i%5<n)||r?.trigger&&v===4?'lit':''})
 get('label b').textContent=(data?.score||'0')+' FC'
 input.disabled=working||!!left
 if(left)input.value=String(r.stake/1e6)
 spin.disabled=working
 spin.textContent=!data?'Обновить':left?(r.trigger?'Начать бонус':'Бесплатное вращение'):'Крутить за '+(input.value||'0')+' FC'
 out.textContent=[left?'Бесплатных вращений · '+left:'',r?.payout?'Выигрыш · '+r.payout/1e6+' FC':r&&!left?'Раунд завершён':''].filter(Boolean).join(' · ')||'Тестовая игра'
}
async function request(view){
 if(working)return
 working=true;spin.disabled=true;input.disabled=true
 const animate=!view&&data
 try{
   const op=view||!data?'view':data.round?.left?'free':'spin'
   const response=await submitAdminOperation('polar',{op,amount:input.value,rev:data?.rev})
   if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    await Promise.all(tiles.map((t,i)=>t.animate([{transform:'rotateX(0deg)'},{transform:'rotateX(89deg)',filter:'blur(2px)'},{transform:'rotateX(0deg)'}],{duration:180,iterations:2+i%5}).finished))
   }
   data=response;working=false;render()
 }catch(e){working=false;data=null;render();out.textContent=e.message}
}
input.oninput=()=>{if(!working)spin.textContent='Крутить за '+(input.value||'0')+' FC'}
spin.onclick=()=>request(false)
get('.polarTitle button').onclick=()=>dlg.close()
window.polarMenu=()=>{
 if(!state?.admin||document.getElementById('enterPolar'))return
 const card=make('article','','Полярный экспресс · Тест');card.id='enterPolar';card.tabIndex=0;card.setAttribute('role','button')
 card.onclick=()=>{if(!state.admin)return;dlg.showModal();request(true)}
 card.onkeydown=e=>{if(e.key==='Enter')card.click()}
 document.querySelector('#collection .covers').append(card)
}
})()

