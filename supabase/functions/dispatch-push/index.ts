import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*"};
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return new Response("Method not allowed",{status:405});
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return new Response(JSON.stringify({error:"Push service configuration missing"}),{status:500,headers});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:config,error:configError}=await admin.rpc("get_push_runtime_config");
 if(configError||!config?.vapid_private_key||!config?.cron_secret)return new Response(JSON.stringify({error:"Push secrets unavailable"}),{status:503,headers});
 if(req.headers.get("x-push-cron-secret")!==config.cron_secret)return new Response(JSON.stringify({error:"Unauthorized"}),{status:401,headers});
 try{webpush.setVapidDetails("https://miguelcustodio9.github.io/plataforma-futsal/","BErf5-rT6jWei_FOW3UdUrlztIn74wz59KIrmMMji-8Y1xxxQ3NM3FCxiT3Eyir0nFArqlRzYKLr4bLwQYnK1gE",config.vapid_private_key);}
 catch(error){return new Response(JSON.stringify({error:String(error)}),{status:500,headers});}
 const now=new Date().toISOString(),stale=new Date(Date.now()-5*60_000).toISOString();
 const {data:due,error}=await admin.from("push_notifications").select("id,profile_id,title,body,url,delivered_subscription_ids").is("sent_at",null).lte("scheduled_for",now).or("processing_at.is.null,processing_at.lt."+stale).order("scheduled_for",{ascending:true}).limit(100);
 if(error)return new Response(JSON.stringify({error:error.message}),{status:500,headers});
 let sent=0,failed=0;
 for(const notification of due??[]){
  const claimAt=new Date().toISOString();
  const {data:claimed}=await admin.from("push_notifications").update({processing_at:claimAt}).eq("id",notification.id).is("sent_at",null).or("processing_at.is.null,processing_at.lt."+stale).select("id").maybeSingle();
  if(!claimed)continue;
  const {data:subs,error:subError}=await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("profile_id",notification.profile_id);
  if(subError){failed++;await admin.from("push_notifications").update({processing_at:null,scheduled_for:new Date(Date.now()+60_000).toISOString()}).eq("id",notification.id);continue;}
  let retry=false;
  const deliveredIds=new Set<string>((notification.delivered_subscription_ids??[]) as string[]);
  for(const sub of subs??[]){
   if(deliveredIds.has(sub.id))continue;
   try{
    await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},JSON.stringify({title:notification.title,body:notification.body,url:notification.url||"/"}),{TTL:86400});
    deliveredIds.add(sub.id);sent++;
    const {error:deliveryRecordError}=await admin.from("push_notifications")
     .update({delivered_subscription_ids:[...deliveredIds]}).eq("id",notification.id);
    if(deliveryRecordError){retry=true;break;}
   }
   catch(err){
    const status=Number((err as {statusCode?:number})?.statusCode??0);
    if(status===404||status===410)await admin.from("push_subscriptions").delete().eq("id",sub.id);
    else retry=true;
   }
  }
  if(retry){failed++;await admin.from("push_notifications").update({processing_at:null,scheduled_for:new Date(Date.now()+5*60_000).toISOString()}).eq("id",notification.id);}
  else await admin.from("push_notifications").update({sent_at:new Date().toISOString(),processing_at:null}).eq("id",notification.id);
 }
 return new Response(JSON.stringify({processed:due?.length??0,sent,failed}),{status:200,headers});
});