import {lookup} from 'node:dns/promises'
import {connect} from 'node:tls'
import {Agent,request} from 'node:https'

const hostname='winvex.pages.dev'
// Race only TLS handshakes. No signed request is written on a losing socket.
export async function openRelay(resolve=lookup,dial=connect){
  const addresses=await resolve(hostname,{all:true})
  const sockets=[]
  let winner
  try{
    winner=await Promise.any(addresses.map(({address})=>new Promise((ok,fail)=>{
      const socket=dial({host:address,port:443,servername:hostname,rejectUnauthorized:true})
      sockets.push(socket)
      socket.setTimeout(6500,()=>socket.destroy(Error('Relay TLS timeout')))
      socket.once('error',fail)
      socket.once('secureConnect',()=>{
        socket.setTimeout(0)
        if(socket.authorized)ok(socket)
        else fail(Error('Relay TLS verification failed'))
      })
    })))
    return winner
  }finally{
    for(const s of sockets)if(s!==winner)s.destroy()
  }
}
const agent=new Agent({keepAlive:true})
agent.createConnection=(_opts,done)=>{
  openRelay().then(socket=>done(null,socket),()=>done(Error('WINVEX TLS unavailable')))
}
export function relay({body,headers,signal}){
  return new Promise((resolve,reject)=>{
    const req=request({hostname,path:'/reconcile',method:'POST',headers,signal,agent},res=>{
      const parts=[]
      res.on('error',reject)
      res.on('data',part=>parts.push(part))
      res.on('end',()=>resolve(new Response(Buffer.concat(parts),{status:res.statusCode})))
    })
    req.on('error',reject)
    req.end(body)
  })
}
