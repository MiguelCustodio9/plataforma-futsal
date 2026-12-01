import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type LivePlayer = { id:string; name:string };
type LiveMatch = { id:string; home_score:number|null; away_score:number|null; home_is_own_team:boolean; status:string };
type EventRow = { id:string; team_side:"own"|"opponent"; player_id:string|null; event_type:string; period:number; minute:number; second:number; details:Record<string,unknown>; created_at:string };
type ClockRow = { period:number; elapsed_seconds:number; half_duration_seconds:number; is_running:boolean; started_at:string|null };

type ActionItem = readonly [type: string, label: string];
type ActionGroup = { group: string; items: readonly ActionItem[] };

const FIELD_ACTIONS: readonly ActionGroup[] = [
  {group:"Passe",items:[["pass_success","Passe certo"],["pass_failed","Passe errado"]]},
  {group:"Condução e recuperação",items:[["dribble_success","Drible eficaz"],["dribble_failed","Drible falhado"],["turnover","Perda de bola"],["recovery","Recuperação"],["interception","Interceção"],["tackle","Desarme"]]},
  {group:"Finalização",items:[["shot_on_target","Remate enquadrado"],["shot_off_target","Remate fora"],["shot_post","Ao poste"],["big_chance_missed","Grande oportunidade falhada"],["goal","Golo"]]},
  {group:"Disciplina",items:[["foul_committed","Falta cometida"],["foul_suffered","Falta sofrida"],["yellow_card","Amarelo"],["red_card","Vermelho"]]}
];
const KEEPER_ACTIONS: readonly ActionGroup[] = [
  {group:"Defesas",items:[["keeper_save_incomplete","Defesa incompleta"],["keeper_save_complete","Defesa completa"],["keeper_difficult_save","Defesa difícil"],["keeper_big_chance_saved","Grande oportunidade defendida"]]},
  {group:"Saídas",items:[["keeper_exit_success","Saída bem sucedida"],["keeper_exit_failed","Saída mal sucedida"]]},
  {group:"Reposições",items:[["keeper_distribution_success","Reposição com sucesso"],["keeper_distribution_failed","Reposição sem sucesso"]]},
  {group:"Jogo de pés",items:[["keeper_foot_play_success","Saída de pés bem sucedida"],["keeper_foot_play_failed","Saída de pés mal sucedida"]]}
];
const LABELS:Record<string,string> = {...Object.fromEntries([...FIELD_ACTIONS,...KEEPER_ACTIONS].flatMap(g=>g.items)),assist:"Assistência",big_chance_converted:"Grande oportunidade convertida",keeper_goal_conceded:"Golo sofrido"};
const PERIODS=[{id:1,label:"1.ª parte"},{id:2,label:"2.ª parte"},{id:3,label:"Prolongamento 1"},{id:4,label:"Prolongamento 2"},{id:5,label:"Penáltis"}];

