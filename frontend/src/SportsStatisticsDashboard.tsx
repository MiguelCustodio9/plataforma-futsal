import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { seasonLabelFromDate } from "./matchRatings";
type MatchRow={id:string;match_date:string|null;home_score:number|null;away_score:number|null;home_is_own_team:boolean;away_is_own_team:boolean;match_type:"official"|"friendly";status:string};
type EventRow={match_id:string;team_side:string;player_id:string|null;event_type:string;period:number;minute:number;second:number};
type RatingRow={match_id:string;player_id:string;season_label:string;rating:number;minutes_played:number;goals:number;assists:number;goals_conceded:number;stats:Record<string,number>|null};
type TeamRating={match_id:string;rating:number;components:Record<string,number>|null};
type PlayerRow={id:string;name:string};
type PossessionRow={match_id:string;team_side:string;start_minute:number;start_second:number;end_minute:number|null;end_second:number|null};
const count=(rows:EventRow[],types:string[])=>rows.filter(row=>types.includes(row.event_type)).length;
const pct=(n:number,d:number)=>d?Math.round(n/d*100):null;
const fmt=(n:number)=>new Intl.NumberFormat("pt-PT",{maximumFractionDigits:1}).format(n);
function StatCard({label,value,detail}:{label:string;value:string|number;detail?:string}){return <article className="advanced-stat-card"><span>{label}</span><strong>{value}</strong>{detail&&<small>{detail}</small>}</article>;}
function BarChart({title,items}:{title:string;items:{label:string;value:number;detail?:string}[]}){const max=Math.max(1,...items.map(x=>x.value));return <section className="advanced-chart-card"><h3>{title}</h3>{items.length===0?<p className="advanced-stat-empty">Ainda não existem dados suficientes.</p>:<div className="advanced-bars">{items.map(item=><div className="advanced-bar-row" key={item.label}><span>{item.label}</span><div><i style={{width:(Math.max(item.value>0?2:0,item.value/max*100))+"%"}}/></div><b>{fmt(item.value)}{item.detail?" · "+item.detail:""}</b></div>)}</div>}</section>;}
export function SportsStatisticsDashboard(){
 const [matches,setMatches]=useState<MatchRow[]>([]),[events,setEvents]=useState<EventRow[]>([]),[ratings,setRatings]=useState<RatingRow[]>([]),[teamRatings,setTeamRatings]=useState<TeamRating[]>([]),[players,setPlayers]=useState<PlayerRow[]>([]),[possession,setPossession]=useState<PossessionRow[]>([]);
 const [season,setSeason]=useState("all"),[kind,setKind]=useState<"all"|"official"|"friendly">("all"),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let active=true;void(async()=>{setLoading(true);setError("");try{
  const [m,p]=await Promise.all([supabase.from("competition_matches").select("id,match_date,home_score,away_score,home_is_own_team,away_is_own_team,match_type,status").or("home_is_own_team.eq.true,away_is_own_team.eq.true").eq("status","completed").order("match_date",{ascending:true}),supabase.from("players").select("id,name").neq("status","arquivada").order("name")]);
  if(m.error)throw m.error;if(p.error)throw p.error;const matchRows=(m.data??[]) as MatchRow[];const ids=matchRows.map(x=>x.id);
  let ev:EventRow[]=[],pr:RatingRow[]=[],tr:TeamRating[]=[],ps:PossessionRow[]=[];
  if(ids.length){const [e,r,t,s]=await Promise.all([supabase.from("match_events").select("match_id,team_side,player_id,event_type,period,minute,second").in("match_id",ids).eq("team_side","own"),supabase.from("match_player_ratings").select("match_id,player_id,season_label,rating,minutes_played,goals,assists,goals_conceded,stats").in("match_id",ids),supabase.from("match_team_ratings").select("match_id,rating,components").in("match_id",ids),supabase.from("match_possession_segments").select("match_id,team_side,start_minute,start_second,end_minute,end_second").in("match_id",ids)]);
   if(e.error)throw e.error;if(r.error&&r.error.code!=="42P01")throw r.error;if(t.error&&t.error.code!=="42P01")throw t.error;if(s.error)throw s.error;ev=(e.data??[]) as EventRow[];pr=(r.data??[]) as RatingRow[];tr=(t.data??[]) as TeamRating[];ps=(s.data??[]) as PossessionRow[];}
  if(active){setMatches(matchRows);setPlayers((p.data??[]) as PlayerRow[]);setEvents(ev);setRatings(pr);setTeamRatings(tr);setPossession(ps);}
 }catch(e){if(active)setError(e instanceof Error?e.message:"Não foi possível carregar as estatísticas.");}finally{if(active)setLoading(false);}})();return()=>{active=false;};},[]);
 const seasons=useMemo(()=>[...new Set(matches.map(m=>seasonLabelFromDate(m.match_date)))].sort((a,b)=>b.localeCompare(a)),[matches]);
 const filteredMatches=useMemo(()=>matches.filter(m=>(season==="all"||seasonLabelFromDate(m.match_date)===season)&&(kind==="all"||m.match_type===kind)),[matches,season,kind]);
 const matchIds=new Set(filteredMatches.map(m=>m.id)),filteredEvents=events.filter(e=>matchIds.has(e.match_id)),filteredRatings=ratings.filter(r=>matchIds.has(r.match_id)),filteredTeamRatings=teamRatings.filter(r=>matchIds.has(r.match_id));
 const played=filteredMatches.filter(m=>m.home_score!==null&&m.away_score!==null);
 const outcomes=played.reduce((a,m)=>{const own=m.home_is_own_team?m.home_score!:m.away_score!,opp=m.home_is_own_team?m.away_score!:m.home_score!;if(own>opp)a.wins++;else if(own===opp)a.draws++;else a.losses++;a.gf+=own;a.ga+=opp;return a;},{wins:0,draws:0,losses:0,gf:0,ga:0});
 const shots=count(filteredEvents,["shot_on_target","shot_off_target","shot_post"]),shotsOn=count(filteredEvents,["shot_on_target"]),passAttempts=count(filteredEvents,["pass_success","pass_failed"]),passSuccess=count(filteredEvents,["pass_success"]),chanceAttempts=count(filteredEvents,["big_chance_converted","big_chance_missed"]),chancesWon=count(filteredEvents,["big_chance_converted"]);
 const possessionTotals=possession.filter(r=>matchIds.has(r.match_id)).reduce((a,r)=>{if(r.end_minute===null||r.end_second===null)return a;const seconds=Math.max(0,r.end_minute*60+r.end_second-r.start_minute*60-r.start_second);if(r.team_side==="own")a.own+=seconds;else a.opponent+=seconds;return a;},{own:0,opponent:0});
 const possessionPct=possessionTotals.own+possessionTotals.opponent?Math.round(possessionTotals.own/(possessionTotals.own+possessionTotals.opponent)*100):null;
 const averageTeamRating=filteredTeamRatings.length?filteredTeamRatings.reduce((s,r)=>s+Number(r.rating||0),0)/filteredTeamRatings.length:null;
 const dribbleAttempts=count(filteredEvents,["dribble_success","dribble_failed"]),dribbleSuccess=count(filteredEvents,["dribble_success"]);
 const keeperSaves=count(filteredEvents,["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"]);
 const goalsConcededByKeepers=filteredRatings.reduce((sum,row)=>sum+Number(row.goals_conceded||0),0);
 const foulsCommitted=count(filteredEvents,["foul_committed"]),yellowCards=count(filteredEvents,["yellow_card"]),redCards=count(filteredEvents,["red_card"]);
 const playerMap=new Map(players.map(p=>[p.id,p.name]));
 const playerTotals=filteredRatings.reduce((map,r)=>{const v=map.get(r.player_id)??{id:r.player_id,name:playerMap.get(r.player_id)??"Atleta",games:0,minutes:0,goals:0,assists:0,rating:0,ratings:0,conceded:0};v.games++;v.minutes+=Number(r.minutes_played)||0;v.goals+=Number(r.goals)||0;v.assists+=Number(r.assists)||0;v.rating+=Number(r.rating)||0;v.ratings++;v.conceded+=Number(r.goals_conceded)||0;map.set(r.player_id,v);return map;},new Map<string,{id:string;name:string;games:number;minutes:number;goals:number;assists:number;rating:number;ratings:number;conceded:number}>());
 const leaders=[...playerTotals.values()];
 const trend=played.slice(-8).map(m=>({label:m.match_date?new Date(m.match_date+"T12:00:00").toLocaleDateString("pt-PT",{day:"2-digit",month:"2-digit"}):"—",value:m.home_is_own_team?m.home_score!:m.away_score!,detail:String(m.home_is_own_team?m.away_score!:m.home_score!)}));
 const topScorers=[...leaders].filter(x=>x.goals>0).sort((a,b)=>b.goals-a.goals).slice(0,5),topAssists=[...leaders].filter(x=>x.assists>0).sort((a,b)=>b.assists-a.assists).slice(0,5),topRatings=[...leaders].filter(x=>x.ratings>0&&x.minutes>=20).sort((a,b)=>b.rating/b.ratings-a.rating/a.ratings).slice(0,5);
 const teamTrend=filteredTeamRatings.slice().sort((a,b)=>String(filteredMatches.find(m=>m.id===a.match_id)?.match_date??"").localeCompare(String(filteredMatches.find(m=>m.id===b.match_id)?.match_date??""))).slice(-8).map(r=>({label:filteredMatches.find(m=>m.id===r.match_id)?.match_date?new Date(filteredMatches.find(m=>m.id===r.match_id)!.match_date!+"T12:00:00").toLocaleDateString("pt-PT",{day:"2-digit",month:"2-digit"}):"—",value:Number(r.rating)||0}));
 const actionBars=[{label:"Recuperações",value:count(filteredEvents,["recovery"])},{label:"Interceções",value:count(filteredEvents,["interception"])},{label:"Desarmes",value:count(filteredEvents,["tackle"])},{label:"Perdas de bola",value:count(filteredEvents,["turnover"])},{label:"Passes chave",value:count(filteredEvents,["key_pass"])},{label:"Grandes oportunidades",value:chanceAttempts,detail:chanceAttempts?(pct(chancesWon,chanceAttempts)+"% aproveitadas"):""}];
 if(loading)return <div className="content advanced-statistics"><div className="empty-state">A carregar estatísticas da equipa…</div></div>;
 return <div className="content advanced-statistics">
  <header className="advanced-statistics-header"><div><span className="eyebrow">PAINEL DESPORTIVO · ESTATÍSTICAS REAIS</span><h2>Resumo da equipa</h2><p>Indicadores calculados a partir dos resultados e acontecimentos registados nos jogos.</p></div><div className="advanced-stat-filters"><label>Época<select value={season} onChange={e=>setSeason(e.target.value)}><option value="all">Todas as épocas</option>{seasons.map(s=><option key={s}>{s}</option>)}</select></label><label>Tipo de jogo<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="all">Todos</option><option value="official">Oficiais</option><option value="friendly">Amigáveis</option></select></label></div></header>
  {error&&<p className="form-error" role="alert">{error}</p>}
  <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">RESULTADOS</span><h3>Época competitiva</h3></div><span>{played.length} jogos com resultado</span></div><div className="advanced-stat-grid">
   <StatCard label="Jogos concluídos" value={filteredMatches.length}/><StatCard label="Vitórias" value={outcomes.wins}/><StatCard label="Empates" value={outcomes.draws}/><StatCard label="Derrotas" value={outcomes.losses}/><StatCard label="Golos marcados" value={outcomes.gf}/><StatCard label="Golos sofridos" value={outcomes.ga}/><StatCard label="Média de golos marcados" value={played.length?fmt(outcomes.gf/played.length):"—"}/><StatCard label="Saldo de golos" value={outcomes.gf-outcomes.ga}/>
  </div></section>
  <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">EXECUÇÃO TÉCNICA E TÁTICA</span><h3>Indicadores coletivos</h3></div></div><div className="advanced-stat-grid">
   <StatCard label="Classificação média" value={averageTeamRating===null?"—":averageTeamRating.toFixed(2)+"/10"} detail={filteredTeamRatings.length+" jogos avaliados"}/>
   <StatCard label="Precisão de passe" value={passAttempts?(pct(passSuccess,passAttempts)+"%"):"—"} detail={passAttempts?passSuccess+" certos / "+passAttempts+" tentados":"Sem tentativas registadas"}/>
   <StatCard label="Remates enquadrados" value={shots?(pct(shotsOn,shots)+"%"):"—"} detail={shots?shotsOn+" enquadrados / "+shots+" remates":"Sem remates registados"}/>
   <StatCard label="Grandes oportunidades" value={chanceAttempts} detail={chanceAttempts?chancesWon+" aproveitadas · "+(chanceAttempts-chancesWon)+" perdidas":"Sem registos"}/>
   <StatCard label="Taxa de concretização" value={chanceAttempts?(pct(chancesWon,chanceAttempts)+"%"):"—"}/>
   <StatCard label="Posse de bola" value={possessionPct===null?"—":possessionPct+"%"} detail={possessionTotals.own+possessionTotals.opponent?"Duração dos segmentos de posse":"Sem segmentos de posse guardados"}/>
   <StatCard label="Passes chave" value={count(filteredEvents,["key_pass"])}/>
   <StatCard label="Dribles eficazes" value={dribbleAttempts?(pct(dribbleSuccess,dribbleAttempts)+"%"):"—"} detail={dribbleAttempts?dribbleSuccess+" eficazes / "+dribbleAttempts+" tentados":"Sem tentativas registadas"}/>
   <StatCard label="Ações defensivas" value={count(filteredEvents,["recovery","interception","tackle"])} detail="Recuperações + interceções + desarmes"/>
   <StatCard label="Perdas de bola" value={count(filteredEvents,["turnover"])}/>
   <StatCard label="Defesas das GR" value={keeperSaves}/><StatCard label="Golos sofridos pela GR" value={goalsConcededByKeepers}/>
   <StatCard label="Faltas cometidas" value={foulsCommitted}/><StatCard label="Cartões" value={yellowCards+redCards} detail={yellowCards+" amarelos · "+redCards+" vermelhos"}/>
  </div></section>
  <section className="advanced-stat-charts"><BarChart title="Golos por jogo · marcados (adversário)" items={trend}/><BarChart title="Evolução da classificação coletiva" items={teamTrend}/><BarChart title="Ações defensivas e criação" items={actionBars}/></section>
  <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">DESTAQUES INDIVIDUAIS</span><h3>Produção das atletas</h3></div><span>Dados dos jogos com classificações guardadas</span></div><div className="advanced-stat-leader-grid">
   <BarChart title="Melhores marcadoras" items={topScorers.map(p=>({label:p.name,value:p.goals,detail:p.games+" jogos"}))}/>
   <BarChart title="Mais assistências" items={topAssists.map(p=>({label:p.name,value:p.assists,detail:p.games+" jogos"}))}/>
   <BarChart title="Melhores classificações · mínimo 20 min" items={topRatings.map(p=>({label:p.name,value:Number((p.rating/p.ratings).toFixed(2)),detail:p.ratings+" jogos"}))}/>
  </div><div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Atleta</th><th>Jogos</th><th>Minutos</th><th>Golos</th><th>Assist.</th><th>Média</th></tr></thead><tbody>{leaders.sort((a,b)=>b.rating/b.ratings-a.rating/a.ratings).map(p=><tr key={p.id}><td>{p.name}</td><td>{p.games}</td><td>{Math.round(p.minutes)}</td><td>{p.goals}</td><td>{p.assists}</td><td>{p.ratings?(p.rating/p.ratings).toFixed(2):"—"}</td></tr>)}</tbody></table></div></section>
  <p className="advanced-stat-footnote">Os indicadores individuais dependem dos jogos concluídos e das classificações automáticas guardadas. Os jogos sem registo detalhado não são tratados como zero ações. A posse é um indicador descritivo, não um objetivo de classificação.</p>
 </div>;
}
