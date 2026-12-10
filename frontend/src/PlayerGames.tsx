import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";
import { recordAccessActivity } from "./lib/accessActivity";

type Squad = { match_id: string; status: string; shirt_number: number | null };
type Lineup = { match_id: string; period: number; position: string; is_starting: boolean };
type Rating = { match_id: string; minutes_played: number | null; goals: number | null; assists: number | null; goals_conceded: number | null; rating: number | null; stats: Record<string, number> | null };
type Match = { id: string; match_date: string | null; kickoff_time: string | null; home_score: number | null; away_score: number | null; home_is_own_team: boolean; away_is_own_team: boolean; match_type: string; status: string; opponent_club_id: string | null; home_participant_id: string | null; away_participant_id: string | null; competition_id: string | null; video_url: string | null; notes?: string | null };
type Club = { id: string; name: string; short_name: string | null };
type Participant = { id: string; club_id: string };
type Competition = { id: string; name: string };
type Game = { match: Match; opponent: string; competition: string; shirtNumber: number | null; played: boolean; minutes: number | null; goals: number; assists: number; goalsConceded: number; rating: number | null; stats: Record<string, number>; lineups: Lineup[] };

const STATUS_LABELS: Record<string,string> = { completed: "Concluído", scheduled: "Agendado", postponed: "Adiado", cancelled: "Cancelado", in_progress: "Em curso" };
const STAT_LABELS: Record<string,string> = { goal:"Golos", own_goal:"Autogolos", assist:"Assistências", shot_on_target:"Remates à baliza", shot_off_target:"Remates para fora", shot_post:"Remates ao poste", shot_blocked:"Remates bloqueados", pass_success:"Passes certos", pass_failed:"Passes falhados",  dribble_success:"Dribles certos", dribble_failed:"Dribles falhados", recovery:"Recuperações", anticipation:"Antecipações", interception:"Interceções", tackle:"Desarmes",  turnover:"Perdas de bola", foul_committed:"Faltas cometidas", foul_suffered:"Faltas sofridas", big_chance_converted:"Grandes oportunidades aproveitadas", big_chance_missed:"Grandes oportunidades falhadas", error_causing_goal:"Erros que originaram golos", keeper_save_incomplete:"Defesas incompletas da GR", keeper_save_complete:"Defesas completas da GR", keeper_difficult_save:"Defesas difíceis da GR", keeper_big_chance_saved:"Grandes oportunidades defendidas", keeper_goal_conceded:"Golos sofridos pela GR", keeper_distribution_success:"Reposições certas da GR", keeper_distribution_failed:"Reposições falhadas da GR", keeper_exit_success:"Saídas certas da GR", keeper_exit_failed:"Saídas falhadas da GR", keeper_foot_play_success:"Saídas de pés certas da GR", keeper_foot_play_failed:"Saídas de pés falhadas da GR", five_appearances:"Partes com presença no cinco",second_five_appearances:"Presenças no 2.º cinco", starting_five_appearances:"Titularidades", position_appearances_gr:"Presenças na baliza", position_appearances_fixo:"Presenças a fixo", position_appearances_ala_e:"Presenças a ala esquerda", position_appearances_ala_d:"Presenças a ala direita", position_appearances_pivot:"Presenças a pivot", yellow_card:"Cartões amarelos", red_card:"Cartões vermelhos" };

