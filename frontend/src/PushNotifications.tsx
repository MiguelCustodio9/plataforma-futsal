import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

const VAPID_PUBLIC_KEY = "BErf5-rT6jWei_FOW3UdUrlztIn74wz59KIrmMMji-8Y1xxxQ3NM3FCxiT3Eyir0nFArqlRzYKLr4bLwQYnK1gE";
function applicationServerKey(value: string): Uint8Array {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}
export function PushNotifications({ profileId }: { profileId: string }) {
  const [supported,setSupported]=useState(false);
  const [active,setActive]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  useEffect(()=>{
    if(message!=="Notificações ativadas neste dispositivo."&&message!=="Notificações desativadas neste dispositivo.")return;
    const timeout=window.setTimeout(()=>setMessage(""),4000);
    return()=>window.clearTimeout(timeout);
  },[message]);
  useEffect(()=>{
    const available=typeof window!=="undefined"&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window&&window.isSecureContext;
    setSupported(available);
    if(!available)return;
    let cancelled=false;
    void navigator.serviceWorker.ready.then(async registration=>{
      const subscription=await registration.pushManager.getSubscription();
      if(subscription && profileId){
        const json=subscription.toJSON();
        if(json.keys?.p256dh && json.keys?.auth){
          const {error}=await supabase.from("push_subscriptions").upsert({profile_id:profileId,endpoint:subscription.endpoint,p256dh:json.keys.p256dh,auth:json.keys.auth,updated_at:new Date().toISOString()},{onConflict:"profile_id,endpoint"});
          if(error)console.warn("Não foi possível associar a subscrição push à conta atual:",error.message);
        }
      }
      if(!cancelled)setActive(Boolean(subscription));
    }).catch(()=>undefined);
    return()=>{cancelled=true;};
  },[profileId]);
  const enable=async()=>{
    if(!profileId||busy)return;
    setBusy(true);setMessage("");
    try{
      const isStandalone=window.matchMedia?.("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone===true;
      const isIos=/iphone|ipad|ipod/i.test(navigator.userAgent);
      if(isIos&&!isStandalone){setMessage("No iPhone, instala primeiro a aplicação no ecrã principal e abre-a daí.");return;}
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted"){setMessage(permission==="denied"?"As notificações estão bloqueadas nas definições do navegador.":"Não foi dada autorização para enviar notificações.");return;}
      const registration=await navigator.serviceWorker.ready;
      let subscription=await registration.pushManager.getSubscription();
      if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:applicationServerKey(VAPID_PUBLIC_KEY)});
      const json=subscription.toJSON(),p256dh=json.keys?.p256dh,auth=json.keys?.auth;
      if(!subscription.endpoint||!p256dh||!auth)throw new Error("O navegador não devolveu os dados necessários para ativar as notificações.");
      const {error}=await supabase.from("push_subscriptions").upsert({profile_id:profileId,endpoint:subscription.endpoint,p256dh,auth,updated_at:new Date().toISOString()},{onConflict:"profile_id,endpoint"});
      if(error)throw error;
      setActive(true);setMessage("Notificações ativadas neste dispositivo.");
    }catch(error){console.error("Erro ao ativar notificações push:",error);setMessage(error instanceof Error?error.message:"Não foi possível ativar as notificações.");}
    finally{setBusy(false);}
  };
  const disable=async()=>{
    if(!profileId||busy)return;
    setBusy(true);setMessage("");
    try{
      const registration=await navigator.serviceWorker.ready,subscription=await registration.pushManager.getSubscription();
      if(subscription){const {error}=await supabase.from("push_subscriptions").delete().eq("profile_id",profileId).eq("endpoint",subscription.endpoint);if(error)throw error;await subscription.unsubscribe();}
      setActive(false);setMessage("Notificações desativadas neste dispositivo.");
    }catch{setMessage("Não foi possível desativar as notificações. Tenta novamente.");}
    finally{setBusy(false);}
  };
  if(!supported||!profileId)return null;
  return <div className="push-notifications-control"><button type="button" className={active?"push-notifications-button is-active":"push-notifications-button"} onClick={()=>void(active?disable():enable())} disabled={busy} aria-label={active?"Desativar notificações push":"Ativar notificações push"}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>{busy?"A atualizar…":active?"Notificações ativas":"Ativar notificações"}</button>{message&&<span className="push-notifications-message" role="status">{message}</span>}</div>;
}
