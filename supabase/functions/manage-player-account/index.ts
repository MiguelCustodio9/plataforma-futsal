import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

const allowedOrigin = Deno.env.get("APP_ALLOWED_ORIGIN") ?? "https://miguelcustodio9.github.io";
const headers = { "access-control-allow-origin": allowedOrigin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info", "content-type": "application/json", vary: "Origin" };
const respond = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers });
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return request.headers.get("origin") === allowedOrigin ? new Response("ok", {headers}) : new Response(null,{status:403});
  if (request.method !== "POST" || request.headers.get("origin") !== allowedOrigin) return respond(403,{error:"Pedido não autorizado."});
  const token=(request.headers.get("authorization")??"").replace(/^Bearer /,"");
  const url=Deno.env.get("SUPABASE_URL")??"", anon=Deno.env.get("SUPABASE_ANON_KEY")??"", key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
  if(!token||!url||!anon||!key)return respond(401,{error:"Sessão inválida ou serviço não configurado."});
  const auth=createClient(url,anon,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:authData,error:authError}=await auth.auth.getUser(token);
  if(authError||!authData.user)return respond(401,{error:"Sessão inválida."});
  const managerClient=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{autoRefreshToken:false,persistSession:false}});
  const admin=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:manager}=await managerClient.from("profiles").select("role,status").eq("id",authData.user.id).maybeSingle();
  if(!manager||!["treinador_principal","staff"].includes(manager.role)||manager.status!=="ativo")return respond(403,{error:"Apenas a equipa técnica ativa pode consultar esta informação."});
  let p:{action?:unknown;playerId?:unknown;staffId?:unknown;email?:unknown;displayName?:unknown;status?:unknown;leftClub?:unknown;seasonLabel?:unknown};
  try{p=await request.json();}catch{return respond(400,{error:"Pedido inválido."});}
  if(manager.role==="staff"&&p.action!=="get_staff_club_statuses")return respond(403,{error:"Apenas o Treinador Principal pode alterar esta informação."});
  if(p.action==="get_club_statuses"){
    const seasonLabel=typeof p.seasonLabel==="string"?p.seasonLabel.trim():"";
    if(seasonLabel.length!==9||seasonLabel[4]!=="/"||!/^20[0-9]{2}$/.test(seasonLabel.slice(0,4))||!/^20[0-9]{2}$/.test(seasonLabel.slice(5)))return respond(400,{error:"Época inválida."});
    const {data:events,error}=await admin.from("platform_access_audit").select("event_type,details,created_at").in("event_type",["player_left_club","player_returned_to_club"]).order("created_at",{ascending:false});
    if(error)return respond(500,{error:"Não foi possível consultar o histórico de saídas do clube."});
    const latest=new Map<string,string>();
    for(const event of events??[]){
      const details=event.details as Record<string,unknown>|null;
      const playerId=typeof details?.player_id==="string"?details.player_id:"";
      if(playerId&&details?.season_label===seasonLabel&&!latest.has(playerId))latest.set(playerId,event.event_type);
    }
    return respond(200,{leftPlayerIds:[...latest.entries()].filter(([,eventType])=>eventType==="player_left_club").map(([playerId])=>playerId)});
  }
  if(p.action==="get_staff_club_statuses"||p.action==="set_staff_club_status"){
    const seasonLabel=typeof p.seasonLabel==="string"?p.seasonLabel.trim():"";
    if(seasonLabel.length!==9||seasonLabel[4]!=="/"||!/^20[0-9]{2}$/.test(seasonLabel.slice(0,4))||!/^20[0-9]{2}$/.test(seasonLabel.slice(5)))return respond(400,{error:"Época inválida."});
    if(p.action==="get_staff_club_statuses"){
      const {data:events,error}=await admin.from("platform_access_audit").select("event_type,details,created_at").in("event_type",["staff_left_club","staff_returned_to_club"]).order("created_at",{ascending:false});
      if(error)return respond(500,{error:"Não foi possível consultar o histórico de saídas do Staff."});
      const latest=new Map<string,string>();
      for(const event of events??[]){
        const details=event.details as Record<string,unknown>|null;
        const staffId=typeof details?.staff_id==="string"?details.staff_id:"";
        if(staffId&&details?.season_label===seasonLabel&&!latest.has(staffId))latest.set(staffId,event.event_type);
      }
      return respond(200,{leftStaffIds:[...latest.entries()].filter(([,eventType])=>eventType==="staff_left_club").map(([staffId])=>staffId)});
    }
    if(!isUuid(p.staffId))return respond(400,{error:"Ficha Staff inválida."});
    if(typeof p.leftClub!=="boolean")return respond(400,{error:"Indica se o elemento deixou ou regressou ao clube."});
    const {data:member,error:memberError}=await admin.from("staff_members").select("id,name,profile_id").eq("id",p.staffId).maybeSingle();
    if(memberError||!member)return respond(404,{error:"Ficha Staff não encontrada."});
    const {error:auditError}=await admin.from("platform_access_audit").insert({
      target_profile_id:member.profile_id,
      actor_profile_id:authData.user.id,
      event_type:p.leftClub?"staff_left_club":"staff_returned_to_club",
      new_status:p.leftClub?"arquivado":"ativo",
      details:{staff_id:member.id,display_name:member.name,season_label:seasonLabel},
    });
    if(auditError)return respond(500,{error:"Não foi possível guardar a situação no clube."});
    return respond(200,{message:p.leftClub?"Saída do clube registada.":"Regresso ao clube registado.",leftClub:p.leftClub,seasonLabel});
  }
  if(!isUuid(p.playerId))return respond(400,{error:"Ficha de atleta inválida."});
  const {data:player,error:playerError}=await admin.from("players").select("id,name,full_name,profile_id,contact_email").eq("id",p.playerId).maybeSingle();
  if(playerError||!player)return respond(404,{error:"Ficha de atleta não encontrada."});
  const audit=async(profileId:string|null,event:string,newStatus:"ativo"|"convite_pendente"|"suspenso"|"arquivado",details:Record<string,unknown>={})=>{
    const {error}=await admin.from("platform_access_audit").insert({
      target_profile_id:profileId,
      actor_profile_id:authData.user.id,
      event_type:event,
      new_status:newStatus,
      details:{player_id:player.id,display_name:player.name,...details},
    });
    return error;
  };
  if(p.action==="create"){
    if(player.profile_id)return respond(409,{error:"Esta atleta já tem uma conta associada."});
    const email=typeof p.email==="string"?p.email.trim().toLowerCase():"";
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>320)return respond(400,{error:"Indica um email válido para a conta da atleta."});
    const displayName=player.name;
    const temporaryPassword=`${crypto.randomUUID()}A9!`;
    const {data:created,error:invError}=await admin.auth.admin.createUser({
      email,password:temporaryPassword,email_confirm:true,
      user_metadata:{display_name:displayName},
      app_metadata:{managed_account:true,first_access_required:true},
    });
    if(invError||!created.user)return respond(409,{error:invError?.message??"Não foi possível criar a conta. Confirma se o email já está associado a outra conta."});
    const uid=created.user.id;
    const {error:profileError}=await admin.from("profiles").insert({id:uid,display_name:displayName,role:"jogadora",status:"convite_pendente"});
    if(profileError){await admin.auth.admin.deleteUser(uid);return respond(500,{error:"O convite não pôde ser associado ao perfil. Foi invalidado."});}
    const {error:linkError}=await admin.from("players").update({profile_id:uid,contact_email:email}).eq("id",player.id);
    if(linkError){await admin.from("profiles").delete().eq("id",uid);await admin.auth.admin.deleteUser(uid);return respond(500,{error:"Não foi possível associar a conta à atleta. O convite foi invalidado."});}
    const ae=await audit(uid,"player_account_created","convite_pendente",{email});
    if(ae){await admin.from("players").update({profile_id:null,contact_email:player.contact_email??null}).eq("id",player.id);await admin.from("profiles").delete().eq("id",uid);await admin.auth.admin.deleteUser(uid);return respond(500,{error:"Falhou o registo de auditoria. O convite foi revertido."});}
    return respond(200,{message:"Conta da atleta criada. Já pode definir a palavra-passe no primeiro acesso.",profileId:uid,email});
  }
  if(p.action==="resend_invite"||p.action==="set_status"){
    return respond(410,{error:"Esta operação foi desativada. O estado da conta é apenas de consulta."});
  }
  if(p.action==="get"){
    if(!player.profile_id){if(player.contact_email){const {error:clearError}=await admin.from("players").update({contact_email:null}).eq("id",player.id);if(clearError)return respond(500,{error:"Não foi possível limpar o email sem conta associada."});}return respond(200,{email:"",status:""});}
    const {data:profile,error:profileError}=await admin.from("profiles").select("role,status").eq("id",player.profile_id).maybeSingle();
    const {data:user,error:userError}=await admin.auth.admin.getUserById(player.profile_id);
    if(profileError||userError||!profile||!user.user||profile.role!=="jogadora")return respond(409,{error:"Não foi possível consultar a conta associada."});
    const accessEmail=user.user.email??"";
    if(player.contact_email!==accessEmail){
      const {error:syncError}=await admin.from("players").update({contact_email:accessEmail}).eq("id",player.id);
      if(syncError)return respond(500,{error:"Não foi possível sincronizar o email de acesso com a ficha da atleta."});
    }
    return respond(200,{email:accessEmail,status:profile.status});
  }
  if(p.action==="set_club_status"){
    if(typeof p.leftClub!=="boolean")return respond(400,{error:"Indica se a jogadora deixou ou regressou ao clube."});
    const seasonLabel=typeof p.seasonLabel==="string"?p.seasonLabel.trim():"";
    if(seasonLabel.length!==9||seasonLabel[4]!=="/"||!/^20[0-9]{2}$/.test(seasonLabel.slice(0,4))||!/^20[0-9]{2}$/.test(seasonLabel.slice(5)))return respond(400,{error:"Época inválida."});
    const eventType=p.leftClub?"player_left_club":"player_returned_to_club";
    const {error:auditError}=await admin.from("platform_access_audit").insert({
      target_profile_id:player.profile_id,
      actor_profile_id:authData.user.id,
      event_type:eventType,
      new_status:p.leftClub?"arquivado":"ativo",
      details:{player_id:player.id,display_name:player.name,season_label:seasonLabel},
    });
    if(auditError)return respond(500,{error:"Não foi possível guardar a situação no clube."});
    return respond(200,{message:p.leftClub?"Saída do clube registada.":"Regresso ao clube registado.",leftClub:p.leftClub,seasonLabel});
  }
  if(!player.profile_id)return respond(409,{error:"Esta atleta não tem uma conta associada."});
  const uid=player.profile_id;
  const {data:target,error:targetError}=await admin.from("profiles").select("id,role,status").eq("id",uid).maybeSingle();
  if(targetError||!target||target.role!=="jogadora")return respond(409,{error:"A conta associada não é uma conta de jogadora válida."});
  if(p.action==="set_status"){
    if(!["ativo","suspenso"].includes(String(p.status)))return respond(400,{error:"Estado inválido."});
    const next=p.status as "ativo"|"suspenso";
    if(target.status==="convite_pendente"||target.status==="arquivado")return respond(409,{error:"O estado atual não permite esta operação."});
    if(target.status===next)return respond(409,{error:"A conta já está nesse estado."});
    const {error:authUpdate}=await admin.auth.admin.updateUserById(uid,{ban_duration:next==="suspenso"?"876000h":"none"});
    if(authUpdate)return respond(502,{error:"Não foi possível alterar o acesso de autenticação."});
    const {error:updateError}=await admin.from("profiles").update({status:next}).eq("id",uid);
    if(updateError){await admin.auth.admin.updateUserById(uid,{ban_duration:target.status==="suspenso"?"876000h":"none"});return respond(500,{error:"Não foi possível guardar o estado da conta."});}
    const ae=await audit(uid,next==="suspenso"?"player_account_suspended":"player_account_reactivated",next,{previous_status:target.status,new_status:next});
    if(ae)return respond(500,{error:"O estado foi alterado, mas falhou o registo de auditoria."});
    return respond(200,{message:next==="suspenso"?"Conta da atleta suspensa.":"Conta da atleta reativada."});
  }
  if(p.action==="update_email"){
    const email=typeof p.email==="string"?p.email.trim().toLowerCase():"";
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>320)return respond(400,{error:"Indica um email válido."});
    const {data:currentUser,error:currentUserError}=await admin.auth.admin.getUserById(uid);
    if(currentUserError||!currentUser.user)return respond(409,{error:"Não foi possível consultar o email atual da conta."});
    const previousEmail=currentUser.user.email??"";
    if(email===previousEmail)return respond(200,{message:"O email já está atualizado.",email});
    const isPending=target.status==="convite_pendente";
    const wasEmailConfirmed=Boolean(currentUser.user.email_confirmed_at);
    const {error:updateError}=await admin.auth.admin.updateUserById(uid,{email,email_confirm:isPending?true:false});
    if(updateError)return respond(409,{error:updateError.message});
    const {error:playerEmailError}=await admin.from("players").update({contact_email:email}).eq("id",player.id);
    if(playerEmailError){
      await admin.auth.admin.updateUserById(uid,{email:previousEmail,email_confirm:wasEmailConfirmed});
      return respond(500,{error:"Não foi possível atualizar o email na ficha da atleta. A alteração da conta foi revertida."});
    }
    const ae=await audit(uid,"player_account_email_updated",target.status,{previous_email:previousEmail,email,confirmation_required:!isPending});
    if(ae)return respond(500,{error:"Email atualizado, mas falhou o registo de auditoria."});
    return respond(200,{message:isPending?"Email de acesso atualizado. A atleta poderá usar o novo endereço no primeiro acesso.":"Email de acesso atualizado. A atleta terá de confirmar o novo endereço.",email,confirmationRequired:!isPending});
  }
  if(p.action==="delete"){
    const {error:detachError}=await admin.from("players").update({profile_id:null,contact_email:null}).eq("id",player.id);
    if(detachError)return respond(500,{error:"Não foi possível preservar a ficha antes de eliminar a conta."});
    const {error:deleteError}=await admin.auth.admin.deleteUser(uid);
    if(deleteError){await admin.from("players").update({profile_id:uid,contact_email:player.contact_email??null}).eq("id",player.id);return respond(502,{error:"Não foi possível eliminar a conta. A associação foi reposta."});}
    const ae=await audit(null,"player_account_deleted","arquivado",{email:"",previous_profile_id:uid});
    if(ae)return respond(500,{error:"Conta eliminada e ficha preservada, mas falhou a auditoria."});
    return respond(200,{message:"Conta de acesso eliminada. A ficha e o histórico desportivo foram preservados."});
  }
  return respond(400,{error:"Operação desconhecida."});
});
