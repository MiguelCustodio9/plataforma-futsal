import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

type PhysicalCategory =
  | "Velocidade e aceleração"
  | "Agilidade e mudanças de direção"
  | "Força e potência"
  | "Resistência física"
  | "Mobilidade e equilíbrio";

type Evaluation = { id: string; evaluation_id: string; category: PhysicalCategory; score: number; evaluated_at: string; weight_kg: number | null; height_cm: number | null; abdominal_perimeter: number | null };
type EvaluationSession = { id: string; date: string; items: Evaluation[]; weight_kg: number | null; height_cm: number | null; abdominal_perimeter: number | null };

const categories: PhysicalCategory[] = [
  "Velocidade e aceleração",
  "Agilidade e mudanças de direção",
  "Força e potência",
  "Resistência física",
  "Mobilidade e equilíbrio",
];

function ageInMonthsOnDate(birthDate: string, date: string) {
  const birth = new Date(`${birthDate}T00:00:00`);
  const at = new Date(`${date}T00:00:00`);
  if (!birthDate || Number.isNaN(birth.getTime()) || Number.isNaN(at.getTime()) || at < birth) return null;
  return (at.getFullYear() - birth.getFullYear()) * 12 + at.getMonth() - birth.getMonth() - (at.getDate() < birth.getDate() ? 1 : 0);
}
const whoBmiBands = {
  Feminino: [
    [11.8,12.7,16.9,18.9],[11.7,12.7,17.0,19.2],[11.8,12.7,17.3,19.8],[11.9,12.9,17.7,20.6],[12.1,13.1,18.3,21.5],
    [12.4,13.5,19.0,22.6],[12.7,13.9,19.9,23.7],[13.2,14.4,20.8,25.0],[13.6,14.9,21.8,26.2],[14.0,15.4,22.7,27.3],
    [14.4,15.9,23.5,28.2],[14.6,16.2,24.1,28.9],[14.7,16.4,24.5,29.3],[14.7,16.4,24.8,29.5],[14.7,16.5,25.0,29.7]
  ],
  Masculino: [
    [12.1,13.0,16.6,18.3],[12.1,13.0,16.8,18.5],[12.3,13.1,17.0,19.0],[12.4,13.3,17.4,19.7],[12.6,13.5,17.9,20.5],
    [12.8,13.7,18.5,21.4],[13.1,14.1,19.2,22.5],[13.4,14.5,19.9,23.6],[13.8,14.9,20.8,24.8],[14.3,15.5,21.8,25.9],
    [14.7,16.0,22.7,27.0],[15.1,16.5,23.5,27.9],[15.4,16.9,24.3,28.6],[15.7,17.3,24.9,29.2],[15.9,17.6,25.4,29.7]
  ]
};
function bmiClassification(bmi: number, birthDate: string, sex: string | null, date: string) {
  const months = ageInMonthsOnDate(birthDate, date);
  if (months === null) return "Idade indisponível";
  if (months < 60) return "Requer curva de crescimento (0–5 anos)";
  if (months < 240) {
    if (sex !== "Feminino" && sex !== "Masculino") return "Requer sexo de referência para curva OMS";
    const ageYears = months / 12;
    const points = whoBmiBands[sex];
    const position = Math.max(0, Math.min(14, ageYears - 5));
    const lowerYear = Math.floor(position);
    const fraction = position - lowerYear;
    const lower = points[lowerYear];
    const upper = points[Math.min(14, lowerYear + 1)];
    const thresholds = lower.map((value, index) => value + (upper[index] - value) * fraction);
    if (bmi < thresholds[0]) return "Magreza grave";
    if (bmi < thresholds[1]) return "Magreza";
    if (bmi <= thresholds[2]) return "Intervalo saudável";
    if (bmi <= thresholds[3]) return "Excesso de peso";
    return "Obesidade";
  }
  if (bmi < 16) return "Magreza grave";
  if (bmi < 17) return "Magreza moderada";
  if (bmi < 18.5) return "Magreza ligeira";
  if (bmi < 25) return "Peso saudável";
  if (bmi < 30) return "Excesso de peso";
  if (bmi < 35) return "Obesidade grau I";
  if (bmi < 40) return "Obesidade grau II";
  return "Obesidade grau III";
}