export function PlayerGames({ profileId, initialMatchId }: { profileId: string; initialMatchId?: string }) {
 const [games,setGames]=useState<Game[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [selected,setSelected]=useState<Game|null>(null);
 useEffect(()=>{if(selected)void recordAccessActivity("match",selected.match.id,selected.opponent);},[selected?.match.id]);
 useEffect(()=>{let active=true; const load=async()=>{setLoading(true);setError("");try{
  const {data:player,error:pe}=await supabase.from("players").select("id").eq("profile_id",profileId).maybeSingle(); if(pe)throw pe;
  if(!player){if(active)setGames([]);return;}
  const [sr,lr,rr]=await Promise.all([
    supabase.from("match_squad").select("match_id,status,shirt_number").eq("player_id",player.id).eq("status","called_up"),
    supabase.from("match_lineups").select("match_id,period,position,is_starting").eq("player_id",player.id).order("period"),
    supabase.from("match_player_ratings").select("match_id,minutes_played,goals,assists,goals_conceded,rating,stats").eq("player_id",player.id)
  ]);
  for(const x of [sr,lr,rr])if(x.error)throw x.error;
  const squad=(sr.data??[]) as Squad[], lineups=(lr.data??[]) as Lineup[], ratings=(rr.data??[]) as Rating[];
  const calledIds=[...new Set(squad.map(x=>x.match_id))];
  if(!calledIds.length){if(active)setGames([]);return;}
  const [mr,cr,pr,cor]=await Promise.all([
    supabase.from("competition_matches").select("id,match_date,kickoff_time,home_score,away_score,home_is_own_team,away_is_own_team,match_type,status,opponent_club_id,home_participant_id,away_participant_id,competition_id,video_url,notes").in("id",calledIds).order("match_date",{ascending:false,nullsFirst:false}),
    supabase.from("clubs").select("id,name,short_name"),
    supabase.from("competition_participants").select("id,club_id"),
    supabase.from("competitions").select("id,name")
  ]);
  for(const x of [mr,cr,pr,cor])if(x.error)throw x.error;
  const clubs=new Map(((cr.data??[]) as Club[]).map(x=>[x.id,x]));
  const participants=new Map(((pr.data??[]) as Participant[]).map(x=>[x.id,x]));
  const competitions=new Map(((cor.data??[]) as Competition[]).map(x=>[x.id,x]));
  const sb=new Map(squad.map(x=>[x.match_id,x]));
  const rb=new Map(ratings.map(x=>[x.match_id,x]));
  const completedMatches=((mr.data??[]) as Match[]);
  const result=completedMatches.map(match=>{
    const participantId=match.home_is_own_team?match.away_participant_id:match.home_participant_id;
    const clubId=match.opponent_club_id??(participantId?participants.get(participantId)?.club_id:null);
    const rating=rb.get(match.id);
    const ownLineups=lineups.filter(x=>x.match_id===match.id);
    return {match,opponent:clubId?(clubs.get(clubId)?.short_name||clubs.get(clubId)?.name||"Adversário"):"Adversário",competition:match.competition_id?competitions.get(match.competition_id)?.name??"":"Jogo amigável",shirtNumber:sb.get(match.id)?.shirt_number??null,played:ownLineups.length>0||Boolean(rating&&(rating.minutes_played??0)>0),minutes:rating?.minutes_played??null,goals:rating?.goals??0,assists:rating?.assists??0,goalsConceded:rating?.goals_conceded??0,rating:rating?.rating??null,stats:rating?.stats??{},lineups:ownLineups} satisfies Game;
  });
  if(active)setGames(result);
 }catch(e){console.error("Erro ao carregar jogos da atleta:",e);if(active)setError("Não foi possível carregar o teu histórico de jogos.");}finally{if(active)setLoading(false);}};void load();return()=>{active=false;};},[profileId]);
 useEffect(()=>{
  if(!initialMatchId)return;
  const target=games.find(game=>game.match.id===initialMatchId);
  if(target)setSelected(target);
 },[initialMatchId,games]);
 const totals=useMemo(()=>{
  const completed=games.filter(g=>g.match.status==="completed");
  const played=completed.filter(g=>g.played).length;
  return {played,notPlayed:completed.length-played,participationRate:completed.length?Math.round(played/completed.length*100):0,goals:games.reduce((n,g)=>n+g.goals,0),assists:games.reduce((n,g)=>n+g.assists,0)};
 },[games]);
 const resultLabel=(g:Game)=>{const own=g.match.home_is_own_team?g.match.home_score:g.match.away_score;const opp=g.match.home_is_own_team?g.match.away_score:g.match.home_score;return own===null||opp===null?"Por disputar":own>opp?"Vitória":own<opp?"Derrota":"Empate";};
 const resultClass=(g:Game)=>{const value=resultLabel(g);return value==="Vitória"?"win":value==="Derrota"?"loss":value==="Empate"?"draw":"pending";};
 return <div className="content player-games-content">
  <div className="section-heading"><div><span className="eyebrow">ÁREA DA ATLETA · HISTÓRICO DESPORTIVO</span><h2>Os meus jogos</h2><p>Encontros para os quais foste convocada. Abre cada jogo para consultar a tua ficha e participação.</p></div><div className="player-games-heading-mark"><span>ÉPOCA</span><strong>{games.length.toString().padStart(2,"0")}</strong><small>convocatórias</small></div></div>
  <section className="staff-stats player-games-stats"><article><span>Convocatórias</span><strong>{games.length}</strong><small>Jogos em que foste chamada</small></article><article><span>Jogos realizados</span><strong>{totals.played}</strong><small>Com participação registada</small></article><article><span>Convocatórias sem participação</span><strong>{totals.notPlayed}</strong><small>Convocada, sem minutos/alinhamento registado</small></article><article><span>Taxa de participação</span><strong>{totals.participationRate}%</strong><small>Jogos realizados / convocatórias</small></article><article><span>Golos</span><strong>{totals.goals}</strong><small>Registo individual</small></article><article><span>Assistências</span><strong>{totals.assists}</strong><small>Registo individual</small></article></section>
  {loading?<div className="player-games-empty"><span className="player-games-empty-icon">◷</span><strong>A carregar as tuas convocatórias…</strong></div>:error?<div className="player-games-empty"><strong>{error}</strong></div>:games.length===0?<div className="player-games-empty"><span className="player-games-empty-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17M8 14l2.2 2.2L16 11.5"/></svg></span><strong>Ainda não tens jogos convocados</strong><p>Quando fores incluída numa convocatória, o encontro aparecerá aqui com acesso à respetiva ficha de jogo.</p></div>:<section className="player-games-list" aria-label="Jogos para os quais foste convocada">{games.map(g=>{const m=g.match;const own=m.home_is_own_team?m.home_score:m.away_score;const opp=m.home_is_own_team?m.away_score:m.home_score;return <article className="player-game-card" key={m.id}>
   <div className="player-game-date"><span className="player-game-date-day">{m.match_date?new Date(m.match_date+"T12:00:00").getDate().toString().padStart(2,"0"):"—"}</span><div><strong>{m.match_date?formatDatePt(m.match_date):"Data por definir"}</strong><span>{m.kickoff_time?.slice(0,5)??"Hora por definir"}</span></div></div>
   <div className="player-game-opponent"><span className="player-game-type">{m.match_type==="friendly"?"JOGO AMIGÁVEL":"COMPETIÇÃO"}</span><h3>{g.opponent}</h3><small>{g.competition||"Encontro"}</small></div>
   <div className="player-game-result"><strong>{own===null||opp===null?"—":own+" – "+opp}</strong><span className={`player-game-result-label ${resultClass(g)}`}>{resultLabel(g)}</span></div>
   <div className="player-game-personal"><span className="player-game-called-badge"><i/> Convocada</span><small>{g.played?(g.minutes??0)+" min de jogo":g.shirtNumber?"Camisola n.º "+g.shirtNumber:"Convocatória registada"}</small><small>{g.goals} golos · {g.assists} assistências</small></div>
   <button type="button" className="player-game-open" onClick={()=>setSelected(g)}>Abrir ficha de jogo <span aria-hidden="true">↗</span></button>
  </article>;})}</section>}
  {selected&&<div className="player-game-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setSelected(null);}}><section className="player-game-modal" role="dialog" aria-modal="true" aria-labelledby="player-game-modal-title">
   <header className="player-game-modal-header"><div><span className="eyebrow">FICHA DE JOGO · A TUA PARTICIPAÇÃO</span><h2 id="player-game-modal-title">Núcleo <span>vs</span> {selected.opponent}</h2><p>{selected.match.match_date?formatDatePt(selected.match.match_date):"Data por definir"} · {selected.match.kickoff_time?.slice(0,5)??"Hora por definir"} · {selected.competition||"Jogo amigável"}</p></div><button type="button" className="player-game-modal-close" onClick={()=>setSelected(null)} aria-label="Fechar ficha">×</button></header>
   <div className="player-game-modal-score"><div><span>NÚCLEO</span><strong>{selected.match.home_is_own_team?selected.match.home_score??"—":selected.match.away_score??"—"}</strong></div><span className="player-game-modal-vs">—</span><div><span>{selected.opponent.toLocaleUpperCase("pt-PT")}</span><strong>{selected.match.home_is_own_team?selected.match.away_score??"—":selected.match.home_score??"—"}</strong></div><em className={`player-game-result-label ${resultClass(selected)}`}>{resultLabel(selected)}</em></div>
   <div className="player-game-modal-grid"><article><span>Estado</span><strong className="player-game-called-badge"><i/> Convocada</strong></article><article><span>N.º camisola</span><strong>{selected.shirtNumber??"—"}</strong></article><article><span>Minutos</span><strong>{selected.minutes===null?"—":Math.round(selected.minutes)+" min"}</strong></article><article><span>Classificação</span><strong>{selected.rating===null?"—":selected.rating.toFixed(2)+"/5"}</strong></article><article><span>Golos</span><strong>{selected.goals}</strong></article><article><span>Assistências</span><strong>{selected.assists}</strong></article><article><span>Golos sofridos</span><strong>{selected.goalsConceded}</strong></article><article><span>Estado do jogo</span><strong>{STATUS_LABELS[selected.match.status]??selected.match.status}</strong></article></div>
   {selected.lineups.length>0&&<div className="player-game-modal-section"><h3>Alinhamentos</h3><div className="player-game-lineups">{selected.lineups.map((lineup,index)=><div key={index}><span>{lineup.period===1?"1.ª parte":"2.ª parte"}</span><strong>{lineup.position}</strong><small>{lineup.is_starting?"Titular":"Entrou durante o jogo"}</small></div>)}</div></div>}
   {Object.entries(selected.stats).filter(([,value])=>Number(value)!==0).length>0&&<div className="player-game-modal-section"><h3>As tuas estatísticas</h3><div className="player-game-stat-grid">{Object.entries(selected.stats).filter(([,value])=>Number(value)!==0).map(([key,value])=><article key={key}><span>{STAT_LABELS[key]??key.replaceAll("_"," ").replace(/\b[a-z]/g,letter=>letter.toUpperCase())}</span><strong>{value}</strong></article>)}</div></div>}
   {selected.match.match_type!=="friendly"&&selected.match.notes&&<div className="player-game-modal-section"><h3>Notas do encontro</h3><p>{selected.match.notes}</p></div>}
   {selected.match.video_url&&<a className="player-game-modal-video" href={selected.match.video_url} target="_blank" rel="noreferrer">Ver vídeo do jogo <span>↗</span></a>}
   <footer><button type="button" className="secondary-button" onClick={()=>setSelected(null)}>Fechar ficha</button></footer>
  </section></div>}
 </div>;
}
