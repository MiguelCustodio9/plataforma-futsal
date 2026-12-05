import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";
import { openClubPdf } from "./lib/pdfExport";

type EvaluationRow = { id:string; evaluation_id:string; score:number; evaluated_at:string };
type PhysicalRow = EvaluationRow & { category:string; weight_kg:number|null; height_cm:number|null };
type TechnicalRow = EvaluationRow & { group_name:string; subcategory:string; item_name:string };
type TacticalRow = EvaluationRow & { item_name:string };
type Session<T> = { id:string; date:string; average:number; count:number; items:T[] };
type MatchStat = { match_id:string; season_label:string; match_date:string|null; rating:number|null; minutes_played:number|null; goals:number|null; assists:number|null; goals_conceded:number|null; stats:Record<string,number>|null };
type TrainingStat = { session_id:string; session_date:string; status:"present"|"absent"|"injured"|"excused"; rpe:number|null };

function groupSessions<T extends EvaluationRow>(rows:T[]):Session<T>[] {
  const grouped=new Map<string,Session<T>>();
  for(const row of rows){
    const key=row.evaluation_id||row.id;
    const session=grouped.get(key)??{id:key,date:row.evaluated_at,average:0,count:0,items:[]};
    session.items.push(row);session.count++;session.average+=Number(row.score??0);grouped.set(key,session);
  }
  return [...grouped.values()].map(session=>({...session,average:session.count?session.average/session.count:0})).sort((a,b)=>b.date.localeCompare(a.date));
}
const scoreText=(value:number|null)=>value===null?"—":value.toLocaleString("pt-PT",{minimumFractionDigits:1,maximumFractionDigits:1});
function deltaFor<T extends EvaluationRow>(sessions:Session<T>[]) {
  if(sessions.length<2)return {label:"Primeira avaliação",tone:"neutral"};
  const delta=sessions[0].average-sessions[1].average;
  if(delta>0.04)return {label:"↑ +"+scoreText(delta),tone:"positive"};
  if(delta< -0.04)return {label:"↓ "+scoreText(delta),tone:"negative"};
  return {label:"→ Estável",tone:"neutral"};
}