export function PlayerPhysicalEvaluation({ playerId, canManage, birthDate, sex, sectionNumber = "08" }: { playerId: string; canManage: boolean; birthDate: string; sex: string | null; sectionNumber?: string }) {
  const [history, setHistory] = useState<Evaluation[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [measurements, setMeasurements] = useState({ weight_kg: "", height_cm: "", abdominal_perimeter: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const todayForBmi = new Date().toISOString().slice(0, 10);

  const sessions = useMemo(() => {
    const grouped = new Map<string, EvaluationSession>();
    history.forEach(item => {
      const key = item.evaluation_id || item.id;
      const session = grouped.get(key) ?? { id: key, date: item.evaluated_at, items: [], weight_kg: item.weight_kg, height_cm: item.height_cm, abdominal_perimeter: item.abdominal_perimeter };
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
      .select("id,evaluation_id,category,score,evaluated_at,weight_kg,height_cm,abdominal_perimeter")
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
    const parseMeasurement = (value: string) => value.trim() === "" ? null : Number(value.replace(",", "."));
    const weight = parseMeasurement(measurements.weight_kg);
    const height = parseMeasurement(measurements.height_cm);
    const perimeter = parseMeasurement(measurements.abdominal_perimeter);
    if ((weight !== null && (!Number.isFinite(weight) || weight <= 0 || weight > 300)) ||
        (height !== null && (!Number.isFinite(height) || height < 50 || height > 250)) ||
        (perimeter !== null && (!Number.isFinite(perimeter) || perimeter <= 0 || perimeter > 300))) {
      setError("Confirma os valores: peso até 300 kg, altura entre 50 e 250 cm e perímetro abdominal até 300 cm.");
      setSaving(false);
      return;
    }
    const rows = categories.map(category => ({
      player_id: playerId,
      evaluation_id: evaluationId,
      category,
      score: scores[category],
      evaluated_at: today,
      weight_kg: weight,
      height_cm: height,
      abdominal_perimeter: perimeter,
    }));
    const { error: saveError } = await supabase.from("player_physical_evaluations").insert(rows);
    if (saveError) setError("Não foi possível guardar a avaliação completa. Confirma as permissões e se as migrations estão aplicadas.");
    else {
      setScores({});
      setMeasurements({ weight_kg: "", height_cm: "", abdominal_perimeter: "" });
      setNotice("Avaliação completa registada com sucesso.");
      await load();
    }
    setSaving(false);
  };

  return <section className="roster-detail-section roster-evaluation-panel">
    <div className="roster-detail-section-title"><span>{sectionNumber}</span><div><h3>Avaliação física</h3><p>Preenche as cinco capacidades e regista a avaliação completa de uma só vez, numa escala de 1 a 5</p></div></div>
    {canManage && <div className="physical-evaluation-grid">
      {categories.map((category, index) => <article className="physical-evaluation-card" key={category}>
        <div className="physical-evaluation-card-heading"><span>0{index + 1}</span><h4>{category}</h4></div>
        <div className="physical-score-picker" role="group" aria-label={`Avaliação de ${category}`}>
          {[1, 2, 3, 4, 5].map(score => <button type="button" key={score} className={scores[category] === score ? "selected" : ""} aria-pressed={scores[category] === score} onClick={() => setScores(current => ({ ...current, [category]: score }))}>{score}</button>)}
        </div>
        <div className="physical-evaluation-card-footer"><span>{scores[category] ? `Classificação: ${scores[category]}/5` : "Seleciona uma classificação"}</span></div>
      </article>)}
    </div>}
    {canManage && <section className="physical-measurements-section">
      <div className="physical-measurements-heading"><h4>Dados físicos e antropométricos</h4><p>Regista as medições efetuadas nesta avaliação. Os campos podem ficar vazios se não forem medidos. O IMC apresenta um nível indicativo: em atletas dos 5 aos 19 anos considera idade e sexo segundo as referências OMS; a partir dos 20 anos usa os limites adultos. Não é um diagnóstico e deve ser interpretado com prudência em atletas.</p></div>
      <div className="physical-measurements-grid">
        <label><span>Peso (kg)</span><input type="number" min="0.1" max="300" step="0.1" inputMode="decimal" placeholder="Ex.: 58.5" value={measurements.weight_kg} onChange={event => setMeasurements(current => ({ ...current, weight_kg: event.target.value }))} /></label>
        <label><span>Altura (cm)</span><input type="number" min="50" max="250" step="0.1" inputMode="decimal" placeholder="Ex.: 165" value={measurements.height_cm} onChange={event => setMeasurements(current => ({ ...current, height_cm: event.target.value }))} /></label>
        <label><span>Perímetro abdominal (cm)</span><input type="number" min="0.1" max="300" step="0.1" inputMode="decimal" placeholder="Ex.: 72" value={measurements.abdominal_perimeter} onChange={event => setMeasurements(current => ({ ...current, abdominal_perimeter: event.target.value }))} /></label>
        <div className="physical-measurement-bmi"><span>IMC calculado</span><strong>{measurements.weight_kg.trim() && measurements.height_cm.trim() && Number(measurements.height_cm.replace(",", ".")) > 0 ? (Number(measurements.weight_kg.replace(",", ".")) / Math.pow(Number(measurements.height_cm.replace(",", ".")) / 100, 2)).toFixed(2) : "—"}</strong>
          <small>{measurements.weight_kg.trim() && measurements.height_cm.trim() && Number(measurements.height_cm.replace(",", ".")) > 0 ? bmiClassification(Number(measurements.weight_kg.replace(",", ".")) / Math.pow(Number(measurements.height_cm.replace(",", ".")) / 100, 2), birthDate, sex, todayForBmi) : "—"}</small></div>
      </div>
    </section>}
    {canManage && <div className="physical-submit-row"><span>{categories.filter(category => scores[category]).length} de 5 categorias avaliadas</span><button type="button" className="primary-button" disabled={saving || categories.some(category => !scores[category])} onClick={() => void save()}>{saving ? "A guardar avaliação…" : "Registar avaliação completa"}</button></div>}
    {notice && <p className="physical-evaluation-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="physical-history-heading"><div><h4>Histórico de avaliações</h4><p>Consulta cada avaliação completa numa janela própria</p></div><button type="button" className="physical-history-open" onClick={() => setHistoryOpen(true)} disabled={loading || sessions.length === 0}>Ver avaliações <span>{sessions.length}</span></button></div>
    {loading ? <div className="roster-empty-history">A carregar avaliações…</div> : sessions.length === 0 ? <div className="roster-empty-history">Ainda não existem avaliações físicas registadas para esta atleta.</div> : <div className="physical-session-preview">{sessions.slice(0, 2).map(session => <div key={session.id}><strong>{formatDatePt(session.date)}</strong><span>{session.items.length}/5 categorias registadas</span></div>)}</div>}
    {historyOpen && <div className="physical-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setHistoryOpen(false); }}>
      <section className="physical-history-modal" role="dialog" aria-modal="true" aria-labelledby="physical-history-modal-title">
        <header><div><span>HISTÓRICO</span><h3 id="physical-history-modal-title">Avaliações físicas</h3><p>{sessions.length} {sessions.length === 1 ? "avaliação completa" : "avaliações registadas"}</p></div><button type="button" aria-label="Fechar" onClick={() => setHistoryOpen(false)}>×</button></header>
        <div className="physical-history-modal-content">
          {sessions.map((session, index) => <article className="physical-session-card" key={session.id}>
            <div className="physical-session-title"><div><span>AVALIAÇÃO {String(sessions.length - index).padStart(2, "0")}</span><h4>{formatDatePt(session.date)}</h4></div><b>{session.items.length}/5</b></div>
            <div className="physical-session-items">
              {categories.map(category => {
                const item = session.items.find(entry => entry.category === category);
                return <div className="physical-session-item" key={category}><span>{category}</span>{item ? <div className="physical-history-score" aria-label={`Classificação ${item.score} em 5`}>{[1,2,3,4,5].map(n=><i key={n} className={n <= item.score ? "filled" : ""}/>)}<b>{item.score}/5</b></div> : <em>Sem registo</em>}</div>;
              })}
            </div>
            {(session.weight_kg !== null || session.height_cm !== null || session.abdominal_perimeter !== null) && <div className="physical-history-measurements">
              <h5>Dados físicos e antropométricos</h5>
              <div><span>Peso<strong>{session.weight_kg !== null ? String(session.weight_kg) + " kg" : "—"}</strong></span><span>Altura<strong>{session.height_cm !== null ? String(session.height_cm) + " cm" : "—"}</strong></span><span>Perímetro abdominal<strong>{session.abdominal_perimeter !== null ? String(session.abdominal_perimeter) + " cm" : "—"}</strong></span><span>IMC<strong>{session.weight_kg !== null && session.height_cm !== null && session.height_cm > 0 ? (session.weight_kg / Math.pow(session.height_cm / 100, 2)).toFixed(2) : "—"}</strong><em>{session.weight_kg !== null && session.height_cm !== null && session.height_cm > 0 ? bmiClassification(session.weight_kg / Math.pow(session.height_cm / 100, 2), birthDate, sex, session.date) : "—"}</em></span></div>
            </div>}
          </article>)}
        </div>
        <footer><button type="button" className="primary-button" onClick={() => setHistoryOpen(false)}>Fechar</button></footer>
      </section>
    </div>}
  </section>;
}
