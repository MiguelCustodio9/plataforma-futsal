import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

type TechnicalItem = { group_name: string; subcategory: string; item_name: string };
type Evaluation = TechnicalItem & { id: string; evaluation_id: string; score: number; evaluated_at: string };
type Session = { id: string; date: string; items: Evaluation[] };

const groups: { name: string; sections: { name: string; items: string[] }[] }[] = [
  { name: "Fundamentos ofensivos", sections: [
    { name: "Progressão", items: ["Orientação corporal (apoios)", "Domínio do campo visual", "Lateralidade", "Domínio espacial com bola em relação ao marcador direto"] },
    { name: "Cobertura Ofensiva", items: ["Virar o jogo (alterar a orientação do jogo)", "Fixar o defensor", "Criar linhas de passe"] },
    { name: "Mobilidade no Espaço", items: ["Temporização ofensiva", "Desmarcação de rutura ou apoio", "Criar espaço para aproveitar e ocupar (finta)"] },
  ]},
  { name: "Fundamentos defensivos", sections: [
    { name: "Contenção", items: ["Posição básica defensiva", "Orientação corporal (apoios)", "Domínio do espaço", "Pressão na bola"] },
    { name: "Cobertura Defensiva", items: ["Temporização", "Acompanhamento / deslocamentos defensivos", "Cooperação (ajudas, coberturas)", "Saltos de marcação"] },
    { name: "Equilíbrio no Espaço", items: ["Cortar linhas de passe", "Trocas", "Retorno defensivo", "Flutuação"] },
  ]},
  { name: "Ações ofensivas", sections: [
    { name: "Ações Individuais Ofensivas", items: ["Receção, controlo e domínio", "Condução", "Passe", "Drible, finta e simulação", "Remate", "Desmarcação"] },
  ]},
  { name: "Ações defensivas", sections: [
    { name: "Ações Individuais Defensivas", items: ["Marcação", "Antecipação", "Desarme", "Interceção"] },
  ]},
];
const allItems: TechnicalItem[] = groups.flatMap(group => group.sections.flatMap(section => section.items.map(item => ({ group_name: group.name, subcategory: section.name, item_name: item }))));
const keyOf = (item: TechnicalItem) => [item.group_name, item.subcategory, item.item_name].join("::");