export function PlayerEvolutionReport({playerId,playerName,matchStats,trainingStats,matchStatsLoading,trainingStatsLoading,matchStatsError,trainingStatsError}:{playerId:string;playerName:string;matchStats:MatchStat[];trainingStats:TrainingStat[];matchStatsLoading:boolean;trainingStatsLoading:boolean;matchStatsError:string;trainingStatsError:string}) {
  const [physical,setPhysical]=useState<PhysicalRow[]>([]);
  const [technical,setTechnical]=useState<TechnicalRow[]>([]);
  const [tactical,setTactical]=useState<TacticalRow[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState("");

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const [physicalResult,technicalResult,tacticalResult]=await Promise.all([
        supabase.from("player_physical_evaluations").select("id,evaluation_id,category,score,evaluated_at,weight_kg,height_cm").eq("player_id",playerId).order("evaluated_at",{ascending:false}),
        supabase.from("player_technical_evaluations").select("id,evaluation_id,group_name,subcategory,item_name,score,evaluated_at").eq("player_id",playerId).order("evaluated_at",{ascending:false}),
        supabase.from("player_tactical_evaluations").select("id,evaluation_id,item_name,score,evaluated_at").eq("player_id",playerId).order("evaluated_at",{ascending:false})
      ]);
      const failure=physicalResult.error??technicalResult.error??tacticalResult.error;
      if(failure)throw failure;
      setPhysical((physicalResult.data??[]) as PhysicalRow[]);setTechnical((technicalResult.data??[]) as TechnicalRow[]);setTactical((tacticalResult.data??[]) as TacticalRow[]);
    }catch(loadError){
      setError("Não foi possível preparar o relatório de evolução. "+(loadError instanceof Error?loadError.message:"Verifica a ligação e as permissões."));
      setPhysical([]);setTechnical([]);setTactical([]);
    }finally{setLoading(false);}
  },[playerId]);
  useEffect(()=>{void load();},[load]);

  const physicalSessions=useMemo(()=>groupSessions(physical),[physical]);
  const technicalSessions=useMemo(()=>groupSessions(technical),[technical]);
  const tacticalSessions=useMemo(()=>groupSessions(tactical),[tactical]);
  const chartDates=useMemo(()=>[...new Set([...physicalSessions,...technicalSessions,...tacticalSessions].map(session=>session.date.slice(0,10)))].sort(),[physicalSessions,technicalSessions,tacticalSessions]);
  const series=useMemo(()=>[
    {key:"physical",label:"Física",color:"#159765",sessions:physicalSessions},
    {key:"technical",label:"Técnica",color:"#f2fff6",sessions:technicalSessions},
    {key:"tactical",label:"Tática",color:"#8cc9a5",sessions:tacticalSessions}
  ],[physicalSessions,technicalSessions,tacticalSessions]);
  const latestIndicators=useMemo(()=>[
    ...(physicalSessions[0]?.items??[]).map(row=>({label:row.category,score:Number(row.score),group:"Física"})),
    ...(technicalSessions[0]?.items??[]).map(row=>({label:row.item_name,score:Number(row.score),group:"Técnica"})),
    ...(tacticalSessions[0]?.items??[]).map(row=>({label:row.item_name,score:Number(row.score),group:"Tática"}))
  ],[physicalSessions,technicalSessions,tacticalSessions]);
  const strengths=[...latestIndicators].sort((a,b)=>b.score-a.score).slice(0,3);
  const development=[...latestIndicators].sort((a,b)=>a.score-b.score).slice(0,3);
  const played=matchStats.filter(row=>Number(row.minutes_played??0)>0);
  const rated=played.filter(row=>row.rating!==null);
  const ratingAverage=rated.length?rated.reduce((sum,row)=>sum+Number(row.rating),0)/rated.length:null;
  const totalMinutes=played.reduce((sum,row)=>sum+Number(row.minutes_played??0),0);
  const totalGoals=played.reduce((sum,row)=>sum+Number(row.goals??0),0);
  const totalAssists=played.reduce((sum,row)=>sum+Number(row.assists??0),0);
  const present=trainingStats.filter(row=>row.status==="present").length;
  const attendance=trainingStats.length?present/trainingStats.length*100:null;
  const rpeRows=trainingStats.filter(row=>row.status==="present"&&row.rpe!==null);
  const averageRpe=rpeRows.length?rpeRows.reduce((sum,row)=>sum+Number(row.rpe),0)/rpeRows.length:null;
  const historyRows=[
    ...physicalSessions.map(row=>({date:row.date,dimension:"Física",average:row.average,count:row.count})),
    ...technicalSessions.map(row=>({date:row.date,dimension:"Técnica",average:row.average,count:row.count})),
    ...tacticalSessions.map(row=>({date:row.date,dimension:"Tática",average:row.average,count:row.count}))
  ].sort((a,b)=>b.date.localeCompare(a.date));

  const exportReport=async()=>{
    setExporting(true);setExportError("");
    const popup=window.open("","_blank","width=1100,height=800");
    if(!popup){setExportError("Permite janelas de pop-up para exportar o relatório.");setExporting(false);return;}
    const summaryRows:[string,string][]=[
      ["Atleta",playerName],["Última avaliação",historyRows[0]?formatDatePt(historyRows[0].date):"Sem avaliações"],
      ["Média física",physicalSessions[0]?scoreText(physicalSessions[0].average)+"/5":"—"],
      ["Média técnica",technicalSessions[0]?scoreText(technicalSessions[0].average)+"/5":"—"],
      ["Média tática",tacticalSessions[0]?scoreText(tacticalSessions[0].average)+"/5":"—"],
      ["Jogos realizados",String(played.length)],["Minutos",String(Math.round(totalMinutes))],
      ["Golos / assistências",totalGoals+" / "+totalAssists],
      ["Rating competitivo médio",ratingAverage===null?"—":scoreText(ratingAverage)],
      ["Assiduidade nos treinos",attendance===null?"—":Math.round(attendance)+"%"],
      ["RPE médio",averageRpe===null?"—":scoreText(averageRpe)+"/5"]
    ];
    const trendRows=historyRows.map(row=>[formatDatePt(row.date),row.dimension,scoreText(row.average)+"/5",String(row.count)]);
    const indicatorRows=[...strengths.map(row=>["Ponto forte",row.group,row.label,scoreText(row.score)+"/5"]),...development.map(row=>["A desenvolver",row.group,row.label,scoreText(row.score)+"/5"])];
    try{
      await openClubPdf("Relatório individual de evolução",playerName,[
        {title:"Resumo de evolução",rows:summaryRows},
        {title:"Histórico das avaliações",table:{headers:["Data","Dimensão","Média","Itens"],rows:trendRows}},
        {title:"Indicadores da avaliação mais recente",table:{headers:["Leitura","Dimensão","Indicador","Classificação"],rows:indicatorRows}},
        {title:"Desempenho competitivo",rows:[["Jogos",String(played.length)],["Minutos",String(Math.round(totalMinutes))],["Golos",String(totalGoals)],["Assistências",String(totalAssists)],["Rating médio",ratingAverage===null?"—":scoreText(ratingAverage)]]},
        {title:"Participação nos treinos",rows:[["Presenças",String(present)],["Sessões registadas",String(trainingStats.length)],["Assiduidade",attendance===null?"—":Math.round(attendance)+"%"],["RPE médio",averageRpe===null?"—":scoreText(averageRpe)+"/5"]]}
      ],"relatorio-evolucao-"+playerName.toLocaleLowerCase("pt-PT").replace(/[^a-z0-9]+/g,"-"),popup);
    }catch(e){popup.close();setExportError(e instanceof Error?e.message:"Não foi possível exportar o relatório.");}
    finally{setExporting(false);}
  };

  const chartWidth=760,chartHeight=250,left=48,right=18,top=18,bottom=42;
  const xFor=(date:string)=>chartDates.length<=1?(chartWidth-left-right)/2+left:left+chartDates.indexOf(date)*(chartWidth-left-right)/(chartDates.length-1);
  const yFor=(score:number)=>chartHeight-bottom-(score-1)/4*(chartHeight-top-bottom);
  function linePoints(sessions:{date:string;average:number}[]) { return sessions.map(session=>xFor(session.date.slice(0,10))+","+yFor(session.average)).join(" "); }
  const latestDate=historyRows[0]?.date??"";
  const deltaCards=[
    {label:"Física",session:physicalSessions[0],change:deltaFor(physicalSessions)},
    {label:"Técnica",session:technicalSessions[0],change:deltaFor(technicalSessions)},
    {label:"Tática",session:tacticalSessions[0],change:deltaFor(tacticalSessions)}
  ];

  return <section className="player-evolution-report">
    <header className="player-evolution-header">
      <div><span className="eyebrow">ANÁLISE INDIVIDUAL · EVOLUÇÃO</span><h3>Relatório de evolução</h3><p>Comparação das avaliações físicas, técnicas e táticas com o desempenho competitivo e a participação nos treinos.</p></div>
      <button type="button" className="player-evolution-export" onClick={()=>void exportReport()} disabled={loading||exporting}>{exporting?"A preparar…":"Exportar relatório PDF"}</button>
    </header>
    {loading?<div className="roster-empty-history">A reunir o histórico de avaliações…</div>:error?<p className="form-error" role="alert">{error}</p>:<>
      <div className="player-evolution-kpis">
        {deltaCards.map(card=><article key={card.label}><span>{card.label}</span><strong>{card.session?scoreText(card.session.average):"—"}<small>/5</small></strong><em className={"player-evolution-delta "+card.change.tone}>{card.change.label}</em><small>{card.session?formatDatePt(card.session.date):"Sem avaliações"}</small></article>)}
        <article><span>Rating competitivo</span><strong>{ratingAverage===null?"—":scoreText(ratingAverage)}<small>{ratingAverage===null?"":"/10"}</small></strong><em>{matchStatsLoading?"A carregar jogos":played.length+" jogos com minutos"}</em><small>{Math.round(totalMinutes)} minutos</small></article>
      </div>
      <section className="player-evolution-chart-card">
        <div className="player-evolution-section-heading"><div><h4>Progressão das avaliações</h4><p>Média de cada avaliação, numa escala de 1 a 5</p></div><span>{chartDates.length} {chartDates.length===1?"data":"datas"}</span></div>
        {chartDates.length===0?<div className="roster-empty-history">Ainda não existem avaliações físicas, técnicas ou táticas para construir uma linha de evolução.</div>:<>
          <div className="player-evolution-chart-wrap"><svg viewBox={"0 0 "+chartWidth+" "+chartHeight} role="img" aria-label="Gráfico de evolução das avaliações físicas, técnicas e táticas">
            {[1,2,3,4,5].map(score=><g key={score}><line x1={left} x2={chartWidth-right} y1={yFor(score)} y2={yFor(score)} className="player-evolution-gridline"/><text x={left-12} y={yFor(score)+4} textAnchor="end" className="player-evolution-axis-label">{score}</text></g>)}
            {series.map(item=><g key={item.key}><polyline points={linePoints(item.sessions)} fill="none" stroke={item.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={item.key==="tactical"?"5 5":undefined}/>{item.sessions.map(session=><circle key={session.id} cx={xFor(session.date.slice(0,10))} cy={yFor(session.average)} r="4.5" fill={item.color} stroke="#071b10" strokeWidth="2"><title>{item.label+": "+scoreText(session.average)+"/5 · "+formatDatePt(session.date)}</title></circle>)}</g>)}
            {chartDates.map((date,index)=>(index===0||index===chartDates.length-1||index%2===0)?<text key={date} x={xFor(date)} y={chartHeight-12} textAnchor="middle" className="player-evolution-axis-label">{formatDatePt(date).slice(0,5)}</text>:null)}
          </svg></div>
          <div className="player-evolution-legend">{series.map(item=><span key={item.key}><i style={{background:item.color}}/>{item.label}</span>)}</div>
        </>}
      </section>
      <div className="player-evolution-lower-grid">
        <section className="player-evolution-insights">
          <div className="player-evolution-section-heading"><div><h4>Indicadores da avaliação mais recente</h4><p>{latestDate?formatDatePt(latestDate):"Sem avaliações registadas"}</p></div></div>
          <div className="player-evolution-insight-columns">
            <div><strong>Pontos fortes</strong>{strengths.length?strengths.map((item,index)=><article key={item.group+item.label}><span>{String(index+1).padStart(2,"0")}</span><div><b>{item.label}</b><small>{item.group}</small></div><em>{item.score}/5</em></article>):<p className="roster-empty-history">Sem dados suficientes.</p>}</div>
            <div><strong>A desenvolver</strong>{development.length?development.map((item,index)=><article key={item.group+item.label}><span>{String(index+1).padStart(2,"0")}</span><div><b>{item.label}</b><small>{item.group}</small></div><em>{item.score}/5</em></article>):<p className="roster-empty-history">Sem dados suficientes.</p>}</div>
          </div>
        </section>
        <section className="player-evolution-training">
          <div className="player-evolution-section-heading"><div><h4>Treinos e competição</h4><p>Indicadores acumulados dos registos existentes</p></div></div>
          <div className="player-evolution-mini-stats">
            <article><span>Assiduidade</span><strong>{trainingStatsLoading?"…":attendance===null?"—":Math.round(attendance)+"%"}</strong><small>{present}/{trainingStats.length} presenças</small></article>
            <article><span>RPE médio</span><strong>{trainingStatsLoading?"…":averageRpe===null?"—":scoreText(averageRpe)+"/5"}</strong><small>{rpeRows.length} respostas</small></article>
            <article><span>Golos</span><strong>{matchStatsLoading?"…":totalGoals}</strong><small>{totalAssists} assistências</small></article>
            <article><span>Minutos</span><strong>{matchStatsLoading?"…":Math.round(totalMinutes)}</strong><small>{played.length} jogos</small></article>
          </div>
          {(matchStatsError||trainingStatsError)&&<p className="player-evolution-data-note">{[matchStatsError,trainingStatsError].filter(Boolean).join(" ")}</p>}
        </section>
      </div>
      <section className="player-evolution-history">
        <div className="player-evolution-section-heading"><div><h4>Histórico de avaliações</h4><p>Registos por dimensão e data</p></div><span>{historyRows.length} {historyRows.length===1?"avaliação":"avaliações"}</span></div>
        {historyRows.length?<div className="roster-evaluation-table-wrap"><table className="roster-evaluation-table"><thead><tr><th>Data</th><th>Dimensão</th><th>Média</th><th>Itens avaliados</th></tr></thead><tbody>{historyRows.map((row,index)=><tr key={row.dimension+"-"+row.date+"-"+index}><td>{formatDatePt(row.date)}</td><td>{row.dimension}</td><td>{scoreText(row.average)}/5</td><td>{row.count}</td></tr>)}</tbody></table></div>:<div className="roster-empty-history">Sem histórico disponível.</div>}
      </section>
    </>}
    {exportError&&<p className="form-error" role="alert">{exportError}</p>}
  </section>;
}
