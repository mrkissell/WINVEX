export const targets=[
 {name:'Бронза',permille:600,color:'#c79b6a'},
 {name:'Изумруд',permille:500,color:'#57967b'},
 {name:'Сапфир',permille:200,color:'#4081c0'},
 {name:'Рубин',permille:150,color:'#c65b55'},
 {name:'Джекпот',permille:15,color:'#edb655'}
]
export const pierPayout=(micro,index)=>Number(BigInt(micro)*900n/BigInt(targets[index].permille))
export function microStake(value){
 const m=/^(\d{1,7})(?:[.,](\d{1,6}))?$/.exec(String(value).trim())
 if(!m)return 0
 const stake=Number(m[1])*1e6+Number((m[2]||'').padEnd(6,'0'))
 return stake<=1e12?stake:0
}