export function MatchLiveCenter({match,homeName,awayName,players,calledUpIds,canManage,onBack,onMatchUpdated}:{match:LiveMatch;homeName:string;awayName:string;players:LivePlayer[];calledUpIds:string[];canManage:boolean;onBack:()=>void;onMatchUpdated:(home:number,away:number)=>void}) {
  const [events,setEvents]=useState<EventRow[]>([]);
  const [clock,setClock]=useState<ClockRow>({period:1,elapsed_seconds:0,half_duration_seconds:1200,is_running:false,started_at:null});
  const [elapsed,setElapsed]=useState(0);
  const [period,setPeriod]=useState(1);
  const [duration,setDuration]=useState(20);
  const [clockLoading,setClockLoading]=useState(true);
  const [selectedPlayer,setSelectedPlayer]=useState("");
  const [keeperPlayer,setKeeperPlayer]=useState("");
  const [goalPlayer,setGoalPlayer]=useState("");
  const [goalAssist,setGoalAssist]=useState("");
  const [goalKind,setGoalKind]=useState("normal");
  const [goalZone,setGoalZone]=useState("left_before_10");
  const [attackingDirection,setAttackingDirection]=useState<"left_to_right"|"right_to_left">("left_to_right");
  const [goalSide,setGoalSide]=useState<"own"|"opponent">("own");
  const [activeGroup,setActiveGroup]=useState("Finalização");
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [possession,setPossession]=useState<"own"|"opponent"|"none">("none");
  const [showHistory,setShowHistory]=useState(false);
  const playerMap=useMemo(()=>new Map(players.map(p=>[p.id,p.name])),[players]);
  const score=useMemo(()=>{
    const own=events.filter(e=>(e.team_side==="own"&&e.event_type==="goal")||(e.team_side==="opponent"&&e.event_type==="own_goal")).length;
    const opp=events.filter(e=>(e.team_side==="opponent"&&(e.event_type==="goal"||e.event_type==="keeper_goal_conceded"))||(e.team_side==="own"&&e.event_type==="own_goal")).length;
    if(events.length===0&&match.home_score!==null&&match.away_score!==null)return {home:match.home_score,away:match.away_score};
    return match.home_is_own_team?{home:own,away:opp}:{home:opp,away:own};
  },[events,match.home_is_own_team,match.home_score,match.away_score]);
  const load=useCallback(async()=>{
    setClockLoading(true);setError("");
    const [eventRes,clockRes,possessionRes]=await Promise.all([
      supabase.from("match_events").select("id,team_side,player_id,event_type,period,minute,second,details,created_at").eq("match_id",match.id).order("period").order("minute").order("second"),
      supabase.from("match_clock_state").select("period,elapsed_seconds,half_duration_seconds,is_running,started_at").eq("match_id",match.id).maybeSingle(),
      supabase.from("match_possession_segments").select("id,team_side").eq("match_id",match.id).is("end_minute",null).maybeSingle()
    ]);
    if(eventRes.error){setError("Não foi possível carregar os acontecimentos: "+eventRes.error.message);setClockLoading(false);return;}
    setEvents((eventRes.data??[]) as EventRow[]);
    if(clockRes.error){setError("Aplica a migration das estatísticas do jogo ao vivo: "+clockRes.error.message);setClockLoading(false);return;}
    if(possessionRes.error){setError("Não foi possível carregar a posse de bola: "+possessionRes.error.message);setClockLoading(false);return;}
    setPossession((possessionRes.data?.team_side as "own"|"opponent"|undefined)??"none");
    const c=(clockRes.data??null) as ClockRow|null;
    if(c){const liveElapsed=c.elapsed_seconds+(c.is_running&&c.started_at?Math.max(0,Math.floor((Date.now()-new Date(c.started_at).getTime())/1000)):0);setClock(c);setPeriod(c.period);setDuration(Math.round(c.half_duration_seconds/60));setElapsed(liveElapsed);}
    else {setElapsed(0);setPeriod(1);}
    setClockLoading(false);
  },[match.id]);
  useEffect(()=>{void load();},[load]);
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
  };
  const setNewPeriod=async(next:number)=>{
    if(!canManage)return;
    try{
      const {data:active,error:activeError}=await supabase.from("match_possession_segments").select("id").eq("match_id",match.id).is("end_minute",null).maybeSingle();
      if(activeError)throw activeError;
      if(active){const {error:closeError}=await supabase.from("match_possession_segments").update({end_minute:Math.floor(elapsed/60),end_second:elapsed%60}).eq("id",active.id);if(closeError)throw closeError;}
      const nextClock={period:next,elapsed_seconds:0,half_duration_seconds:duration*60,is_running:false,started_at:null};
      await persistClock(nextClock);setElapsed(0);setPeriod(next);setPossession("none");
    }catch(e){setError(e instanceof Error?e.message:"Não foi possível mudar de período.");}
  };
  const record=async(type:string,playerId:string|null,side:"own"|"opponent"="own",details:Record<string,unknown>={})=>{
    if(!canManage||saving)return;
    setSaving(true);setError("");setNotice("");
    const minute=Math.floor(elapsed/60),second=elapsed%60;
    const {data,error:e}=await supabase.from("match_events").insert({match_id:match.id,team_side:side,player_id:playerId,event_type:type,period,minute,second,details}).select("id,team_side,player_id,event_type,period,minute,second,details,created_at").single();
    if(e){setError(e.message);setSaving(false);return;}
    const row=data as EventRow;setEvents(current=>[...current,row]);
    if(type==="goal"&&side==="own"){
      const derivedTypes=["shot_on_target",...(details.goal_kind==="big_chance"?["big_chance_converted"]:[])];
      for(const derivedType of derivedTypes){
        const {data:derived,error:derivedError}=await supabase.from("match_events").insert({match_id:match.id,team_side:side,player_id:playerId,event_type:derivedType,period,minute,second,details:{goal_event_id:row.id}}).select("id,team_side,player_id,event_type,period,minute,second,details,created_at").single();
        if(derivedError)setError("Golo registado, mas uma estatística derivada falhou: "+derivedError.message);
        else setEvents(current=>[...current,derived as EventRow]);
      }
    }
    if(type==="goal"&&typeof details.assist_player_id==="string"&&details.assist_player_id){
      const {data:assistRow,error:assistError}=await supabase.from("match_events").insert({match_id:match.id,team_side:"own",player_id:details.assist_player_id,event_type:"assist",period,minute,second,details:{goal_event_id:row.id}}).select("id,team_side,player_id,event_type,period,minute,second,details,created_at").single();
      if(assistError)setError("Golo registado, mas não foi possível guardar a assistência: "+assistError.message);
      else setEvents(current=>[...current,assistRow as EventRow]);
    }
    if(type==="goal"||type==="own_goal"||type==="keeper_goal_conceded"){
      const updated=[...events,row];
      const nOwn=updated.filter(x=>(x.team_side==="own"&&x.event_type==="goal")||(x.team_side==="opponent"&&x.event_type==="own_goal")).length;
      const nOpp=updated.filter(x=>(x.team_side==="opponent"&&(x.event_type==="goal"||x.event_type==="keeper_goal_conceded"))||(x.team_side==="own"&&x.event_type==="own_goal")).length;
      onMatchUpdated(match.home_is_own_team?nOwn:nOpp,match.home_is_own_team?nOpp:nOwn);
    }
    setNotice(LABELS[type]??"Acontecimento registado.");setSaving(false);
  };
  const removeEvent=async(id:string)=>{
    if(!canManage)return;const row=events.find(e=>e.id===id);if(!row)return;
    if(!window.confirm("Eliminar este acontecimento? O resultado e as estatísticas serão recalculados."))return;
    const relatedAssists=row.event_type==="goal"||row.event_type==="own_goal"?events.filter(x=>["assist","shot_on_target","big_chance_converted"].includes(x.event_type)&&x.details.goal_event_id===id):[];
    const {error:e}=await supabase.from("match_events").delete().eq("id",id);
    if(e){setError(e.message);return;}
    for(const assist of relatedAssists){const {error:assistDeleteError}=await supabase.from("match_events").delete().eq("id",assist.id);if(assistDeleteError){setError("O golo foi eliminado, mas não foi possível eliminar as estatísticas associadas: "+assistDeleteError.message);return;}}
    const removedIds=new Set([id,...relatedAssists.map(x=>x.id)]);
    setEvents(current=>current.filter(x=>!removedIds.has(x.id)));
    if(row.event_type==="goal"||row.event_type==="own_goal"||row.event_type==="keeper_goal_conceded"){
      const remaining=events.filter(x=>!removedIds.has(x.id));
      const own=remaining.filter(x=>(x.team_side==="own"&&x.event_type==="goal")||(x.team_side==="opponent"&&x.event_type==="own_goal")).length;
      const opp=remaining.filter(x=>(x.team_side==="opponent"&&(x.event_type==="goal"||x.event_type==="keeper_goal_conceded"))||(x.team_side==="own"&&x.event_type==="own_goal")).length;
      onMatchUpdated(match.home_is_own_team?own:opp,match.home_is_own_team?opp:own);
    }
  };
  const fmt=(n:number)=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
  const ownEvents=events.filter(e=>e.team_side==="own");
  const playerStats=(id:string)=>events.filter(e=>e.player_id===id);
  const count=(rows:EventRow[],types:string[])=>rows.filter(e=>types.includes(e.event_type)).length;
  const statsGroups=[
    {label:"Passe",types:["pass_success","pass_failed"]},
    {label:"Drible",types:["dribble_success","dribble_failed"]},
    {label:"Remate",types:["shot_on_target","shot_off_target","shot_post","big_chance_missed"]},
    {label:"Grandes oportunidades",types:["big_chance_missed","big_chance_converted"]},
    {label:"Recuperações",types:["recovery","interception","tackle","turnover"]},
    {label:"Faltas",types:["foul_committed","foul_suffered"]},
    {label:"Cartões",types:["yellow_card","red_card"]},
    {label:"Golos e assistências",types:["goal","own_goal","assist"]}
  ];
  const selectedStats=selectedPlayer?playerStats(selectedPlayer):[];
  const keeperStats=keeperPlayer?events.filter(e=>e.player_id===keeperPlayer):[];
  const allKeeperTypes=["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved","keeper_goal_conceded","keeper_exit_success","keeper_exit_failed","keeper_distribution_success","keeper_distribution_failed","keeper_foot_play_success","keeper_foot_play_failed"];
  const statValue=(rows:EventRow[],types:string[])=>count(rows,types);
  const actions=FIELD_ACTIONS.find(g=>g.group===activeGroup)?.items??FIELD_ACTIONS[2].items;
  const mins=fmt(elapsed);
  const recent=[...events].reverse().slice(0,8);
  return <main className="match-live-screen match-live-pro">
    <header className="match-live-topbar"><button type="button" className="match-live-back" onClick={onBack}>← Ficha do jogo</button><div className="match-live-topbar-right"><span className="match-live-status"><i/> {clock.is_running?"CRONÓMETRO ATIVO":"CENTRO DE JOGO"}</span><button type="button" className="match-live-history-toggle" onClick={()=>setShowHistory(v=>!v)}>{showHistory?"Ocultar registo":"Registo de eventos"} · {events.length}</button></div></header>
    <section className="match-live-scoreboard match-live-scoreboard-pro">
      <div className="match-live-team"><span className="match-live-team-label">{match.home_is_own_team?"NOSSA EQUIPA":"ADVERSÁRIO"}</span><strong>{homeName}</strong></div>
      <div className="match-live-score"><strong>{score.home} <small>–</small> {score.away}</strong><span>{PERIODS.find(p=>p.id===period)?.label??"Jogo"}</span></div>
      <div className="match-live-team match-live-team-away"><span className="match-live-team-label">{match.home_is_own_team?"ADVERSÁRIO":"NOSSA EQUIPA"}</span><strong>{awayName}</strong></div>
    </section>
    {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="match-live-notice" role="status">{notice}</p>}
    {clockLoading?<div className="match-live-empty">A carregar dados do encontro…</div>:<>
      <section className="match-live-clock-panel">
        <div className="match-live-clock-main"><span>CRONÓMETRO OFICIAL</span><strong>{mins}</strong><small>{clock.is_running?"A CONTAR":"PARADO"} · {PERIODS.find(p=>p.id===period)?.label}</small></div>
        <div className="match-live-clock-controls">
          <label><span>Período</span><select value={period} disabled={!canManage||clock.is_running} onChange={e=>void setNewPeriod(Number(e.target.value))}>{PERIODS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
          <label><span>Duração (min)</span><input type="number" min="1" max="60" value={duration} disabled={!canManage||clock.is_running} onChange={e=>setDuration(Math.max(1,Math.min(60,Number(e.target.value)||1)))}/></label>
          {canManage&&<button type="button" className={clock.is_running?"match-live-stop":"match-live-start"} onClick={()=>void toggleClock()}>{clock.is_running?"Pausar relógio":"Iniciar relógio"}</button>}
          {canManage&&<button type="button" className="match-live-reset" onClick={()=>{if(window.confirm("Reiniciar o cronómetro deste período?")){setElapsed(0);void persistClock({...clock,elapsed_seconds:0,is_running:false,started_at:null});}}}>Reiniciar</button>}
        </div>
      </section>
      <div className="match-live-main-grid">
        <section className="match-live-actions-panel">
          <div className="match-live-panel-heading"><div><span className="eyebrow">REGISTO RÁPIDO</span><h2>Ações da nossa equipa</h2></div><span className="match-live-event-time">{mins}</span></div>
          <label className="match-live-player-select"><span>Jogadora em ação</span><select value={selectedPlayer} onChange={e=>setSelectedPlayer(e.target.value)} disabled={!canManage}><option value="">Selecionar atleta convocada</option>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <div className="match-live-action-tabs">{FIELD_ACTIONS.map(g=><button type="button" key={g.group} className={activeGroup===g.group?"is-active":""} onClick={()=>setActiveGroup(g.group)}>{g.group}</button>)}</div>
          <div className="match-live-action-grid">{actions.map(([type,label])=><button type="button" key={type} disabled={!canManage||!selectedPlayer||saving} onClick={()=>void record(type,selectedPlayer,"own",["shot_on_target","shot_off_target","shot_post","big_chance_missed"].includes(type)?{shot_zone:goalZone,attacking_direction:attackingDirection}: {})}>{label}</button>)}</div>
          <div className="match-live-possession"><span>Posse de bola</span><div>{(["own","opponent","none"] as const).map((v)=><button type="button" key={v} className={possession===v?"is-active":""} onClick={()=>void changePossession(v)}>{v==="own"?"Nossa":v==="opponent"?"Adversária":"Sem posse"}</button>)}</div></div>
        </section>
        <section className="match-live-goalkeeper-panel">
          <div className="match-live-panel-heading"><div><span className="eyebrow">ÁREA DA GUARDA-REDES</span><h2>Estatísticas da GR</h2></div><span className="match-live-gk-mark">GR</span></div>
          <label className="match-live-player-select"><span>Guarda-redes</span><select value={keeperPlayer} onChange={e=>setKeeperPlayer(e.target.value)} disabled={!canManage}><option value="">Selecionar guarda-redes</option>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <div className="match-live-gk-grid">{KEEPER_ACTIONS.flatMap(g=>g.items).map(([type,label])=><button type="button" key={type} disabled={!canManage||!keeperPlayer||saving} onClick={()=>void record(type,keeperPlayer)}>{label}</button>)}</div>
          <div className="match-live-gk-summary">{allKeeperTypes.map(type=><div key={type}><span>{LABELS[type]??type}</span><strong>{count(keeperStats,[type])}</strong></div>)}</div><div className="match-live-gk-field-stats"><strong>Outras estatísticas da guarda-redes</strong><div className="match-live-stat-grid">{statsGroups.map(g=><article key={g.label}><span>{g.label}</span><strong>{statValue(keeperStats,g.types)}</strong></article>)}</div></div>
          <div className="match-live-goal-conceded"><p>Quando registares um golo da equipa adversária no formulário de finalização, será automaticamente associado a esta guarda-redes e contará para os seus golos sofridos.</p></div>
        </section>
      </div>
      <section className="match-live-goal-panel">
        <div className="match-live-panel-heading"><div><span className="eyebrow">FINALIZAÇÃO DETALHADA</span><h2>Registar golo</h2></div><span className="match-live-event-time">{mins}</span></div>
        <div className="match-live-goal-fields">
          <label><span>Equipa</span><select value={goalSide} onChange={e=>setGoalSide(e.target.value as "own"|"opponent")}><option value="own">Nossa equipa</option><option value="opponent">Adversária</option></select></label>
          <label><span>Marcadora</span><select value={goalPlayer} onChange={e=>setGoalPlayer(e.target.value)} disabled={goalSide==="opponent"}><option value="">Sem jogadora identificada</option>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label><span>Assistência</span><select value={goalAssist} onChange={e=>setGoalAssist(e.target.value)} disabled={goalSide==="opponent"}><option value="">Sem assistência</option>{players.filter(p=>calledUpIds.includes(p.id)&&p.id!==goalPlayer).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label><span>Tipo de golo</span><select value={goalKind} onChange={e=>setGoalKind(e.target.value)}><option value="normal">Finalização normal</option><option value="big_chance">Grande oportunidade</option><option value="set_piece">Bola parada</option><option value="own_goal">Autogolo</option></select></label>
          <label><span>Zona de remate</span><select value={goalZone} onChange={e=>setGoalZone(e.target.value)}><option value="left_before_10">Esquerda · antes dos 10 m</option><option value="left_after_10">Esquerda · depois dos 10 m</option><option value="right_before_10">Direita · antes dos 10 m</option><option value="right_after_10">Direita · depois dos 10 m</option></select></label>
          <label><span>Sentido de ataque</span><select value={attackingDirection} onChange={e=>setAttackingDirection(e.target.value as "left_to_right"|"right_to_left")}><option value="left_to_right">Esquerda → direita</option><option value="right_to_left">Direita → esquerda</option></select></label>
        </div>
        <button type="button" className="match-live-goal-submit" disabled={!canManage||saving} onClick={()=>void record(goalSide==="opponent"&&keeperPlayer?"keeper_goal_conceded":goalKind==="own_goal"?"own_goal":"goal",goalSide==="own"&&goalKind!=="own_goal"?(goalPlayer||null):goalSide==="opponent"?(keeperPlayer||null):null,goalSide,{goal_kind:goalKind,goal_zone:goalZone,attacking_direction:attackingDirection,assist_player_id:goalSide==="own"?(goalAssist||null):null})}>+ Confirmar golo</button>
      </section>
      <section className="match-live-statistics-panel">
        <div className="match-live-panel-heading"><div><span className="eyebrow">DADOS ACUMULADOS</span><h2>Estatísticas individuais</h2></div><span className="match-live-event-time">{ownEvents.length} ações</span></div>
        <div className="match-live-team-summary"><strong>Resumo coletivo da nossa equipa</strong><div className="match-live-stat-grid">{statsGroups.map(g=><article key={g.label}><span>{g.label}</span><strong>{statValue(ownEvents,g.types)}</strong></article>)}</div></div>
        <label className="match-live-player-select"><span>Consultar jogadora</span><select value={selectedPlayer} onChange={e=>setSelectedPlayer(e.target.value)}><option value="">Selecionar atleta</option>{players.filter(p=>calledUpIds.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {selectedPlayer?<div className="match-live-stat-grid">{statsGroups.map(g=><article key={g.label}><span>{g.label}</span><strong>{statValue(selectedStats,g.types)}</strong><small>{g.types.map(t=>LABELS[t]??t).join(" · ")}</small></article>)}</div>:<p className="match-live-hint">Seleciona uma jogadora para consultar os seus números.</p>}
      </section>
      {showHistory&&<section className="match-live-history-panel"><div className="match-live-panel-heading"><div><span className="eyebrow">LINHA TEMPORAL</span><h2>Últimos acontecimentos</h2></div><span>{events.length} eventos</span></div>{recent.length===0?<p className="match-live-hint">Ainda não foram registados acontecimentos.</p>:recent.map(e=><article className="match-live-history-row" key={e.id}><time>{String(e.minute).padStart(2,"0")}:{String(e.second).padStart(2,"0")}</time><span>{e.team_side==="own"?(playerMap.get(e.player_id??"")??"Equipa"):"Adversário"}</span><strong>{LABELS[e.event_type]??e.event_type}</strong>{canManage&&<button type="button" onClick={()=>void removeEvent(e.id)}>Anular</button>}</article>)}</section>}
    </>}
  </main>;
}
