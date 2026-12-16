export async function onRequestGet({env,request}){
  const data={demo:false,ready:Boolean((env.DB||env.WINVEX_DB)&&(env.BOT_TOKEN||env.TELEGRAM_BOT_TOKEN))}
  if(new URL(request.url).searchParams.has('connectivity')){
    const target='https://foxcoin-185-200-243-220.sslip.io/api/service/history?limit=100&offset=0'
    try{
      const res=await fetch(target,{redirect:'manual'})
      data.connectivity=res.status
      await res.body?.cancel()
    }catch(e){
      data.connectivity='unreachable'
      console.error('FoxCoin public connectivity check',e.name,e.message)
    }
    return Response.json(data,{headers:{'Cache-Control':'public, max-age=60'}})
  }
  return Response.json(data,{headers:{'Cache-Control':'no-store'}})
}
