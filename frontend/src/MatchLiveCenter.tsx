import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "./lib/supabase";
import { recalculateMatchRatings } from "./recalculateMatchRatings";

type LivePlayer = { id:string; name:string; photoUrl?:string; positions?:string[] };
type LiveMatch = { id:string; home_score:number|null; away_score:number|null; home_is_own_team:boolean; status:string; statistics_recorded?:boolean; match_date?:string|null };
type EventRow = { id:string; team_side:"own"|"opponent"; player_id:string|null; event_type:string; period:number; minute:number; second:number; details:Record<string,unknown>; created_at:string };
type SubstitutionRow={id?:string;period:number;minute:number;second:number;player_out_id:string;player_in_id:string;position_slot:string|null;created_at:string};
type ClockRow = { period:number; elapsed_seconds:number; half_duration_seconds:number; regular_period_duration_seconds:number; is_running:boolean; started_at:string|null; number_of_periods:number; overtime_allowed:boolean; phase_status:"setup"|"live"|"completed" };
type OfflineOperation={id:string;table:"match_events"|"match_clock_state"|"match_player_position_periods";action:"upsert"|"insert"|"update"|"delete";values?:Record<string,unknown>;filters?:{column:string;operator?:"eq"|"is";value:unknown}[];onConflict?:string};
type MatchLiveSnapshot={events:EventRow[];clock:ClockRow;period:number;elapsed:number;duration:number;numberOfPeriods:number;overtimeAllowed:boolean;phaseStatus:"setup"|"live"|"completed";lineupSlots:Record<string,string>};
const offlineKey=(matchId:string,kind:"queue"|"snapshot")=>"nucleo.match-live.v1."+matchId+"."+kind;
const readOfflineQueue=(matchId:string):OfflineOperation[]=>{try{const raw=localStorage.getItem(offlineKey(matchId,"queue"));const parsed=raw?JSON.parse(raw):[];return Array.isArray(parsed)?parsed:[];}catch{return[];}};
const writeOfflineQueue=(matchId:string,queue:OfflineOperation[])=>{try{localStorage.setItem(offlineKey(matchId,"queue"),JSON.stringify(queue));return true;}catch{return false;}};
const readOfflineSnapshot=(matchId:string):MatchLiveSnapshot|null=>{try{const raw=localStorage.getItem(offlineKey(matchId,"snapshot"));return raw?JSON.parse(raw) as MatchLiveSnapshot:null;}catch{return null;}};
const writeOfflineSnapshot=(matchId:string,snapshot:MatchLiveSnapshot)=>{try{localStorage.setItem(offlineKey(matchId,"snapshot"),JSON.stringify(snapshot));}catch{/* Cache local best-effort. */}};
const localUuid=()=>typeof crypto!=="undefined"&&typeof crypto.randomUUID==="function"?crypto.randomUUID():"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==="x"?r:(r&3|8)).toString(16);});
type OfflineQuery=PromiseLike<{error:{message:string;code?:string}|null}>&{eq:(column:string,value:unknown)=>OfflineQuery;is:(column:string,value:unknown)=>OfflineQuery};
const executeOfflineOperation=async(op:OfflineOperation)=>{
 const client=supabase as unknown as {from:(table:OfflineOperation["table"])=>{upsert:(values:Record<string,unknown>,options?:{onConflict?:string})=>OfflineQuery;insert:(values:Record<string,unknown>)=>OfflineQuery;update:(values:Record<string,unknown>)=>OfflineQuery;delete:()=>OfflineQuery}};
 const table=client.from(op.table);let query=op.action==="upsert"?table.upsert(op.values??{},{onConflict:op.onConflict??"id"}):op.action==="insert"?table.insert(op.values??{}):op.action==="update"?table.update(op.values??{}):table.delete();
 for(const filter of op.filters??[])query=filter.operator==="is"?query.is(filter.column,filter.value):query.eq(filter.column,filter.value);
 const result=await query;if(result.error&&!(op.action==="insert"&&result.error.code==="23505"))throw new Error(result.error.message);
};
const isNetworkFailure=(error:unknown)=>{const message=error instanceof Error?error.message:String(error??"");return(typeof navigator!=="undefined"&&!navigator.onLine)||error instanceof TypeError||/failed to fetch|network|offline|connection|load failed/i.test(message);};

type ActionItem = readonly [type: string, label: string];
type ActionGroup = { group: string; items: readonly ActionItem[] };

