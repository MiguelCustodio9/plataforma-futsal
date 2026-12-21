import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

type PhysicalCategory = string;

type Evaluation = { id: string; evaluation_id: string; category: PhysicalCategory; score: number; evaluated_at: string; weight_kg: number | null; height_cm: number | null };
type EvaluationSession = { id: string; date: string; items: Evaluation[]; weight_kg: number | null; height_cm: number | null };

export function PlayerPhysicalEvaluation({ playerId, canManage, isGoalkeeper = false, sectionNumber = "08" }: { playerId: string; canManage: boolean; isGoalkeeper?: boolean; sectionNumber?: string }) {
  const categories: PhysicalCategory[] = isGoalkeeper ? ["Velocidade de reação", "Agilidade", "Explosividade", "Flexibilidade", "Mobilidade articular", "Coordenação motora", "Equilíbrio e estabilidade", "Resistência específica"] : ["Velocidade e aceleração", "Agilidade e mudanças de direção", "Força e potência", "Resistência física", "Mobilidade e equilíbrio"];
  const [history, setHistory] = useState<Evaluation[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const sessions = useMemo(() => {
    const grouped = new Map<string, EvaluationSession>();
    history.forEach(item => {
      const key = item.evaluation_id || item.id;
      const session = grouped.get(key) ?? { id: key, date: item.evaluated_at, items: [], weight_kg: item.weight_kg, height_cm: item.height_cm };
      session.items.push(item);
      grouped.set(key, session);
    });
    return [...grouped.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [history]);

  const load = async () => {
    setLoading(true);
    setError("");
    const { data, error: loadError } = await supabase
      .from("player_physical_evaluations")
      .select("id,evaluation_id,category,score,evaluated_at,weight_kg,height_cm")
      .eq("player_id", playerId)
      .order("evaluated_at", { ascending: false })
      .order("created_at", { ascending: false });
    if (loadError) setError("Não foi possível carregar o histórico de avaliações físicas.");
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
    if (!canManage || saving || categories.some(category => !scores[category])) return;
    setSaving(true);
    setError("");
    setNotice("");
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const evaluationId = crypto.randomUUID();
    const rows = categories.map(category => ({
      player_id: playerId,
      evaluation_id: evaluationId,
      category,
      score: scores[category],
      evaluated_at: today,
      weight_kg: null,
      height_cm: null,
    }));
    const { error: saveError } = await supabase.from("player_physical_evaluations").insert(rows);
    if (saveError) setError("Não foi possível guardar a avaliação completa. Confirma as permissões e se as migrations estão aplicadas.");
    else {
      setScores({});
      setMeasurements({ weight_kg: "", height_cm: "" });
      setNotice("Avaliação completa registada com sucesso.");
      await load();
    }
    setSaving(false);
  };

  return <section className="roster-detail-section roster-evaluation-panel">
    <div className="roster-detail-section-title"><span>{sectionNumber}</span><div><h3>Avaliação física</h3><p>Preenche as capacidades específicas da posição e regista a avaliação completa de uma só vez, numa escala de 1 a 5</p></div></div>
    {canManage && <div className="physical-evaluation-grid">
      {categories.map((category, index) => <article className="physical-evaluation-card" key={category}>
        <div className="physical-evaluation-card-heading"><span>0{index + 1}</span><h4>{category}</h4></div>
        <div className="physical-score-picker" role="group" aria-label={`Avaliação de ${category}`}>
          {[1, 2, 3, 4, 5].map(score => <button type="button" key={score} className={scores[category] === score ? "selected" : ""} aria-pressed={scores[category] === score} onClick={() => setScores(current => ({ ...current, [category]: score }))}>{score}</button>)}
        </div>
        <div className="physical-evaluation-card-footer"><span>{scores[category] ? `Classificação: ${scores[category]}/5` : "Seleciona uma classificação"}</span></div>
      </article>)}
    </div>}
    {canManage && <div className="physical-submit-row"><span>{categories.filter(category => scores[category]).length} de {categories.length} capacidades avaliadas</span><button type="button" className="primary-button" disabled={saving || categories.some(category => !scores[category])} onClick={() => void save()}>{saving ? "A guardar avaliação…" : "Registar avaliação completa"}</button></div>}
    {notice && <p className="physical-evaluation-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="physical-history-heading"><div><h4>Histórico de avaliações</h4><p>Consulta cada avaliação completa numa janela própria</p></div><button type="button" className="physical-history-open" onClick={() => setHistoryOpen(true)} disabled={loading || sessions.length === 0}>Ver avaliações <span>{sessions.length}</span></button></div>
    {loading ? <div className="roster-empty-history">A carregar avaliações…</div> : sessions.length === 0 ? <div className="roster-empty-history">Ainda não existem avaliações físicas registadas para esta atleta.</div> : <div className="physical-session-preview">{sessions.slice(0, 2).map(session => <div key={session.id}><strong>{formatDatePt(session.date)}</strong><span>{session.items.length}/{categories.length} capacidades registadas</span></div>)}</div>}
    {historyOpen && <div className="physical-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setHistoryOpen(false); }}>
      <section className="physical-history-modal" role="dialog" aria-modal="true" aria-labelledby="physical-history-modal-title">
        <header><div><span>HISTÓRICO</span><h3 id="physical-history-modal-title">Avaliações físicas</h3><p>{sessions.length} {sessions.length === 1 ? "avaliação completa" : "avaliações registadas"}</p></div><button type="button" aria-label="Fechar" onClick={() => setHistoryOpen(false)}>×</button></header>
        <div className="physical-history-modal-content">
          {sessions.map((session, index) => <article className="physical-session-card" key={session.id}>
            <div className="physical-session-title"><div><span>AVALIAÇÃO {String(sessions.length - index).padStart(2, "0")}</span><h4>{formatDatePt(session.date)}</h4></div><b>{session.items.length}/{categories.length}</b></div>
            <div className="physical-session-items">
              {categories.map(category => {
                const item = session.items.find(entry => entry.category === category);
                return <div className="physical-session-item" key={category}><span>{category}</span>{item ? <div className="physical-history-score" aria-label={`Classificação ${item.score} em 5`}>{[1,2,3,4,5].map(n=><i key={n} className={n <= item.score ? "filled" : ""}/>)}<b>{item.score}/5</b></div> : <em>Sem registo</em>}</div>;
              })}
            </div>
</article>)}
        </div>
        <footer><button type="button" className="primary-button" onClick={() => setHistoryOpen(false)}>Fechar</button></footer>
      </section>
    </div>}
  </section>;
}
