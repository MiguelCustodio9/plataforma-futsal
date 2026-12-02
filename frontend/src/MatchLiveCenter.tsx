import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "./lib/supabase";
import { calculatePlayerRating, calculateTeamRating, seasonLabelFromDate, type RatingEvent } from "./matchRatings";

type LivePlayer = { id:string; name:string; photoUrl?:string };
type LiveMatch = { id:string; home_score:number|null; away_score:number|null; home_is_own_team:boolean; status:string; match_date?:string|null };
type EventRow = { id:string; team_side:"own"|"opponent"; player_id:string|null; event_type:string; period:number; minute:number; second:number; details:Record<string,unknown>; created_at:string };
type ClockRow = { period:number; elapsed_seconds:number; half_duration_seconds:number; regular_period_duration_seconds:number; is_running:boolean; started_at:string|null; number_of_periods:number; overtime_allowed:boolean; phase_status:"setup"|"live"|"completed" };
type PossessionSegment = {id:string;team_side:"own"|"opponent";period:number;start_minute:number;start_second:number;end_minute:number|null;end_second:number|null};

type ActionItem = readonly [type: string, label: string];
type ActionGroup = { group: string; items: readonly ActionItem[] };

const FIELD_ACTIONS: readonly ActionGroup[] = [
  {group:"Passe",items:[["pass_success","Passe certo"],["pass_failed","Passe errado"]]},
  {group:"Condução e recuperação",items:[["dribble_success","Drible eficaz"],["dribble_failed","Drible falhado"],["turnover","Perda de bola"],["recovery","Recuperação"],["interception","Interceção"],["tackle","Desarme"]]},
  {group:"Finalização",items:[["shot_on_target","Remate enquadrado"],["shot_off_target","Remate fora"],["shot_post","Ao poste"],["big_chance_missed","Grande oportunidade falhada"],["goal","Golo"]]},
  {group:"Disciplina",items:[["foul_committed","Falta cometida"],["foul_suffered","Falta sofrida"],["yellow_card","Amarelo"],["red_card","Vermelho"]]}
];
const KEEPER_ACTIONS: readonly ActionGroup[] = [
  {group:"Defesas",items:[["keeper_save_incomplete","Defesa incompleta"],["keeper_save_complete","Defesa completa"],["keeper_difficult_save","Defesa difícil"]]},
  {group:"Grande oportunidade",items:[["keeper_big_chance_saved","Grande oportunidade defendida"]]},
  {group:"Reposições",items:[["keeper_distribution_success","Com sucesso"],["keeper_distribution_failed","Sem sucesso"]]},
  {group:"Saídas",items:[["keeper_exit_success","Bem sucedida"],["keeper_exit_failed","Mal sucedida"]]},
  {group:"Saídas de pés",items:[["keeper_foot_play_success","Bem sucedida"],["keeper_foot_play_failed","Mal sucedida"]]}
];
type ActionIconName = "pass"|"dribble"|"shot"|"recovery"|"turnover"|"interception"|"tackle"|"foul"|"keeper"|"target"|"distribution"|"exit"|"foot"|"goal"|"substitute"|"card";
function ActionIcon({name}:{name:ActionIconName}){
  const paths:Record<ActionIconName,ReactNode>={
    pass:<><path d="M5 18 18 5M8 5h10v10"/><path d="M4 20h5"/></>,
    dribble:<><path d="M12 3 14.8 8.5 21 9.4 16.5 13.8 17.6 20 12 17.1 6.4 20l1.1-6.2L3 9.4l6.2-.9L12 3Z"/><path d="M3 21c2-2 4-2 6 0"/></>,
    shot:<><path d="M4 5h16v14H4z"/><path d="M8 5v14M16 5v14M4 9h16M4 15h16"/><circle cx="12" cy="12" r="2"/></>,
    recovery:<><path d="M20 7v5h-5"/><path d="M19 12a7 7 0 1 1-2-5"/><path d="m9 12 2 2 4-4"/></>,
    turnover:<><path d="M4 7h15l-3-3"/><path d="m19 7-3 3"/><path d="M20 17H5l3 3"/><path d="m5 17 3-3"/></>,
    interception:<><circle cx="12" cy="12" r="9"/><path d="M12 4v16M4 12h16m-12-4 8 8m0-8-8 8"/></>,
    tackle:<><path d="m4 15 5-5 3 3 7-7"/><path d="M14 6h5v5"/><path d="m4 20 4-4"/></>,
    foul:<><path d="M12 3 22 20H2L12 3Z"/><path d="M12 9v5m0 3h.01"/></>,
    keeper:<><path d="M12 3 20 6v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6l8-3Z"/><path d="m8 12 2.5 2.5L16 9"/></>,
    target:<><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/><path d="m16 8 5-5"/></>,
    distribution:<><path d="M4 12h14"/><path d="m13 7 5 5-5 5"/><path d="M4 5v14"/></>,
    exit:<><path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/><path d="M16 4h4v4"/></>,
    foot:<><path d="M8 4c1 0 2 3 2 5s-1 4-3 5-3 1-3 3 2 3 5 3h7c3 0 5-2 4-4s-3-2-5-3-3-3-3-6c0-2-2-3-4-3Z"/></>,
    goal:<><path d="M3 5h18v14H3z"/><path d="M7 5v14m10-14v14"/><circle cx="12" cy="12" r="2"/></>,
    substitute:<><path d="M7 7h13l-3-3"/><path d="m20 7-3 3"/><path d="M17 17H4l3 3"/><path d="m4 17 3-3"/></>,
    card:<><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18"/><path d="M7 15h4"/></>
  };
  return <svg className="match-live-action-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
const LABELS:Record<string,string> = {...Object.fromEntries([...FIELD_ACTIONS,...KEEPER_ACTIONS].flatMap(g=>g.items)),key_pass:"Passe chave",assist:"Assistência",big_chance_converted:"Grande oportunidade aproveitada",big_chance_missed:"Grande oportunidade perdida",keeper_goal_conceded:"Golo sofrido"};

export function MatchLiveCenter({match,homeName,awayName,players,calledUpIds,emergencyGoalkeeperReplacementId,canManage,onBack,onMatchReset}:{match:LiveMatch;homeName:string;awayName:string;players:LivePlayer[];calledUpIds:string[];emergencyGoalkeeperReplacementId:string;canManage:boolean;onBack:()=>void;onMatchReset:()=>void}) {
  const [events,setEvents]=useState<EventRow[]>([]);
  const [clock,setClock]=useState<ClockRow>({period:1,elapsed_seconds:0,half_duration_seconds:1200,regular_period_duration_seconds:1200,is_running:false,started_at:null,number_of_periods:2,overtime_allowed:false,phase_status:"setup"});
  const [elapsed,setElapsed]=useState(0);
  const [period,setPeriod]=useState(1);
  const [duration,setDuration]=useState(20);
  const [numberOfPeriods,setNumberOfPeriods]=useState(2);
  const [overtimeAllowed,setOvertimeAllowed]=useState(false);
  const [phaseStatus,setPhaseStatus]=useState<"setup"|"live"|"completed">("setup");
  const [clockLoading,setClockLoading]=useState(true);
  const [selectedPlayer,setSelectedPlayer]=useState("");
  const [goalPlayer,setGoalPlayer]=useState("");
  const [goalAssist,setGoalAssist]=useState("");
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [possession,setPossession]=useState<"own"|"opponent"|"none">("none");
  const [possessionSegments,setPossessionSegments]=useState<PossessionSegment[]>([]);
  const [showHistory,setShowHistory]=useState(false);
  const [resetModal,setResetModal]=useState(false);
  const [periodConfirm,setPeriodConfirm]=useState<"next"|"final"|"overtime"|null>(null);
  const [startConfirm,setStartConfirm]=useState(false);
  const [selectedStatsPlayer,setSelectedStatsPlayer]=useState("");
  const [savedPlayerRatings,setSavedPlayerRatings]=useState<Array<{player_id:string;rating:number;minutes_played:number;goals:number;assists:number;goals_conceded:number;is_starting:boolean;substitute_appearances:number;position_minutes:Record<string,number>}>>([]);
  const [savedTeamRating,setSavedTeamRating]=useState<number|null>(null);
  const [liveTab,setLiveTab]=useState<"record"|"stats">("record");
  const [lineupSlots,setLineupSlots]=useState<Record<string,string>>({});
  const [onFieldLineup,setOnFieldLineup]=useState<Record<string,string>>({});
  const [dragSlot,setDragSlot]=useState<string|null>(null);
  const [pendingAction,setPendingAction]=useState<{label:string;success:string;failure:string;successLabel:string;failureLabel:string}|null>(null);
  const [keeperModal,setKeeperModal]=useState<{group:ActionGroup;playerId:string}|null>(null);
  const [goalModal,setGoalModal]=useState(false);
  const [shotModal,setShotModal]=useState(false);
  const [shotPlayer,setShotPlayer]=useState("");
  const [bigChanceModal,setBigChanceModal]=useState(false);
  const [bigChancePlayer,setBigChancePlayer]=useState("");
  const [goalFinish,setGoalFinish]=useState("right_foot");
  const [goalContext,setGoalContext]=useState("open_play");
  const [goalZoneDetail,setGoalZoneDetail]=useState("area");
  const [goalOwnGoal,setGoalOwnGoal]=useState(false);
  const [cardModal,setCardModal]=useState(false);
  const [cardType,setCardType]=useState<"yellow_card"|"red_card">("yellow_card");
  const [cardPlayer,setCardPlayer]=useState("");
  const [subOut,setSubOut]=useState("");
  const [subIn,setSubIn]=useState("");
  const [startingGoalkeeperId,setStartingGoalkeeperId]=useState("");
  const playerMap=useMemo(()=>new Map(players.map(p=>[p.id,p.name])),[players]);
  const score={home:match.home_score,away:match.away_score};
  const load=useCallback(async()=>{
    setClockLoading(true);setError("");
    const [eventRes,clockRes,possessionRes,lineupRes,substitutionRes,positionRes]=await Promise.all([
      supabase.from("match_events").select("id,team_side,player_id,event_type,period,minute,second,details,created_at").eq("match_id",match.id).order("period").order("minute").order("second"),
      supabase.from("match_clock_state").select("period,elapsed_seconds,half_duration_seconds,regular_period_duration_seconds,is_running,started_at,number_of_periods,overtime_allowed,phase_status").eq("match_id",match.id).maybeSingle(),
      supabase.from("match_possession_segments").select("id,team_side,period,start_minute,start_second,end_minute,end_second").eq("match_id",match.id).order("period").order("start_minute").order("start_second"),
      supabase.from("match_lineups").select("player_id,position,is_starting,created_at").eq("match_id",match.id).eq("period",period).order("created_at"),
      supabase.from("match_substitutions").select("player_out_id,player_in_id,period,created_at").eq("match_id",match.id).eq("period",period).order("created_at"),
      supabase.from("match_player_position_periods").select("player_id,position_slot,end_minute,created_at").eq("match_id",match.id).eq("period",period).order("created_at")
    ]);
    if(eventRes.error){setError("Não foi possível carregar os acontecimentos: "+eventRes.error.message);setClockLoading(false);return;}
    setEvents((eventRes.data??[]) as EventRow[]);
    if(clockRes.error){setError("Aplica a migration das estatísticas do jogo ao vivo: "+clockRes.error.message);setClockLoading(false);return;}
    if(possessionRes.error){setError("Não foi possível carregar a posse de bola: "+possessionRes.error.message);setClockLoading(false);return;}
    setPossessionSegments((possessionRes.data??[]) as PossessionSegment[]);
    if(lineupRes.error){setError("Não foi possível carregar o cinco inicial: "+lineupRes.error.message);setClockLoading(false);return;}
    if(substitutionRes.error){setError("Não foi possível carregar as substituições: "+substitutionRes.error.message);setClockLoading(false);return;}if(positionRes.error){setError("Não foi possível carregar o histórico de posições: "+positionRes.error.message);setClockLoading(false);return;}
    const saved=lineupRes.data??[];const alas=saved.filter(row=>row.position==="Ala"&&row.is_starting);
    const startingKeeper=saved.find(row=>row.position==="GR"&&row.is_starting)?.player_id??"";
    if(startingKeeper)setStartingGoalkeeperId(startingKeeper);
    const lineup:Record<string,string>={};
    for(const row of saved){if(!row.is_starting)continue;if(row.position==="GR"||row.position==="Fixo"||row.position==="Pivot")lineup[row.position]=row.player_id;}
    if(alas[0])lineup["Ala E"]=alas[0].player_id;if(alas[1])lineup["Ala D"]=alas[1].player_id;
    for(const sub of substitutionRes.data??[]){const slot=Object.keys(lineup).find(key=>lineup[key]===sub.player_out_id);if(slot)lineup[slot]=sub.player_in_id;}
     for(const row of positionRes.data??[]){if(row.end_minute===null&&row.position_slot)lineup[row.position_slot]=row.player_id;}
    const c=(clockRes.data??null) as ClockRow|null;
    // Um carregamento iniciado antes do apito pode terminar depois de startPeriod.
    // Nesse caso, não deixar uma resposta antiga/vazia apagar o cinco já colocado em campo.
    setLineupSlots(current=>Object.keys(lineup).length===5||c?.phase_status!=="live"?lineup:current);
    setOnFieldLineup(current=>Object.keys(lineup).length===5||c?.phase_status!=="live"?lineup:current);
    setPossession((possessionRes.data??[]).find(segment=>segment.end_minute===null)?.team_side as "own"|"opponent"|undefined??"none");
    if(c){const liveElapsed=c.elapsed_seconds+(c.is_running&&c.started_at?Math.max(0,Math.floor((Date.now()-new Date(c.started_at).getTime())/1000)):0);setClock(c);setPeriod(c.period);setDuration(Math.round((c.regular_period_duration_seconds??c.half_duration_seconds)/60));setElapsed(liveElapsed);setNumberOfPeriods(c.number_of_periods??2);setOvertimeAllowed(c.overtime_allowed??false);setPhaseStatus(c.phase_status??"setup");}
    else {setElapsed(0);setPeriod(1);setPhaseStatus("setup");setNumberOfPeriods(2);setOvertimeAllowed(false);}
    setClockLoading(false);
  },[match.id,period]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{if(phaseStatus!=="completed")return;void(async()=>{const [pr,tr]=await Promise.all([supabase.from("match_player_ratings").select("player_id,rating,minutes_played,goals,assists,goals_conceded,is_starting,substitute_appearances,position_minutes").eq("match_id",match.id),supabase.from("match_team_ratings").select("rating").eq("match_id",match.id).maybeSingle()]);if(!pr.error)setSavedPlayerRatings((pr.data??[]) as typeof savedPlayerRatings);if(!tr.error&&tr.data)setSavedTeamRating(Number(tr.data.rating));})();},[match.id,phaseStatus]);
  useEffect(()=>{
    if(!clock.is_running||!clock.started_at)return;
    const base=clock.elapsed_seconds;
    const startedAt=new Date(clock.started_at).getTime();
    const tick=()=>setElapsed(base+Math.max(0,Math.floor((Date.now()-startedAt)/1000)));
    tick();
    const timer=window.setInterval(tick,250);
    return()=>window.clearInterval(timer);
  },[clock.is_running,clock.started_at,clock.elapsed_seconds]);
  const persistClock=async(next:ClockRow)=>{
    const {error:e}=await supabase.from("match_clock_state").upsert({match_id:match.id,...next},{onConflict:"match_id"});
    if(e)throw e;setClock(next);
  };
  const toggleClock=async()=>{
    if(!canManage)return;setError("");
    try{
      if(clock.is_running){await persistClock({...clock,elapsed_seconds:elapsed,is_running:false,started_at:null});}
      else {await persistClock({...clock,period,elapsed_seconds:elapsed,half_duration_seconds:duration*60,is_running:true,started_at:new Date().toISOString()});}
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível atualizar o cronómetro.");}
  };
  const changePossession=async(next:"own"|"opponent"|"none")=>{
    if(!canManage||next===possession)return;
    setError("");
    const {data:active,error:activeError}=await supabase.from("match_possession_segments").select("id").eq("match_id",match.id).is("end_minute",null).maybeSingle();
    if(activeError){setError(activeError.message);return;}
    const minute=Math.floor(elapsed/60),second=elapsed%60;
    if(active){const {error:closeError}=await supabase.from("match_possession_segments").update({end_minute:minute,end_second:second}).eq("id",active.id);if(closeError){setError(closeError.message);return;}}
    if(next!=="none"){const {error:insertError}=await supabase.from("match_possession_segments").insert({match_id:match.id,team_side:next,period,start_minute:minute,start_second:second});if(insertError){setError(insertError.message);return;}}
    setPossession(next);
    const {data:updated,error:reloadError}=await supabase.from("match_possession_segments").select("id,team_side,period,start_minute,start_second,end_minute,end_second").eq("match_id",match.id).order("period").order("start_minute").order("start_second");
    if(reloadError)setError(reloadError.message);else setPossessionSegments((updated??[]) as PossessionSegment[]);
  };
  const record=async(type:string,playerId:string|null,side:"own"|"opponent"="own",details:Record<string,unknown>={}):Promise<boolean>=>{
    if(!canManage||saving)return false;
    // Bloqueia a atribuição da mesma atleta como marcadora e assistente.
    if((type==="goal"||type==="own_goal")&&playerId&&details.assist_player_id===playerId){setError("A marcadora do golo não pode ser também a assistente.");return false;}
    setSaving(true);setError("");setNotice("");
    const minute=Math.floor(elapsed/60),second=elapsed%60;
    const {data,error:e}=await supabase.from("match_events").insert({match_id:match.id,team_side:side,player_id:playerId,event_type:type,period,minute,second,details}).select("id,team_side,player_id,event_type,period,minute,second,details,created_at").single();
    if(e){setError(e.message);setSaving(false);return false;}
    const row=data as EventRow;setEvents(current=>[...current,row]);
    if(type==="goal"&&side==="own"){
      const alreadyRecordedShot=events.some(event=>event.player_id===playerId&&event.event_type==="shot_on_target"&&event.period===period&&Math.abs((event.minute*60+event.second)-(minute*60+second))<=5);
      const derivedTypes=[...(alreadyRecordedShot?[]:["shot_on_target"]),...(details.goal_kind==="big_chance"?["big_chance_converted"]:[])];
      for(const derivedType of derivedTypes){
        const {data:derived,error:derivedError}=await supabase.from("match_events").insert({match_id:match.id,team_side:side,player_id:playerId,event_type:derivedType,period,minute,second,details:{goal_event_id:row.id}}).select("id,team_side,player_id,event_type,period,minute,second,details,created_at").single();
        if(derivedError)setError("Golo registado, mas uma estatística derivada falhou: "+derivedError.message);
        else setEvents(current=>[...current,derived as EventRow]);
      }
    }
    if((type==="goal"||type==="own_goal")&&typeof details.assist_player_id==="string"&&details.assist_player_id){
      const {data:assistRow,error:assistError}=await supabase.from("match_events").insert({match_id:match.id,team_side:"own",player_id:details.assist_player_id,event_type:"assist",period,minute,second,details:{goal_event_id:row.id}}).select("id,team_side,player_id,event_type,period,minute,second,details,created_at").single();
      if(assistError)setError("Golo registado, mas não foi possível guardar a assistência: "+assistError.message);
      else setEvents(current=>[...current,assistRow as EventRow]);
    }
    setNotice(LABELS[type]??"Acontecimento registado.");setSaving(false);return true;
  };
  const removeEvent=async(id:string)=>{
    if(!canManage)return;const row=events.find(e=>e.id===id);if(!row)return;
    if(!window.confirm("Eliminar este acontecimento? As estatísticas do jogo serão atualizadas. O resultado oficial não é alterado."))return;
    const relatedAssists=row.event_type==="goal"||row.event_type==="own_goal"?events.filter(x=>["assist","shot_on_target","big_chance_converted"].includes(x.event_type)&&x.details.goal_event_id===id):[];
    const {error:e}=await supabase.from("match_events").delete().eq("id",id);
    if(e){setError(e.message);return;}
    for(const assist of relatedAssists){const {error:assistDeleteError}=await supabase.from("match_events").delete().eq("id",assist.id);if(assistDeleteError){setError("O golo foi eliminado, mas não foi possível eliminar as estatísticas associadas: "+assistDeleteError.message);return;}}
    const removedIds=new Set([id,...relatedAssists.map(x=>x.id)]);
    setEvents(current=>current.filter(x=>!removedIds.has(x.id)));
  };
  const activePlayerIds=Object.values(lineupSlots).filter(Boolean);
  const benchPlayers=players.filter(p=>calledUpIds.includes(p.id)&&!activePlayerIds.includes(p.id));
  const saveLineup=async(next:Record<string,string>):Promise<boolean>=>{
    if(Object.keys(next).length!==5||new Set(Object.values(next)).size!==5)return false;
    const slots=["GR","Fixo","Ala E","Ala D","Pivot"];
    const rows=slots.map((slot,index)=>({match_id:match.id,period,player_id:next[slot],position:slot.startsWith("Ala")?"Ala":slot,is_starting:true,created_at:new Date(Date.now()+index*1000).toISOString()}));
    const {error:delError}=await supabase.from("match_lineups").delete().eq("match_id",match.id).eq("period",period);
    if(delError){setError(delError.message);return false;}
    const {error:saveError}=await supabase.from("match_lineups").insert(rows);
    if(saveError){setError(saveError.message);return false;}
    setNotice("Cinco inicial guardado.");return true;
  };
  const startPeriod=async()=>{
    if(!canManage||new Set(Object.values(lineupSlots).filter(Boolean)).size!==5||Object.keys(lineupSlots).length!==5){setError("Seleciona cinco jogadoras diferentes para iniciar a parte.");return;}
    setSaving(true);setError("");
    const saved=await saveLineup(lineupSlots);
    if(!saved){setSaving(false);return;}
    setStartingGoalkeeperId(lineupSlots.GR);
    try{
      const {error:clearPositionsError}=await supabase.from("match_player_position_periods").delete().eq("match_id",match.id).eq("period",period);if(clearPositionsError)throw clearPositionsError;
      const positionRows=Object.entries(lineupSlots).map(([slot,player_id])=>({match_id:match.id,player_id,period,position:slot.startsWith("Ala")?"Ala":slot,position_slot:slot,start_minute:0,start_second:0,end_minute:null,end_second:null}));
      const {error:positionsError}=await supabase.from("match_player_position_periods").insert(positionRows);if(positionsError)throw positionsError;
      const next:ClockRow={period,elapsed_seconds:0,half_duration_seconds:duration*60,regular_period_duration_seconds:duration*60,is_running:false,started_at:null,number_of_periods:numberOfPeriods,overtime_allowed:overtimeAllowed,phase_status:"live"};
      await persistClock(next);setLineupSlots({...lineupSlots});setOnFieldLineup({...lineupSlots});setElapsed(0);setPhaseStatus("live");
    }
    catch(e){setError(e instanceof Error?e.message:"Não foi possível iniciar a parte.");}
    setSaving(false);
  };
  const saveAutomaticRatings=async()=>{
    const [lineupsResult,subsResult,positionsResult]=await Promise.all([
      supabase.from("match_lineups").select("player_id,period,position,is_starting").eq("match_id",match.id),
      supabase.from("match_substitutions").select("player_out_id,player_in_id,period,minute,second").eq("match_id",match.id).order("period").order("minute").order("second"),
      supabase.from("match_player_position_periods").select("player_id,period,position,position_slot,start_minute,start_second,end_minute,end_second").eq("match_id",match.id)
    ]);
    if(lineupsResult.error)throw lineupsResult.error;
    if(subsResult.error)throw subsResult.error;
    if(positionsResult.error)throw positionsResult.error;
    const lineupRows=lineupsResult.data??[];
    const positionRows=positionsResult.data??[];
    const substitutions=subsResult.data??[];
    const minutesByPlayer=new Map<string,number>(),positionMinutesByPlayer=new Map<string,Record<string,number>>();
    const goalkeeperIds=new Set<string>(),startingIds=new Set<string>(),substituteAppearances=new Map<string,number>();
    for(const row of lineupRows){if(row.is_starting)startingIds.add(row.player_id);if(row.position==="GR")goalkeeperIds.add(row.player_id);}
    for(const sub of substitutions)substituteAppearances.set(sub.player_in_id,(substituteAppearances.get(sub.player_in_id)??0)+1);
    const totalPeriods=numberOfPeriods+(overtimeAllowed?2:0);
    for(let p=1;p<=totalPeriods;p++){
      const durationSeconds=p===period?elapsed:(p<=numberOfPeriods?(clock.regular_period_duration_seconds??duration*60):300);
      if(durationSeconds<=0)continue;
      const periodPositions=positionRows.filter(row=>row.period===p);
      const expectedPlayers=new Set([...lineupRows.filter(row=>row.period===p&&row.is_starting).map(row=>row.player_id),...substitutions.filter(row=>row.period===p).flatMap(row=>[row.player_out_id,row.player_in_id])]);
      const positionsComplete=expectedPlayers.size>0&&[...expectedPlayers].every(id=>periodPositions.some(row=>row.player_id===id));
      if(positionsComplete){
        for(const row of periodPositions){
          const start=(Number(row.start_minute)||0)*60+(Number(row.start_second)||0);
          const end=row.end_minute===null||row.end_minute===undefined?durationSeconds:Math.min(durationSeconds,(Number(row.end_minute)||0)*60+(Number(row.end_second)||0));
          const played=Math.max(0,end-start)/60;if(played<=0)continue;
          minutesByPlayer.set(row.player_id,(minutesByPlayer.get(row.player_id)??0)+played);
          const byPosition=positionMinutesByPlayer.get(row.player_id)??{};
          const positionKey=row.position_slot??row.position;byPosition[positionKey]=(byPosition[positionKey]??0)+played;positionMinutesByPlayer.set(row.player_id,byPosition);
          if(row.position==="GR")goalkeeperIds.add(row.player_id);
        }
      }else{
        const active=new Set(lineupRows.filter(row=>row.period===p&&row.is_starting).map(row=>row.player_id));let cursor=0;
        for(const sub of substitutions.filter(row=>row.period===p)){const at=Math.min(durationSeconds,Math.max(cursor,sub.minute*60+sub.second));for(const id of active)minutesByPlayer.set(id,(minutesByPlayer.get(id)??0)+(at-cursor)/60);cursor=at;active.delete(sub.player_out_id);active.add(sub.player_in_id);}
        for(const id of active)minutesByPlayer.set(id,(minutesByPlayer.get(id)??0)+(durationSeconds-cursor)/60);
      }
    }
    const eventRows=events.filter(event=>event.team_side==="own") as RatingEvent[];
    const ratings=[...minutesByPlayer.entries()].filter(([,minutes])=>minutes>0).map(([playerId,minutes])=>{
      const playerEvents=eventRows.filter(event=>event.player_id===playerId);
      const isKeeper=goalkeeperIds.has(playerId)||playerEvents.some(event=>event.event_type.startsWith("keeper_"));
      const rating=calculatePlayerRating({playerId,minutes,events:eventRows,isGoalkeeper:isKeeper});
      const goals=playerEvents.filter(event=>event.event_type==="goal").length,assists=playerEvents.filter(event=>event.event_type==="assist").length,goalsConceded=playerEvents.filter(event=>event.event_type==="keeper_goal_conceded").length;
      const stats=Object.fromEntries([...new Set(playerEvents.map(event=>event.event_type))].map(type=>[type,playerEvents.filter(event=>event.event_type===type).length]));
      const position_minutes=Object.fromEntries(Object.entries(positionMinutesByPlayer.get(playerId)??{}).map(([key,value])=>[key,Math.round(value*100)/100]));
      return {match_id:match.id,player_id:playerId,season_label:seasonLabelFromDate(match.match_date),match_date:match.match_date??null,rating,minutes_played:Math.round(minutes*100)/100,goals,assists,goals_conceded:goalsConceded,stats,is_starting:startingIds.has(playerId),substitute_appearances:substituteAppearances.get(playerId)??0,position_minutes};
    });
    const ownScore=match.home_is_own_team?match.home_score:match.away_score;
    const opponentScore=match.home_is_own_team?match.away_score:match.home_score;
    const team=calculateTeamRating({ownScore,opponentScore,events:eventRows});
    if(ratings.length){const saved=await supabase.from("match_player_ratings").upsert(ratings,{onConflict:"match_id,player_id"});if(saved.error)throw saved.error;}
    const teamSaved=await supabase.from("match_team_ratings").upsert({match_id:match.id,season_label:seasonLabelFromDate(match.match_date),match_date:match.match_date??null,rating:team.rating,components:team.components},{onConflict:"match_id"});
    if(teamSaved.error)throw teamSaved.error;
    setSavedPlayerRatings(ratings.map(row=>({player_id:row.player_id,rating:row.rating,minutes_played:row.minutes_played,goals:row.goals,assists:row.assists,goals_conceded:row.goals_conceded,is_starting:row.is_starting,substitute_appearances:row.substitute_appearances,position_minutes:row.position_minutes})));
    setSavedTeamRating(team.rating);
  };
  const finishPeriod=async(choice:"continue"|"end"="continue")=>{
    if(!canManage||!periodConfirm)return;
    setSaving(true);setError("");
    const lastPeriod=numberOfPeriods+(overtimeAllowed?2:0);
    const startsOvertime=period===numberOfPeriods&&overtimeAllowed;
    const finalPeriod=period>=lastPeriod||(startsOvertime&&choice==="end");
    try{
      const {data:activePossession,error:possessionError}=await supabase.from("match_possession_segments").select("id").eq("match_id",match.id).is("end_minute",null).maybeSingle();
      if(possessionError)throw possessionError;
      if(activePossession){const {error:closeError}=await supabase.from("match_possession_segments").update({end_minute:Math.floor(elapsed/60),end_second:elapsed%60}).eq("id",activePossession.id);if(closeError)throw closeError;}const {error:closePositionError}=await supabase.from("match_player_position_periods").update({end_minute:Math.floor(elapsed/60),end_second:elapsed%60}).eq("match_id",match.id).eq("period",period).is("end_minute",null);if(closePositionError)throw closePositionError;
      if(finalPeriod){const completed={...clock,elapsed_seconds:elapsed,is_running:false,started_at:null,phase_status:"completed" as const};await persistClock(completed);setPhaseStatus("completed");try{await saveAutomaticRatings();setNotice("Jogo terminado. Classificações individuais e coletiva calculadas.");}catch(ratingError){setError("Jogo terminado, mas não foi possível guardar as classificações automáticas. Confirma que aplicaste a migration 20261202130000_automatic_match_ratings.sql. "+(ratingError instanceof Error?ratingError.message:""));setNotice("Jogo terminado.");}setPeriodConfirm(null);setSaving(false);return;}
      const nextPeriod=period+1;const next:ClockRow={period:nextPeriod,elapsed_seconds:0,half_duration_seconds:nextPeriod>numberOfPeriods?300:duration*60,regular_period_duration_seconds:clock.regular_period_duration_seconds??duration*60,is_running:false,started_at:null,number_of_periods:numberOfPeriods,overtime_allowed:overtimeAllowed,phase_status:"setup"};
      await persistClock(next);setPeriod(nextPeriod);setDuration(nextPeriod>numberOfPeriods?5:duration);setElapsed(0);setLineupSlots({});setOnFieldLineup({});setPossession("none");setPhaseStatus("setup");setNotice(startsOvertime?"Prolongamento preparado. Define o cinco inicial.":"Seleciona o cinco inicial para a parte seguinte.");setPeriodConfirm(null);
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível terminar a parte.");}
    setSaving(false);
  };
  const resetMatch=()=>{if(canManage&&!saving)setResetModal(true);};
  const confirmReset=async()=>{
    if(!canManage||saving)return;
    setResetModal(false);
    setSaving(true);setError("");
    let resetStep="iniciar o reinício";
    try{
      const tables=["match_events","match_heatmap_points","match_player_position_periods","match_possession_segments","match_substitutions","match_lineups"] as const;
      for(const table of tables){resetStep=`apagar dados de ${table}`;const {error:e}=await supabase.from(table).delete().eq("match_id",match.id);if(e)throw e;}
      for(const table of ["match_player_ratings","match_team_ratings"] as const){const {error:e}=await supabase.from(table).delete().eq("match_id",match.id);if(e&&e.code!=="42P01")throw e;}
      setSavedPlayerRatings([]);setSavedTeamRating(null);
      resetStep="repor o cronómetro";
      const next:ClockRow={period:1,elapsed_seconds:0,half_duration_seconds:1200,regular_period_duration_seconds:1200,is_running:false,started_at:null,number_of_periods:2,overtime_allowed:false,phase_status:"setup"};
      await persistClock(next);onMatchReset();setEvents([]);setLineupSlots({});setOnFieldLineup({});setPeriod(1);setElapsed(0);setDuration(20);setNumberOfPeriods(2);setOvertimeAllowed(false);setPhaseStatus("setup");setPossession("none");setPossessionSegments([]);setSelectedPlayer("");setGoalPlayer("");setGoalAssist("");setGoalFinish("right_foot");setGoalContext("open_play");setGoalZoneDetail("area");setGoalOwnGoal(false);setPendingAction(null);setGoalModal(false);setCardModal(false);setCardType("yellow_card");setCardPlayer("");setSubOut("");setSubIn("");setStartingGoalkeeperId("");setDragSlot(null);setShowHistory(false);setLiveTab("record");setNotice("Registo ao vivo reiniciado. Resultado, convocatória e capitãs mantidos.");
    }catch(e){const detail=e&&typeof e==="object"&&"message" in e?String((e as {message?:unknown}).message??""):e instanceof Error?e.message:"";setError(detail?`Falha ao ${resetStep}: ${detail}`:`Não foi possível ${resetStep}.`);}
    setSaving(false);
  };
  const setLineupSlot=(slot:string,id:string)=>{
    const next={...lineupSlots};
    Object.keys(next).forEach(key=>{if(next[key]===id)delete next[key];});
    if(id)next[slot]=id;else delete next[slot];
    setLineupSlots(next);if(Object.keys(next).length===5)void saveLineup(next);
  };
  const swapLineupSlots=async(target:string)=>{
    if(!dragSlot||dragSlot===target)return;
    const next={...lineupSlots},a=next[dragSlot],b=next[target];
    if(target==="GR"&&a!==emergencyGoalkeeperReplacementId&&dragSlot!=="GR"){setNotice("Só a guarda-redes ou a substituta de GR selecionada pode ocupar a baliza.");setDragSlot(null);return;}
    if(dragSlot==="GR"&&b&&b!==emergencyGoalkeeperReplacementId){setNotice("Só a guarda-redes ou a substituta de GR selecionada pode ocupar a baliza.");setDragSlot(null);return;}
    if(b)next[dragSlot]=b;else delete next[dragSlot];if(a)next[target]=a;else delete next[target];
    if(phaseStatus==="live"){
      setSaving(true);const minute=Math.floor(elapsed/60),second=elapsed%60;
      for(const playerId of [a,b].filter(Boolean) as string[]){const {error:e}=await supabase.from("match_player_position_periods").update({end_minute:minute,end_second:second}).eq("match_id",match.id).eq("period",period).eq("player_id",playerId).is("end_minute",null);if(e){setError(e.message);setSaving(false);setDragSlot(null);return;}}
      const rows=[{player_id:a,slot:target},{player_id:b,slot:dragSlot}].filter(row=>row.player_id).map(row=>({match_id:match.id,period,player_id:row.player_id!,position:row.slot.startsWith("Ala")?"Ala":row.slot,position_slot:row.slot,start_minute:minute,start_second:second,end_minute:null,end_second:null}));
      if(rows.length){const {error:e}=await supabase.from("match_player_position_periods").insert(rows);if(e){setError(e.message);setSaving(false);setDragSlot(null);return;}}setSaving(false);
    }else await saveLineup(next);
    setLineupSlots(next);setOnFieldLineup(next);setDragSlot(null);
  };
    if(!dragSlot||dragSlot===target)return;
    const next={...lineupSlots},a=next[dragSlot],b=next[target];
    if(target==="GR"&&a!==emergencyGoalkeeperReplacementId&&dragSlot!=="GR"){setNotice("Só a guarda-redes ou a substituta de GR selecionada pode ocupar a baliza.");setDragSlot(null);return;}
    if(dragSlot==="GR"&&b&&b!==emergencyGoalkeeperReplacementId){setNotice("Só a guarda-redes ou a substituta de GR selecionada pode ocupar a baliza.");setDragSlot(null);return;}
    if(b)next[dragSlot]=b;else delete next[dragSlot];if(a)next[target]=a;else delete next[target];
    if(phaseStatus==="live"){
      setSaving(true);const minute=Math.floor(elapsed/60),second=elapsed%60;
      for(const playerId of [a,b].filter(Boolean) as string[]){const {error:e}=await supabase.from("match_player_position_periods").update({end_minute:minute,end_second:second}).eq("match_id",match.id).eq("period",period).eq("player_id",playerId).is("end_minute",null);if(e){setError(e.message);setSaving(false);setDragSlot(null);return;}}
      const rows=[{player_id:a,position:target.startsWith("Ala")?"Ala":target},{player_id:b,position:dragSlot.startsWith("Ala")?"Ala":dragSlot}].filter(row=>row.player_id).map(row=>({match_id:match.id,period,player_id:row.player_id!,position:row.position,position_slot:row.position_slot,start_minute:minute,start_second:second,end_minute:null,end_second:null}));
      if(rows.length){const {error:e}=await supabase.from("match_player_position_periods").insert(rows);if(e){setError(e.message);setSaving(false);setDragSlot(null);return;}}setSaving(false);
    }else await saveLineup(next);
    setLineupSlots(next);setOnFieldLineup(next);setDragSlot(null);
  };
  const finishAction=async(success:boolean)=>{
    if(!pendingAction||!selectedPlayer)return;
    await record(success?pendingAction.success:pendingAction.failure,selectedPlayer);
    setPendingAction(null);
  };
  const submitShot=async(type:"shot_on_target"|"shot_post"|"shot_off_target")=>{
    if(!shotPlayer)return;
    const saved=await record(type,shotPlayer);
    if(saved){setShotModal(false);setShotPlayer("");}
  };
  const submitBigChance=async(converted:boolean)=>{
    if(!bigChancePlayer)return;
    const saved=await record(converted?"big_chance_converted":"big_chance_missed",bigChancePlayer);
    if(saved){setBigChanceModal(false);setBigChancePlayer("");}
  };
  const submitCard=async()=>{
    if(!cardPlayer||saving)return;
    const fromBench=!activePlayerIds.includes(cardPlayer);
    if(cardType==="yellow_card"&&events.filter(event=>event.player_id===cardPlayer&&event.event_type==="yellow_card").length>=1){
      const yellowSaved=await record("yellow_card",cardPlayer,"own",{from_bench:fromBench,second_yellow:true});
      if(!yellowSaved)return;
      const redSaved=await record("red_card",cardPlayer,"own",{from_bench:fromBench,automatic_second_yellow:true});
      if(!redSaved)return;
      setNotice("Segundo amarelo: vermelho atribuído automaticamente.");
    }else{
      const saved=await record(cardType,cardPlayer,"own",{from_bench:fromBench});if(!saved)return;
    }
    setCardModal(false);setCardPlayer("");setCardType("yellow_card");
  };
  const submitGoal=async()=>{
    if(!goalOwnGoal&&!goalPlayer){setError("Seleciona a marcadora do golo.");return;}
    if(!goalOwnGoal&&goalAssist===goalPlayer){setError("A marcadora do golo não pode ser também a assistente.");return;}
    const saved=await record(goalOwnGoal?"own_goal":"goal",goalOwnGoal?null:goalPlayer,"own",{goal_kind:goalContext,goal_zone:goalZoneDetail,finishing:goalFinish,assist_player_id:goalAssist||null});
    if(!saved)return;
    setGoalModal(false);setGoalAssist("");setGoalPlayer("");setGoalOwnGoal(false);
  };
  const fmt=(n:number)=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
  const ownEvents=events.filter(e=>e.team_side==="own");
  const count=(rows:EventRow[],types:string[])=>rows.filter(e=>types.includes(e.event_type)).length;
  const statsGroups=[
    {label:"Passes (certos + errados + chave)",types:["pass_success","pass_failed","key_pass"]},
    {label:"Dribles (eficazes + falhados)",types:["dribble_success","dribble_failed"]},
    {label:"Remates (enquadrados, fora e poste)",types:["shot_on_target","shot_off_target","shot_post"]},
    {label:"Grandes oportunidades (aproveitadas + perdidas)",types:["big_chance_converted","big_chance_missed"]},
    {label:"Recuperação de bola (recuperações, interceções e desarmes)",types:["recovery","interception","tackle"]},
    {label:"Perdas de bola",types:["turnover"]},
    {label:"Faltas (cometidas + sofridas)",types:["foul_committed","foul_suffered"]},
    {label:"Disciplina (amarelos + vermelhos)",types:["yellow_card","red_card"]},
    {label:"Produção ofensiva (golos, autogolos e assistências)",types:["goal","own_goal","assist"]},
    {label:"Guarda-redes (defesas, reposições, saídas e golos sofridos)",types:KEEPER_ACTIONS.flatMap(g=>g.items.map(item=>item[0])).concat("keeper_goal_conceded")}
  ];
  const statValue=(rows:EventRow[],types:string[])=>count(rows,types);
  const actionRows=[...FIELD_ACTIONS,...KEEPER_ACTIONS].flatMap(group=>group.items.map(([type,label])=>({type,label}))).concat([{type:"key_pass",label:"Passe chave"},{type:"own_goal",label:"Autogolo"},{type:"assist",label:"Assistência"},{type:"big_chance_converted",label:"Grande oportunidade aproveitada"},{type:"keeper_goal_conceded",label:"Golo sofrido pela GR"}]);
  const maxActionCount=Math.max(1,...actionRows.map(row=>statValue(ownEvents,[row.type])));
  const selectedStatsAthlete=players.find(player=>player.id===selectedStatsPlayer);
  const selectedStatsAthleteEvents=selectedStatsPlayer?ownEvents.filter(event=>event.player_id===selectedStatsPlayer):[];
  const selectedStatsIsGoalkeeper=Boolean(selectedStatsPlayer&&(Object.entries(onFieldLineup).some(([slot,id])=>slot==="GR"&&id===selectedStatsPlayer)||selectedStatsAthleteEvents.some(event=>event.event_type.startsWith("keeper_"))));
  const goalkeeperStatsTypes=[...KEEPER_ACTIONS.flatMap(group=>group.items.map(([type])=>type)),"keeper_goal_conceded","pass_success","pass_failed","goal","own_goal","assist","foul_committed","foul_suffered"];
  const visibleIndividualStatsGroups=selectedStatsIsGoalkeeper?statsGroups.filter(group=>group.label.startsWith("Passes")||group.label.startsWith("Faltas")||group.label.startsWith("Produção ofensiva")||group.label.startsWith("Guarda-redes")):statsGroups.filter(group=>!group.label.startsWith("Guarda-redes"));
  const visibleIndividualActionRows=actionRows.filter(row=>selectedStatsIsGoalkeeper?goalkeeperStatsTypes.includes(row.type):!row.type.startsWith("keeper_"));
  const successRate=(rows:EventRow[],success:string[],failure:string[]):number|null=>{const total=count(rows,[...success,...failure]);return total?Math.round(count(rows,success)/total*100):null;};
  const rateText=(rows:EventRow[],success:string[],failure:string[])=>{const total=count(rows,[...success,...failure]);return total?count(rows,success)+"/"+total:"—";};
  const displayRate=(rate:number|null)=>rate===null?"—":rate+"%";
  const pairedRate=(rows:EventRow[],type:string)=>{
    const pairs:Record<string,string[]>={pass_success:["pass_success","pass_failed"],pass_failed:["pass_success","pass_failed"],dribble_success:["dribble_success","dribble_failed"],dribble_failed:["dribble_success","dribble_failed"],shot_on_target:["shot_on_target","shot_off_target","shot_post"],shot_off_target:["shot_on_target","shot_off_target","shot_post"],shot_post:["shot_on_target","shot_off_target","shot_post"],keeper_distribution_success:["keeper_distribution_success","keeper_distribution_failed"],keeper_distribution_failed:["keeper_distribution_success","keeper_distribution_failed"],keeper_exit_success:["keeper_exit_success","keeper_exit_failed"],keeper_exit_failed:["keeper_exit_success","keeper_exit_failed"],keeper_foot_play_success:["keeper_foot_play_success","keeper_foot_play_failed"],keeper_foot_play_failed:["keeper_foot_play_success","keeper_foot_play_failed"]};
    const denominator=pairs[type];
    return denominator?Math.round(count(rows,[type])/count(rows,denominator)*100):null;
  };
  const mins=fmt(elapsed);
  const possessionTotals=useMemo(()=>{
    const totals={own:0,opponent:0};
    for(const segment of possessionSegments){
      const start=segment.start_minute*60+segment.start_second;
      const end=segment.end_minute===null||segment.end_second===null?(segment.period===period?elapsed:start):segment.end_minute*60+segment.end_second;
      totals[segment.team_side]+=Math.max(0,end-start);
    }
    const total=totals.own+totals.opponent;
    return {own:totals.own,opponent:totals.opponent,ownPct:total?Math.round(totals.own/total*100):0,opponentPct:total?Math.round(totals.opponent/total*100):0};
  },[possessionSegments,period,elapsed]);
  const formatPossession=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`;
  const periodLabel=(value:number)=>value<=numberOfPeriods?(value===1?"1.ª parte":value===2?"2.ª parte":value+".ª parte"):(value===numberOfPeriods+1?"Prolongamento 1":"Prolongamento 2");
  const recent=[...events].reverse().slice(0,8);
  return <main className="match-live-screen match-live-pro">
    <header className="match-live-topbar"><button type="button" className="match-live-back" onClick={onBack}>← Ficha do jogo</button><div className="match-live-topbar-right"><span className="match-live-status"><i/> {clock.is_running?"CRONÓMETRO ATIVO":"CENTRO DE JOGO"}</span>{phaseStatus==="live"&&<button type="button" className="match-live-history-toggle" onClick={()=>setShowHistory(v=>!v)}>{showHistory?"Ocultar registo":"Registo de eventos"} · {events.length}</button>}</div></header>
    <section className="match-live-scoreboard match-live-scoreboard-pro">
      <div className="match-live-team"><span className="match-live-team-label">{match.home_is_own_team?"NOSSA EQUIPA":"ADVERSÁRIO"}</span><strong>{homeName}</strong></div>
      <div className="match-live-score"><strong>{score.home===null||score.away===null?"VS":<>{score.home} <small>–</small> {score.away}</>}</strong><span>{periodLabel(period)}</span></div>
      <div className="match-live-team match-live-team-away"><span className="match-live-team-label">{match.home_is_own_team?"ADVERSÁRIO":"NOSSA EQUIPA"}</span><strong>{awayName}</strong></div>
    </section>
    {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="match-live-notice" role="status">{notice}</p>}
    {clockLoading?<div className="match-live-empty">A carregar dados do encontro…</div>:phaseStatus==="setup"?<section className="match-live-setup-panel match-live-prekickoff">
        <header className="match-live-setup-hero">
          <div className="match-live-setup-hero-copy">
            <span className="match-live-setup-kicker">{period===1?"PREPARAÇÃO DO JOGO":"PREPARAÇÃO DO PERÍODO"}</span>
            <h2>{period===1?"Antes do apito inicial":"Preparar "+periodLabel(period)}</h2>
            <p>{period===1?"Define os parâmetros do encontro e confirma o cinco inicial antes de iniciar o registo.":"Escolhe o novo cinco inicial para retomar o encontro."}</p>
          </div>
          <span className="match-live-setup-status"><i/>{period===1?"POR INICIAR":"INTERVALO"}</span>
        </header>
        {period===1&&<section className="match-live-setup-section">
          <div className="match-live-setup-section-heading"><div><span>01</span><div><h3>Configuração do encontro</h3><p>Define o formato e a duração do jogo.</p></div></div></div>
          <div className="match-live-setup-config">
            <label><span>Duração de cada parte</span><div className="match-live-setup-input-wrap"><input type="number" min="1" max="60" value={duration} onChange={e=>setDuration(Math.max(1,Math.min(60,Number(e.target.value)||1)))}/><small>minutos</small></div></label>
            <label><span>Número de partes</span><select value={numberOfPeriods} onChange={e=>{const n=Number(e.target.value);setNumberOfPeriods(n);if(n!==2)setOvertimeAllowed(false);}}><option value={2}>2 partes</option><option value={4}>4 partes</option></select></label>
            <label className={numberOfPeriods!==2?"match-live-setup-overtime is-disabled":"match-live-setup-overtime"}><input type="checkbox" checked={overtimeAllowed} disabled={numberOfPeriods!==2} onChange={e=>setOvertimeAllowed(e.target.checked)}/><span><strong>Permitir prolongamento</strong><small>Dois períodos adicionais, se necessário.</small></span><i>{overtimeAllowed?"Ativo":"Opcional"}</i></label>
          </div>
        </section>}
        <section className="match-live-setup-section match-live-setup-lineup">
          <div className="match-live-setup-section-heading"><div><span>{period===1?"02":"01"}</span><div><h3>Cinco inicial</h3><p>Escolhe uma atleta para cada posição em campo.</p></div></div><strong className="match-live-setup-counter">{Object.values(lineupSlots).filter(Boolean).length}<small> / 5</small></strong></div>
          <div className="match-live-setup-progress"><span style={{width:(Object.values(lineupSlots).filter(Boolean).length/5*100)+"%"}}/></div>
          <div className="match-live-lineup-grid">{["GR","Fixo","Ala E","Ala D","Pivot"].map((slot,index)=><label className={lineupSlots[slot]?"match-live-player-bar is-filled":"match-live-player-bar"} key={slot}><span className="match-live-slot-number">0{index+1}</span><span className="match-live-slot-name">{slot==="Ala E"?"Ala esquerda":slot==="Ala D"?"Ala direita":slot==="GR"?"Guarda-redes":slot}</span><select value={lineupSlots[slot]??""} onChange={e=>setLineupSlot(slot,e.target.value)} disabled={!canManage||saving}><option value="">Selecionar atleta</option>{players.filter(p=>calledUpIds.includes(p.id)&&(!activePlayerIds.includes(p.id)||p.id===lineupSlots[slot])).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}</div>
          <p className="match-live-setup-footnote"><span>ⓘ</span> {period===1?"O jogo só começa quando as cinco posições estiverem preenchidas.":"Confirma o novo cinco inicial para retomar o jogo."}</p>
        </section>
        <footer className="match-live-setup-footer">
          <button type="button" className="match-live-start match-live-setup-cta" disabled={!canManage||saving||Object.keys(lineupSlots).length!==5||new Set(Object.values(lineupSlots)).size!==5} onClick={()=>period>1?setStartConfirm(true):void startPeriod()}><span>{saving?"A guardar…":period===1?"Dar início ao jogo":"Iniciar "+periodLabel(period)}</span><b>→</b></button>
          {(period>1||events.length>0)&&<button type="button" className="match-live-reset" onClick={()=>void resetMatch()} disabled={!canManage||saving}>Reiniciar jogo</button>}
        </footer>
      </section>:phaseStatus==="completed"?<section className="match-live-setup-panel"><span className="eyebrow">JOGO TERMINADO</span><h2>Registo concluído</h2><p>As estatísticas ficam guardadas. O resultado oficial é gerido separadamente no resumo do jogo.</p><button type="button" className="match-live-reset" onClick={()=>void resetMatch()} disabled={!canManage||saving}>Reiniciar jogo</button></section>:<>
      <nav className="match-live-tabs"><div className="match-live-tab-buttons"><button type="button" className={liveTab==="record"?"is-active":""} onClick={()=>setLiveTab("record")}>Registo</button><button type="button" className={liveTab==="stats"?"is-active":""} onClick={()=>setLiveTab("stats")}>Estatísticas</button></div>{canManage&&<button type="button" className="match-live-finish-period" onClick={()=>setPeriodConfirm(period>=numberOfPeriods+(overtimeAllowed?2:0)?"final":period===numberOfPeriods&&overtimeAllowed?"overtime":"next")} disabled={saving}>{period>=numberOfPeriods+(overtimeAllowed?2:0)?"Terminar jogo":"Terminar "+periodLabel(period)}</button>}</nav>
      {liveTab==="record"?<>
        {phaseStatus!=="live"&&(<section className="match-live-lineup-panel"><div className="match-live-panel-heading"><div><span className="eyebrow">CINCO INICIAL</span><h2>Jogadoras em campo</h2></div><span>{activePlayerIds.length}/5</span></div>
          <div className="match-live-lineup-grid">{["GR","Fixo","Ala E","Ala D","Pivot"].map(slot=><label className="match-live-player-bar" key={slot}><span>{slot==="Ala E"?"Ala esquerda":slot==="Ala D"?"Ala direita":slot}</span><select value={lineupSlots[slot]??""} onChange={e=>setLineupSlot(slot,e.target.value)} disabled={!canManage}><option value="">Escolher atleta</option>{players.filter(p=>calledUpIds.includes(p.id)&&(!activePlayerIds.includes(p.id)||p.id===lineupSlots[slot])).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}</div>
          <p className="match-live-hint">Define o cinco inicial. Durante o jogo, arrasta as barras das jogadoras para trocar posições.</p>
        </section>
        )}

        <div className="match-live-record-layout">
        <section className="match-live-actions-panel"><div className="match-live-panel-heading"><div><span className="eyebrow">REGISTO RÁPIDO</span><h2>Ações em campo</h2></div><span className="match-live-event-time">{mins}</span></div>
          <div className="match-live-player-action-list">
          {["GR","Fixo","Ala E","Ala D","Pivot"].map(slot=>{const id=onFieldLineup[slot];const name=playerMap.get(id??"");const actionDefinitions:Array<{label:string;icon:ActionIconName;directType?:string;modal?:"shot"|"bigChance";success?:string;failure?:string;successLabel?:string;failureLabel?:string}>=slot==="GR"?[
              {label:"Passe",icon:"pass",success:"pass_success",failure:"pass_failed",successLabel:"Certo",failureLabel:"Errado"},
              {label:"Falta",icon:"foul",success:"foul_suffered",failure:"foul_committed",successLabel:"Sofrida",failureLabel:"Cometida"}
            ]:[
              {label:"Passe",icon:"pass",success:"pass_success",failure:"pass_failed",successLabel:"Certo",failureLabel:"Errado"},
              {label:"Passe chave",icon:"pass",directType:"key_pass"},
              {label:"Drible",icon:"dribble",success:"dribble_success",failure:"dribble_failed",successLabel:"Eficaz",failureLabel:"Falhado"},
              {label:"Remate",icon:"shot",modal:"shot"},
              {label:"Recuperação",icon:"recovery",directType:"recovery"},
              {label:"Perda de bola",icon:"turnover",directType:"turnover"},
              {label:"Interceção",icon:"interception",directType:"interception"},
              {label:"Desarme",icon:"tackle",directType:"tackle"},
              {label:"Falta",icon:"foul",success:"foul_suffered",failure:"foul_committed",successLabel:"Sofrida",failureLabel:"Cometida"},
              {label:"Grande oportunidade",icon:"target",modal:"bigChance"}
            ];return id?<article className={dragSlot===slot?"match-live-action-player is-dragging":"match-live-action-player"} key={slot} draggable onDragStart={()=>setDragSlot(slot)} onDragOver={e=>e.preventDefault()} onDrop={()=>void swapLineupSlots(slot)} onDragEnd={()=>setDragSlot(null)}>
            <div className="match-live-action-player-head"><span className="match-live-drag-grip" aria-hidden="true">⠿</span>{players.find(p=>p.id===id)?.photoUrl?<img className="match-live-player-avatar" src={players.find(p=>p.id===id)?.photoUrl} alt={`Fotografia de ${name}`}/>:<span className="match-live-player-avatar match-live-player-avatar-fallback" aria-label={`Sem fotografia de ${name}`}>{name?.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<div><strong>{name}</strong><span>{slot==="Ala E"?"Ala esquerda":slot==="Ala D"?"Ala direita":slot}</span></div></div>
            <div className="match-live-action-balls">
              {slot==="GR"&&<div className="match-live-keeper-actions-row">{KEEPER_ACTIONS.map(group=><div className="match-live-action-choice match-live-keeper-choice" key={group.group}>
                <button type="button" className="match-live-action-ball" title={group.group} aria-label={group.group} disabled={!canManage||saving} onClick={()=>setKeeperModal({group,playerId:id})}><span><ActionIcon name={group.group==="Defesas"?"keeper":group.group==="Grande oportunidade"?"target":group.group==="Reposições"?"distribution":group.group==="Saídas"?"exit":"foot"}/></span></button><small>{group.group}</small>
              </div>)}</div>}
              {actionDefinitions.map(a=><div className="match-live-action-choice" key={a.label}>
                <button type="button" className={pendingAction?.label===a.label&&selectedPlayer===id?"match-live-action-ball is-selected":"match-live-action-ball"} title={a.label} aria-label={a.label} disabled={!canManage||saving} onClick={()=>{
                  if(a.directType){void record(a.directType,id);return;}
                  if(a.modal==="shot"){setShotPlayer(id);setShotModal(true);return;}
                  if(a.modal==="bigChance"){setBigChancePlayer(id);setBigChanceModal(true);return;}
                  setSelectedPlayer(id);setPendingAction(pendingAction?.label===a.label&&selectedPlayer===id?null:{label:a.label,success:a.success!,failure:a.failure!,successLabel:a.successLabel!,failureLabel:a.failureLabel!});
                }}><ActionIcon name={a.icon}/></button><small>{a.label}</small>
              </div>)}
              <div className="match-live-action-choice"><button type="button" className="match-live-action-ball match-live-goal-ball" title="Golo" aria-label="Golo" onClick={()=>{setGoalPlayer(id);setGoalAssist("");setGoalModal(true);}}><ActionIcon name="goal"/></button><small>Golo</small></div>
              <div className="match-live-action-choice"><button type="button" className="match-live-action-ball match-live-sub-button" title="Substituir" aria-label="Substituir" onClick={()=>{setSubOut(id);setSubIn("");}}><ActionIcon name="substitute"/></button><small>Trocar</small></div>
            </div></article>:null})}
          </div>
        </section>
        <aside className="match-live-possession-panel" aria-label="Posse de bola e gestão do tempo"><div className="match-live-possession-heading"><span>POSSE DE BOLA</span><small>Tempo e percentagem acumulados</small></div><div className="match-live-possession-stats"><div><span>Nossa equipa</span><strong>{possessionTotals.ownPct}%</strong><small>{formatPossession(possessionTotals.own)}</small></div><div><span>Adversária</span><strong>{possessionTotals.opponentPct}%</strong><small>{formatPossession(possessionTotals.opponent)}</small></div></div><div className="match-live-possession">{(["own","opponent","none"] as const).map(v=><button type="button" key={v} className={possession===v?"is-active":""} onClick={()=>void changePossession(v)} disabled={!canManage||saving}>{v==="own"?"Nossa equipa":v==="opponent"?"Adversária":"Sem posse"}</button>)}</div><div className="match-live-side-clock"><div><span>CRONÓMETRO · {periodLabel(period)}</span><strong>{mins}</strong><small>{clock.is_running?"A CONTAR":"PARADO"}</small></div>{canManage&&<button type="button" className={clock.is_running?"match-live-stop":"match-live-start"} onClick={()=>void toggleClock()}>{clock.is_running?"Pausar":"Iniciar relógio"}</button>}{canManage&&<button type="button" className="match-live-reset" onClick={()=>void resetMatch()} disabled={saving}>Reiniciar</button>}</div></aside>
        </div>
      </>:<section className="match-live-statistics-panel">
<div className="match-live-panel-heading"><div><span className="eyebrow">ANÁLISE COMPLETA · JOGO AO VIVO</span><h2>Estatísticas do encontro</h2><p className="match-live-hint">Todas as ações da nossa equipa, organizadas por categoria e atleta.</p></div><span className="match-live-event-time">{ownEvents.length} ações</span></div>
<div className="match-live-stat-kpis"><article><span>Golos marcados</span><strong>{statValue(ownEvents,["goal","own_goal"])}</strong></article><article><span>Passes certos / tentados</span><strong>{rateText(ownEvents,["pass_success"],["pass_failed"])}</strong></article><article><span>Precisão de passe</span><strong>{displayRate(successRate(ownEvents,["pass_success"],["pass_failed"]))}</strong></article><article><span>Remates registados</span><strong>{statValue(ownEvents,["shot_on_target","shot_off_target","shot_post"])}</strong></article><article><span>Recuperações + interceções + desarmes</span><strong>{statValue(ownEvents,["recovery","interception","tackle"])}</strong></article><article><span>Posse da equipa</span><strong>{possessionTotals.ownPct}%</strong></article><article><span>Defesas da GR</span><strong>{statValue(ownEvents,["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"])}</strong></article><article><span>Golos sofridos pela GR</span><strong>{statValue(ownEvents,["keeper_goal_conceded"])}</strong></article></div>
<section className="match-live-stats-card match-live-efficiency-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">EFICÁCIA</span><h3>Percentagem de sucesso por ação</h3><p className="match-live-hint">Cada percentagem é calculada apenas sobre as tentativas dessa ação. O valor apresenta sucessos / tentativas.</p></div></div><div className="match-live-stat-efficiency-grid">
{[{label:"Passe certo",success:["pass_success"],failure:["pass_failed"]},{label:"Drible eficaz",success:["dribble_success"],failure:["dribble_failed"]},{label:"Remate enquadrado",success:["shot_on_target"],failure:["shot_off_target","shot_post"]},{label:"Reposição da GR",success:["keeper_distribution_success"],failure:["keeper_distribution_failed"]},{label:"Saída da GR",success:["keeper_exit_success"],failure:["keeper_exit_failed"]},{label:"Saída de pés da GR",success:["keeper_foot_play_success"],failure:["keeper_foot_play_failed"]}].map(metric=><article key={metric.label}><span>{metric.label}</span><strong>{displayRate(successRate(ownEvents,metric.success,metric.failure))}</strong><small>{rateText(ownEvents,metric.success,metric.failure)} sucessos / tentativas</small></article>)}
</div></section>
<div className="match-live-stats-two-col">
<section className="match-live-stats-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">VISÃO GLOBAL</span><h3>Produção por categoria</h3></div></div><div className="match-live-stat-grid match-live-stat-grid-detailed">{statsGroups.map(g=><article key={g.label}><span>{g.label}</span><strong>{statValue(ownEvents,g.types)}</strong></article>)}</div></section>
<section className="match-live-stats-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">CLASSIFICAÇÃO COLETIVA</span><h3>Desempenho da equipa</h3><p className="match-live-hint">Nota automática de 0 a 10, calculada no fim do encontro.</p></div><strong className="match-live-rating-score">{savedTeamRating===null?"—":savedTeamRating.toFixed(2)+"/10"}</strong></div></section>
<section className="match-live-stats-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">DISTRIBUIÇÃO</span><h3>Ações mais frequentes</h3></div></div><div className="match-live-bars">{actionRows.map(row=>({...row,value:statValue(ownEvents,[row.type])})).filter(row=>row.value>0).sort((a,b)=>b.value-a.value).slice(0,10).map(row=><div className="match-live-bar-row" key={row.type}><span>{row.label}</span><div><i style={{width:(row.value/maxActionCount*100)+"%"}}/></div><strong>{row.value}</strong></div>)}{ownEvents.length===0&&<p className="match-live-hint">Ainda não existem ações para apresentar.</p>}</div></section>
</div>
<section className="match-live-stats-card match-live-action-table-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">DETALHE COMPLETO</span><h3>Detalhe das ações registadas</h3></div><span>{actionRows.length} indicadores</span></div><div className="match-live-table-scroll"><table className="match-live-action-table"><thead><tr><th>Ação</th><th>Total</th><th>Eficácia</th></tr></thead><tbody>{actionRows.filter(row=>statValue(ownEvents,[row.type])>0).map(row=>{const value=statValue(ownEvents,[row.type]);const rate=pairedRate(ownEvents,row.type);return <tr key={row.type}><td>{row.label}</td><td>{value}</td><td>{rate===null?"—":rate+"%"}</td></tr>})}</tbody></table></div></section>
<section className="match-live-stats-card match-live-individual-stats"><div className="match-live-stats-card-heading"><div><span className="eyebrow">ANÁLISE INDIVIDUAL</span><h3>Estatísticas por jogadora</h3><p className="match-live-hint">Seleciona uma atleta para consultar os seus números.</p></div><label className="match-live-player-stats-select">Jogadora<select value={selectedStatsPlayer} onChange={e=>setSelectedStatsPlayer(e.target.value)}><option value="">Selecionar jogadora</option>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
{selectedStatsAthlete?<><div className="match-live-selected-player-heading"><strong className="match-live-rating-score">{savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.rating.toFixed(2)??"—"}/10</strong>{selectedStatsAthlete.photoUrl?<img src={selectedStatsAthlete.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{selectedStatsAthlete.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<div><strong>{selectedStatsAthlete.name}</strong><small>{savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.minutes_played.toFixed(1)??"—"} min · {savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.is_starting?"Titular":"Suplente"} · {selectedStatsAthleteEvents.length} ações</small><small>{Object.entries(savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.position_minutes??{}).map(([position,value])=>position+": "+Number(value).toFixed(1)+" min").join(" · ")||"Posições sem registo"}</small></div></div><div className="match-live-stat-grid match-live-stat-grid-detailed">{visibleIndividualStatsGroups.map(g=><article key={g.label}><span>{g.label}</span><strong>{statValue(selectedStatsAthleteEvents,g.types)}</strong></article>)}</div><div className="match-live-player-efficiency"><article><span>Precisão de passe</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["pass_success"],["pass_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["pass_success"],["pass_failed"])} certos / tentados</small></article>{selectedStatsIsGoalkeeper?<><article><span>Reposições da GR</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["keeper_distribution_success"],["keeper_distribution_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["keeper_distribution_success"],["keeper_distribution_failed"])} certas / tentadas</small></article><article><span>Saídas da GR</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["keeper_exit_success"],["keeper_exit_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["keeper_exit_success"],["keeper_exit_failed"])} certas / tentadas</small></article><article><span>Saídas de pés da GR</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["keeper_foot_play_success"],["keeper_foot_play_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["keeper_foot_play_success"],["keeper_foot_play_failed"])} certas / tentadas</small></article></>:<><article><span>Dribles eficazes</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["dribble_success"],["dribble_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["dribble_success"],["dribble_failed"])} eficazes / tentados</small></article><article><span>Remates enquadrados</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["shot_on_target"],["shot_off_target","shot_post"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["shot_on_target"],["shot_off_target","shot_post"])} enquadrados / tentados</small></article></>}</div><div className="match-live-table-scroll"><table className="match-live-action-table"><thead><tr><th>Ação individual</th><th>Total</th></tr></thead><tbody>{visibleIndividualActionRows.filter(row=>statValue(selectedStatsAthleteEvents,[row.type])>0).map(row=><tr key={row.type}><td>{row.label}</td><td>{statValue(selectedStatsAthleteEvents,[row.type])}</td></tr>)}</tbody></table></div></>:<div className="match-live-player-stats-empty">Escolhe uma jogadora no seletor para abrir as estatísticas individuais.</div>}
</section></section>}

      <button type="button" className="match-live-card-fab" aria-label="Registar cartão" title="Registar cartão" onClick={()=>{setCardModal(true);setCardType("yellow_card");setCardPlayer("");}}><ActionIcon name="card"/></button>
      {keeperModal&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-keeper-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setKeeperModal(null)}>×</button><span className="match-live-modal-kicker">AÇÃO DA GUARDA-REDES</span><h2>{keeperModal.group.group}</h2><p className="match-live-modal-player">{players.find(p=>p.id===keeperModal.playerId)?.photoUrl&&<img className="match-live-player-avatar" src={players.find(p=>p.id===keeperModal.playerId)?.photoUrl} alt=""/>}{playerMap.get(keeperModal.playerId)}</p><div className="match-live-keeper-modal-options">{keeperModal.group.items.map(([type,label])=><button type="button" className={type.endsWith("_failed")?"is-negative":type.endsWith("_success")?"is-positive":"is-special"} key={type} disabled={saving} onClick={()=>{void record(type,keeperModal.playerId);setKeeperModal(null);}}><span>{type.endsWith("_failed")?"✕":type.endsWith("_success")?"✓":"✦"}</span><strong>{label}</strong></button>)}</div></section></div>}{pendingAction&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-action-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setPendingAction(null)}>×</button><span className="match-live-modal-kicker">REGISTO DA AÇÃO</span><h2>{pendingAction.label}</h2><p className="match-live-modal-player">{players.find(p=>p.id===selectedPlayer)?.photoUrl&&<img className="match-live-player-avatar" src={players.find(p=>p.id===selectedPlayer)?.photoUrl} alt=""/>}{playerMap.get(selectedPlayer)}</p><div className="match-live-outcome-buttons"><button type="button" className="is-positive" disabled={saving} onClick={()=>void finishAction(true)}><span>✓</span><strong>{pendingAction.successLabel}</strong></button><button type="button" className="is-negative" disabled={saving} onClick={()=>void finishAction(false)}><span>✕</span><strong>{pendingAction.failureLabel}</strong></button></div></section></div>}
      {shotModal&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-action-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setShotModal(false)}>×</button><span className="match-live-modal-kicker">FINALIZAÇÃO</span><h2>Onde foi o remate?</h2><p className="match-live-modal-player">{playerMap.get(shotPlayer)}</p><div className="match-live-outcome-buttons match-live-shot-outcomes"><button type="button" className="is-positive" disabled={saving} onClick={()=>void submitShot("shot_on_target")}><span>✓</span><strong>À baliza</strong></button><button type="button" className="is-special" disabled={saving} onClick={()=>void submitShot("shot_post")}><span>↗</span><strong>Ao poste</strong></button><button type="button" className="is-negative" disabled={saving} onClick={()=>void submitShot("shot_off_target")}><span>✕</span><strong>Para fora</strong></button></div></section></div>}
      {bigChanceModal&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-action-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setBigChanceModal(false)}>×</button><span className="match-live-modal-kicker">GRANDE OPORTUNIDADE</span><h2>Qual foi o desfecho?</h2><p className="match-live-modal-player">{playerMap.get(bigChancePlayer)}</p><div className="match-live-outcome-buttons"><button type="button" className="is-positive" disabled={saving} onClick={()=>void submitBigChance(true)}><span>✓</span><strong>Aproveitada</strong></button><button type="button" className="is-negative" disabled={saving} onClick={()=>void submitBigChance(false)}><span>✕</span><strong>Perdida</strong></button></div></section></div>}
      {goalModal&&<div className="match-live-modal-backdrop"><section className="match-live-detail-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setGoalModal(false)}>×</button><h2>Detalhes do golo</h2><label>Marcadora<select value={goalPlayer} disabled={goalOwnGoal} onChange={e=>{const next=e.target.value;setGoalPlayer(next);if(goalAssist===next)setGoalAssist("");}}><option value="">Selecionar</option>{players.filter(p=>activePlayerIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Assistente<select value={goalAssist} onChange={e=>setGoalAssist(e.target.value)}><option value="">Sem assistência</option>{players.filter(p=>activePlayerIds.includes(p.id)&&p.id!==goalPlayer).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Zona<select value={goalZoneDetail} onChange={e=>setGoalZoneDetail(e.target.value)}><option value="area">Dentro da área</option><option value="outside_area">Fora da área</option><option value="far_post">Segundo poste</option></select></label><label>Finalização<select value={goalFinish} onChange={e=>setGoalFinish(e.target.value)}><option value="right_foot">Pé direito</option><option value="left_foot">Pé esquerdo</option><option value="head_other">Cabeça / outra</option></select></label><label>Contexto<select value={goalContext} onChange={e=>setGoalContext(e.target.value)}><option value="transition_2v1">Transição 2x1</option><option value="transition_1v0">Transição 1x0</option><option value="transition_3v2">Transição 3x2</option><option value="open_play">Bola corrida</option><option value="5v4_attack">5x4 ofensivo</option><option value="5v4_defence">5x4 defensivo</option><option value="corner">Canto</option><option value="kick_in">Reposição lateral</option><option value="direct_free_kick">Livre direto</option><option value="indirect_free_kick">Livre indireto</option><option value="penalty">Penálti</option><option value="ten_metre_free_kick">Livre de 10 metros</option></select></label><label className="match-live-own-goal-check"><input type="checkbox" checked={goalOwnGoal} onChange={e=>{setGoalOwnGoal(e.target.checked);if(e.target.checked){setGoalPlayer("");}}}/><span>Autogolo</span></label><button type="button" className="match-live-goal-submit" disabled={!canManage||saving} onClick={()=>void submitGoal()}>Confirmar golo</button></section></div>}
      {periodConfirm&&<div className="match-live-modal-backdrop"><section className="match-live-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-period-confirm-title"><div className="match-live-reset-icon" aria-hidden="true">Ⅱ</div><span className="match-live-modal-kicker">GESTÃO DO ENCONTRO</span><h2 id="match-live-period-confirm-title">{periodConfirm==="final"?"Terminar jogo?":periodConfirm==="overtime"?"Fim da parte regular":"Terminar "+periodLabel(period)+"?"}</h2><p>{periodConfirm==="final"?"O encontro ficará concluído e as estatísticas serão guardadas.":periodConfirm==="overtime"?"A parte regular terminou. Decide se o encontro segue para prolongamento ou se fica concluído.":"O cronómetro será parado e poderás definir um novo cinco inicial para a parte seguinte."}</p><div className="match-live-reset-actions"><button type="button" className="match-live-reset-cancel" onClick={()=>setPeriodConfirm(null)} disabled={saving}>Cancelar</button>{periodConfirm==="overtime"?<><button type="button" className="match-live-reset-cancel" onClick={()=>void finishPeriod("end")} disabled={saving}>Terminar jogo</button><button type="button" className="match-live-reset-confirm" onClick={()=>void finishPeriod("continue")} disabled={saving}>Iniciar prolongamento</button></>:<button type="button" className="match-live-reset-confirm" onClick={()=>void finishPeriod()} disabled={saving}>{saving?"A guardar…":periodConfirm==="final"?"Sim, terminar jogo":"Sim, terminar parte"}</button>}</div></section></div>}{startConfirm&&<div className="match-live-modal-backdrop"><section className="match-live-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-start-confirm-title"><div className="match-live-reset-icon" aria-hidden="true">▶</div><span className="match-live-modal-kicker">PREPARAÇÃO DA PARTE</span><h2 id="match-live-start-confirm-title">Iniciar {periodLabel(period)}?</h2><p>Confirma o cinco inicial selecionado. O cronómetro desta parte começará a contar a partir de zero.</p><div className="match-live-reset-actions"><button type="button" className="match-live-reset-cancel" onClick={()=>setStartConfirm(false)} disabled={saving}>Voltar</button><button type="button" className="match-live-reset-confirm" onClick={()=>{setStartConfirm(false);void startPeriod();}} disabled={saving}>Confirmar e iniciar</button></div></section></div>}      {resetModal&&<div className="match-live-modal-backdrop"><section className="match-live-reset-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-reset-title"><div className="match-live-reset-icon" aria-hidden="true">↻</div><span className="match-live-modal-kicker">CONFIRMAÇÃO DE SEGURANÇA</span><h2 id="match-live-reset-title">Reiniciar jogo?</h2><p>Esta ação vai limpar o registo desportivo atual e repor o cronómetro.</p><div className="match-live-reset-details"><strong>Será apagado</strong><ul><li>Cinco inicial e alinhamentos</li><li>Acontecimentos e estatísticas</li><li>Substituições</li><li>Posse de bola e cronómetro</li></ul><strong>Será mantido</strong><ul><li>Resultado oficial do encontro</li><li>Convocatória de jogadoras e Staff</li><li>Capitã, vice-capitã e substituta da GR</li><li>Data, hora e pavilhão</li></ul></div><div className="match-live-reset-actions"><button type="button" className="match-live-reset-cancel" onClick={()=>setResetModal(false)} disabled={saving}>Cancelar</button><button type="button" className="match-live-reset-confirm" onClick={()=>void confirmReset()} disabled={saving}>{saving?"A reiniciar…":"Sim, reiniciar jogo"}</button></div></section></div>}{cardModal&&<div className="match-live-modal-backdrop"><section className="match-live-card-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-card-title"><button type="button" className="match-live-modal-close" onClick={()=>setCardModal(false)} aria-label="Fechar">×</button><span className="match-live-modal-kicker">DISCIPLINA · JOGO AO VIVO</span><h2 id="match-live-card-title">Registar cartão</h2><p className="match-live-card-hint">Escolhe o cartão e identifica a jogadora.</p><div className="match-live-card-types"><button type="button" className={cardType==="yellow_card"?"is-active yellow-selected":""} onClick={()=>setCardType("yellow_card")}><span className="match-live-card-symbol yellow-card-symbol" aria-hidden="true"/><strong>Amarelo</strong></button><button type="button" className={cardType==="red_card"?"is-active red-selected":""} onClick={()=>setCardType("red_card")}><span className="match-live-card-symbol red-card-symbol" aria-hidden="true"/><strong>Vermelho</strong></button></div><div className="match-live-card-player-list"><span className="match-live-card-list-label">JOGADORAS CONVOCADAS</span>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><button type="button" key={p.id} className={"match-live-card-player"+(cardPlayer===p.id?" is-selected":"")} onClick={()=>setCardPlayer(p.id)} disabled={saving}>{p.photoUrl?<img src={p.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{p.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<span className="match-live-card-player-copy"><strong>{p.name}</strong><small>{activePlayerIds.includes(p.id)?"Em campo":"No banco"}</small></span><span className="match-live-card-player-check" aria-hidden="true">{cardPlayer===p.id?"✓":""}</span></button>)}</div><button type="button" className="match-live-goal-submit" disabled={!cardPlayer||saving} onClick={()=>void submitCard()}>{saving?"A registar…":cardType==="yellow_card"?"Registar amarelo":"Registar vermelho"}</button></section></div>}{subOut&&<div className="match-live-modal-backdrop"><section className="match-live-substitution-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-substitution-title"><button type="button" className="match-live-modal-close" onClick={()=>setSubOut("")} aria-label="Fechar">×</button><span className="match-live-modal-kicker">GESTÃO DE CAMPO</span><h2 id="match-live-substitution-title">Substituição</h2><div className="match-live-substitution-flow"><div className="match-live-sub-player is-out">{players.find(p=>p.id===subOut)?.photoUrl?<img src={players.find(p=>p.id===subOut)?.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{players.find(p=>p.id===subOut)?.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<small>SAI</small><strong>{playerMap.get(subOut)}</strong></div><div className="match-live-sub-arrow" aria-hidden="true">→</div><div className="match-live-sub-player is-in">{subIn&&players.find(p=>p.id===subIn)?.photoUrl?<img src={players.find(p=>p.id===subIn)?.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{subIn?players.find(p=>p.id===subIn)?.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase():"＋"}</span>}<small>ENTRA</small><strong>{subIn?playerMap.get(subIn):"Escolher jogadora"}</strong></div></div><span className="match-live-card-list-label">ESCOLHE QUEM ENTRA</span><div className="match-live-card-player-list">{benchPlayers.filter(p=>Object.keys(lineupSlots).find(k=>lineupSlots[k]===subOut)!=="GR"||p.id===startingGoalkeeperId||p.id===emergencyGoalkeeperReplacementId).map(p=><button type="button" key={p.id} className={"match-live-card-player"+(subIn===p.id?" is-selected":"")} onClick={()=>setSubIn(p.id)} disabled={saving}>{p.photoUrl?<img src={p.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{p.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<span className="match-live-card-player-copy"><strong>{p.name}</strong><small>No banco</small></span><span className="match-live-card-player-check" aria-hidden="true">{subIn===p.id?"✓":""}</span></button>)}</div><button type="button" className="match-live-goal-submit" disabled={!subIn||saving} onClick={async()=>{const slot=Object.keys(lineupSlots).find(k=>lineupSlots[k]===subOut);if(!slot)return;if(slot==="GR"&&subIn!==startingGoalkeeperId&&subIn!==emergencyGoalkeeperReplacementId){setNotice("Só a guarda-redes ou a substituta de GR selecionada pode entrar na baliza.");return;}setSaving(true);const minute=Math.floor(elapsed/60),second=elapsed%60;const {error:e}=await supabase.from("match_substitutions").insert({match_id:match.id,period,minute,second,player_out_id:subOut,player_in_id:subIn});if(e){setError(e.message);setSaving(false);return;}const {error:closeError}=await supabase.from("match_player_position_periods").update({end_minute:minute,end_second:second}).eq("match_id",match.id).eq("period",period).eq("player_id",subOut).is("end_minute",null);if(closeError){setError("Substituição guardada, mas não foi possível fechar o intervalo da atleta que saiu: "+closeError.message);setSaving(false);return;}const {error:posErr}=await supabase.from("match_player_position_periods").insert({match_id:match.id,player_id:subIn,period,position:slot.startsWith("Ala")?"Ala":slot,position_slot:slot,start_minute:minute,start_second:second,end_minute:null,end_second:null});if(posErr){setError("Substituição guardada, mas não foi possível iniciar o intervalo da atleta que entrou: "+posErr.message);setSaving(false);return;}setLineupSlots(v=>({...v,[slot]:subIn}));setOnFieldLineup(v=>({...v,[slot]:subIn}));setSubOut("");setSubIn("");setSaving(false);}}>Confirmar substituição</button></section></div>}{showHistory&&<section className="match-live-history-panel"><div className="match-live-panel-heading"><div><span className="eyebrow">LINHA TEMPORAL</span><h2>Últimos acontecimentos</h2></div><span>{events.length} eventos</span></div>{recent.length===0?<p className="match-live-hint">Ainda não foram registados acontecimentos.</p>:recent.map(e=><article className="match-live-history-row" key={e.id}><time>{String(e.minute).padStart(2,"0")}:{String(e.second).padStart(2,"0")}</time><span>{e.team_side==="own"?(playerMap.get(e.player_id??"")??"Equipa"):"Adversário"}</span><strong>{(e.event_type==="red_card"&&e.details.automatic_second_yellow===true?"Vermelho (2.º amarelo)":LABELS[e.event_type]??e.event_type)}</strong>{canManage&&<button type="button" onClick={()=>void removeEvent(e.id)}>Anular</button>}</article>)}</section>}
    </>}
  </main>;
}
