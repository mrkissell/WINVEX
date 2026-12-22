const hour=3600000
const roll=n=>crypto.getRandomValues(new Uint32Array(1))[0]%n
export function prepareCare(h,day,now){
 if(!h.care){
  if(!h.pet)h.pet=3
  if(!h.owned.includes('pet3'))h.owned.push('pet3')
  h.care={name:'Рыжик',bag:{meat:3,fish:0,wood:2,bait:3},fed:now-6*hour,played:now-4*hour,energy:90,rest:now,rev:0}
 }
 const p=h.care
 if(h.day!==day){
  h.day=day;h.tasks=[];delete p.job
  for(const k of ['meat','wood','bait'])p.bag[k]=Math.max(p.bag[k],k==='bait'?3:1)
 }
}
export function vitals(p,now){
 const since=t=>Math.max(0,Math.floor((now-t)/hour))
 return {food:Math.max(0,100-5*since(p.fed)),mood:Math.max(0,100-4*since(p.played)),energy:Math.min(100,p.energy+10*since(p.rest)),sleep:!!p.asleep||(now-Math.max(p.played,p.fed,p.rest)>12*hour)}
}
export function activity(h,c,now){
 const p=h.care,bag=p.bag,j=p.job
 if(c.rev!==p.rev||c.day!==h.day)return {error:'Данные устарели. Откройте домик заново.'}
 p.rev++
 if(c.op==='name'){
  if(typeof c.name!=='string'||!/^[- А-Яа-яЁёA-Za-z0-9]{1,18}$/.test(c.name)||!c.name.trim())return {error:'Имя до 18 букв или цифр'}
  p.name=c.name.trim()
  return {}
 }
 if(c.op==='sleep'||c.op==='stroke'||c.op==='play'){
  const v=vitals(p,now)
  if(c.op==='sleep'){p.asleep=!v.sleep;if(!p.asleep){p.energy=v.energy;p.rest=now}}
  else{
   if(c.op==='play'){
    if(v.energy<10)return {error:'Пора отдохнуть. Энергия восстанавливается каждый час.'}
    p.energy=v.energy-10;p.rest=now
   }
   p.played=now;p.asleep=false
  }
  return {}
 }
 if(c.op==='start'){
  if(!['feed','fish','axe','fire','forest'].includes(c.kind))return {error:'Выберите занятие'}
  if(c.kind==='feed'&&!h.pet)return {error:'Выберите питомца в разделе «Декор»'}
  if(c.kind==='feed'&&(!['meat','fish'].includes(c.food)||!bag[c.food]))return {error:'Выберите еду из рюкзака'}
  if(c.kind==='fire'&&!bag.wood)return {error:'Сначала нарубите дров во дворе'}
  if(c.kind==='fish'&&!bag.bait)return {error:'Найдите наживку в лесу'}
  p.job={key:crypto.randomUUID(),kind:c.kind,at:now}
  if(c.kind==='feed')p.job.food=c.food
  if(c.kind==='forest'){p.job.pick=roll(9);p.job.seen=[]}
  if(c.kind==='fish')p.job.delay=1700+roll(2000)
  return {}
 }
 if(!j||j.key!==c.key||now-j.at>120000)return {error:'Начните задание заново'}
 const ms=now-j.at
 let task,notice
 if(j.kind==='forest'){
  if(ms<300||!Number.isInteger(c.tree)||c.tree<0||c.tree>8||j.seen.includes(c.tree))return {error:'Выберите другое дерево'}
  if(j.pick!==c.tree){j.seen.push(c.tree);return {notice:'Здесь пусто. Проверьте другую ель.'}}
  bag.bait+=2;task=4;notice='Шишка найдена · +2 наживки'
 }else if(j.kind==='fish'){
  if(ms<j.delay||ms>j.delay+3500){delete p.job;return {notice:'Рыбка ушла. Попробуйте ещё раз.'}}
  bag.bait--;bag.fish++;task=2;notice='Улов · +1 рыба'
 }else if(j.kind==='axe'){
  const phase=ms%3000
  if(phase<950||phase>2200){delete p.job;return {notice:'Мимо полена. Попробуйте ещё раз.'}}
  bag.wood+=3;notice='Получено 3 полена. Теперь разожгите камин.'
 }else if(j.kind==='feed'){
  if(ms<1200||!bag[j.food])return {error:'Положите еду в миску и дождитесь кормления'}
  bag[j.food]--;p.fed=now;p.asleep=false;task=0;notice='Питомец сыт'
 }else if(j.kind==='fire'){
  if(ms<500||!bag.wood)return {error:'Положите полено в камин'}
  bag.wood--;p.fireUntil=now+2*hour;task=1;notice='Камин разожжён на два часа'
 }
 delete p.job
 return {task,notice}
}
