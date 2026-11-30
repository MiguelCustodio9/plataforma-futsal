import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

const items = [
  "Inteligência tática",
  "Posicionamento defensivo",
  "Posicionamento ofensivo",
  "Modelo de jogo",
  "Entradas de fixo e ala",
  "Tabelas",
  "Paralelas",
  "Jogo de pivot",
  "Bolas paradas ofensivas",
  "Bolas paradas defensivas",
];
type Entry = { id:string; evaluation_id:string; item_name:string; score:number; evaluated_at:string };
type Session = { id:string; date:string; entries:Entry[] };

export function PlayerTacticalEvaluation({playerId,canManage}:{playerId:string;canManage:boolean}) {
 const [history,setHistory]=useState<Entry[]>([]);
 const [scores,setScores]=useState<Record<string,number>>({});
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [historyOpen,setHistoryOpen]=useState(false);
 const sessions=useMemo(()=>{const grouped=new Map<string,Session>();history.forEach(entry=>{const key=entry.evaluation_id||entry.id;const session=grouped.get(key)??{id:key,date:entry.evaluated_at,entries:[]};session.entries.push(entry);grouped.set(key,session);});return [...grouped.values()].sort((a,b)=>b.date.localeCompare(a.date));},[history]);
 const load=async()=>{setLoading(true);const {data,error:loadError}=await supabase.from("player_tactical_evaluations").select("id,evaluation_id,item_name,score,evaluated_at").eq("player_id",playerId).order("evaluated_at",{ascending:false}).order("created_at",{ascending:false});if(loadError)setError("Não foi possível carregar o histórico tático.");else setHistory((data??[]) as Entry[]);setLoading(false);};
 useEffect(()=>{void load();},[playerId]);
 const save=async()=>{if(!canManage||saving||items.some(item=>!scores[item]))return;setSaving(true);setError("");setNotice("");const now=new Date();const date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;const evaluationId=crypto.randomUUID();const rows=items.map(item=>({player_id:playerId,evaluation_id:evaluationId,item_name:item,score:scores[item],evaluated_at:date}));const {error:saveError}=await supabase.from("player_tactical_evaluations").insert(rows);if(saveError)setError("Não foi possível guardar a avaliação tática. Confirma se a migration das avaliações táticas foi aplicada.");else{setScores({});setNotice("Avaliação tática registada com sucesso.");await load();}setSaving(false);};
 const count=items.filter(item=>scores[item]).length;
 return <section className="physical-evaluation-panel">
  <div className="physical-evaluation-intro"><div><h3>Parâmetros de avaliação tática</h3><p>Classifica os dez parâmetros de 1 a 5. Todos integram uma única avaliação, guardada com a respetiva data.</p></div><span className="physical-evaluation-scale">ESCALA 1–5</span></div>
  {canManage&&<div className="technical-groups"><section className="technical-group"><header><span>01</span><h4>Avaliação tática</h4></header>{items.map(item=><div className="technical-score-row" key={item}><span>{item}</span><div role="group" aria-label={`Classificação de ${item}`} className="physical-score-picker">{[1,2,3,4,5].map(score=><button type="button" key={score} className={scores[item]===score?"selected":""} aria-pressed={scores[item]===score} onClick={()=>setScores(current=>({...current,[item]:score}))}>{score}</button>)}</div></div>)}</section></div>}
  {canManage&&<div className="physical-submit-row"><span>{count} de {items.length} parâmetros avaliados</span><button type="button" className="primary-button" disabled={saving||count!==items.length} onClick={()=>void save()}>{saving?"A guardar avaliação…":"Registar avaliação tática completa"}</button></div>}
  {notice&&<p className="physical-evaluation-notice" role="status">{notice}</p>}{error&&<p className="form-error" role="alert">{error}</p>}
  <div className="physical-history-heading"><div><h4>Histórico de avaliações</h4><p>Consulta cada sessão de avaliação tática</p></div><button type="button" className="physical-history-open" onClick={()=>setHistoryOpen(true)} disabled={loading||sessions.length===0}>Ver avaliações <span>{sessions.length}</span></button></div>
  {loading?<div className="roster-empty-history">A carregar avaliações…</div>:sessions.length===0?<div className="roster-empty-history">Ainda não existem avaliações táticas registadas para esta atleta.</div>:<div className="physical-session-preview">{sessions.slice(0,2).map(session=><div key={session.id}><strong>{formatDatePt(session.date)}</strong><span>{session.entries.length}/{items.length} parâmetros registados</span></div>)}</div>}
  {historyOpen&&<div className="physical-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setHistoryOpen(false);}}><section className="physical-history-modal" role="dialog" aria-modal="true" aria-labelledby="tactical-history-title"><header><div><span>HISTÓRICO</span><h3 id="tactical-history-title">Avaliações táticas</h3><p>{sessions.length} {sessions.length===1?"avaliação registada":"avaliações registadas"}</p></div><button type="button" aria-label="Fechar" onClick={()=>setHistoryOpen(false)}>×</button></header><div className="physical-history-modal-content">{sessions.map((session,index)=><article className="physical-session-card" key={session.id}><div className="physical-session-title"><div><span>AVALIAÇÃO {String(sessions.length-index).padStart(2,"0")}</span><h4>{formatDatePt(session.date)}</h4></div><b>{session.entries.length}/{items.length}</b></div>{items.map(item=>{const entry=session.entries.find(row=>row.item_name===item);return <div className="physical-session-item" key={item}><span>{item}</span>{entry?<div className="physical-history-score" aria-label={`Classificação ${entry.score} em 5`}>{[1,2,3,4,5].map(n=><i key={n} className={n<=entry.score?"filled":""}/>)}<b>{entry.score}/5</b></div>:<em>Sem registo</em>}</div>;})}</article>)}</div><footer><button type="button" className="primary-button" onClick={()=>setHistoryOpen(false)}>Fechar</button></footer></section></div>}
 </section>;
}
