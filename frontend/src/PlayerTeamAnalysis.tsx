import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

type MatchRow = { id:string; match_date:string|null; home_score:number|null; away_score:number|null; home_is_own_team:boolean; away_is_own_team:boolean; status:string; match_type:string };
type TeamRating = { match_id:string; rating:number|null; components:Record<string,unknown>|null };
type EventSummary = { team_side:string; event_type:string; period:number; event_count:number };
type TrainingSummary = { sessions_with_attendance:number; present_count:number; absent_count:number; injured_count:number; excused_count:number; average_rpe:number|null; rpe_responses:number };
const eventLabels:Record<string,string> = { goal:"Golos",shot:"Remates",shot_on_target:"Remates enquadrados",foul_committed:"Faltas cometidas",foul_suffered:"Faltas sofridas",interception:"Interceções",tackle:"Desarmes",recovery:"Recuperações",clearance:"Alívios",dribble_success:"Dribles certos",dribble_failed:"Dribles falhados",pass_success:"Passes certos",pass_failed:"Passes falhados",key_pass:"Passes-chave",yellow_card:"Cartões amarelos",red_card:"Cartões vermelhos",save:"Defesas"};
export function PlayerTeamAnalysis(){
 const [matches,setMatches]=useState<MatchRow[]>([]);
 const [ratings,setRatings]=useState<TeamRating[]>([]);
 const [events,setEvents]=useState<EventSummary[]>([]);
 const [trainingSummary,setTrainingSummary]=useState<TrainingSummary|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 useEffect(()=>{let active=true;void(async()=>{setLoading(true);setError("");try{
  const [m,r,training]=await Promise.all([
   supabase.from("competition_matches").select("id,match_date,home_score,away_score,home_is_own_team,away_is_own_team,status,match_type").order("match_date",{ascending:false,nullsFirst:false}),
   supabase.from("match_team_ratings").select("match_id,rating,components"),
   supabase.rpc("get_player_team_training_summary")
  ]);
  if(m.error)throw m.error;if(r.error)throw r.error;if(training.error)throw training.error;
  const matchRows=(m.data??[]) as MatchRow[];const ratingRows=(r.data??[]) as TeamRating[];
  const summaries=await Promise.all(matchRows.filter(match=>match.status==="completed").map(async match=>{const {data,error:rpcError}=await supabase.rpc("get_player_match_team_event_summary",{p_match_id:match.id});if(rpcError){console.warn("Resumo coletivo indisponível:",rpcError.message);return [] as EventSummary[];}return (data??[]) as EventSummary[];}));
  if(active){setMatches(matchRows);setRatings(ratingRows);setEvents(summaries.flat().filter(row=>row.team_side==="own"));setTrainingSummary(((training.data??[]) as TrainingSummary[])[0]??null);}
 }catch(e){console.error("Erro ao carregar análise coletiva:",e);if(active)setError("Não foi possível carregar a análise coletiva da equipa.");}finally{if(active)setLoading(false);}})();return()=>{active=false;};},[]);
 const completed=matches.filter(m=>m.status==="completed"&&m.home_score!==null&&m.away_score!==null);
 const outcomes=completed.reduce((acc,m)=>{const own=m.home_is_own_team?m.home_score!:m.away_score!;const opp=m.home_is_own_team?m.away_score!:m.home_score!;if(own>opp)acc.wins++;else if(own<opp)acc.losses++;else acc.draws++;acc.goalsFor+=own;acc.goalsAgainst+=opp;return acc;},{wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0});
 const averageRating=ratings.length?ratings.reduce((sum,row)=>sum+Number(row.rating??0),0)/ratings.length:null;
 const eventTotals=useMemo(()=>{const totals=new Map<string,number>();for(const row of events)totals.set(row.event_type,(totals.get(row.event_type)??0)+Number(row.event_count));return [...totals.entries()].sort((a,b)=>b[1]-a[1]);},[events]);
 return <div className="content player-team-analysis"><div className="section-heading"><div><span className="eyebrow">EQUIPA · DADOS COLETIVOS</span><h2>Análise coletiva</h2><p>Resultados e indicadores da equipa. Não são apresentados dados individuais das colegas.</p></div></div>
 {loading?<div className="empty-state"><strong>A carregar os indicadores coletivos…</strong></div>:error?<div className="empty-state"><strong>{error}</strong></div>:<>
 <section className="staff-stats player-team-kpis"><article><span>Jogos realizados</span><strong>{completed.length}</strong></article><article><span>Vitórias</span><strong>{outcomes.wins}</strong></article><article><span>Empates</span><strong>{outcomes.draws}</strong></article><article><span>Derrotas</span><strong>{outcomes.losses}</strong></article><article><span>Golos marcados</span><strong>{outcomes.goalsFor}</strong></article><article><span>Golos sofridos</span><strong>{outcomes.goalsAgainst}</strong></article><article><span>Rating coletivo médio</span><strong>{averageRating===null?"—":averageRating.toFixed(2)}</strong></article></section>
 <section className="player-team-analysis-panel"><div className="player-team-panel-heading"><div><span className="eyebrow">TRABALHO DA EQUIPA</span><h3>Resumo coletivo dos treinos</h3></div><span>{trainingSummary?.sessions_with_attendance??0} sessões com registos</span></div><div className="player-team-event-grid"><article><span>Presenças</span><strong>{trainingSummary?.present_count??0}</strong></article><article><span>Faltas injustificadas</span><strong>{trainingSummary?.absent_count??0}</strong></article><article><span>Faltas justificadas</span><strong>{trainingSummary?.excused_count??0}</strong></article><article><span>Lesões</span><strong>{trainingSummary?.injured_count??0}</strong></article><article><span>RPE médio da equipa</span><strong>{trainingSummary?.average_rpe===null||trainingSummary?.average_rpe===undefined?"—":Number(trainingSummary.average_rpe).toFixed(2)}</strong></article></div></section>
 <section className="player-team-analysis-panel"><div className="player-team-panel-heading"><div><span className="eyebrow">DESEMPENHO DA EQUIPA</span><h3>Indicadores coletivos dos jogos</h3></div><span>{eventTotals.reduce((n,row)=>n+row[1],0)} ações registadas</span></div>
 {eventTotals.length===0?<p className="roster-empty-history">Ainda não existem eventos coletivos suficientes para apresentar indicadores.</p>:<div className="player-team-event-grid">{eventTotals.map(([key,value])=><article key={key}><span>{eventLabels[key]??key.replaceAll("_"," ")}</span><strong>{value}</strong></article>)}</div>}
 </section>
 <section className="player-team-analysis-panel"><div className="player-team-panel-heading"><div><span className="eyebrow">HISTÓRICO COMPETITIVO</span><h3>Resultados da equipa</h3></div><span>{matches.length} jogos</span></div>
 <div className="player-team-results">{matches.map(m=>{const own=m.home_is_own_team?m.home_score:m.away_score;const opp=m.home_is_own_team?m.away_score:m.home_score;const label=own===null||opp===null?"Por disputar":own>opp?"Vitória":own<opp?"Derrota":"Empate";return <article key={m.id}><div><strong>{m.match_date?formatDatePt(m.match_date):"Data por definir"}</strong><span>{m.match_type==="friendly"?"Amigável":"Oficial"}</span></div><strong>{own===null||opp===null?"—":own+" – "+opp}</strong><span>{label}</span></article>;})}</div>
 </section>
 </>}
 </div>;
}
