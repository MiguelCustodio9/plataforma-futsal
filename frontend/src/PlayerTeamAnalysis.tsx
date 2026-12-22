import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

type MatchRow = { id:string; match_date:string|null; home_score:number|null; away_score:number|null; home_is_own_team:boolean; away_is_own_team:boolean; status:string; match_type:string; competitions:{season_label:string}[]|null };
const currentDate=new Date();
const currentSeasonStartYear=currentDate.getMonth()>=6?currentDate.getFullYear():currentDate.getFullYear()-1;
const currentSeasonLabel=`${currentSeasonStartYear}/${currentSeasonStartYear+1}`;
const currentSeasonStart=`${currentSeasonStartYear}-07-01`;
const currentSeasonEnd=`${currentSeasonStartYear+1}-06-30`;
type TeamRating = { match_id:string; rating:number|null; components:Record<string,unknown>|null };
type EventSummary = { team_side:string; event_type:string; period:number; event_count:number };
type TrainingSummary = { sessions_with_attendance:number; present_count:number; absent_count:number; injured_count:number; excused_count:number; average_rpe:number|null; rpe_responses:number };
type ConvocationSummary = { matches_with_records:number; called_up_count:number; not_called_count:number; injured_count:number; total_statuses:number };
const eventLabels:Record<string,string> = { goal:"Golos",own_goal:"Autogolos",assist:"Assistências",shot:"Remates",shot_on_target:"Remates à baliza",shot_off_target:"Remates para fora",shot_post:"Remates ao poste",shot_blocked:"Remates bloqueados",big_chance_converted:"Grandes oportunidades aproveitadas",big_chance_missed:"Grandes oportunidades falhadas",foul_committed:"Faltas cometidas",foul_suffered:"Faltas sofridas",interception:"Interceções",tackle:"Desarmes",recovery:"Recuperações",anticipation:"Antecipações",turnover:"Perdas de bola",dribble_success:"Dribles certos",dribble_failed:"Dribles falhados",pass_success:"Passes certos",pass_failed:"Passes falhados",yellow_card:"Cartões amarelos",red_card:"Cartões vermelhos",error_causing_goal:"Erros que originaram golos",keeper_save_incomplete:"Defesas incompletas da GR",keeper_save_complete:"Defesas completas da GR",keeper_difficult_save:"Defesas difíceis da GR",keeper_big_chance_saved:"Grandes oportunidades defendidas",keeper_goal_conceded:"Golos sofridos pela GR",keeper_distribution_success:"Reposições certas da GR",keeper_distribution_failed:"Reposições falhadas da GR",keeper_exit_success:"Saídas certas da GR",keeper_exit_failed:"Saídas falhadas da GR",keeper_foot_play_success:"Saídas de pés certas da GR",keeper_foot_play_failed:"Saídas de pés falhadas da GR",opponent_shot:"Remates adversários",team_kick_in:"Foras da equipa",team_corner:"Cantos da equipa",team_free_kick:"Livres da equipa",penalty_goal:"Penáltis convertidos",penalty_saved:"Penáltis defendidos",penalty_post:"Penáltis ao poste",penalty_wide:"Penáltis falhados" };

