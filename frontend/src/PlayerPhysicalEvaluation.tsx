import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

type PhysicalCategory =
  | "Velocidade e aceleração"
  | "Agilidade e mudanças de direção"
  | "Força e potência"
  | "Resistência física"
  | "Mobilidade e equilíbrio";

type Evaluation = { id: string; category: PhysicalCategory; score: number; evaluated_at: string };

const categories: PhysicalCategory[] = [
  "Velocidade e aceleração",
  "Agilidade e mudanças de direção",
  "Força e potência",
  "Resistência física",
  "Mobilidade e equilíbrio",
];

export function PlayerPhysicalEvaluation({ playerId, canManage }: { playerId: string; canManage: boolean }) {
  const [history, setHistory] = useState<Evaluation[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    const { data, error: loadError } = await supabase
      .from("player_physical_evaluations")
      .select("id,category,score,evaluated_at")
      .eq("player_id", playerId)
      .order("evaluated_at", { ascending: false })
      .order("created_at", { ascending: false });
    if (loadError) setError("Não foi possível carregar o histórico de avaliações físicas.");
    else setHistory((data ?? []) as Evaluation[]);
    setLoading(false);
  };

  useEffect(() => { void load(); }, [playerId]);

  const save = async (category: PhysicalCategory) => {
    const score = scores[category];
    if (!score || !canManage) return;
    setSaving(category);
    setError("");
    setNotice("");
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const { error: saveError } = await supabase.from("player_physical_evaluations").insert({
      player_id: playerId,
      category,
      score,
      evaluated_at: today,
    });
    if (saveError) setError("Não foi possível guardar a avaliação. Confirma as permissões e se a migration foi aplicada.");
    else {
      setScores(current => ({ ...current, [category]: 0 }));
      setNotice("Avaliação registada.");
      await load();
    }
    setSaving(null);
  };

  return <section className="roster-detail-section roster-evaluation-panel">
    <div className="roster-detail-section-title"><span>09</span><div><h3>Avaliação física</h3><p>Avaliação qualitativa de cada capacidade, exclusivamente numa escala de 1 a 5</p></div></div>
    {canManage && <div className="physical-evaluation-grid">
      {categories.map((category, index) => <article className="physical-evaluation-card" key={category}>
        <div className="physical-evaluation-card-heading"><span>0{index + 1}</span><h4>{category}</h4></div>
        <div className="physical-score-picker" role="group" aria-label={`Avaliação de ${category}`}>
          {[1, 2, 3, 4, 5].map(score => <button type="button" key={score} className={scores[category] === score ? "selected" : ""} aria-pressed={scores[category] === score} onClick={() => setScores(current => ({ ...current, [category]: score }))}>{score}</button>)}
        </div>
        <div className="physical-evaluation-card-footer"><span>{scores[category] ? `Classificação: ${scores[category]}/5` : "Seleciona uma classificação"}</span><button type="button" className="primary-button" disabled={!scores[category] || saving !== null} onClick={() => void save(category)}>{saving === category ? "A guardar…" : "Registar"}</button></div>
      </article>)}
    </div>}
    {notice && <p className="physical-evaluation-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="physical-history-heading"><div><h4>Histórico de avaliações</h4><p>Registos anteriores organizados por data</p></div><span>{history.length} {history.length === 1 ? "registo" : "registos"}</span></div>
    {loading ? <div className="roster-empty-history">A carregar avaliações…</div> : history.length === 0 ? <div className="roster-empty-history">Ainda não existem avaliações físicas registadas para esta atleta.</div> : <div className="physical-history-list">
      {history.map(item => <article className="physical-history-row" key={item.id}><div><strong>{item.category}</strong><span>{formatDatePt(item.evaluated_at)}</span></div><div className="physical-history-score" aria-label={`Classificação ${item.score} em 5`}>{[1,2,3,4,5].map(n=><i key={n} className={n <= item.score ? "filled" : ""}/>) }<b>{item.score}/5</b></div></article>)}
    </div>}
  </section>;
}