const FIELD_ACTIONS: readonly ActionGroup[] = [
  {group:"Passe",items:[["pass_success","Passe certo"],["pass_failed","Passe errado"]]},
  {group:"Condução e ações defensivas",items:[["dribble_success","Drible eficaz"],["dribble_failed","Drible falhado"],["turnover","Perda de bola"],["recovery","Recuperação"],["anticipation","Antecipação"],["interception","Interceção"],["tackle","Desarme"]]},
  {group:"Finalização",items:[["shot_on_target","Remate enquadrado"],["shot_off_target","Remate fora"],["shot_post","Ao poste"],["shot_blocked","Remate bloqueado"],["big_chance_missed","Grande oportunidade falhada"],["goal","Golo"]]},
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
const LABELS:Record<string,string> = {...Object.fromEntries([...FIELD_ACTIONS,...KEEPER_ACTIONS].flatMap(g=>g.items)),assist:"Assistência",big_chance_converted:"Grande oportunidade aproveitada",big_chance_missed:"Grande oportunidade perdida",error_causing_goal:"Erro que originou golo",keeper_goal_conceded:"Golo sofrido",penalty_shootout_started:"Início de grandes penalidades",penalty_goal:"Penálti convertido",penalty_saved:"Penálti defendido",penalty_post:"Penálti ao poste",penalty_wide:"Penálti fora",opponent_shot:"Remate do adversário",team_kick_in:"Fora da equipa",team_corner:"Canto da equipa",team_free_kick:"Livre da equipa"};

export function MatchLiveCenter({match,homeName,awayName,players,calledUpIds,emergencyGoalkeeperReplacementId,advancedGoalkeeperId,canManage,onBack,onMatchReset}:{match:LiveMatch;homeName:string;awayName:string;players:LivePlayer[];calledUpIds:string[];emergencyGoalkeeperReplacementId:string;advancedGoalkeeperId:string;canManage:boolean;onBack:()=>void;onMatchReset:()=>void}) {
  const [events,setEvents]=useState<EventRow[]>([]);
  const [substitutions,setSubstitutions]=useState<SubstitutionRow[]>([]);
  const [isOnline,setIsOnline]=useState(()=>typeof navigator==="undefined"||navigator.onLine);
  const [pendingOperations,setPendingOperations]=useState<OfflineOperation[]>(()=>readOfflineQueue(match.id));
  const [cacheHydrated,setCacheHydrated]=useState(false);
  const syncLock=useRef(false);
  const elapsedRef=useRef(0);
  const [clock,setClock]=useState<ClockRow>({period:1,elapsed_seconds:0,half_duration_seconds:1200,regular_period_duration_seconds:1200,is_running:false,started_at:null,number_of_periods:2,overtime_allowed:false,phase_status:"setup"});
  const [elapsed,setElapsed]=useState(0);
  const [period,setPeriod]=useState(1);
  const [duration,setDuration]=useState(20);
  const [numberOfPeriods,setNumberOfPeriods]=useState(2);
  const [overtimeAllowed,setOvertimeAllowed]=useState(false);
  const [phaseStatus,setPhaseStatus]=useState<"setup"|"live"|"completed">("setup");
  const [penaltyShootoutActive,setPenaltyShootoutActive]=useState(false);
  const [penaltyShooter,setPenaltyShooter]=useState("");
  const [penaltyOutcome,setPenaltyOutcome]=useState<"goal"|"saved"|"post"|"wide">("goal");
  const [penaltyGoalkeeper,setPenaltyGoalkeeper]=useState("");
  const [penaltyTeam,setPenaltyTeam]=useState<"own"|"opponent">("own");
  const [historyEditing,setHistoryEditing]=useState(false);
  const [clockLoading,setClockLoading]=useState(true);
  const [selectedPlayer,setSelectedPlayer]=useState("");
  const [goalPlayer,setGoalPlayer]=useState("");
  const [goalAssist,setGoalAssist]=useState("");
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  useEffect(()=>{if(!notice)return;const timeout=window.setTimeout(()=>setNotice(""),1800);return()=>window.clearTimeout(timeout);},[notice]);
  const [showHistory,setShowHistory]=useState(false);
  const [resetModal,setResetModal]=useState(false);
  const [periodConfirm,setPeriodConfirm]=useState<"next"|"final"|"overtime"|null>(null);
  const [startConfirm,setStartConfirm]=useState(false);
  const [selectedStatsPlayer,setSelectedStatsPlayer]=useState("");
  const [savedPlayerRatings,setSavedPlayerRatings]=useState<Array<{player_id:string;rating:number|null;minutes_played:number;goals:number;assists:number;goals_conceded:number;stats:Record<string,number>;is_starting:boolean;substitute_appearances:number;position_minutes:Record<string,number>}>>([]);
  const [savedTeamRating,setSavedTeamRating]=useState<number|null>(null);
  const [liveTab,setLiveTab]=useState<"record"|"stats">("record");
  const [lineupSlots,setLineupSlots]=useState<Record<string,string>>({});
  const [onFieldLineup,setOnFieldLineup]=useState<Record<string,string>>({});
  const [dragSlot,setDragSlot]=useState<string|null>(null);
  const [pendingAction,setPendingAction]=useState<{label:string;success:string;failure:string;successLabel:string;failureLabel:string}|null>(null);
  const [keeperModal,setKeeperModal]=useState<{group:ActionGroup;playerId:string}|null>(null);
  const [concededGoalKeeper,setConcededGoalKeeper]=useState("");
  const [concededGoalModal,setConcededGoalModal]=useState(false);
  const [concededGoalZone,setConcededGoalZone]=useState("area");
  const [concededGoalFinish,setConcededGoalFinish]=useState("right_foot");
  const [concededGoalContext,setConcededGoalContext]=useState("open_play");
  const [concededOwnGoal,setConcededOwnGoal]=useState(false);
  const [concededOwnGoalPlayer,setConcededOwnGoalPlayer]=useState("");
  const [defensiveActionModal,setDefensiveActionModal]=useState<string>("");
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
  const [redReplacementEvent,setRedReplacementEvent]=useState<EventRow|null>(null);
  const [redReplacementPlayer,setRedReplacementPlayer]=useState("");
  const playerMap=useMemo(()=>new Map(players.map(p=>[p.id,p.name])),[players]);
  const score={home:match.home_score,away:match.away_score};
  const refreshRatings=useCallback(async()=>{if(!canManage)return;const result=await recalculateMatchRatings(match);setSavedPlayerRatings(result.playerRatings);setSavedTeamRating(result.teamRating);},[canManage,match]);
  const restoreSnapshot=useCallback((snapshot:MatchLiveSnapshot|null)=>{
    const queue=readOfflineQueue(match.id);
    let restoredEvents=[...(snapshot?.events??[])];
    for(const op of queue.filter(item=>item.table==="match_events")){
      if((op.action==="insert"||op.action==="upsert")&&op.values){const row=op.values as unknown as EventRow;restoredEvents=[...restoredEvents.filter(item=>item.id!==row.id),row];}
      if(op.action==="delete"){const id=op.filters?.find(filter=>filter.column==="id")?.value;restoredEvents=restoredEvents.filter(item=>item.id!==id);}
    }
    const clockOperation=queue.filter(item=>item.table==="match_clock_state"&&item.action==="upsert").slice(-1)[0];
    const restoredClock=clockOperation?.values?clockOperation.values as unknown as ClockRow:snapshot?.clock??{period:1,elapsed_seconds:0,half_duration_seconds:1200,regular_period_duration_seconds:1200,is_running:false,started_at:null,number_of_periods:2,overtime_allowed:false,phase_status:"setup"};
    setEvents(restoredEvents);setPenaltyShootoutActive(restoredEvents.some(event=>event.period===5&&String(event.event_type).startsWith("penalty_")));setClock(restoredClock);setPeriod(snapshot?.period??restoredClock.period??1);setElapsed(snapshot?.elapsed??restoredClock.elapsed_seconds??0);
    setDuration(snapshot?.duration??Math.round((restoredClock.regular_period_duration_seconds??1200)/60));setNumberOfPeriods(snapshot?.numberOfPeriods??restoredClock.number_of_periods??2);setOvertimeAllowed(snapshot?.overtimeAllowed??restoredClock.overtime_allowed??false);
    setPhaseStatus(snapshot?.phaseStatus??restoredClock.phase_status??"setup");setLineupSlots(snapshot?.lineupSlots??{});setOnFieldLineup(snapshot?.lineupSlots??{});
  },[match.id]);
  const load=useCallback(async(forceRemote=false)=>{
    const queue=readOfflineQueue(match.id),cached=readOfflineSnapshot(match.id);
    setPendingOperations(queue);
    if(!forceRemote&&(!isOnline||queue.length>0)){
      if(cached)restoreSnapshot(cached);
      else if(!isOnline)setError("Sem ligação à internet e sem cópia local deste jogo. Liga-te para carregar o encontro.");
      setCacheHydrated(true);setClockLoading(false);return;
    }
    setClockLoading(true);setError("");
    const [eventRes,clockRes,lineupRes,substitutionRes,positionRes]=await Promise.all([
      supabase.from("match_events").select("id,team_side,player_id,event_type,period,minute,second,details,created_at").eq("match_id",match.id).order("period").order("minute").order("second"),
      supabase.from("match_clock_state").select("period,elapsed_seconds,half_duration_seconds,regular_period_duration_seconds,is_running,started_at,number_of_periods,overtime_allowed,phase_status").eq("match_id",match.id).maybeSingle(),
      supabase.from("match_lineups").select("player_id,position,is_starting,created_at").eq("match_id",match.id).eq("period",period).order("created_at"),
      supabase.from("match_substitutions").select("id,player_out_id,player_in_id,position_slot,period,minute,second,created_at").eq("match_id",match.id).order("period").order("minute").order("second"),
      supabase.from("match_player_position_periods").select("player_id,position_slot,end_minute,created_at").eq("match_id",match.id).eq("period",period).order("created_at")
    ]);
    if(eventRes.error){if(cached){restoreSnapshot(cached);setCacheHydrated(true);}setError(isNetworkFailure(eventRes.error)&&cached?"Sem ligação. A mostrar a cópia local do jogo.":"Não foi possível carregar os acontecimentos: "+eventRes.error.message);setClockLoading(false);return;}
    setEvents((eventRes.data??[]) as EventRow[]);setPenaltyShootoutActive((eventRes.data??[]).some(row=>row.period===5&&String(row.event_type).startsWith("penalty_")));
    if(clockRes.error){if(cached&&isNetworkFailure(clockRes.error)){restoreSnapshot(cached);setCacheHydrated(true);setError("Sem ligação. A mostrar a cópia local do jogo.");}else setError("Aplica a migration das estatísticas do jogo ao vivo: "+clockRes.error.message);setClockLoading(false);return;}
    if(lineupRes.error){if(cached&&isNetworkFailure(lineupRes.error)){restoreSnapshot(cached);setCacheHydrated(true);setError("Sem ligação. A mostrar a cópia local do jogo.");}else setError("Não foi possível carregar o cinco inicial: "+lineupRes.error.message);setClockLoading(false);return;}
    if(substitutionRes.error){if(cached&&isNetworkFailure(substitutionRes.error)){restoreSnapshot(cached);setCacheHydrated(true);setError("Sem ligação. A mostrar a cópia local do jogo.");}else setError("Não foi possível carregar as substituições: "+substitutionRes.error.message);setClockLoading(false);return;}if(positionRes.error){if(cached&&isNetworkFailure(positionRes.error)){restoreSnapshot(cached);setCacheHydrated(true);setError("Sem ligação. A mostrar a cópia local do jogo.");}else setError("Não foi possível carregar o histórico de posições: "+positionRes.error.message);setClockLoading(false);return;}
    const dismissedOnLoad=new Set((eventRes.data??[]).filter(row=>row.team_side==="own"&&row.event_type==="red_card"&&row.player_id).map(row=>row.player_id as string));
    const saved=(lineupRes.data??[]).filter(row=>!dismissedOnLoad.has(row.player_id));const alas=saved.filter(row=>row.position==="Ala"&&row.is_starting);
    const startingKeeper=saved.find(row=>row.position==="GR"&&row.is_starting)?.player_id??"";
    if(startingKeeper)setStartingGoalkeeperId(startingKeeper);
    const lineup:Record<string,string>={};
    for(const row of saved){if(!row.is_starting)continue;if(row.position==="GR"||row.position==="Fixo"||row.position==="Pivot")lineup[row.position]=row.player_id;}
    if(alas[0])lineup["Ala E"]=alas[0].player_id;if(alas[1])lineup["Ala D"]=alas[1].player_id;
    setSubstitutions((substitutionRes.data??[]) as SubstitutionRow[]);
    for(const sub of (substitutionRes.data??[]).filter(row=>row.period===period)){const slot=sub.position_slot||Object.keys(lineup).find(key=>lineup[key]===sub.player_out_id);if(slot)lineup[slot]=dismissedOnLoad.has(sub.player_in_id)?"":sub.player_in_id;}
     for(const row of positionRes.data??[]){if(row.end_minute===null&&row.position_slot)lineup[row.position_slot]=row.player_id;}
    const c=(clockRes.data??null) as ClockRow|null;
    // Um carregamento iniciado antes do apito pode terminar depois de startPeriod.
    // Nesse caso, não deixar uma resposta antiga/vazia apagar o cinco já colocado em campo.
    setLineupSlots(current=>Object.keys(lineup).length===5||dismissedOnLoad.size>0||c?.phase_status!=="live"?lineup:current);
    setOnFieldLineup(current=>Object.keys(lineup).length===5||dismissedOnLoad.size>0||c?.phase_status!=="live"?lineup:current);
    if(c){const liveElapsed=c.elapsed_seconds+(c.is_running&&c.started_at?Math.max(0,Math.floor((Date.now()-new Date(c.started_at).getTime())/1000)):0);setClock(c);if(!historyEditing){setPeriod(c.period);setDuration(Math.round((c.regular_period_duration_seconds??c.half_duration_seconds)/60));setElapsed(liveElapsed);setNumberOfPeriods(c.number_of_periods??2);setOvertimeAllowed(c.overtime_allowed??false);setPhaseStatus(match.statistics_recorded===true?"completed":c.phase_status==="completed"?"setup":c.phase_status??"setup");}else{setPhaseStatus("live");}}
    else if(!historyEditing){setElapsed(0);setPeriod(1);setPhaseStatus(match.status==="completed"?(match.statistics_recorded===true?"completed":"setup"):"setup");setNumberOfPeriods(2);setOvertimeAllowed(false);}
    setCacheHydrated(true);setClockLoading(false);
  },[match.id,match.status,match.statistics_recorded,period,historyEditing,isOnline,restoreSnapshot]);
  const syncPendingOperations=useCallback(async()=>{
    if(!canManage||!isOnline||syncLock.current)return;syncLock.current=true;
    try{
      while(true){
        const queue=readOfflineQueue(match.id);if(!queue.length)break;
        const op=queue[0];await executeOfflineOperation(op);
        const remaining=readOfflineQueue(match.id).filter(item=>item.id!==op.id);
        writeOfflineQueue(match.id,remaining);setPendingOperations(remaining);
      }
      // Evita desmontar e voltar a montar o centro: os estados já estão atualizados localmente.
      if(phaseStatus==="completed"){try{await refreshRatings();}catch{/* As estatísticas serão recalculadas na próxima consulta. */}}
      setNotice("Jogo sincronizado. Os registos guardados neste dispositivo já estão na plataforma.");
    }catch(e){if(isNetworkFailure(e))setIsOnline(false);setError("Existem alterações por sincronizar. Mantivemos os registos neste dispositivo e tentaremos novamente. "+(e instanceof Error?e.message:""));}
    finally{syncLock.current=false;}
  },[canManage,isOnline,match.id,phaseStatus,refreshRatings]);
  const queueMutation=useCallback((op:Omit<OfflineOperation,"id">)=>{
    const next:OfflineOperation={...op,id:localUuid()};const queue=[...readOfflineQueue(match.id),next];
    if(!writeOfflineQueue(match.id,queue)){setError("O armazenamento local está indisponível. Não foi possível guardar esta alteração offline.");return false;}
    setPendingOperations(queue);return true;
  },[match.id]);
  useEffect(()=>{const on=()=>setIsOnline(true),off=()=>setIsOnline(false);window.addEventListener("online",on);window.addEventListener("offline",off);return()=>{window.removeEventListener("online",on);window.removeEventListener("offline",off);};},[]);
  useEffect(()=>{
    // Bloqueia o documento por trás do centro de jogo enquanto o ecrã fixo está aberto.
    const scrollY=window.scrollY;
    const body=document.body;
    const html=document.documentElement;
    const previous={position:body.style.position,top:body.style.top,left:body.style.left,right:body.style.right,width:body.style.width,overflow:body.style.overflow,htmlOverflow:html.style.overflow};
    body.style.position="fixed";
    body.style.top="-"+scrollY+"px";
    body.style.left="0";body.style.right="0";body.style.width="100%";body.style.overflow="hidden";
    html.style.overflow="hidden";
    return()=>{
      body.style.position=previous.position;body.style.top=previous.top;body.style.left=previous.left;body.style.right=previous.right;body.style.width=previous.width;body.style.overflow=previous.overflow;html.style.overflow=previous.htmlOverflow;
      window.scrollTo(0,scrollY);
    };
  },[]);

  useEffect(()=>{if(isOnline&&pendingOperations.length)void syncPendingOperations();},[isOnline,pendingOperations.length,syncPendingOperations]);
  useEffect(()=>{elapsedRef.current=elapsed;},[elapsed]);
  useEffect(()=>{
    if(!cacheHydrated)return;
    const timer=window.setTimeout(()=>writeOfflineSnapshot(match.id,{events,clock,period,elapsed:elapsedRef.current,duration,numberOfPeriods,overtimeAllowed,phaseStatus,lineupSlots}),700);
    return()=>window.clearTimeout(timer);
  },[match.id,cacheHydrated,events,clock,period,duration,numberOfPeriods,overtimeAllowed,phaseStatus,lineupSlots ]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{if(phaseStatus!=="completed")return;void(async()=>{const [pr,tr]=await Promise.all([supabase.from("match_player_ratings").select("player_id,rating,minutes_played,goals,assists,goals_conceded,stats,is_starting,substitute_appearances,position_minutes").eq("match_id",match.id),supabase.from("match_team_ratings").select("rating").eq("match_id",match.id).maybeSingle()]);if(!pr.error)setSavedPlayerRatings((pr.data??[]) as typeof savedPlayerRatings);if(!tr.error&&tr.data)setSavedTeamRating(Number(tr.data.rating));})();},[match.id,phaseStatus]);
  useEffect(()=>{if(liveTab!=="stats")return;void refreshRatings();},[liveTab,events,substitutions,match.id,refreshRatings]);
  useEffect(()=>{
    if(!clock.is_running||!clock.started_at)return;
    const base=clock.elapsed_seconds;
    const startedAt=new Date(clock.started_at).getTime();
    const tick=()=>setElapsed(base+Math.max(0,Math.floor((Date.now()-startedAt)/1000)));
    tick();
    const timer=window.setInterval(tick,1000);
    return()=>window.clearInterval(timer);
  },[clock.is_running,clock.started_at,clock.elapsed_seconds]);
  const persistClock=async(next:ClockRow)=>{
    if(!canManage)throw new Error("Apenas o Treinador Principal pode alterar o registo do jogo.");
    const values={match_id:match.id,...next};
    if(isOnline){
      const {error:saveError}=await supabase.from("match_clock_state").upsert(values,{onConflict:"match_id"});
      if(saveError){
        if(!isNetworkFailure(saveError))throw new Error(saveError.message);
        setIsOnline(false);
      }else{
        const remaining=readOfflineQueue(match.id).filter(operation=>!(operation.table==="match_clock_state"&&operation.action==="upsert"));
        writeOfflineQueue(match.id,remaining);setPendingOperations(remaining);
        setClock(next);return;
      }
    }
    if(!queueMutation({table:"match_clock_state",action:"upsert",values,onConflict:"match_id"}))throw new Error("Não foi possível guardar o cronómetro neste dispositivo.");
    setClock(next);
  };
  const finishHistoricalEditing=async()=>{
    if(!historyEditing||!canManage||saving)return;
    setSaving(true);setError("");
    try{
      const completed:ClockRow={...clock,period,elapsed_seconds:elapsed,half_duration_seconds:duration*60,regular_period_duration_seconds:duration*60,is_running:false,started_at:null,number_of_periods:numberOfPeriods,overtime_allowed:overtimeAllowed,phase_status:"completed"};
      await persistClock(completed);
      await refreshRatings();
      setPhaseStatus("completed");setHistoryEditing(false);
      setNotice("Alterações históricas guardadas. As estatísticas e classificações foram atualizadas.");
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível guardar as alterações históricas.");}
    finally{setSaving(false);}
  };
  const toggleClock=async()=>{
    if(!canManage)return;setError("");
    try{
      if(clock.is_running){await persistClock({...clock,elapsed_seconds:elapsed,is_running:false,started_at:null});}
      else {await persistClock({...clock,period,elapsed_seconds:elapsed,half_duration_seconds:duration*60,is_running:true,started_at:new Date().toISOString()});}
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível atualizar o cronómetro.");}
  };
  const record=async(type:string,playerId:string|null,side:"own"|"opponent"="own",details:Record<string,unknown>={},periodOverride?:number):Promise<boolean>=>{
    if(!canManage||saving)return false;
    // Bloqueia a atribuição da mesma atleta como marcadora e assistente.
    if((type==="goal"||type==="own_goal")&&playerId&&details.assist_player_id===playerId){setError("A marcadora do golo não pode ser também a assistente.");return false;}
    setSaving(true);setError("");setNotice("");
    const minute=Math.floor(elapsed/60),second=elapsed%60;
    const eventPeriod=periodOverride??period;
    const row:EventRow={id:localUuid(),team_side:side,player_id:playerId,event_type:type,period:eventPeriod,minute,second,details,created_at:new Date().toISOString()};
    if(!queueMutation({table:"match_events",action:"insert",values:{...row,match_id:match.id},onConflict:"id"})){setSaving(false);return false;}
    setEvents(current=>[...current,row]);
    if(type==="goal"&&side==="own"){
      const alreadyRecordedShot=events.some(event=>event.player_id===playerId&&event.event_type==="shot_on_target"&&event.period===period&&Math.abs((event.minute*60+event.second)-(minute*60+second))<=5);
      if(!alreadyRecordedShot){
        const derived:EventRow={id:localUuid(),team_side:side,player_id:playerId,event_type:"shot_on_target",period,minute,second,details:{goal_event_id:row.id,derived_from_goal:true},created_at:new Date().toISOString()};
        queueMutation({table:"match_events",action:"insert",values:{...derived,match_id:match.id},onConflict:"id"});
        setEvents(current=>[...current,derived]);
      }
      if(typeof details.assist_player_id==="string"&&details.assist_player_id){
        const alreadyRecordedPass=events.some(event=>event.player_id===details.assist_player_id&&event.event_type==="pass_success"&&event.period===period&&Math.abs((event.minute*60+event.second)-(minute*60+second))<=5);
        if(!alreadyRecordedPass){
          const derivedPass:EventRow={id:localUuid(),team_side:side,player_id:details.assist_player_id,event_type:"pass_success",period,minute,second,details:{goal_event_id:row.id,derived_from_assist:true},created_at:new Date().toISOString()};
          queueMutation({table:"match_events",action:"insert",values:{...derivedPass,match_id:match.id},onConflict:"id"});
          setEvents(current=>[...current,derivedPass]);
        }
      }
    }
    if((type==="goal"||type==="own_goal")&&typeof details.assist_player_id==="string"&&details.assist_player_id){
      const assistRow:EventRow={id:localUuid(),team_side:"own",player_id:details.assist_player_id,event_type:"assist",period,minute,second,details:{goal_event_id:row.id},created_at:new Date().toISOString()};
      queueMutation({table:"match_events",action:"insert",values:{...assistRow,match_id:match.id},onConflict:"id"});
      setEvents(current=>[...current,assistRow]);
    }
    if((match.statistics_recorded===true||phaseStatus==="completed")&&isOnline&&readOfflineQueue(match.id).length===0){void refreshRatings().catch(ratingError=>setError("A ação foi registada, mas não foi possível atualizar as classificações: "+(ratingError instanceof Error?ratingError.message:"")));}
    setNotice(LABELS[type]??"Acontecimento registado.");setSaving(false);return true;
  };
  const removeEvent=async(id:string)=>{
    if(!canManage)return;const row=events.find(e=>e.id===id);if(!row)return;
    if(!window.confirm("Eliminar este acontecimento? As estatísticas do jogo serão atualizadas. O resultado oficial não é alterado."))return;
    const relatedAssists=row.event_type==="goal"||row.event_type==="own_goal"?events.filter(x=>["assist","shot_on_target","pass_success","big_chance_converted"].includes(x.event_type)&&x.details.goal_event_id===id):[];
    if(!queueMutation({table:"match_events",action:"delete",filters:[{column:"id",value:id}]}))return;
    for(const assist of relatedAssists)queueMutation({table:"match_events",action:"delete",filters:[{column:"id",value:assist.id}]});
    const removedIds=new Set([id,...relatedAssists.map(x=>x.id)]);
    setEvents(current=>current.filter(x=>!removedIds.has(x.id)));
    if((match.statistics_recorded===true||phaseStatus==="completed")&&isOnline&&readOfflineQueue(match.id).length===0){try{await refreshRatings();}catch(ratingError){setError("O acontecimento foi eliminado, mas não foi possível atualizar as classificações: "+(ratingError instanceof Error?ratingError.message:""));}}
  };
  const activePlayerIds=Object.values(lineupSlots).filter(Boolean);
  const dismissalEvents=events.filter(event=>event.team_side==="own"&&event.event_type==="red_card"&&event.player_id);
  const dismissedPlayerIds=new Set(dismissalEvents.map(event=>event.player_id as string));
  const onFieldDismissalCount=dismissalEvents.filter(event=>event.details.from_bench!==true).length;
  const redCardReplacementEvents=dismissalEvents.filter(event=>event.details.from_bench!==true&&typeof event.details.position_slot==="string");
  const redReplacementStatus=redCardReplacementEvents.filter(event=>!substitutions.some(row=>row.player_out_id===event.player_id)).map(event=>({event}));
  const expectedOnFieldCount=Math.max(0,5-onFieldDismissalCount);
  const benchPlayers=players.filter(p=>calledUpIds.includes(p.id)&&!activePlayerIds.includes(p.id)&&!dismissedPlayerIds.has(p.id));
  const saveLineup=async(next:Record<string,string>):Promise<boolean>=>{
    if(Object.values(next).filter(Boolean).length!==expectedOnFieldCount||new Set(Object.values(next).filter(Boolean)).size!==expectedOnFieldCount)return false;
    const slots=["GR","Fixo","Ala E","Ala D","Pivot"];
    if(Object.values(next).some(id=>dismissedPlayerIds.has(id))){setError("Uma jogadora expulsa não pode voltar a entrar no jogo.");return false;}
    if(!canPlayGoalkeeper(next.GR)){setError("Na posição de guarda-redes só pode estar a GR da equipa ou a substituta de GR selecionada.");return false;}
    if(["Fixo","Ala E","Ala D","Pivot"].some(slot=>next[slot]&&isNaturalGoalkeeper(next[slot]))){setError("Uma guarda-redes não pode ocupar posições de campo.");return false;}
    const rows=slots.filter(slot=>next[slot]).map((slot,index)=>({match_id:match.id,period,player_id:next[slot],position:slot.startsWith("Ala")?"Ala":slot,is_starting:true,created_at:new Date(Date.now()+index*1000).toISOString()}));
    const {error:delError}=await supabase.from("match_lineups").delete().eq("match_id",match.id).eq("period",period);
    if(delError){setError(delError.message);return false;}
    const {error:saveError}=await supabase.from("match_lineups").insert(rows);
    if(saveError){setError(saveError.message);return false;}
    if(match.statistics_recorded===true||phaseStatus==="completed"){try{await refreshRatings();}catch(ratingError){setError("O cinco inicial foi guardado, mas não foi possível atualizar as classificações: "+(ratingError instanceof Error?ratingError.message:""));}}
    setNotice("Cinco inicial guardado.");return true;
  };
  const startPeriod=async()=>{
    if(!canManage||saving)return;
    const selectedIds=Object.values(lineupSlots).filter(Boolean);
    if(selectedIds.length!==expectedOnFieldCount||new Set(selectedIds).size!==expectedOnFieldCount){
      setError("Seleciona "+expectedOnFieldCount+" jogadoras diferentes para iniciar a parte.");
      return;
    }
    setSaving(true);setError("");setNotice("");
    try{
      const saved=await saveLineup(lineupSlots);
      if(!saved)throw new Error("Não foi possível guardar o cinco inicial. Confirma as posições e tenta novamente.");
      if(!startingGoalkeeperId)setStartingGoalkeeperId(players.find(player=>player.id===lineupSlots.GR&&canPlayGoalkeeper(player.id))?.id??"");
      const {error:clearPositionsError}=await supabase.from("match_player_position_periods").delete().eq("match_id",match.id).eq("period",period);
      if(clearPositionsError)throw clearPositionsError;
      const positionRows=Object.entries(lineupSlots).filter(([,player_id])=>Boolean(player_id)).map(([slot,player_id])=>({match_id:match.id,player_id,period,position:slot.startsWith("Ala")?"Ala":slot,position_slot:slot,start_minute:0,start_second:0,end_minute:null,end_second:null}));
      if(positionRows.length){
        const {error:positionsError}=await supabase.from("match_player_position_periods").insert(positionRows);
        if(positionsError)throw positionsError;
      }
      const next:ClockRow={period,elapsed_seconds:0,half_duration_seconds:duration*60,regular_period_duration_seconds:duration*60,is_running:false,started_at:null,number_of_periods:numberOfPeriods,overtime_allowed:overtimeAllowed,phase_status:"live"};
      await persistClock(next);
      setLineupSlots({...lineupSlots});setOnFieldLineup({...lineupSlots});setElapsed(0);setPhaseStatus("live");
      setStartConfirm(false);
      setNotice("Registo da "+periodLabel(period)+" iniciado.");
    }catch(e){
      setError(e instanceof Error?e.message:"Não foi possível iniciar o registo. Tenta novamente.");
    }finally{
      setSaving(false);
    }
  };
  const saveAutomaticRatings=refreshRatings;
  const finishPeriod=async(choice:"continue"|"end"|"penalties"="continue")=>{
    if(!canManage||!periodConfirm)return;
    setSaving(true);setError("");
    const lastPeriod=numberOfPeriods+(overtimeAllowed?2:0);
    const startsOvertime=period===numberOfPeriods&&overtimeAllowed;
    const finalPeriod=period>=lastPeriod||(startsOvertime&&choice==="end");
    try{
const {error:closePositionError}=await supabase.from("match_player_position_periods").update({end_minute:Math.floor(elapsed/60),end_second:elapsed%60}).eq("match_id",match.id).eq("period",period).is("end_minute",null);if(closePositionError)throw closePositionError;
      if(finalPeriod){const completed={...clock,elapsed_seconds:elapsed,is_running:false,started_at:null,phase_status:"completed" as const};await persistClock(completed);const {error:statsStatusError}=await supabase.from("competition_matches").update({status:"completed",statistics_recorded:true}).eq("id",match.id);if(statsStatusError)throw statsStatusError;setPhaseStatus("completed");if(choice==="penalties"){const marker:EventRow={id:localUuid(),team_side:"own",player_id:null,event_type:"penalty_shootout_started",period:5,minute:0,second:0,details:{shootout:true},created_at:new Date().toISOString()};if(!queueMutation({table:"match_events",action:"insert",values:{...marker,match_id:match.id},onConflict:"id"}))throw new Error("Não foi possível iniciar o registo dos penáltis.");setEvents(current=>[...current,marker]);setPenaltyShootoutActive(true);}try{await saveAutomaticRatings();setNotice("Jogo terminado. Classificações individuais e coletiva calculadas.");}catch(ratingError){setError("Jogo terminado, mas não foi possível guardar as classificações automáticas. Confirma que aplicaste a migration 20261202130000_automatic_match_ratings.sql. "+(ratingError instanceof Error?ratingError.message:""));setNotice("Jogo terminado.");}setPeriodConfirm(null);setSaving(false);return;}
      const nextPeriod=period+1;
      // Guarda no período seguinte o alinhamento que terminou a parte, incluindo
      // substituições e mudanças de posição feitas durante o jogo.
      const slots=["GR","Fixo","Ala E","Ala D","Pivot"];
      const nextLineupRows=slots.filter(slot=>onFieldLineup[slot]).map((slot,index)=>({match_id:match.id,period:nextPeriod,player_id:onFieldLineup[slot],position:slot.startsWith("Ala")?"Ala":slot,is_starting:true,created_at:new Date(Date.now()+index*1000).toISOString()}));
      const {error:clearNextLineupError}=await supabase.from("match_lineups").delete().eq("match_id",match.id).eq("period",nextPeriod);
      if(clearNextLineupError)throw clearNextLineupError;
      if(nextLineupRows.length){const {error:copyLineupError}=await supabase.from("match_lineups").insert(nextLineupRows);if(copyLineupError)throw copyLineupError;}
      const next:ClockRow={period:nextPeriod,elapsed_seconds:0,half_duration_seconds:nextPeriod>numberOfPeriods?300:duration*60,regular_period_duration_seconds:clock.regular_period_duration_seconds??duration*60,is_running:false,started_at:null,number_of_periods:numberOfPeriods,overtime_allowed:overtimeAllowed,phase_status:"setup"};
      await persistClock(next);setPeriod(nextPeriod);setDuration(nextPeriod>numberOfPeriods?5:duration);setElapsed(0);setPhaseStatus("setup");setNotice(startsOvertime?"Prolongamento preparado. Define o cinco inicial.":"Intervalo concluído. Confirma ou ajusta o cinco inicial para a segunda parte.");setPeriodConfirm(null);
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
      await persistClock(next);onMatchReset();setEvents([]);setPenaltyShootoutActive(false);setPenaltyShooter("");setPenaltyGoalkeeper("");setSubstitutions([]);setLineupSlots({});setOnFieldLineup({});setPeriod(1);setElapsed(0);setDuration(20);setNumberOfPeriods(2);setOvertimeAllowed(false);setPhaseStatus("setup");setSelectedPlayer("");setGoalPlayer("");setGoalAssist("");setGoalFinish("right_foot");setGoalContext("open_play");setGoalZoneDetail("area");setGoalOwnGoal(false);setPendingAction(null);setGoalModal(false);setCardModal(false);setCardType("yellow_card");setCardPlayer("");setSubOut("");setSubIn("");setStartingGoalkeeperId("");setDragSlot(null);setShowHistory(false);setLiveTab("record");setNotice("Registo ao vivo reiniciado. Resultado, convocatória e capitãs mantidos.");
    }catch(e){const detail=e&&typeof e==="object"&&"message" in e?String((e as {message?:unknown}).message??""):e instanceof Error?e.message:"";setError(detail?`Falha ao ${resetStep}: ${detail}`:`Não foi possível ${resetStep}.`);}
    setSaving(false);
  };
  const isDismissed=(id:string)=>events.some(event=>event.team_side==="own"&&event.event_type==="red_card"&&event.player_id===id);
  const isAdvancedGoalkeeper=(id:string)=>Boolean(id&&id===advancedGoalkeeperId);
  const isNaturalGoalkeeper=(id:string)=>{const positions=players.find(player=>player.id===id)?.positions??[];return positions.some(position=>["GR","Guarda-Redes","Guarda-redes","Guarda Redes"].includes(position));};
  const canPlayGoalkeeper=(id:string)=>Boolean(id&&!isDismissed(id)&&(isNaturalGoalkeeper(id)||id===emergencyGoalkeeperReplacementId||isAdvancedGoalkeeper(id)));
  const canPlayPosition=(id:string,slot:string)=>slot==="GR"?canPlayGoalkeeper(id):!isNaturalGoalkeeper(id);
  const setLineupSlot=(slot:string,id:string)=>{
    if(id&&!canPlayPosition(id,slot)){setNotice(slot==="GR"?"Na posição de guarda-redes só pode estar a GR da equipa ou a substituta de GR selecionada.":"Uma guarda-redes não pode ocupar posições de campo.");return;}
    if(id&&isDismissed(id)){setNotice("Uma jogadora expulsa não pode voltar a entrar no jogo.");return;}
    const next={...lineupSlots};
    Object.keys(next).forEach(key=>{if(next[key]===id)delete next[key];});
    if(id)next[slot]=id;else delete next[slot];
    if(Object.values(next).filter(Boolean).length>expectedOnFieldCount){setNotice("A equipa está reduzida a "+expectedOnFieldCount+" jogadoras devido às expulsões.");return;}
    setLineupSlots(next);if(historyEditing){setOnFieldLineup(next);if(Object.values(next).filter(Boolean).length===expectedOnFieldCount)void saveLineup(next);}
  };
  const swapLineupSlots=async(target:string)=>{
    if(!dragSlot||dragSlot===target)return;
    const next={...lineupSlots},a=next[dragSlot],b=next[target];
    if((a&&isDismissed(a))||(b&&isDismissed(b))){setNotice("Uma jogadora expulsa não pode voltar a entrar no jogo.");setDragSlot(null);return;}
    if(a&&!canPlayPosition(a,target)){setNotice(target==="GR"?"Na posição de guarda-redes só pode estar a GR da equipa ou a substituta de GR selecionada.":"Uma guarda-redes não pode ocupar posições de campo.");setDragSlot(null);return;}
    if(b&&!canPlayPosition(b,dragSlot)){setNotice(dragSlot==="GR"?"Na posição de guarda-redes só pode estar a GR da equipa ou a substituta de GR selecionada.":"Uma guarda-redes não pode ocupar posições de campo.");setDragSlot(null);return;}
    if(b)next[dragSlot]=b;else delete next[dragSlot];if(a)next[target]=a;else delete next[target];
    if(phaseStatus==="live"){
      setSaving(true);const minute=Math.floor(elapsed/60),second=elapsed%60;
      for(const playerId of [a,b].filter(Boolean) as string[]){const {error:e}=await supabase.from("match_player_position_periods").update({end_minute:minute,end_second:second}).eq("match_id",match.id).eq("period",period).eq("player_id",playerId).is("end_minute",null);if(e){setError(e.message);setSaving(false);setDragSlot(null);return;}}
      const rows=[{player_id:a,slot:target},{player_id:b,slot:dragSlot}].filter(row=>row.player_id).map(row=>({match_id:match.id,period,player_id:row.player_id!,position:row.slot.startsWith("Ala")?"Ala":row.slot,position_slot:row.slot,start_minute:minute,start_second:second,end_minute:null,end_second:null}));
      if(rows.length){const {error:e}=await supabase.from("match_player_position_periods").insert(rows);if(e){setError(e.message);setSaving(false);setDragSlot(null);return;}}
      if(match.statistics_recorded===true){try{await refreshRatings();}catch(ratingError){setError("A posição foi atualizada, mas não foi possível recalcular as classificações: "+(ratingError instanceof Error?ratingError.message:""));}}
      setSaving(false);
    }else await saveLineup(next);
    setLineupSlots(next);setOnFieldLineup(next);setDragSlot(null);
  };
  const finishAction=async(success:boolean)=>{
    if(!pendingAction||!selectedPlayer)return;
    await record(success?pendingAction.success:pendingAction.failure,selectedPlayer);
    setPendingAction(null);
  };
  const submitShot=async(type:"shot_on_target"|"shot_post"|"shot_off_target"|"shot_blocked")=>{
    if(!shotPlayer)return;
    const saved=await record(type,shotPlayer);
    if(saved){setShotModal(false);setShotPlayer("");}
  };
  const submitBigChance=async(converted:boolean)=>{
    if(!bigChancePlayer)return;
    const saved=await record(converted?"big_chance_converted":"big_chance_missed",bigChancePlayer);
    if(saved){setBigChanceModal(false);setBigChancePlayer("");}
  };
  const dismissPlayer=async(playerId:string)=>{
    const slot=Object.keys(lineupSlots).find(key=>lineupSlots[key]===playerId);
    if(!slot)return;
    const minute=Math.floor(elapsed/60),second=elapsed%60;
    queueMutation({table:"match_player_position_periods",action:"update",values:{end_minute:minute,end_second:second},filters:[{column:"match_id",value:match.id},{column:"period",value:String(period)},{column:"player_id",value:playerId},{column:"end_minute",operator:"is",value:null}]});
    setLineupSlots(current=>{const next={...current};delete next[slot];return next;});
    setOnFieldLineup(current=>{const next={...current};delete next[slot];return next;});
    setNotice("Jogadora expulsa. A equipa fica a jogar com menos uma e a atleta não pode voltar a entrar.");
  };
  const submitCard=async()=>{
    if(!cardPlayer||saving)return;
    if(isDismissed(cardPlayer)){setNotice("Esta jogadora foi expulsa e já não pode voltar a entrar.");return;}
    const fromBench=!activePlayerIds.includes(cardPlayer);
    if(cardType==="yellow_card"&&events.filter(event=>event.player_id===cardPlayer&&event.event_type==="yellow_card").length>=1){
      const dismissedSlot=Object.keys(lineupSlots).find(key=>lineupSlots[key]===cardPlayer)??null;
      const yellowSaved=await record("yellow_card",cardPlayer,"own",{from_bench:fromBench,second_yellow:true});
      if(!yellowSaved)return;
      const redSaved=await record("red_card",cardPlayer,"own",{from_bench:fromBench,automatic_second_yellow:true,position_slot:dismissedSlot});
      if(!redSaved)return;
      await dismissPlayer(cardPlayer);
      setNotice("Segundo amarelo: vermelho automático. A equipa fica com menos uma jogadora.");
    }else{
      const dismissedSlot=Object.keys(lineupSlots).find(key=>lineupSlots[key]===cardPlayer)??null;
      const saved=await record(cardType,cardPlayer,"own",{from_bench:fromBench,position_slot:dismissedSlot});if(!saved)return;
      if(cardType==="red_card")await dismissPlayer(cardPlayer);
    }
    setCardModal(false);setCardPlayer("");setCardType("yellow_card");
  };
  const submitConcededGoal=async()=>{
    if(!concededGoalKeeper)return;
    if(concededOwnGoal&&!concededOwnGoalPlayer){setError("Identifica a jogadora responsável pelo autogolo.");return;}
    if(concededOwnGoal){
      const ownGoalSaved=await record("own_goal",concededOwnGoalPlayer,"own",{goal_zone:concededGoalZone,finishing:concededGoalFinish,goal_kind:concededGoalContext,conceded_goal:true});
      if(!ownGoalSaved)return;
    }
    const saved=await record("keeper_goal_conceded",concededGoalKeeper,"own",{goal_zone:concededGoalZone,finishing:concededGoalFinish,goal_kind:concededGoalContext,own_goal:concededOwnGoal,own_goal_player_id:concededOwnGoal?concededOwnGoalPlayer:null});
    if(saved){setConcededGoalModal(false);setConcededGoalKeeper("");setConcededOwnGoal(false);setConcededOwnGoalPlayer("");}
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
  const opponentEvents=events.filter(e=>e.team_side==="opponent");
  const count=(rows:EventRow[],types:string[])=>rows.filter(e=>types.includes(e.event_type)).length;
  const statsGroups=[
    {label:"Passes (certos + errados)",types:["pass_success","pass_failed"]},
    {label:"Dribles (eficazes + falhados)",types:["dribble_success","dribble_failed"]},
    {label:"Remates (enquadrados, fora, poste e bloqueados)",types:["shot_on_target","shot_off_target","shot_post","shot_blocked"]},
    {label:"Grandes oportunidades (aproveitadas + perdidas)",types:["big_chance_converted","big_chance_missed"]},
    {label:"Recuperações",types:["recovery"]},{label:"Antecipações, desarmes e interceções",types:["anticipation","tackle","interception"]},
    {label:"Perdas de bola",types:["turnover"]},{label:"Erros que originaram golos",types:["error_causing_goal"]},
    {label:"Faltas (cometidas + sofridas)",types:["foul_committed","foul_suffered"]},
    {label:"Foras, cantos e livres da equipa",types:["team_kick_in","team_corner","team_free_kick"]},
    {label:"Disciplina (amarelos + vermelhos)",types:["yellow_card","red_card"]},
    {label:"Produção ofensiva (golos, autogolos e assistências)",types:["goal","own_goal","assist"]},
    {label:"Guarda-redes (defesas, reposições, saídas e golos sofridos)",types:KEEPER_ACTIONS.flatMap(g=>g.items.map(item=>item[0])).concat("keeper_goal_conceded")}
  ];
  const statValue=(rows:EventRow[],types:string[])=>count(rows,types);
  const totalSubstitutions=substitutions.length;
  const substitutionsByPosition=["GR","Fixo","Ala E","Ala D","Pivot"].map(position=>({position,total:substitutions.filter(row=>row.position_slot===position).length}));
  const selectedSubstitutions=substitutions.filter(row=>row.player_in_id===selectedStatsPlayer||row.player_out_id===selectedStatsPlayer);
  const actionRows=[...FIELD_ACTIONS,...KEEPER_ACTIONS].flatMap(group=>group.items.map(([type,label])=>({type,label}))).concat([{type:"error_causing_goal",label:"Erro que originou golo"},{type:"own_goal",label:"Autogolo"},{type:"assist",label:"Assistência"},{type:"big_chance_converted",label:"Grande oportunidade aproveitada"},{type:"keeper_goal_conceded",label:"Golo sofrido pela GR"}]);
  const maxActionCount=Math.max(1,...actionRows.map(row=>statValue(ownEvents,[row.type])));
  const selectedStatsAthlete=players.find(player=>player.id===selectedStatsPlayer);
  const selectedStatsRating=savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete?.id);
  const selectedStatsAthleteEvents=selectedStatsPlayer?ownEvents.filter(event=>event.player_id===selectedStatsPlayer):[];
  const selectedStatsIsGoalkeeper=selectedStatsAthlete?.positions?.[0]==="GR";
  const goalkeeperStatsTypes=[...KEEPER_ACTIONS.flatMap(group=>group.items.map(([type])=>type)),"keeper_goal_conceded","pass_success","pass_failed","goal","own_goal","assist","foul_committed","foul_suffered","error_causing_goal"];
  const visibleIndividualStatsGroups=selectedStatsIsGoalkeeper?statsGroups.filter(group=>group.label.startsWith("Passes")||group.label.startsWith("Faltas")||group.label.startsWith("Produção ofensiva")||group.label.startsWith("Guarda-redes")):statsGroups.filter(group=>!group.label.startsWith("Guarda-redes"));
  const visibleIndividualActionRows=actionRows.filter(row=>selectedStatsIsGoalkeeper?goalkeeperStatsTypes.includes(row.type):!row.type.startsWith("keeper_"));
  const successRate=(rows:EventRow[],success:string[],failure:string[]):number|null=>{const total=count(rows,[...success,...failure]);return total?Math.round(count(rows,success)/total*100):null;};
  const rateText=(rows:EventRow[],success:string[],failure:string[])=>{const total=count(rows,[...success,...failure]);return total?count(rows,success)+"/"+total:"—";};
  const displayRate=(rate:number|null)=>rate===null?"—":rate+"%";
  const pairedRate=(rows:EventRow[],type:string)=>{
    const pairs:Record<string,string[]>={pass_success:["pass_success","pass_failed"],pass_failed:["pass_success","pass_failed"],dribble_success:["dribble_success","dribble_failed"],dribble_failed:["dribble_success","dribble_failed"],shot_on_target:["shot_on_target","shot_off_target","shot_post","shot_blocked"],shot_off_target:["shot_on_target","shot_off_target","shot_post","shot_blocked"],shot_post:["shot_on_target","shot_off_target","shot_post","shot_blocked"],shot_blocked:["shot_on_target","shot_off_target","shot_post","shot_blocked"],keeper_distribution_success:["keeper_distribution_success","keeper_distribution_failed"],keeper_distribution_failed:["keeper_distribution_success","keeper_distribution_failed"],keeper_exit_success:["keeper_exit_success","keeper_exit_failed"],keeper_exit_failed:["keeper_exit_success","keeper_exit_failed"],keeper_foot_play_success:["keeper_foot_play_success","keeper_foot_play_failed"],keeper_foot_play_failed:["keeper_foot_play_success","keeper_foot_play_failed"]};
    const denominator=pairs[type];
    return denominator?Math.round(count(rows,[type])/count(rows,denominator)*100):null;
  };
  const mins=fmt(elapsed);
  const periodLabel=(value:number)=>value<=numberOfPeriods?(value===1?"1.ª parte":value===2?"2.ª parte":value+".ª parte"):(value===numberOfPeriods+1?"Prolongamento 1":"Prolongamento 2");
  const recent=[...events].reverse().slice(0,8);
  return <main className="match-live-screen match-live-pro">
    <header className="match-live-topbar"><button type="button" className="match-live-back" onClick={onBack}>← Ficha do jogo</button><div className="match-live-topbar-right"><span className="match-live-status"><i/> {!isOnline?"SEM LIGAÇÃO":clock.is_running?"CRONÓMETRO ATIVO":"CENTRO DE JOGO"}</span>{phaseStatus==="live"&&<button type="button" className="match-live-history-toggle" onClick={()=>setShowHistory(v=>!v)}>{showHistory?"Ocultar registo":"Registo de eventos"} · {events.length}</button>}</div></header>
    <section className="match-live-scoreboard match-live-scoreboard-pro">
      <div className="match-live-team"><span className="match-live-team-label">{match.home_is_own_team?"NOSSA EQUIPA":"ADVERSÁRIO"}</span><strong>{homeName}</strong></div>
      <div className="match-live-score"><strong>{score.home===null||score.away===null?"VS":<>{score.home} <small>–</small> {score.away}</>}</strong><span>{periodLabel(period)}</span></div>
      <div className="match-live-team match-live-team-away"><span className="match-live-team-label">{match.home_is_own_team?"ADVERSÁRIO":"NOSSA EQUIPA"}</span><strong>{awayName}</strong></div>
    </section>
    {!isOnline&&<div className="match-live-offline-banner is-offline" role="status"><span className="match-live-offline-indicator"/><div><strong>Modo offline ativo</strong><small>Os acontecimentos e o cronómetro ficam guardados neste dispositivo até a ligação regressar.</small></div><b>{pendingOperations.length} pendentes</b></div>}
    {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<div className="match-live-notice-toast" role="status" aria-live="polite"><span aria-hidden="true">✓</span>{notice}</div>}
    {clockLoading?<div className="match-live-empty">A carregar dados do encontro…</div>:phaseStatus==="setup"?<section className="match-live-setup-panel match-live-prekickoff">
        <header className="match-live-setup-hero">
          <div className="match-live-setup-hero-copy">
            <span className="match-live-setup-kicker">{match.status==="completed"&&!match.statistics_recorded?"REGISTO ESTATÍSTICO EM FALTA":period===1?"PREPARAÇÃO DO JOGO":"PREPARAÇÃO DO PERÍODO"}</span>
            <h2>{match.status==="completed"&&!match.statistics_recorded?"Registar o jogo":period===1?"Antes do apito inicial":"Preparar "+periodLabel(period)}</h2>
            <p>{match.status==="completed"&&!match.statistics_recorded?"O resultado oficial já está concluído e mantém-se bloqueado. Regista agora as ações, alinhamentos e estatísticas como num jogo em curso.":" "+(period===1?"Define os parâmetros do encontro e confirma o cinco inicial antes de iniciar o registo.":"O intervalo terminou. O cinco inicial anterior foi mantido; podes fazer alterações antes de começar a segunda parte.")}</p>
          </div>
          <span className="match-live-setup-status"><i/>{match.status==="completed"&&!match.statistics_recorded?"À ESPERA DE REGISTO":period===1?"POR INICIAR":"INTERVALO"}</span>
        </header>
        {period===2&&numberOfPeriods===2&&<section className="match-live-halftime-summary"><div className="match-live-halftime-heading"><span className="match-live-setup-kicker">INTERVALO</span><h2>Primeira parte concluída</h2><p>Revê o resultado e prepara a equipa para a segunda parte.</p></div><div className="match-live-halftime-score"><div><span>{homeName}</span><strong>{score.home??"—"}</strong></div><b>–</b><div><span>{awayName}</span><strong>{score.away??"—"}</strong></div></div><div className="match-live-halftime-stats"><div><strong>{count(ownEvents.filter(event=>event.period===1),["goal","own_goal"])}</strong><span>Golos da equipa</span></div><div><strong>{count(ownEvents.filter(event=>event.period===1),["shot_on_target","shot_off_target","shot_post","shot_blocked"])}</strong><span>Remates</span></div><div><strong>{count(ownEvents.filter(event=>event.period===1),["recovery"])}</strong><span>Recuperações</span></div></div><p className="match-live-halftime-note">O cinco inicial da primeira parte foi mantido. Podes alterar qualquer posição antes de confirmar.</p></section>}
        {period===1&&<section className="match-live-setup-section">
          <div className="match-live-setup-section-heading"><div><span>01</span><div><h3>Configuração do encontro</h3><p>Define o formato e a duração do jogo.</p></div></div></div>
          <div className="match-live-setup-config">
            <label><span>Duração de cada parte</span><div className="match-live-setup-input-wrap"><input type="number" min="1" max="60" value={duration} onChange={e=>setDuration(Math.max(1,Math.min(60,Number(e.target.value)||1)))}/><small>minutos</small></div></label>
            <label><span>Número de partes</span><select value={numberOfPeriods} onChange={e=>{const n=Number(e.target.value);setNumberOfPeriods(n);if(n!==2)setOvertimeAllowed(false);}}><option value={2}>2 partes</option><option value={4}>4 partes</option></select></label>
            <label className={numberOfPeriods!==2?"match-live-setup-overtime is-disabled":"match-live-setup-overtime"}><input type="checkbox" checked={overtimeAllowed} disabled={numberOfPeriods!==2} onChange={e=>setOvertimeAllowed(e.target.checked)}/><span><strong>Permitir prolongamento</strong><small>Dois períodos adicionais, se necessário.</small></span><i>{overtimeAllowed?"Ativo":"Opcional"}</i></label>
          </div>
        </section>}
        <section className="match-live-setup-section match-live-setup-lineup">
          <div className="match-live-setup-section-heading"><div><span>{period===1?"02":"01"}</span><div><h3>Cinco inicial</h3><p>Escolhe uma atleta para cada posição em campo.</p></div></div><strong className="match-live-setup-counter">{Object.values(lineupSlots).filter(Boolean).length}<small> / {expectedOnFieldCount}</small></strong></div>
          <div className="match-live-setup-progress"><span style={{width:(Object.values(lineupSlots).filter(Boolean).length/Math.max(1,expectedOnFieldCount)*100)+"%"}}/></div>
          <div className="match-live-lineup-grid">{["GR","Fixo","Ala E","Ala D","Pivot"].map((slot,index)=><label className={lineupSlots[slot]?"match-live-player-bar is-filled":"match-live-player-bar"} key={slot}><span className="match-live-slot-number">0{index+1}</span><span className="match-live-slot-name">{slot==="Ala E"?"Ala esquerda":slot==="Ala D"?"Ala direita":slot==="GR"?"Guarda-redes":slot}</span><select value={lineupSlots[slot]??""} onChange={e=>setLineupSlot(slot,e.target.value)} disabled={!canManage||saving||!isOnline}><option value="">Selecionar atleta</option>{players.filter(p=>calledUpIds.includes(p.id)&&!dismissedPlayerIds.has(p.id)&&(!activePlayerIds.includes(p.id)||p.id===lineupSlots[slot])&&(slot==="GR"?canPlayGoalkeeper(p.id):!isNaturalGoalkeeper(p.id))).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}</div>
          <p className="match-live-setup-footnote"><span>ⓘ</span> {expectedOnFieldCount===5?(period===1?"O jogo só começa quando as cinco posições estiverem preenchidas.":"Confirma o cinco inicial para iniciar a segunda parte. Podes manter ou alterar as posições."):"A equipa foi reduzida pelas expulsões. Seleciona apenas "+expectedOnFieldCount+" jogadoras para retomar."}</p>
        </section>
        <footer className="match-live-setup-footer">
          <button type="button" className="match-live-start match-live-setup-cta" disabled={!canManage||saving||Object.values(lineupSlots).filter(Boolean).length!==expectedOnFieldCount||new Set(Object.values(lineupSlots).filter(Boolean)).size!==expectedOnFieldCount} onClick={()=>{if(period>1)setStartConfirm(true);else void startPeriod();}}><span>{saving?"A guardar…":"Iniciar registo estatístico"}</span><b>→</b></button>
          <button type="button" className="match-live-reset" onClick={()=>resetMatch()} disabled={!canManage||saving}>Reiniciar</button>
        </footer>
      </section>:phaseStatus==="completed"?<section className="match-live-setup-panel"><span className="eyebrow">JOGO TERMINADO</span><h2>Registo concluído</h2><p>As estatísticas ficam guardadas. Podes acrescentar ou corrigir dados deste encontro sem apagar o registo existente.</p><div className="match-live-reset-actions">{canManage&&<button type="button" className="match-live-reset-confirm" onClick={()=>{setHistoryEditing(true);setPhaseStatus("live");setLiveTab("record");setShowHistory(true);}} disabled={saving||!isOnline}>Editar registo histórico</button>}<button type="button" className="match-live-reset" onClick={()=>void resetMatch()} disabled={!canManage||saving}>Reiniciar jogo</button></div>{penaltyShootoutActive&&<section className="match-live-penalty-panel"><span className="eyebrow">DESEMPATE · GRANDES PENALIDADES</span><h2>Série de penáltis</h2><div className="match-live-penalty-score"><strong>{events.filter(e=>e.period===5&&e.team_side==="own"&&e.event_type==="penalty_goal").length}</strong><span>—</span><strong>{events.filter(e=>e.period===5&&e.team_side==="opponent"&&e.event_type==="penalty_goal").length}</strong></div><div className="match-live-penalty-entry"><label>Equipa que bate<select value={penaltyTeam} onChange={e=>setPenaltyTeam(e.target.value as "own"|"opponent")}><option value="own">A nossa equipa</option><option value="opponent">Adversário</option></select></label>{penaltyTeam==="own"?<label>Marcadora<select value={penaltyShooter} onChange={e=>setPenaltyShooter(e.target.value)}><option value="">Selecionar jogadora</option>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>:<label>Guarda-redes que enfrentou<select value={penaltyGoalkeeper} onChange={e=>setPenaltyGoalkeeper(e.target.value)}><option value="">Selecionar guarda-redes</option>{players.filter(p=>canPlayGoalkeeper(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}<label>Resultado<select value={penaltyOutcome} onChange={e=>setPenaltyOutcome(e.target.value as "goal"|"saved"|"post"|"wide")}><option value="goal">Golo</option><option value="saved">Defesa</option><option value="post">Ao poste</option><option value="wide">Fora</option></select></label><button type="button" className="match-live-goal-submit" disabled={!canManage||saving||(penaltyTeam==="own"?!penaltyShooter:!penaltyGoalkeeper)} onClick={async()=>{const type=penaltyOutcome==="goal"?"penalty_goal":penaltyOutcome==="saved"?"penalty_saved":penaltyOutcome==="post"?"penalty_post":"penalty_wide";const details={shootout:true,goalkeeper_id:penaltyTeam==="opponent"?penaltyGoalkeeper:null,shooter_id:penaltyTeam==="own"?penaltyShooter:null,outcome:penaltyOutcome};const ok=await record(type,penaltyTeam==="own"?penaltyShooter:null,penaltyTeam,details,5);if(ok){setPenaltyShooter("");setPenaltyGoalkeeper("");setNotice("Penálti registado.");}}}>Registar penálti</button></div><div className="match-live-penalty-history">{events.filter(e=>e.period===5&&String(e.event_type).startsWith("penalty_")&&e.event_type!=="penalty_shootout_started").map((e,i)=><article key={e.id}><span>{i+1}.</span><strong>{e.team_side==="own"?(playerMap.get(e.player_id??"")??"Marcadora"):"Adversário"}</strong><span>{e.event_type==="penalty_goal"?"Golo":e.event_type==="penalty_saved"?"Defesa":e.event_type==="penalty_post"?"Poste":"Fora"}</span>{e.team_side==="opponent"&&<small>GR: {playerMap.get(String(e.details.goalkeeper_id??""))??"—"}</small>}{canManage&&<button type="button" onClick={()=>void removeEvent(e.id)}>Anular</button>}</article>)}</div></section>}</section>:<>
      <nav className="match-live-tabs"><div className="match-live-tab-buttons"><button type="button" className={liveTab==="record"?"is-active":""} onClick={()=>setLiveTab("record")}>Registo</button><button type="button" className={liveTab==="stats"?"is-active":""} onClick={()=>setLiveTab("stats")}>Estatísticas</button></div>{canManage&&!historyEditing&&<button type="button" className="match-live-finish-period" onClick={()=>setPeriodConfirm(period>=numberOfPeriods+(overtimeAllowed?2:0)?"final":period===numberOfPeriods&&overtimeAllowed?"overtime":"next")} disabled={saving||!isOnline}>{period>=numberOfPeriods+(overtimeAllowed?2:0)?"Terminar jogo":"Terminar "+periodLabel(period)}</button>}{historyEditing&&<button type="button" className="match-live-finish-period" onClick={()=>void finishHistoricalEditing()} disabled={saving||!isOnline}>{saving?"A guardar…":"Guardar edição histórica"}</button>}</nav>
      {liveTab==="record"?<>
        {(phaseStatus!=="live"||historyEditing)&&(<section className="match-live-lineup-panel"><div className="match-live-panel-heading"><div><span className="eyebrow">CINCO INICIAL</span><h2>Jogadoras em campo</h2></div><span>{activePlayerIds.length}/5</span></div>
          <div className="match-live-lineup-grid">{["GR","Fixo","Ala E","Ala D","Pivot"].map(slot=><label className="match-live-player-bar" key={slot}><span>{slot==="Ala E"?"Ala esquerda":slot==="Ala D"?"Ala direita":slot}</span><select value={lineupSlots[slot]??""} onChange={e=>setLineupSlot(slot,e.target.value)} disabled={!canManage||!isOnline}><option value="">Escolher atleta</option>{players.filter(p=>calledUpIds.includes(p.id)&&(!activePlayerIds.includes(p.id)||p.id===lineupSlots[slot])&&(slot==="GR"?canPlayGoalkeeper(p.id):!isNaturalGoalkeeper(p.id))).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}</div>
          <p className="match-live-hint">Define o cinco inicial. Durante o jogo, arrasta as barras das jogadoras para trocar posições.</p>
        </section>
        )}

        <div className="match-live-record-layout">
        {historyEditing&&<section className="match-live-setup-panel match-live-history-time-editor"><div className="match-live-panel-heading"><div><span className="eyebrow">REGISTO HISTÓRICO</span><h2>Momento do acontecimento</h2></div></div><div className="match-live-setup-config"><label><span>Período</span><select value={period} onChange={e=>setPeriod(Number(e.target.value))}>{Array.from({length:numberOfPeriods+(overtimeAllowed?2:0)},(_,index)=>index+1).map(value=><option key={value} value={value}>{periodLabel(value)}</option>)}</select></label><label><span>Minuto</span><input type="number" min="0" max="60" value={Math.floor(elapsed/60)} onChange={e=>setElapsed(Math.max(0,Math.min(3600,Number(e.target.value||0)*60+(elapsed%60))))}/></label><label><span>Segundo</span><input type="number" min="0" max="59" value={elapsed%60} onChange={e=>setElapsed(Math.floor(elapsed/60)*60+Math.max(0,Math.min(59,Number(e.target.value||0))))}/></label><label><span>Duração de cada parte (min)</span><input type="number" min="1" max="60" value={duration} onChange={e=>setDuration(Math.max(1,Math.min(60,Number(e.target.value)||1)))}/></label></div><p className="match-live-hint">Escolhe o período e o minuto antes de registar cada ação. A duração indicada será usada no cálculo dos minutos jogados.</p></section>}
        
        <section className="match-live-actions-panel"><div className="match-live-panel-heading"><div><span className="eyebrow">REGISTO RÁPIDO</span><h2>Ações em campo</h2></div><div className="match-live-actions-heading-tools"><button type="button" className="match-live-global-goal" title="Registar golo da equipa" aria-label="Registar golo da equipa" disabled={!canManage||saving} onClick={()=>{setGoalPlayer("");setGoalAssist("");setGoalModal(true);}}><ActionIcon name="goal"/><span>Golo</span></button>{redReplacementStatus[0]&&<button type="button" className="match-live-global-replacement" disabled={!canManage||saving} onClick={()=>{setRedReplacementEvent(redReplacementStatus[0].event);setRedReplacementPlayer("");}}><span>↗</span><span>Colocar substituta</span></button>}<span className="match-live-event-time">{mins}</span></div></div>
          <p className="match-live-position-swap-hint">{dragSlot?"Agora seleciona a jogadora com quem queres trocar de posição.":"Para trocar duas posições, seleciona o ícone ⠿ junto à primeira jogadora e depois o da segunda."}</p>
          <div className="match-live-player-action-list">
          {["GR","Fixo","Ala E","Ala D","Pivot"].map(slot=>{const id=onFieldLineup[slot];const name=playerMap.get(id??"");const actionDefinitions:Array<{label:string;icon:ActionIconName;directType?:string;modal?:"shot"|"bigChance"|"defensiveActions";success?:string;failure?:string;successLabel?:string;failureLabel?:string}>=slot==="GR"&&!isAdvancedGoalkeeper(id)?[
              {label:"Passe",icon:"pass",success:"pass_success",failure:"pass_failed",successLabel:"Certo",failureLabel:"Errado"},
              {label:"Falta",icon:"foul",success:"foul_suffered",failure:"foul_committed",successLabel:"Sofrida",failureLabel:"Cometida"},
              {label:"Erros que originaram golos",icon:"turnover",directType:"error_causing_goal"}
            ]:[
              {label:"Passe",icon:"pass",success:"pass_success",failure:"pass_failed",successLabel:"Certo",failureLabel:"Errado"},
              {label:"Drible",icon:"dribble",success:"dribble_success",failure:"dribble_failed",successLabel:"Eficaz",failureLabel:"Falhado"},
              {label:"Remate",icon:"shot",modal:"shot"},
              {label:"Recuperação",icon:"recovery",directType:"recovery"},
              {label:"Ações defensivas",icon:"interception",modal:"defensiveActions"},
              {label:"Perda de bola",icon:"turnover",directType:"turnover"},
              {label:"Erros que originaram golos",icon:"turnover",directType:"error_causing_goal"},
              {label:"Falta",icon:"foul",success:"foul_suffered",failure:"foul_committed",successLabel:"Sofrida",failureLabel:"Cometida"},
              {label:"Grande oportunidade",icon:"target",modal:"bigChance"}
            ];return id?<article className={dragSlot===slot?"match-live-action-player is-dragging":"match-live-action-player"} key={slot}>
            <div className="match-live-action-player-head"><button type="button" className="match-live-drag-grip" aria-label={dragSlot===slot?"Cancelar seleção de posição":"Selecionar para trocar de posição"} title={dragSlot===slot?"Cancelar":"Selecionar para trocar de posição"} disabled={!canManage||saving||!isOnline} onClick={()=>{if(dragSlot===slot){setDragSlot(null);return;}if(dragSlot){void swapLineupSlots(slot);return;}setDragSlot(slot);}}>⠿</button>{players.find(p=>p.id===id)?.photoUrl?<img className="match-live-player-avatar" src={players.find(p=>p.id===id)?.photoUrl} alt={`Fotografia de ${name}`}/>:<span className="match-live-player-avatar match-live-player-avatar-fallback" aria-label={`Sem fotografia de ${name}`}>{name?.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<div><strong>{name}</strong><span>{slot==="Ala E"?"Ala esquerda":slot==="Ala D"?"Ala direita":slot}</span></div></div>
            <div className="match-live-action-balls">
              {slot==="GR"&&!isAdvancedGoalkeeper(id)&&<div className="match-live-keeper-actions-row">{KEEPER_ACTIONS.map(group=><div className="match-live-action-choice match-live-keeper-choice" key={group.group}>
                <button type="button" className="match-live-action-ball" title={group.group} aria-label={group.group} disabled={!canManage||saving} onClick={()=>setKeeperModal({group,playerId:id})}><span><ActionIcon name={group.group==="Defesas"?"keeper":group.group==="Grande oportunidade"?"target":group.group==="Reposições"?"distribution":group.group==="Saídas"?"exit":"foot"}/></span></button><small>{group.group}</small>
              </div>)}<div className="match-live-action-choice match-live-keeper-choice"><button type="button" className="match-live-action-ball" title="Golo sofrido" aria-label="Registar golo sofrido" disabled={!canManage||saving} onClick={()=>{setConcededGoalKeeper(id);setConcededGoalModal(true);}}><ActionIcon name="goal"/></button><small>Golo sofrido</small></div></div>}
              <div className="match-live-action-balls">{actionDefinitions.map(a=><div className="match-live-action-choice" key={a.label}>
                <button type="button" className={pendingAction?.label===a.label&&selectedPlayer===id?"match-live-action-ball is-selected":"match-live-action-ball"} title={a.label} aria-label={a.label} disabled={!canManage||saving} onClick={()=>{
                  if(a.directType){void record(a.directType,id);return;}
                  if(a.modal==="shot"){setShotPlayer(id);setShotModal(true);return;}
                  if(a.modal==="bigChance"){setBigChancePlayer(id);setBigChanceModal(true);return;}
                  if(a.modal==="defensiveActions"){setDefensiveActionModal(id);return;}
                  setSelectedPlayer(id);setPendingAction(pendingAction?.label===a.label&&selectedPlayer===id?null:{label:a.label,success:a.success!,failure:a.failure!,successLabel:a.successLabel!,failureLabel:a.failureLabel!});
                }}><ActionIcon name={a.icon}/></button><small>{a.label}</small>
              </div>)}</div>
              <div className="match-live-action-choice"><button type="button" className="match-live-action-ball match-live-sub-button" title="Substituir" aria-label="Substituir" disabled={!isOnline} onClick={()=>{if(isOnline){setSubOut(id);setSubIn("");}}}><ActionIcon name="substitute"/></button><small>Trocar</small></div>
            </div></article>:null})}
          </div>
        </section>
        <aside className="match-live-possession-panel match-live-clock-panel" aria-label="Gestão do cronómetro"><div className="match-live-possession-heading"><span>GESTÃO DO JOGO</span><small>Tempo oficial do encontro</small></div><div className="match-live-side-clock"><div><span>CRONÓMETRO · {periodLabel(period)}</span><strong>{mins}</strong><small>{clock.is_running?"A CONTAR":"PARADO"}</small></div>{canManage&&<button type="button" className={clock.is_running?"match-live-stop":"match-live-start"} onClick={()=>void toggleClock()}>{clock.is_running?"Pausar":"Iniciar relógio"}</button>}{canManage&&<button type="button" className="match-live-reset" onClick={()=>void resetMatch()} disabled={saving||!isOnline}>Reiniciar</button>}</div><div className="match-live-team-restarts" aria-label="Registo de bolas paradas da equipa"><button type="button" onClick={()=>void record("team_kick_in",null)} disabled={!canManage||saving} aria-label="Registar fora"><span className="match-live-restart-symbol">↗</span><span>Foras</span></button><button type="button" onClick={()=>void record("team_corner",null)} disabled={!canManage||saving} aria-label="Registar canto"><span className="match-live-restart-symbol">⌁</span><span>Cantos</span></button><button type="button" onClick={()=>void record("team_free_kick",null)} disabled={!canManage||saving} aria-label="Registar livre"><span className="match-live-restart-symbol">⚑</span><span>Livres</span></button></div><div className="match-live-opponent-shots" aria-label="Remates da equipa adversária"><span>Remates da equipa adversária</span><button type="button" onClick={()=>void record("opponent_shot",null,"opponent")} disabled={!canManage||saving} aria-label="Registar remate adversário"><span className="match-live-restart-symbol">◉</span><small>+ Remate</small></button></div></aside>
        </div>
      </>:<section className="match-live-statistics-panel">
<div className="match-live-panel-heading"><div><span className="eyebrow">ANÁLISE COMPLETA · JOGO AO VIVO</span><h2>Estatísticas do encontro</h2><p className="match-live-hint">Todas as ações da nossa equipa, organizadas por categoria e atleta.</p></div><span className="match-live-event-time">{ownEvents.length} ações</span></div>
<div className="match-live-stat-kpis"><article><span>Golos marcados</span><strong>{statValue(ownEvents,["goal","own_goal"])}</strong></article><article><span>Passes certos / tentados</span><strong>{rateText(ownEvents,["pass_success"],["pass_failed"])}</strong></article><article><span>Precisão de passe</span><strong>{displayRate(successRate(ownEvents,["pass_success"],["pass_failed"]))}</strong></article><article><span>Remates registados</span><strong>{statValue(ownEvents,["shot_on_target","shot_off_target","shot_post","shot_blocked"])}</strong></article><article><span>Recuperações</span><strong>{statValue(ownEvents,["recovery"])}</strong></article><article><span>Antecipações, desarmes e interceções</span><strong>{statValue(ownEvents,["anticipation","tackle","interception"])}</strong></article><article><span>Defesas da GR</span><strong>{statValue(ownEvents,["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"])}</strong></article><article><span>Golos sofridos pela GR</span><strong>{statValue(ownEvents,["keeper_goal_conceded"])}</strong></article></div>
<section className="match-live-stats-card match-live-dead-ball-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">BOLAS PARADAS E ADVERSÁRIO</span><h3>Foras, cantos, livres e remates adversários</h3></div></div><div className="match-live-stat-kpis"><article><span>Foras a favor</span><strong>{statValue(ownEvents,["team_kick_in"])}</strong></article><article><span>Cantos a favor</span><strong>{statValue(ownEvents,["team_corner"])}</strong></article><article><span>Livres a favor</span><strong>{statValue(ownEvents,["team_free_kick"])}</strong></article><article><span>Remates adversários</span><strong>{statValue(opponentEvents,["opponent_shot"])}</strong></article></div></section>
<section className="match-live-stats-card match-live-efficiency-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">EFICÁCIA</span><h3>Percentagem de sucesso por ação</h3><p className="match-live-hint">Cada percentagem é calculada apenas sobre as tentativas dessa ação. O valor apresenta sucessos / tentativas.</p></div></div><div className="match-live-stat-efficiency-grid">
{[{label:"Passe certo",success:["pass_success"],failure:["pass_failed"]},{label:"Drible eficaz",success:["dribble_success"],failure:["dribble_failed"]},{label:"Remate enquadrado",success:["shot_on_target"],failure:["shot_off_target","shot_post","shot_blocked"]},{label:"Reposição da GR",success:["keeper_distribution_success"],failure:["keeper_distribution_failed"]},{label:"Saída da GR",success:["keeper_exit_success"],failure:["keeper_exit_failed"]},{label:"Saída de pés da GR",success:["keeper_foot_play_success"],failure:["keeper_foot_play_failed"]}].map(metric=><article key={metric.label}><span>{metric.label}</span><strong>{displayRate(successRate(ownEvents,metric.success,metric.failure))}</strong><small>{rateText(ownEvents,metric.success,metric.failure)} sucessos / tentativas</small></article>)}
</div></section>
<div className="match-live-stats-two-col">
<section className="match-live-stats-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">VISÃO GLOBAL</span><h3>Produção por categoria</h3></div></div><div className="match-live-stat-grid match-live-stat-grid-detailed">{statsGroups.map(g=><article key={g.label}><span>{g.label}</span><strong>{statValue(ownEvents,g.types)}</strong></article>)}</div></section>
<section className="match-live-stats-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">SUBSTITUIÇÕES</span><h3>Gestão de substituições</h3></div><strong className="match-live-rating-score">{totalSubstitutions}</strong></div><div className="match-live-stat-grid match-live-stat-grid-detailed">{substitutionsByPosition.map(row=><article key={row.position}><span>{row.position}</span><strong>{row.total}</strong></article>)}</div><div className="match-live-table-scroll"><table className="match-live-action-table"><thead><tr><th>Parte / tempo</th><th>Sai</th><th>Entra</th><th>Posição</th></tr></thead><tbody>{substitutions.map((row,index)=><tr key={row.id??index}><td>{row.period}.ª · {String(row.minute).padStart(2,"0")+":"+String(row.second).padStart(2,"0")}</td><td>{playerMap.get(row.player_out_id)??"—"}</td><td>{playerMap.get(row.player_in_id)??"—"}</td><td>{row.position_slot??"Sem posição"}</td></tr>)}</tbody></table></div><div className="match-live-table-scroll"><table className="match-live-action-table"><thead><tr><th>Jogadora</th><th>Entrou</th><th>Saiu</th></tr></thead><tbody>{players.filter(player=>substitutions.some(row=>row.player_in_id===player.id||row.player_out_id===player.id)).map(player=><tr key={player.id}><td>{player.name}</td><td>{substitutions.filter(row=>row.player_in_id===player.id).length}</td><td>{substitutions.filter(row=>row.player_out_id===player.id).length}</td></tr>)}</tbody></table></div><p className="match-live-hint">{selectedStatsAthlete?selectedSubstitutions.filter(row=>row.player_in_id===selectedStatsPlayer).length+" entradas · "+selectedSubstitutions.filter(row=>row.player_out_id===selectedStatsPlayer).length+" saídas":"Seleciona uma atleta para ver as entradas e saídas individuais."}</p></section>
<section className="match-live-stats-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">CLASSIFICAÇÃO COLETIVA</span><h3>Desempenho da equipa</h3><p className="match-live-hint">Nota automática de 0 a 10, calculada no fim do encontro.</p></div><strong className="match-live-rating-score">{savedTeamRating===null?"—":savedTeamRating.toFixed(2)+"/10"}</strong></div></section>
<section className="match-live-stats-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">DISTRIBUIÇÃO</span><h3>Ações mais frequentes</h3></div></div><div className="match-live-bars">{actionRows.map(row=>({...row,value:statValue(ownEvents,[row.type])})).filter(row=>row.value>0).sort((a,b)=>b.value-a.value).slice(0,10).map(row=><div className="match-live-bar-row" key={row.type}><span>{row.label}</span><div><i style={{width:(row.value/maxActionCount*100)+"%"}}/></div><strong>{row.value}</strong></div>)}{ownEvents.length===0&&<p className="match-live-hint">Ainda não existem ações para apresentar.</p>}</div></section>
</div>
<section className="match-live-stats-card match-live-action-table-card"><div className="match-live-stats-card-heading"><div><span className="eyebrow">DETALHE COMPLETO</span><h3>Detalhe das ações registadas</h3></div><span>{actionRows.length} indicadores</span></div><div className="match-live-table-scroll"><table className="match-live-action-table"><thead><tr><th>Ação</th><th>Total</th><th>Eficácia</th></tr></thead><tbody>{actionRows.filter(row=>statValue(ownEvents,[row.type])>0).map(row=>{const value=statValue(ownEvents,[row.type]);const rate=pairedRate(ownEvents,row.type);return <tr key={row.type}><td>{row.label}</td><td>{value}</td><td>{rate===null?"—":rate+"%"}</td></tr>})}</tbody></table></div></section>
<section className="match-live-stats-card match-live-individual-stats"><div className="match-live-stats-card-heading"><div><span className="eyebrow">ANÁLISE INDIVIDUAL</span><h3>Estatísticas por jogadora</h3><p className="match-live-hint">Seleciona uma atleta para consultar os seus números.</p></div><label className="match-live-player-stats-select">Jogadora<select value={selectedStatsPlayer} onChange={e=>setSelectedStatsPlayer(e.target.value)}><option value="">Selecionar jogadora</option>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
{selectedStatsAthlete?<><div className="match-live-selected-player-heading"><strong className="match-live-rating-score">{selectedStatsRating?.rating!==null&&selectedStatsRating?.rating!==undefined?selectedStatsRating.rating.toFixed(2)+"/10":"Sem nota"}</strong>{selectedStatsAthlete.photoUrl?<img src={selectedStatsAthlete.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{selectedStatsAthlete.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<div><strong>{selectedStatsAthlete.name}</strong><small>{Number((savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.minutes_played??0).toFixed(1))} min · {savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.stats?.five_appearances??0} períodos no cinco · {savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.stats?.starting_five_appearances??0} titularidades · {savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.substitute_appearances??0} entradas como suplente · {selectedStatsAthleteEvents.length} ações</small><small>{Object.entries(savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.position_minutes??{}).map(([position,value])=>{const key="position_appearances_"+position.replace(/[^a-zA-Z0-9]+/g,"_").toLowerCase();const times=savedPlayerRatings.find(row=>row.player_id===selectedStatsAthlete.id)?.stats?.[key]??0;return position+": "+Number(Number(value).toFixed(1))+" min ("+times+" registos)";}).join(" · ")||"Posições sem registo"}</small></div></div><div className="match-live-stat-grid match-live-stat-grid-detailed match-live-usage-metrics"><article><span>Minutos em campo</span><strong>{Number((selectedStatsRating?.minutes_played??0).toFixed(1))}</strong></article><article><span>Períodos no cinco</span><strong>{selectedStatsRating?.stats?.five_appearances??0}</strong></article><article><span>Titularidades</span><strong>{selectedStatsRating?.stats?.starting_five_appearances??(selectedStatsRating?.is_starting?1:0)}</strong></article><article><span>Entradas como suplente</span><strong>{selectedStatsRating?.substitute_appearances??substitutions.filter(row=>row.player_in_id===selectedStatsAthlete.id).length}</strong></article><article><span>Saídas</span><strong>{substitutions.filter(row=>row.player_out_id===selectedStatsAthlete.id).length}</strong></article></div>{(()=>{const rows=players.filter(player=>calledUpIds.includes(player.id)).map(player=>({player,rating:savedPlayerRatings.find(row=>row.player_id===player.id)}));const positions=[...new Set(rows.flatMap(row=>Object.keys(row.rating?.position_minutes??{})))];return <div className="match-live-player-position-breakdown"><div className="match-live-player-position-heading"><strong>Posições e minutos por atleta</strong><span>{rows.length} atletas</span></div>{positions.length?<div className="match-live-table-scroll"><table className="match-live-action-table match-live-position-matrix"><thead><tr><th>Jogadora</th>{positions.map(position=><th key={position}>{position.replace(/_/g," ")}</th>)}</tr></thead><tbody>{rows.map(({player,rating})=><tr key={player.id}><td>{player.name}</td>{positions.map(position=>{const minutes=rating?.position_minutes?.[position];return <td key={position}>{minutes===undefined?"—":Number(minutes.toFixed(1))+" min"}</td>;})}</tr>)}</tbody></table></div>:<small>Sem registos de posição disponíveis.</small>}</div>;})()}<div className="match-live-stat-grid match-live-stat-grid-detailed">{visibleIndividualStatsGroups.map(g=><article key={g.label}><span>{g.label}</span><strong>{statValue(selectedStatsAthleteEvents,g.types)}</strong></article>)}</div><div className="match-live-player-efficiency"><article><span>Precisão de passe</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["pass_success"],["pass_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["pass_success"],["pass_failed"])} certos / tentados</small></article>{selectedStatsIsGoalkeeper?<><article><span>Reposições da GR</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["keeper_distribution_success"],["keeper_distribution_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["keeper_distribution_success"],["keeper_distribution_failed"])} certas / tentadas</small></article><article><span>Saídas da GR</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["keeper_exit_success"],["keeper_exit_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["keeper_exit_success"],["keeper_exit_failed"])} certas / tentadas</small></article><article><span>Saídas de pés da GR</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["keeper_foot_play_success"],["keeper_foot_play_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["keeper_foot_play_success"],["keeper_foot_play_failed"])} certas / tentadas</small></article></>:<><article><span>Dribles eficazes</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["dribble_success"],["dribble_failed"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["dribble_success"],["dribble_failed"])} eficazes / tentados</small></article><article><span>Remates enquadrados</span><strong>{displayRate(successRate(selectedStatsAthleteEvents,["shot_on_target"],["shot_off_target","shot_post","shot_blocked"]))}</strong><small>{rateText(selectedStatsAthleteEvents,["shot_on_target"],["shot_off_target","shot_post","shot_blocked"])} enquadrados / tentados</small></article></>}</div><div className="match-live-table-scroll"><table className="match-live-action-table"><thead><tr><th>Ação individual</th><th>Total</th></tr></thead><tbody>{visibleIndividualActionRows.filter(row=>statValue(selectedStatsAthleteEvents,[row.type])>0).map(row=><tr key={row.type}><td>{row.label}</td><td>{statValue(selectedStatsAthleteEvents,[row.type])}</td></tr>)}</tbody></table></div></>:<div className="match-live-player-stats-empty">Escolhe uma jogadora no seletor para abrir as estatísticas individuais.</div>}
</section></section>}

      <button type="button" className="match-live-card-fab" aria-label="Registar cartão" title="Registar cartão" onClick={()=>{setCardModal(true);setCardType("yellow_card");setCardPlayer("");}}><ActionIcon name="card"/></button>
      {concededGoalModal&&<div className="match-live-modal-backdrop"><section className="match-live-detail-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-conceded-goal-title"><button type="button" className="match-live-modal-close" onClick={()=>setConcededGoalModal(false)} aria-label="Fechar">×</button><span className="match-live-modal-kicker">GUARDA-REDES · GOLO SOFRIDO</span><h2 id="match-live-conceded-goal-title">Detalhes do golo sofrido</h2><p className="match-live-modal-player">{playerMap.get(concededGoalKeeper)}</p><label>Zona<select value={concededGoalZone} onChange={e=>setConcededGoalZone(e.target.value)}><option value="area">Dentro da área</option><option value="outside_area">Fora da área</option><option value="far_post">Segundo poste</option></select></label><label>Finalização<select value={concededGoalFinish} onChange={e=>setConcededGoalFinish(e.target.value)}><option value="right_foot">Pé direito</option><option value="left_foot">Pé esquerdo</option><option value="head_other">Cabeça / outra</option></select></label><label>Contexto<select value={concededGoalContext} onChange={e=>setConcededGoalContext(e.target.value)}><option value="transition_2v1">Transição 2x1</option><option value="transition_1v0">Transição 1x0</option><option value="transition_3v2">Transição 3x2</option><option value="open_play">Bola corrida</option><option value="5v4_attack">5x4 ofensivo</option><option value="5v4_defence">5x4 defensivo</option><option value="corner">Canto</option><option value="kick_in">Reposição lateral</option><option value="direct_free_kick">Livre direto</option><option value="indirect_free_kick">Livre indireto</option><option value="penalty">Penálti</option><option value="ten_metre_free_kick">Livre de 10 metros</option></select></label><label className="match-live-own-goal-check"><input type="checkbox" checked={concededOwnGoal} onChange={e=>{setConcededOwnGoal(e.target.checked);if(!e.target.checked)setConcededOwnGoalPlayer("");}}/><span>Autogolo da nossa equipa</span></label>{concededOwnGoal&&<label>Jogadora responsável<select value={concededOwnGoalPlayer} onChange={e=>setConcededOwnGoalPlayer(e.target.value)}><option value="">Selecionar atleta</option>{players.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}<button type="button" className="match-live-goal-submit" disabled={!canManage||saving} onClick={()=>void submitConcededGoal()}>Confirmar golo sofrido</button></section></div>}
      {keeperModal&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-keeper-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setKeeperModal(null)}>×</button><span className="match-live-modal-kicker">AÇÃO DA GUARDA-REDES</span><h2>{keeperModal.group.group}</h2><p className="match-live-modal-player">{players.find(p=>p.id===keeperModal.playerId)?.photoUrl&&<img className="match-live-player-avatar" src={players.find(p=>p.id===keeperModal.playerId)?.photoUrl} alt=""/>}{playerMap.get(keeperModal.playerId)}</p><div className="match-live-keeper-modal-options">{keeperModal.group.items.map(([type,label])=><button type="button" className={type.endsWith("_failed")?"is-negative":type.endsWith("_success")?"is-positive":"is-special"} key={type} disabled={saving} onClick={()=>{void record(type,keeperModal.playerId);setKeeperModal(null);}}><span>{type.endsWith("_failed")?"✕":type.endsWith("_success")?"✓":"✦"}</span><strong>{label}</strong></button>)}</div></section></div>}{defensiveActionModal&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-keeper-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setDefensiveActionModal("")}>×</button><span className="match-live-modal-kicker">REGISTO DEFENSIVO</span><h2>Ações defensivas</h2><p className="match-live-modal-player">{players.find(p=>p.id===defensiveActionModal)?.photoUrl&&<img className="match-live-player-avatar" src={players.find(p=>p.id===defensiveActionModal)?.photoUrl} alt=""/>}{playerMap.get(defensiveActionModal)}</p><div className="match-live-outcome-buttons match-live-defensive-outcomes"><button type="button" className="is-anticipation" disabled={saving} onClick={()=>{void record("anticipation",defensiveActionModal);setDefensiveActionModal("");}}><span>↗</span><strong>Antecipação</strong></button><button type="button" className="is-tackle" disabled={saving} onClick={()=>{void record("tackle",defensiveActionModal);setDefensiveActionModal("");}}><span>⚔</span><strong>Desarme</strong></button><button type="button" className="is-interception" disabled={saving} onClick={()=>{void record("interception",defensiveActionModal);setDefensiveActionModal("");}}><span>◎</span><strong>Interceção</strong></button></div></section></div>}{pendingAction&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-action-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setPendingAction(null)}>×</button><span className="match-live-modal-kicker">REGISTO DA AÇÃO</span><h2>{pendingAction.label}</h2><p className="match-live-modal-player">{players.find(p=>p.id===selectedPlayer)?.photoUrl&&<img className="match-live-player-avatar" src={players.find(p=>p.id===selectedPlayer)?.photoUrl} alt=""/>}{playerMap.get(selectedPlayer)}</p><div className="match-live-outcome-buttons"><button type="button" className="is-positive" disabled={saving} onClick={()=>void finishAction(true)}><span>✓</span><strong>{pendingAction.successLabel}</strong></button><button type="button" className="is-negative" disabled={saving} onClick={()=>void finishAction(false)}><span>✕</span><strong>{pendingAction.failureLabel}</strong></button></div></section></div>}
      {redReplacementEvent&&<div className="match-live-modal-backdrop"><section className="match-live-substitution-modal match-live-red-replacement-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-red-replacement-title"><button type="button" className="match-live-modal-close" onClick={()=>setRedReplacementEvent(null)} aria-label="Fechar">×</button><span className="match-live-modal-kicker">REPOSIÇÃO APÓS EXPULSÃO</span><h2 id="match-live-red-replacement-title">Substituição após vermelho</h2><p>O treinador decide quando efetuar a reposição da jogadora.</p><div className="match-live-substitution-flow"><div className="match-live-sub-player is-out">{players.find(p=>p.id===redReplacementEvent.player_id)?.photoUrl?<img src={players.find(p=>p.id===redReplacementEvent.player_id)?.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{players.find(p=>p.id===redReplacementEvent.player_id)?.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()??"!"}</span>}<small>SAI</small><strong>{playerMap.get(redReplacementEvent.player_id??"")??"Jogadora expulsa"}</strong></div><div className="match-live-sub-arrow" aria-hidden="true">→</div><div className="match-live-sub-player is-in">{redReplacementPlayer&&players.find(p=>p.id===redReplacementPlayer)?.photoUrl?<img src={players.find(p=>p.id===redReplacementPlayer)?.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{redReplacementPlayer?players.find(p=>p.id===redReplacementPlayer)?.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase():"＋"}</span>}<small>ENTRA</small><strong>{redReplacementPlayer?playerMap.get(redReplacementPlayer):"Escolher jogadora"}</strong></div></div><span className="match-live-card-list-label">ESCOLHE QUEM ENTRA</span><div className="match-live-card-player-list">{benchPlayers.filter(player=>{const slot=String(redReplacementEvent.details.position_slot??"");return slot==="GR"?canPlayGoalkeeper(player.id):!isNaturalGoalkeeper(player.id);}).map(player=><button type="button" key={player.id} className={"match-live-card-player"+(redReplacementPlayer===player.id?" is-selected":"")} onClick={()=>setRedReplacementPlayer(player.id)} disabled={saving}>{player.photoUrl?<img src={player.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{player.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<span className="match-live-card-player-copy"><strong>{player.name}</strong><small>No banco</small></span><span className="match-live-card-player-check" aria-hidden="true">{redReplacementPlayer===player.id?"✓":""}</span></button>)}</div><button type="button" className="match-live-goal-submit" disabled={!redReplacementPlayer||saving} onClick={async()=>{const event=redReplacementEvent;const playerId=redReplacementPlayer;const slot=String(event.details.position_slot??"");if(!event.player_id||!slot||isDismissed(playerId)||activePlayerIds.includes(playerId)||!canPlayPosition(playerId,slot)){setError("Não foi possível efetuar esta reposição. Confirma a posição e escolhe uma jogadora elegível para essa posição.");return;}setSaving(true);setError("");const minute=Math.floor(elapsed/60),second=elapsed%60;const {error:positionError}=await supabase.from("match_player_position_periods").insert({match_id:match.id,player_id:playerId,period,position:slot.startsWith("Ala")?"Ala":slot,position_slot:slot,start_minute:minute,start_second:second,end_minute:null,end_second:null});if(positionError){setError(positionError.message);setSaving(false);return;}const {error:subError}=await supabase.from("match_substitutions").insert({match_id:match.id,period,minute,second,player_out_id:event.player_id,player_in_id:playerId,position_slot:slot});if(subError){setError("A atleta entrou, mas não foi possível guardar a reposição nas estatísticas: "+subError.message);setSaving(false);return;}setSubstitutions(rows=>[...rows,{period,minute,second,player_out_id:event.player_id!,player_in_id:playerId,position_slot:slot,created_at:new Date().toISOString()}]);setLineupSlots(rows=>({...rows,[slot]:playerId}));setOnFieldLineup(rows=>({...rows,[slot]:playerId}));setRedReplacementEvent(null);setRedReplacementPlayer("");setSaving(false);setNotice("Jogadora colocada em campo por decisão do treinador.");}}>Confirmar entrada</button></section></div>}{shotModal&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-action-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setShotModal(false)}>×</button><span className="match-live-modal-kicker">FINALIZAÇÃO</span><h2>Onde foi o remate?</h2><p className="match-live-modal-player">{playerMap.get(shotPlayer)}</p><div className="match-live-outcome-buttons match-live-shot-outcomes"><button type="button" className="is-positive" disabled={saving} onClick={()=>void submitShot("shot_on_target")}><span>✓</span><strong>À baliza</strong></button><button type="button" className="is-special" disabled={saving} onClick={()=>void submitShot("shot_post")}><span>↗</span><strong>Ao poste</strong></button><button type="button" className="is-special" disabled={saving} onClick={()=>void submitShot("shot_blocked")}><span>▣</span><strong>Bloqueado</strong></button><button type="button" className="is-negative" disabled={saving} onClick={()=>void submitShot("shot_off_target")}><span>✕</span><strong>Para fora</strong></button></div></section></div>}
      {bigChanceModal&&<div className="match-live-modal-backdrop"><section className="match-live-choice-modal match-live-action-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setBigChanceModal(false)}>×</button><span className="match-live-modal-kicker">GRANDE OPORTUNIDADE</span><h2>Qual foi o desfecho?</h2><p className="match-live-modal-player">{playerMap.get(bigChancePlayer)}</p><div className="match-live-outcome-buttons"><button type="button" className="is-positive" disabled={saving} onClick={()=>void submitBigChance(true)}><span>✓</span><strong>Aproveitada</strong></button><button type="button" className="is-negative" disabled={saving} onClick={()=>void submitBigChance(false)}><span>✕</span><strong>Perdida</strong></button></div></section></div>}
      {goalModal&&<div className="match-live-modal-backdrop"><section className="match-live-detail-modal" role="dialog" aria-modal="true"><button type="button" className="match-live-modal-close" onClick={()=>setGoalModal(false)}>×</button><h2>Detalhes do golo</h2><label>Marcadora<select value={goalPlayer} disabled={goalOwnGoal} onChange={e=>{const next=e.target.value;setGoalPlayer(next);if(goalAssist===next)setGoalAssist("");}}><option value="">Selecionar</option>{players.filter(p=>activePlayerIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Assistente<select value={goalAssist} onChange={e=>setGoalAssist(e.target.value)}><option value="">Sem assistência</option>{players.filter(p=>activePlayerIds.includes(p.id)&&p.id!==goalPlayer).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Zona<select value={goalZoneDetail} onChange={e=>setGoalZoneDetail(e.target.value)}><option value="area">Dentro da área</option><option value="outside_area">Fora da área</option><option value="far_post">Segundo poste</option></select></label><label>Finalização<select value={goalFinish} onChange={e=>setGoalFinish(e.target.value)}><option value="right_foot">Pé direito</option><option value="left_foot">Pé esquerdo</option><option value="head_other">Cabeça / outra</option></select></label><label>Contexto<select value={goalContext} onChange={e=>setGoalContext(e.target.value)}><option value="transition_2v1">Transição 2x1</option><option value="transition_1v0">Transição 1x0</option><option value="transition_3v2">Transição 3x2</option><option value="open_play">Bola corrida</option><option value="5v4_attack">5x4 ofensivo</option><option value="5v4_defence">5x4 defensivo</option><option value="corner">Canto</option><option value="kick_in">Reposição lateral</option><option value="direct_free_kick">Livre direto</option><option value="indirect_free_kick">Livre indireto</option><option value="penalty">Penálti</option><option value="ten_metre_free_kick">Livre de 10 metros</option></select></label><label className="match-live-own-goal-check"><input type="checkbox" checked={goalOwnGoal} onChange={e=>{setGoalOwnGoal(e.target.checked);if(e.target.checked){setGoalPlayer("");}}}/><span>Autogolo</span></label><button type="button" className="match-live-goal-submit" disabled={!canManage||saving} onClick={()=>void submitGoal()}>Confirmar golo</button></section></div>}
      {periodConfirm&&<div className="match-live-modal-backdrop"><section className="match-live-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-period-confirm-title"><div className="match-live-reset-icon" aria-hidden="true">Ⅱ</div><span className="match-live-modal-kicker">GESTÃO DO ENCONTRO</span><h2 id="match-live-period-confirm-title">{periodConfirm==="final"?"Terminar jogo?":periodConfirm==="overtime"?"Fim da parte regular":"Terminar "+periodLabel(period)+"?"}</h2><p>{periodConfirm==="final"?"O encontro ficará concluído e as estatísticas serão guardadas.":periodConfirm==="overtime"?"A parte regular terminou. Decide se o encontro segue para prolongamento ou se fica concluído.":"O cronómetro será parado e poderás definir um novo cinco inicial para a parte seguinte."}</p><div className="match-live-reset-actions"><button type="button" className="match-live-reset-cancel" onClick={()=>setPeriodConfirm(null)} disabled={saving}>Cancelar</button>{periodConfirm==="overtime"?<><button type="button" className="match-live-reset-cancel" onClick={()=>void finishPeriod("end")} disabled={saving}>Terminar jogo</button><button type="button" className="match-live-reset-confirm" onClick={()=>void finishPeriod("continue")} disabled={saving}>Iniciar prolongamento</button></>:periodConfirm==="final"&&overtimeAllowed&&match.home_score!==null&&match.away_score!==null&&match.home_score===match.away_score?<><button type="button" className="match-live-reset-cancel" onClick={()=>void finishPeriod("end")} disabled={saving}>Terminar sem penáltis</button><button type="button" className="match-live-reset-confirm" onClick={()=>void finishPeriod("penalties")} disabled={saving}>Terminar prolongamento e marcar penáltis</button></>:<button type="button" className="match-live-reset-confirm" onClick={()=>void finishPeriod()} disabled={saving}>{saving?"A guardar…":periodConfirm==="final"?"Sim, terminar jogo":"Sim, terminar parte"}</button>}</div></section></div>}{cardModal&&<div className="match-live-modal-backdrop"><section className="match-live-card-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-card-title"><button type="button" className="match-live-modal-close" onClick={()=>setCardModal(false)} aria-label="Fechar">×</button><span className="match-live-modal-kicker">DISCIPLINA · JOGO AO VIVO</span><h2 id="match-live-card-title">Registar cartão</h2><p className="match-live-card-hint">Escolhe o cartão e identifica a jogadora.</p><div className="match-live-card-types"><button type="button" className={cardType==="yellow_card"?"is-active yellow-selected":""} onClick={()=>setCardType("yellow_card")}><span className="match-live-card-symbol yellow-card-symbol" aria-hidden="true"/><strong>Amarelo</strong></button><button type="button" className={cardType==="red_card"?"is-active red-selected":""} onClick={()=>setCardType("red_card")}><span className="match-live-card-symbol red-card-symbol" aria-hidden="true"/><strong>Vermelho</strong></button></div><div className="match-live-card-player-list"><span className="match-live-card-list-label">JOGADORAS CONVOCADAS</span>{players.filter(p=>calledUpIds.includes(p.id)&&!dismissedPlayerIds.has(p.id)).map(p=><button type="button" key={p.id} className={"match-live-card-player"+(cardPlayer===p.id?" is-selected":"")} onClick={()=>setCardPlayer(p.id)} disabled={saving||dismissedPlayerIds.has(p.id)}>{p.photoUrl?<img src={p.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{p.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<span className="match-live-card-player-copy"><strong>{p.name}</strong><small>{dismissedPlayerIds.has(p.id)?"Expulsa":activePlayerIds.includes(p.id)?"Em campo":"No banco"}</small></span><span className="match-live-card-player-check" aria-hidden="true">{cardPlayer===p.id?"✓":""}</span></button>)}</div><button type="button" className="match-live-goal-submit" disabled={!cardPlayer||saving} onClick={()=>void submitCard()}>{saving?"A registar…":cardType==="yellow_card"?"Registar amarelo":"Registar vermelho"}</button></section></div>}{subOut&&<div className="match-live-modal-backdrop"><section className="match-live-substitution-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-substitution-title"><button type="button" className="match-live-modal-close" onClick={()=>setSubOut("")} aria-label="Fechar">×</button><span className="match-live-modal-kicker">GESTÃO DE CAMPO</span><h2 id="match-live-substitution-title">Substituição</h2><div className="match-live-substitution-flow"><div className="match-live-sub-player is-out">{players.find(p=>p.id===subOut)?.photoUrl?<img src={players.find(p=>p.id===subOut)?.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{players.find(p=>p.id===subOut)?.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<small>SAI</small><strong>{playerMap.get(subOut)}</strong></div><div className="match-live-sub-arrow" aria-hidden="true">→</div><div className="match-live-sub-player is-in">{subIn&&players.find(p=>p.id===subIn)?.photoUrl?<img src={players.find(p=>p.id===subIn)?.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{subIn?players.find(p=>p.id===subIn)?.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase():"＋"}</span>}<small>ENTRA</small><strong>{subIn?playerMap.get(subIn):"Escolher jogadora"}</strong></div></div><span className="match-live-card-list-label">ESCOLHE QUEM ENTRA</span><div className="match-live-card-player-list">{benchPlayers.filter(p=>{const slot=Object.keys(lineupSlots).find(k=>lineupSlots[k]===subOut);return slot==="GR"?canPlayGoalkeeper(p.id):!isNaturalGoalkeeper(p.id);}).map(p=><button type="button" key={p.id} className={"match-live-card-player"+(subIn===p.id?" is-selected":"")} onClick={()=>setSubIn(p.id)} disabled={saving}>{p.photoUrl?<img src={p.photoUrl} alt=""/>:<span className="match-live-player-avatar-fallback">{p.name.split(/\s+/).map(part=>part[0]).slice(0,2).join("").toUpperCase()}</span>}<span className="match-live-card-player-copy"><strong>{p.name}</strong><small>No banco</small></span><span className="match-live-card-player-check" aria-hidden="true">{subIn===p.id?"✓":""}</span></button>)}</div><button type="button" className="match-live-goal-submit" disabled={!subIn||saving} onClick={async()=>{const slot=Object.keys(lineupSlots).find(k=>lineupSlots[k]===subOut);if(!slot)return;if(isDismissed(subIn)){setNotice("Uma jogadora expulsa não pode voltar a entrar no jogo.");return;}if(!canPlayPosition(subIn,slot)){setNotice(slot==="GR"?"Só a guarda-redes ou a substituta de GR selecionada pode entrar na baliza.":"Uma guarda-redes não pode entrar numa posição de campo.");return;}setSaving(true);const minute=Math.floor(elapsed/60),second=elapsed%60;const {error:e}=await supabase.from("match_substitutions").insert({match_id:match.id,period,minute,second,player_out_id:subOut,player_in_id:subIn,position_slot:slot});if(e){setError(e.message);setSaving(false);return;}const {error:closeError}=await supabase.from("match_player_position_periods").update({end_minute:minute,end_second:second}).eq("match_id",match.id).eq("period",period).eq("player_id",subOut).is("end_minute",null);if(closeError){setError("Substituição guardada, mas não foi possível fechar o intervalo da atleta que saiu: "+closeError.message);setSaving(false);return;}const {error:posErr}=await supabase.from("match_player_position_periods").insert({match_id:match.id,player_id:subIn,period,position:slot.startsWith("Ala")?"Ala":slot,position_slot:slot,start_minute:minute,start_second:second,end_minute:null,end_second:null});if(posErr){setError("Substituição guardada, mas não foi possível iniciar o intervalo da atleta que entrou: "+posErr.message);setSaving(false);return;}setSubstitutions(current=>[...current,{period,minute,second,player_out_id:subOut,player_in_id:subIn,position_slot:slot,created_at:new Date().toISOString()}]);setLineupSlots(v=>({...v,[slot]:subIn}));setOnFieldLineup(v=>({...v,[slot]:subIn}));if(match.statistics_recorded===true){try{await refreshRatings();}catch(ratingError){setError("A substituição foi guardada, mas não foi possível atualizar as classificações: "+(ratingError instanceof Error?ratingError.message:""));}}setSubOut("");setSubIn("");setSaving(false);}}>Confirmar substituição</button></section></div>}{showHistory&&<section className="match-live-history-panel"><div className="match-live-panel-heading"><div><span className="eyebrow">LINHA TEMPORAL</span><h2>Últimos acontecimentos</h2></div><span>{events.length} eventos</span></div>{recent.length===0?<p className="match-live-hint">Ainda não foram registados acontecimentos.</p>:recent.map(e=><article className="match-live-history-row" key={e.id}><time>{String(e.minute).padStart(2,"0")}:{String(e.second).padStart(2,"0")}</time><span>{e.team_side==="own"?(playerMap.get(e.player_id??"")??"Equipa"):"Adversário"}</span><strong>{(e.event_type==="red_card"&&e.details.automatic_second_yellow===true?"Vermelho (2.º amarelo)":LABELS[e.event_type]??e.event_type)}</strong>{canManage&&<button type="button" onClick={()=>void removeEvent(e.id)}>Anular</button>}</article>)}</section>}
    </>}
    {startConfirm&&<div className="match-live-modal-backdrop"><section className="match-live-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-start-confirm-title"><div className="match-live-reset-icon" aria-hidden="true">▶</div><span className="match-live-modal-kicker">PREPARAÇÃO DA PARTE</span><h2 id="match-live-start-confirm-title">{period===2?"Iniciar a 2.ª parte?":"Iniciar "+periodLabel(period)+"?"}</h2><p>{period===2?"Confirma o cinco inicial para retomar o encontro. As estatísticas da primeira parte já estão guardadas e o cronómetro começa novamente a zero.":"Confirma o cinco inicial selecionado. O cronómetro deste período começará a contar a partir de zero."}</p><div className="match-live-reset-actions"><button type="button" className="match-live-reset-cancel" onClick={()=>setStartConfirm(false)} disabled={saving}>Voltar</button><button type="button" className="match-live-reset-confirm" onClick={()=>{setStartConfirm(false);void startPeriod();}} disabled={saving}>Confirmar e iniciar</button></div></section></div>}
    {resetModal&&<div className="match-live-modal-backdrop"><section className="match-live-reset-modal" role="dialog" aria-modal="true" aria-labelledby="match-live-reset-title"><div className="match-live-reset-icon" aria-hidden="true">↻</div><span className="match-live-modal-kicker">CONFIRMAÇÃO DE SEGURANÇA</span><h2 id="match-live-reset-title">Reiniciar jogo?</h2><p>Esta ação vai limpar o registo desportivo atual e repor o cronómetro.</p><div className="match-live-reset-details"><strong>Será apagado</strong><ul><li>Cinco inicial e alinhamentos</li><li>Acontecimentos e estatísticas</li><li>Substituições</li><li>Cronómetro e períodos</li></ul><strong>Será mantido</strong><ul><li>Resultado oficial do encontro</li><li>Convocatória de jogadoras e Staff</li><li>Capitã, vice-capitã e substituta da GR</li><li>Data, hora e pavilhão</li></ul></div><div className="match-live-reset-actions"><button type="button" className="match-live-reset-cancel" onClick={()=>setResetModal(false)} disabled={saving}>Cancelar</button><button type="button" className="match-live-reset-confirm" onClick={()=>void confirmReset()} disabled={saving}>{saving?"A reiniciar…":"Sim, reiniciar jogo"}</button></div></section></div>}
  </main>;
}
