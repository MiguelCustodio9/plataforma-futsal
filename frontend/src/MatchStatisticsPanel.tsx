import { useEffect,useMemo,useState } from "react";
import { supabase } from "./lib/supabase";
import { recalculateMatchRatings } from "./recalculateMatchRatings";
type Player={id:string;name:string};
type SquadStatus={player_id:string;status:"called_up"|"not_called"|"injured"};
type EventRow={id:string;player_id:string|null;event_type:string;team_side:string;period:number;minute:number;second:number;details:Record<string,unknown>};
type Substitution={player_out_id:string;player_in_id:string;position_slot:string|null;period:number;minute:number;second:number};
type PlayerRating={player_id:string;rating:number|null;minutes_played:number;goals:number;assists:number;goals_conceded:number;stats:Record<string,number>|null};
type TeamRating={rating:number;components:Record<string,number>|null};
type Possession={team_side:string;start_minute:number;start_second:number;end_minute:number|null;end_second:number|null};
const total=(rows:EventRow[],types:string[])=>rows.filter(r=>types.includes(r.event_type)).length;
const rate=(rows:EventRow[],good:string[],bad:string[])=>{const a=total(rows,good),b=total(rows,bad);return a+b?Math.round(a/(a+b)*100):null;};
const showRate=(value:number|null)=>value===null?"—":value+"%";
function Metric({label,value,detail}:{label:string;value:string|number;detail?:string}){return <article className="advanced-stat-card"><span>{label}</span><strong>{value}</strong>{detail&&<small>{detail}</small>}</article>;}
function ActionBars({rows}:{rows:{label:string;value:number}[]}){const max=Math.max(1,...rows.map(x=>x.value));return <div className="advanced-bars">{rows.map(x=><div className="advanced-bar-row" key={x.label}><span>{x.label}</span><div><i style={{width:(x.value/max*100)+"%"}}/></div><b>{x.value}</b></div>)}</div>;}
export function MatchStatisticsPanel({matchId,players}:{matchId:string;players:Player[]}){
 const [events,setEvents]=useState<EventRow[]>([]),[substitutions,setSubstitutions]=useState<Substitution[]>([]),[squadStatuses,setSquadStatuses]=useState<SquadStatus[]>([]),[ratings,setRatings]=useState<PlayerRating[]>([]),[teamRating,setTeamRating]=useState<TeamRating|null>(null),[possession,setPossession]=useState<Possession[]>([]),[playerPositions,setPlayerPositions]=useState<Map<string,string[]>>(new Map()),[selected,setSelected]=useState(""),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{let active=true;void(async()=>{setLoading(true);setError("");try{
  await recalculateMatchRatings(matchId);
   const [e,p,t,s,l,positions,profiles,subs,squadResult]=await Promise.all([
   supabase.from("match_events").select("id,player_id,event_type,team_side,period,minute,second,details").eq("match_id",matchId).eq("team_side","own").order("period").order("minute").order("second"),
   supabase.from("match_player_ratings").select("player_id,rating,minutes_played,goals,assists,goals_conceded,stats").eq("match_id",matchId),
   supabase.from("match_team_ratings").select("rating,components").eq("match_id",matchId).maybeSingle(),
   supabase.from("match_possession_segments").select("team_side,start_minute,start_second,end_minute,end_second").eq("match_id",matchId),
   supabase.from("match_lineups").select("player_id,position").eq("match_id",matchId),
   supabase.from("match_player_position_periods").select("player_id,position").eq("match_id",matchId),
   players.length?supabase.from("players").select("id,positions").in("id",players.map(player=>player.id)):Promise.resolve({data:[],error:null}),
   supabase.from("match_substitutions").select("player_out_id,player_in_id,position_slot,period,minute,second").eq("match_id",matchId).order("period").order("minute").order("second"),
   supabase.from("match_squad").select("player_id,status").eq("match_id",matchId)
  ]);
  for(const x of [e,p,t,s,l,positions,profiles,subs,squadResult])if(x.error&&x.error.code!=="42P01")throw x.error;
  const roleMap=new Map(((profiles.data??[]) as {id:string;positions:string[]|null}[]).map(row=>[row.id,row.positions??[]]));
  if(active){setEvents((e.data??[]) as EventRow[]);setSubstitutions((subs.data??[]) as Substitution[]);setSquadStatuses((squadResult.data??[]) as SquadStatus[]);setRatings((p.data??[]) as PlayerRating[]);setTeamRating(t.data as TeamRating|null);setPossession((s.data??[]) as Possession[]);setPlayerPositions(roleMap);setSelected(p.data?.[0]?.player_id??"");}
 }catch(x){if(active)setError(x instanceof Error?x.message:"Não foi possível carregar as estatísticas do jogo.");}finally{if(active)setLoading(false);}})();return()=>{active=false;};},[matchId]);
 const squadTotals=squadStatuses.reduce((totals,row)=>{if(row.status==="called_up")totals.calledUp++;else if(row.status==="not_called")totals.notCalled++;else if(row.status==="injured")totals.injured++;return totals;},{calledUp:0,notCalled:0,injured:0});
 const own=events.filter(e=>e.team_side==="own"),passAttempts=total(own,["pass_success","pass_failed"]),shotAttempts=total(own,["shot_on_target","shot_off_target","shot_post","shot_blocked"]),chanceAttempts=total(own,["big_chance_converted","big_chance_missed"]);
 const keeperEventTypes=["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved","keeper_distribution_success","keeper_distribution_failed","keeper_exit_success","keeper_exit_failed","keeper_foot_play_success","keeper_foot_play_failed","keeper_goal_conceded"];
 const primaryGoalkeeperIds=new Set([...playerPositions.entries()].filter(([,positions])=>positions.some(position=>position==="GR"||position==="Guarda-Redes"||position==="Guarda-redes")).map(([id])=>id));
 own.filter(event=>event.player_id!==null&&keeperEventTypes.includes(event.event_type)).forEach(event=>primaryGoalkeeperIds.add(event.player_id!));
 const keeperTotal=(types:string[])=>own.filter(event=>event.player_id!==null&&primaryGoalkeeperIds.has(event.player_id)&&types.includes(event.event_type)).length;
 const possessionTotals=possession.reduce((a,r)=>{if(r.end_minute===null||r.end_second===null)return a;const n=Math.max(0,r.end_minute*60+r.end_second-r.start_minute*60-r.start_second);if(r.team_side==="own")a.own+=n;else a.opponent+=n;return a;},{own:0,opponent:0});
 const possessionPct=possessionTotals.own+possessionTotals.opponent?Math.round(possessionTotals.own/(possessionTotals.own+possessionTotals.opponent)*100):null;
 const playerEvents=own.filter(e=>e.player_id===selected),playerRating=ratings.find(r=>r.player_id===selected),isKeeper=playerPositions.get(selected)?.[0]==="GR";
 const name=new Map(players.map(p=>[p.id,p.name]));
 const groupRows=useMemo(()=>[
  {label:"Passes",value:total(own,["pass_success","pass_failed"])},
  {label:"Dribles",value:total(own,["dribble_success","dribble_failed"])},
  {label:"Remates",value:shotAttempts},
  {label:"Grandes oportunidades",value:chanceAttempts},
  {label:"Recuperações",value:total(own,["recovery"])},
  {label:"Antecipações",value:total(own,["anticipation"])},
  {label:"Interceções",value:total(own,["interception"])},
  {label:"Desarmes",value:total(own,["tackle"])},
  {label:"Perdas de bola",value:total(own,["turnover"])},
  {label:"Faltas cometidas",value:total(own,["foul_committed"])},
  {label:"Faltas sofridas",value:total(own,["foul_suffered"])},
  {label:"Cartões amarelos",value:total(own,["yellow_card"])},
  {label:"Cartões vermelhos",value:total(own,["red_card"])},
  {label:"Golos",value:total(own,["goal","own_goal"])},
  {label:"Autogolos",value:total(own,["own_goal"])},
  {label:"Assistências",value:total(own,["assist"])},
  {label:"Defesas da GR",value:keeperTotal(["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"])},
  {label:"Reposições da GR",value:keeperTotal(["keeper_distribution_success","keeper_distribution_failed"])},
  {label:"Saídas da GR",value:keeperTotal(["keeper_exit_success","keeper_exit_failed"])},
  {label:"Saídas de pés da GR",value:keeperTotal(["keeper_foot_play_success","keeper_foot_play_failed"])},
  {label:"Golos sofridos pela GR",value:keeperTotal(["keeper_goal_conceded"])},
 ],[own,shotAttempts,chanceAttempts,primaryGoalkeeperIds]);
 const individualGroups=isKeeper?[
  ["Passes",["pass_success","pass_failed"]],["Golos e assistências",["goal","own_goal","assist"]],["Faltas",["foul_committed","foul_suffered"]],["Defesas",["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"]],["Reposições",["keeper_distribution_success","keeper_distribution_failed"]],["Saídas",["keeper_exit_success","keeper_exit_failed"]],["Saídas de pés",["keeper_foot_play_success","keeper_foot_play_failed"]],["Golos sofridos",["keeper_goal_conceded"]]
 ] as [string,string[]][]:[
  ["Passes",["pass_success","pass_failed"]],["Dribles",["dribble_success","dribble_failed"]],["Remates",["shot_on_target","shot_off_target","shot_post","shot_blocked"]],["Grandes oportunidades",["big_chance_converted","big_chance_missed"]],["Recuperações",["recovery"]],["Antecipações",["anticipation"]],["Interceções",["interception"]],["Desarmes",["tackle"]],["Perdas de bola",["turnover"]],["Golos e assistências",["goal","own_goal","assist"]],["Faltas",["foul_committed","foul_suffered"]],["Disciplina",["yellow_card","red_card"]]
 ] as [string,string[]][];
 const individualRows=individualGroups.map(([label,types])=>({label,value:total(playerEvents,types)})).filter(x=>x.value>0);
 const efficiency=isKeeper?[
  {label:"Precisão de passe",good:["pass_success"],bad:["pass_failed"]},
  {label:"Reposições certas",good:["keeper_distribution_success"],bad:["keeper_distribution_failed"]},
  {label:"Saídas certas",good:["keeper_exit_success"],bad:["keeper_exit_failed"]},
  {label:"Saídas de pés certas",good:["keeper_foot_play_success"],bad:["keeper_foot_play_failed"]}
 ]:[
  {label:"Precisão de passe",good:["pass_success"],bad:["pass_failed"]},
  {label:"Dribles eficazes",good:["dribble_success"],bad:["dribble_failed"]},
  {label:"Remates enquadrados",good:["shot_on_target"],bad:["shot_off_target","shot_post","shot_blocked"]},
  {label:"Grandes oportunidades aproveitadas",good:["big_chance_converted"],bad:["big_chance_missed"]}
 ];
 if(loading)return <div className="empty-state">A carregar estatísticas do encontro…</div>;
 return <div className="advanced-match-statistics">{error&&<p className="form-error" role="alert">{error}</p>}
  <section className="advanced-stat-section match-convocation-statistics"><div className="advanced-stat-section-heading"><div><span className="eyebrow">DISPONIBILIDADE</span><h3>Convocatória do encontro</h3></div><strong>{squadStatuses.length?new Set(squadStatuses.map(row=>row.player_id)).size+" estados guardados":"Sem registo"}</strong></div>{squadStatuses.length?<div className="advanced-stat-grid"><Metric label="Convocadas" value={squadTotals.calledUp}/><Metric label="Não convocadas" value={squadTotals.notCalled}/><Metric label="Lesionadas" value={squadTotals.injured}/></div>:<p className="advanced-stat-empty">Ainda não foi guardado o estado das atletas para este encontro.</p>}</section>
  <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">DESEMPENHO COLETIVO</span><h3>Resumo do encontro</h3></div><strong>{teamRating?Number(teamRating.rating).toFixed(2)+"/10":"Sem classificação"}</strong></div><div className="advanced-stat-grid">
   <Metric label="Golos marcados" value={total(own,["goal","own_goal"])}/><Metric label="Substituições" value={substitutions.length}/><Metric label="Erros que originaram golos" value={total(own,["error_causing_goal"])}/><Metric label="Passes certos / tentados" value={total(own,["pass_success","pass_failed"])?total(own,["pass_success"])+"/"+total(own,["pass_success","pass_failed"]):"—"}/><Metric label="Precisão de passe" value={showRate(rate(own,["pass_success"],["pass_failed"]))}/><Metric label="Dribles conseguidos / tentados" value={total(own,["dribble_success","dribble_failed"])?total(own,["dribble_success"])+"/"+total(own,["dribble_success","dribble_failed"]):"—"}/><Metric label="Eficácia de drible" value={showRate(rate(own,["dribble_success"],["dribble_failed"]))}/><Metric label="Remates enquadrados / tentados" value={shotAttempts?total(own,["shot_on_target"])+"/"+shotAttempts:"—"}/><Metric label="Precisão de remate" value={showRate(rate(own,["shot_on_target"],["shot_off_target","shot_post","shot_blocked"]))}/><Metric label="Grandes oportunidades aproveitadas / tentadas" value={chanceAttempts?total(own,["big_chance_converted"])+"/"+chanceAttempts:"—"}/><Metric label="Eficácia de grandes oportunidades" value={showRate(rate(own,["big_chance_converted"],["big_chance_missed"]))}/><Metric label="Recuperações" value={total(own,["recovery"])}/><Metric label="Antecipações" value={total(own,["anticipation"])}/><Metric label="Interceções" value={total(own,["interception"])}/><Metric label="Desarmes" value={total(own,["tackle"])}/><Metric label="Perdas de bola" value={total(own,["turnover"])}/><Metric label="Faltas cometidas" value={total(own,["foul_committed"])}/><Metric label="Faltas sofridas" value={total(own,["foul_suffered"])}/><Metric label="Livres" value={total(own,["team_free_kick"])}/><Metric label="Foras" value={total(own,["team_kick_in"])}/><Metric label="Cantos" value={total(own,["team_corner"])}/><Metric label="Cartões amarelos" value={total(own,["yellow_card"])}/><Metric label="Cartões vermelhos" value={total(own,["red_card"])}/><Metric label="Defesas da GR" value={keeperTotal(["keeper_save_incomplete","keeper_save_complete","keeper_difficult_save","keeper_big_chance_saved"])}/><Metric label="Reposições da GR certas / tentadas" value={keeperTotal(["keeper_distribution_success","keeper_distribution_failed"])?keeperTotal(["keeper_distribution_success"])+"/"+keeperTotal(["keeper_distribution_success","keeper_distribution_failed"]):"—"}/><Metric label="Precisão das reposições da GR" value={showRate(rate(own.filter(e=>e.player_id!==null&&primaryGoalkeeperIds.has(e.player_id)),["keeper_distribution_success"],["keeper_distribution_failed"]))}/><Metric label="Saídas da GR certas / tentadas" value={keeperTotal(["keeper_exit_success","keeper_exit_failed"])?keeperTotal(["keeper_exit_success"])+"/"+keeperTotal(["keeper_exit_success","keeper_exit_failed"]):"—"}/><Metric label="Precisão das saídas da GR" value={showRate(rate(own.filter(e=>e.player_id!==null&&primaryGoalkeeperIds.has(e.player_id)),["keeper_exit_success"],["keeper_exit_failed"]))}/><Metric label="Jogo de pés da GR certos / tentados" value={keeperTotal(["keeper_foot_play_success","keeper_foot_play_failed"])?keeperTotal(["keeper_foot_play_success"])+"/"+keeperTotal(["keeper_foot_play_success","keeper_foot_play_failed"]):"—"}/><Metric label="Precisão do jogo de pés da GR" value={showRate(rate(own.filter(e=>e.player_id!==null&&primaryGoalkeeperIds.has(e.player_id)),["keeper_foot_play_success"],["keeper_foot_play_failed"]))}/>
  </div></section>
  <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">SUBSTITUIÇÕES</span><h3>Substituições por posição</h3></div><strong>{substitutions.length} no encontro</strong></div><div className="advanced-stat-grid">{["GR","Fixo","Ala E","Ala D","Pivot"].map(position=><Metric key={position} label={position} value={substitutions.filter(row=>row.position_slot===position).length}/>)}</div><div className="advanced-stat-table-wrap"><table className="advanced-stat-table"><thead><tr><th>Momento</th><th>Sai</th><th>Entra</th><th>Posição</th></tr></thead><tbody>{substitutions.map((row,index)=><tr key={index}><td>{row.period}.ª parte · {String(row.minute).padStart(2,"0")+":"+String(row.second).padStart(2,"0")}</td><td>{name.get(row.player_out_id)??"—"}</td><td>{name.get(row.player_in_id)??"—"}</td><td>{row.position_slot??"Sem posição"}</td></tr>)}</tbody></table></div></section>
  <section className="advanced-stat-charts"><section className="advanced-chart-card"><h3>Volume de ações</h3>{groupRows.some(x=>x.value>0)?<ActionBars rows={groupRows.filter(x=>x.value>0)}/>:<p className="advanced-stat-empty advanced-no-actions">—</p>}</section><section className="advanced-chart-card"><h3>Componentes da classificação coletiva</h3>{teamRating?.components?<ActionBars rows={Object.entries(teamRating.components).filter(([k])=>k!=="possession").map(([label,value])=>({label:label==="result"?"Resultado":label==="attack"?"Ataque":label==="defence"?"Defesa":label==="technique"?"Execução técnica":label==="discipline"?"Disciplina":label,value:Number(value)}))}/>:<p className="advanced-stat-empty">A classificação fica disponível quando o jogo for concluído.</p>}</section></section>
  <section className="advanced-stat-section"><div className="advanced-stat-section-heading"><div><span className="eyebrow">ANÁLISE INDIVIDUAL</span><h3>Estatísticas por atleta</h3></div></div><label className="advanced-player-select">Atleta<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Selecionar atleta</option>{players.filter(p=>ratings.some(r=>r.player_id===p.id)||own.some(e=>e.player_id===p.id)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
   {selected?<><div className="advanced-player-stat-heading"><div><strong>{name.get(selected)??"Atleta"}</strong><span>{isKeeper?"Guarda-redes":"Jogadora de campo"}</span></div><strong>{playerRating?.rating!==null&&playerRating?.rating!==undefined?Number(playerRating.rating).toFixed(2)+"/10":"Sem nota (<3 min)"}</strong></div><div className="advanced-stat-grid"><Metric label="Minutos em campo" value={playerRating?Math.round(playerRating.minutes_played):0}/><Metric label="Entradas" value={substitutions.filter(row=>row.player_in_id===selected).length}/><Metric label="Saídas" value={substitutions.filter(row=>row.player_out_id===selected).length}/><Metric label="Erros que originaram golos" value={total(playerEvents,["error_causing_goal"])}/><Metric label="Golos" value={playerRating?.goals??total(playerEvents,["goal"])}/><Metric label="Assistências" value={playerRating?.assists??total(playerEvents,["assist"])}/>{isKeeper&&<Metric label="Golos sofridos" value={playerRating?.goals_conceded??total(playerEvents,["keeper_goal_conceded"])}/>}</div><div className="advanced-stat-charts"><section className="advanced-chart-card"><h3>Ações registadas</h3><ActionBars rows={individualRows}/></section><section className="advanced-chart-card"><h3>Eficácia por tentativa</h3>{efficiency.map(m=><div className="advanced-efficiency-row" key={m.label}><span>{m.label}</span><strong>{showRate(rate(playerEvents,m.good,m.bad))}</strong><small>{total(playerEvents,m.good)} / {total(playerEvents,[...m.good,...m.bad])} tentativas</small></div>)}</section></div></>:<p className="advanced-stat-empty">Seleciona uma atleta para consultar as estatísticas individuais.</p>}
  </section>
  <p className="advanced-stat-footnote">As taxas usam apenas as tentativas correspondentes. Recuperações, antecipações, interceções, desarmes e perdas de bola são contagens independentes. O passe chave não entra no denominador da precisão de passe.</p>
 </div>;
}