export function PlayerTeamAnalysis(){
 const [matches,setMatches]=useState<MatchRow[]>([]);
 const [ratings,setRatings]=useState<TeamRating[]>([]);
 const [events,setEvents]=useState<EventSummary[]>([]);
 const [trainingSummary,setTrainingSummary]=useState<TrainingSummary|null>(null);
 const [convocationSummary,setConvocationSummary]=useState<ConvocationSummary|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");

 useEffect(()=>{
  let active=true;
  void(async()=>{
   setLoading(true);setError("");
   try{
    const [matchResult,ratingResult,trainingResult,convocationResult]=await Promise.all([
     supabase.from("competition_matches").select("id,match_date,home_score,away_score,home_is_own_team,away_is_own_team,status,match_type,competitions(season_label)").or("home_is_own_team.eq.true,away_is_own_team.eq.true").order("match_date",{ascending:false,nullsFirst:false}),
     supabase.from("match_team_ratings").select("match_id,rating,components"),
     supabase.rpc("get_player_team_training_summary"),
     supabase.rpc("get_player_team_convocation_summary")
    ]);
    if(matchResult.error)throw matchResult.error;
    if(ratingResult.error)throw ratingResult.error;
    if(trainingResult.error)throw trainingResult.error;
    if(convocationResult.error)throw convocationResult.error;
    const ownMatches=((matchResult.data??[]) as MatchRow[]).filter(match=>
     match.competitions?.some(competition=>competition.season_label===currentSeasonLabel)||
     ((!match.competitions||match.competitions.length===0)&&match.match_date!==null&&match.match_date>=currentSeasonStart&&match.match_date<=currentSeasonEnd)
    );
    const ownMatchIds=new Set(ownMatches.map(match=>match.id));
    const ownRatings=((ratingResult.data??[]) as TeamRating[]).filter(row=>ownMatchIds.has(row.match_id));
    const summaries=await Promise.all(ownMatches.filter(match=>match.status==="completed").map(async match=>{
     const {data,error:rpcError}=await supabase.rpc("get_player_match_team_event_summary",{p_match_id:match.id});
     if(rpcError){console.warn("Resumo coletivo indisponível:",rpcError.message);return [] as EventSummary[];}
     return (data??[]) as EventSummary[];
    }));
    if(active){
     setMatches(ownMatches);setRatings(ownRatings);
     setEvents(summaries.flat().filter(row=>row.team_side==="own"));
     setTrainingSummary(((trainingResult.data??[]) as TrainingSummary[])[0]??null);
     setConvocationSummary(((convocationResult.data??[]) as ConvocationSummary[])[0]??null);
    }
   }catch(e){console.error("Erro ao carregar análise coletiva:",e);if(active)setError("Não foi possível carregar a análise coletiva da equipa.");}
   finally{if(active)setLoading(false);}
  })();
  return()=>{active=false;};
 },[]);

 const completed=matches.filter(m=>m.status==="completed"&&m.home_score!==null&&m.away_score!==null);
 const outcomes=completed.reduce((acc,m)=>{
  const own=m.home_is_own_team?m.home_score!:m.away_score!;
  const opp=m.home_is_own_team?m.away_score!:m.home_score!;
  if(own>opp)acc.wins++;else if(own<opp)acc.losses++;else acc.draws++;
  acc.goalsFor+=own;acc.goalsAgainst+=opp;return acc;
 },{wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0});
 const averageRating=ratings.length?ratings.reduce((sum,row)=>sum+Number(row.rating??0),0)/ratings.length:null;
 const eventTotals=useMemo(()=>{const totals=new Map<string,number>();for(const row of events)totals.set(row.event_type,(totals.get(row.event_type)??0)+Number(row.event_count));return [...totals.entries()].sort((a,b)=>b[1]-a[1]);},[events]);
 const totalEvents=eventTotals.reduce((n,row)=>n+row[1],0);
 const convocationTotals={calledUp:convocationSummary?.called_up_count??0,notCalled:convocationSummary?.not_called_count??0,injured:convocationSummary?.injured_count??0};
 const convocationMatches=convocationSummary?.matches_with_records??0;
 const winRate=completed.length?Math.round(outcomes.wins/completed.length*100):0;

 return <main className="content team-analysis-redesign">
  <header className="team-analysis-redesign-hero">
   <div><span className="eyebrow">{`NÚCLEO · ÉPOCA ${currentSeasonLabel}`}</span><h2>Análise coletiva</h2><p>Uma leitura global do rendimento da equipa, dentro e fora do campo.</p></div>
   <div className="team-analysis-hero-emblem" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none"><path d="M8 32h48M32 8v48M15 15l34 34M49 15 15 49" stroke="currentColor" strokeWidth="1.2" opacity=".3"/><circle cx="32" cy="32" r="22" stroke="currentColor" strokeWidth="1.5"/><circle cx="32" cy="32" r="7" stroke="currentColor" strokeWidth="1.5"/></svg><strong>TEAM</strong><small>PERFORMANCE</small></div>
  </header>
  {loading?<div className="team-analysis-redesign-loading"><span/><strong>A consolidar os dados da equipa…</strong></div>:error?<div className="empty-state"><strong>{error}</strong></div>:<>
   <section className="team-analysis-kpi-grid" aria-label="Indicadores competitivos">
    <article className="team-analysis-kpi team-analysis-kpi-primary"><span>Jogos concluídos</span><strong>{completed.length}</strong><small>{matches.length} jogos da nossa equipa no calendário</small></article>
    <article className="team-analysis-kpi"><span>Vitórias</span><strong>{outcomes.wins}</strong><small>{winRate}% de vitórias</small></article>
    <article className="team-analysis-kpi"><span>Golos marcados</span><strong>{outcomes.goalsFor}</strong><small>Produção ofensiva</small></article>
    <article className="team-analysis-kpi"><span>Golos sofridos</span><strong>{outcomes.goalsAgainst}</strong><small>Indicador defensivo</small></article>
    <article className="team-analysis-kpi"><span>Rating coletivo</span><strong>{averageRating===null?"—":averageRating.toFixed(2)}<small>/5</small></strong><small>Média dos jogos avaliados</small></article>
   </section>
   <section className="team-analysis-redesign-panel team-analysis-convocations-panel"><header><div><span className="eyebrow">DISPONIBILIDADE</span><h3>Estatísticas das convocatórias</h3></div><span className="team-analysis-total-pill">{convocationMatches} jogos com registo</span></header>{(convocationSummary?.total_statuses??0)>0?<div className="team-analysis-training-stats"><div><span>Convocadas</span><strong>{convocationTotals.calledUp}</strong></div><div><span>Não convocadas</span><strong>{convocationTotals.notCalled}</strong></div><div><span>Lesionadas</span><strong>{convocationTotals.injured}</strong></div><div><span>Estados registados</span><strong>{convocationTotals.calledUp+convocationTotals.notCalled+convocationTotals.injured}</strong></div></div>:<div className="team-analysis-empty-inline">Ainda não existem estados de convocatória guardados nos jogos concluídos.</div>}</section>
   <div className="team-analysis-redesign-columns">
    <section className="team-analysis-redesign-panel team-analysis-results-panel">
     <header><div><span className="eyebrow">COMPETIÇÃO</span><h3>Balanço de resultados</h3></div><span className="team-analysis-total-pill">{completed.length} jogos</span></header>
     <div className="team-analysis-outcome-bars">
      <div><span>Vitórias</span><div><i style={{width:`${completed.length?outcomes.wins/completed.length*100:0}%`}}/></div><strong>{outcomes.wins}</strong></div>
      <div><span>Empates</span><div><i style={{width:`${completed.length?outcomes.draws/completed.length*100:0}%`}}/></div><strong>{outcomes.draws}</strong></div>
      <div><span>Derrotas</span><div><i style={{width:`${completed.length?outcomes.losses/completed.length*100:0}%`}}/></div><strong>{outcomes.losses}</strong></div>
     </div>
     <div className="team-analysis-goal-balance"><div><small>MARCADOS</small><strong>{outcomes.goalsFor}</strong></div><span>:</span><div><small>SOFRIDOS</small><strong>{outcomes.goalsAgainst}</strong></div></div>
    </section>
    <section className="team-analysis-redesign-panel team-analysis-training-panel">
     <header><div><span className="eyebrow">PREPARAÇÃO</span><h3>Assiduidade coletiva</h3></div><span className="team-analysis-panel-symbol" aria-hidden="true">⌁</span></header>
     <div className="team-analysis-training-highlight"><strong>{trainingSummary?.present_count??0}</strong><span>presenças registadas</span></div>
     <div className="team-analysis-training-stats">
      <div><span>Faltas injustificadas</span><strong>{trainingSummary?.absent_count??0}</strong></div>
      <div><span>Faltas justificadas</span><strong>{trainingSummary?.excused_count??0}</strong></div>
      <div><span>Registos de lesão</span><strong>{trainingSummary?.injured_count??0}</strong></div>
      <div><span>RPE médio</span><strong>{trainingSummary?.average_rpe===null||trainingSummary?.average_rpe===undefined?"—":Number(trainingSummary.average_rpe).toFixed(2)+"/5"}</strong></div>
     </div>
     <small>{trainingSummary?.sessions_with_attendance??0} sessões com assiduidade · {trainingSummary?.rpe_responses??0} avaliações de esforço</small>
    </section>
   </div>
   <section className="team-analysis-redesign-panel team-analysis-actions-panel">
    <header><div><span className="eyebrow">JOGO · INDICADORES</span><h3>Ações coletivas registadas</h3></div><div className="team-analysis-action-total"><strong>{totalEvents}</strong><span>ações</span></div></header>
    {eventTotals.length===0?<div className="team-analysis-empty-inline">Ainda não existem ações coletivas registadas nos jogos da equipa.</div>:<div className="team-analysis-action-grid">{eventTotals.map(([key,value])=><article key={key}><span>{eventLabels[key]??key.replaceAll("_"," ")}</span><strong>{value}</strong><div><i style={{width:`${Math.max(3,value/Math.max(...eventTotals.map(x=>x[1]))*100)}%`}}/></div></article>)}</div>}
   </section>
   <section className="team-analysis-redesign-panel team-analysis-history-panel">
    <header><div><span className="eyebrow">HISTÓRICO</span><h3>Jogos da nossa equipa</h3></div><span className="team-analysis-total-pill">{matches.length} encontros</span></header>
    {matches.length===0?<div className="team-analysis-empty-inline">Ainda não existem jogos associados à nossa equipa.</div>:<div className="team-analysis-match-table"><div className="team-analysis-match-table-head"><span>Data</span><span>Tipo</span><span>Resultado</span><span>Desfecho</span></div>{matches.map(match=>{
     const own=match.home_is_own_team?match.home_score:match.away_score;
     const opp=match.home_is_own_team?match.away_score:match.home_score;
     const label=own===null||opp===null?"Por disputar":own>opp?"Vitória":own<opp?"Derrota":"Empate";
     return <article key={match.id}><strong>{match.match_date?formatDatePt(match.match_date):"—"}</strong><span>{match.match_type==="friendly"?"Amigável":"Oficial"}</span><b>{own===null||opp===null?"—":own+" – "+opp}</b><em className={label==="Vitória"?"win":label==="Derrota"?"loss":label==="Empate"?"draw":"pending"}>{label}</em></article>;
    })}</div>}
   </section>
   <p className="team-analysis-privacy">Esta área apresenta exclusivamente dados coletivos da nossa equipa. As estatísticas individuais das outras jogadoras permanecem privadas.</p>
  </>}
 </main>;
}