export function PlayerTechnicalEvaluation({ playerId, canManage }: { playerId: string; canManage: boolean }) {
  const [history, setHistory] = useState<Evaluation[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const sessions = useMemo(() => {
    const grouped = new Map<string, Session>();
    history.forEach(item => {
      const sessionKey = item.evaluation_id || item.id;
      const session = grouped.get(sessionKey) ?? { id: sessionKey, date: item.evaluated_at, items: [] };
      session.items.push(item);
      grouped.set(sessionKey, session);
    });
    return [...grouped.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [history]);

  const load = async () => {
    setLoading(true);
    setError("");
    const { data, error: loadError } = await supabase.from("player_technical_evaluations")
      .select("id,evaluation_id,group_name,subcategory,item_name,score,evaluated_at")
      .eq("player_id", playerId).order("evaluated_at", { ascending: false }).order("created_at", { ascending: false });
    if (loadError) setError("Não foi possível carregar o histórico de avaliações técnicas.");
    else setHistory((data ?? []) as Evaluation[]);
    setLoading(false);
  };

  useEffect(() => { void load(); }, [playerId]);
  useEffect(() => {
    if (!historyOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setHistoryOpen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [historyOpen]);

  const save = async () => {
    if (!canManage || saving || allItems.some(item => !scores[keyOf(item)])) return;
    setSaving(true); setError(""); setNotice("");
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
    const evaluationId = crypto.randomUUID();
    const rows = allItems.map(item => ({ player_id: playerId, evaluation_id: evaluationId, ...item, score: scores[keyOf(item)], evaluated_at: today }));
    const { error: saveError } = await supabase.from("player_technical_evaluations").insert(rows);
    if (saveError) setError("Não foi possível guardar a avaliação técnica. Confirma se a migration das avaliações técnicas já foi aplicada.");
    else {
      setScores({});
      setNotice("Avaliação técnica completa registada com sucesso.");
      await load();
    }
    setSaving(false);
  };

  const scoreCount = allItems.filter(item => scores[keyOf(item)]).length;

  return <section className="physical-evaluation-panel">
    <div className="physical-evaluation-intro"><div><h3>Lista de fundamentos e ações a trabalhar</h3><p>Classifica cada item de 1 a 5. Todos os itens integram uma única avaliação, guardada com a respetiva data.</p></div><span className="physical-evaluation-scale">ESCALA 1–5</span></div>
    {canManage && <div className="technical-groups">
      {groups.map((group, groupIndex) => <section className="technical-group" key={group.name}>
        <header><span>{String(groupIndex+1).padStart(2,"0")}</span><h4>{group.name}</h4></header>
        {group.sections.map(section => <div className="technical-subgroup" key={section.name}>
          <h5>{section.name}</h5>
          {section.items.map(item => {
            const key = keyOf({ group_name: group.name, subcategory: section.name, item_name: item });
            return <div className="technical-score-row" key={key}><span>{item}</span><div role="group" aria-label={`Classificação de ${item}`} className="physical-score-picker">{[1,2,3,4,5].map(score => <button type="button" key={score} className={scores[key]===score ? "selected" : ""} aria-pressed={scores[key]===score} onClick={() => setScores(current => ({...current,[key]:score}))}>{score}</button>)}</div></div>;
          })}
        </div>)}
      </section>)}
    </div>}
    {canManage && <div className="physical-submit-row"><span>{scoreCount} de {allItems.length} itens avaliados</span><button type="button" className="primary-button" disabled={saving || scoreCount!==allItems.length} onClick={() => void save()}>{saving ? "A guardar avaliação…" : "Registar avaliação técnica completa"}</button></div>}
    {notice && <p className="physical-evaluation-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="physical-history-heading"><div><h4>Histórico de avaliações</h4><p>Consulta cada avaliação técnica completa</p></div><button type="button" className="physical-history-open" onClick={() => setHistoryOpen(true)} disabled={loading || sessions.length===0}>Ver avaliações <span>{sessions.length}</span></button></div>
    {loading ? <div className="roster-empty-history">A carregar avaliações…</div> : sessions.length===0 ? <div className="roster-empty-history">Ainda não existem avaliações técnicas registadas para esta atleta.</div> : <div className="physical-session-preview">{sessions.slice(0,2).map(session => <div key={session.id}><strong>{formatDatePt(session.date)}</strong><span>{session.items.length}/{allItems.length} itens registados</span></div>)}</div>}
    {historyOpen && <div className="physical-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target===event.currentTarget) setHistoryOpen(false); }}>
      <section className="physical-history-modal" role="dialog" aria-modal="true" aria-labelledby="technical-history-title">
        <header><div><span>HISTÓRICO</span><h3 id="technical-history-title">Avaliações técnicas</h3><p>{sessions.length} {sessions.length===1 ? "avaliação registada" : "avaliações registadas"}</p></div><button type="button" aria-label="Fechar" onClick={() => setHistoryOpen(false)}>×</button></header>
        <div className="physical-history-modal-content">{sessions.map((session,index) => <article className="physical-session-card" key={session.id}>
          <div className="physical-session-title"><div><span>AVALIAÇÃO {String(sessions.length-index).padStart(2,"0")}</span><h4>{formatDatePt(session.date)}</h4></div><b>{session.items.length}/{allItems.length}</b></div>
          {groups.map(group => <section className="technical-history-group" key={group.name}><h4>{group.name}</h4>{group.sections.map(section => <div className="technical-history-subgroup" key={section.name}><h5>{section.name}</h5>{section.items.map(item => { const entry=session.items.find(row => row.group_name===group.name && row.subcategory===section.name && row.item_name===item); return <div className="physical-session-item" key={item}><span>{item}</span>{entry ? <div className="physical-history-score" aria-label={`Classificação ${entry.score} em 5`}>{[1,2,3,4,5].map(n=><i key={n} className={n<=entry.score ? "filled" : ""}/>)}<b>{entry.score}/5</b></div> : <em>Sem registo</em>}</div>; })}</div>)}</section>)}
        </article>)}</div>
        <footer><button type="button" className="primary-button" onClick={() => setHistoryOpen(false)}>Fechar</button></footer>
      </section>
    </div>}
  </section>;
}
