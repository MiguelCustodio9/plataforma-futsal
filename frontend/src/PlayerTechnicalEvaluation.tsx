import { useEffect, useMemo, useState } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase } from "./lib/supabase";
import { formatDatePt } from "./lib/dateFormat";

type TechnicalItem = { group_name: string; subcategory: string; item_name: string };
type Evaluation = TechnicalItem & { id: string; evaluation_id: string; score: number; evaluated_at: string };
type Session = { id: string; date: string; items: Evaluation[] };

const fieldGroups: { name: string; sections: { name: string; items: string[] }[] }[] = [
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
const goalkeeperGroups: { name: string; sections: { name: string; items: string[] }[] }[] = [
  { name: "Controlo e técnica de baliza", sections: [
    { name: "Posicionamento e enquadramento", items: ["Posição base", "Enquadramento na baliza", "Ajuste da posição à trajetória da bola"] },
    { name: "Técnicas de defesa", items: ["Defesas com membros inferiores", "Defesas com membros superiores", "Defesas rasteiras", "Defesas a meia altura", "Defesas altas"] },
  ]},
  { name: "Situações específicas", sections: [
    { name: "Intervenções", items: ["Manchas", "Saídas 1x1", "Quedas e recuperação", "Agarrar e controlar a bola"] },
  ]},
  { name: "Distribuição", sections: [
    { name: "Reposições e jogo de pés", items: ["Reposição com a mão", "Reposição com o pé", "Jogo de pés (controlo, passe e receção)"] },
  ]},
];
const keyOf = (item: TechnicalItem) => [item.group_name, item.subcategory, item.item_name].join("::");
const scoreOptions = [1, 2, 3, 4, 5];

function ScoreControl({ value, onChange, label }: { value?: number; onChange?: (score: number) => void; label: string }) {
  return <div className="evaluation-score-control" role="group" aria-label={`Classificação de ${label}`}>
    {scoreOptions.map(score => <button type="button" key={score} className={value === score ? "is-selected" : ""} aria-pressed={value === score} aria-label={`${score} em 5`} onClick={() => onChange?.(score)} disabled={!onChange}>{score}</button>)}
  </div>;
}

function ProgressSummary({ count, total, title }: { count: number; total: number; title: string }) {
  const percent = Math.round((count / total) * 100);
  return <div className="evaluation-progress-card">
    <div className="evaluation-progress-copy"><span>{title}</span><span className="evaluation-progress-count"><b>{count}</b><i>/ {total}</i></span></div>
    <div className="evaluation-progress-track" role="progressbar" aria-label="Progresso da avaliação" aria-valuemin={0} aria-valuemax={total} aria-valuenow={count}><span style={{ width: `${percent}%` }}/></div>
    <div className="evaluation-progress-foot"><span>{percent}% concluído</span><span>{total-count===0 ? "Pronto a registar" : `Faltam ${total-count} classificações`}</span></div>
  </div>;
}

export function PlayerTechnicalEvaluation({ playerId, canManage, isGoalkeeper = false, sectionNumber = "10" }: { playerId: string; canManage: boolean; isGoalkeeper?: boolean; sectionNumber?: string }) {
  const groups = isGoalkeeper ? goalkeeperGroups : fieldGroups;
  const allItems: TechnicalItem[] = groups.flatMap(group => group.sections.flatMap(section => section.items.map(item => ({ group_name: group.name, subcategory: section.name, item_name: item }))));
  const [history, setHistory] = useState<Evaluation[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();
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
    setLoading(true); setError("");
    try {
      const { data, error: loadError } = await supabase.from("player_technical_evaluations")
        .select("id,evaluation_id,group_name,subcategory,item_name,score,evaluated_at")
        .eq("player_id", playerId).order("evaluated_at", { ascending: false }).order("created_at", { ascending: false });
      if (loadError) setError("Não foi possível carregar o histórico de avaliações técnicas.");
      else setHistory((data ?? []) as Evaluation[]);
    } catch (loadError) {
      console.error("Erro inesperado ao carregar avaliações técnicas.", loadError);
      setError("Ocorreu um erro ao carregar o histórico de avaliações técnicas. Tenta novamente.");
    } finally { setLoading(false); }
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
    try {
      const { error: saveError } = await supabase.from("player_technical_evaluations").insert(rows);
      if (saveError) setError("Não foi possível guardar a avaliação técnica. Confirma se a migration das avaliações técnicas já foi aplicada.");
      else { setScores({}); setNotice("Avaliação técnica completa registada com sucesso."); await load(); }
    } catch (saveError) {
      console.error("Erro inesperado ao guardar a avaliação técnica.", saveError);
      setError("Ocorreu um erro ao guardar a avaliação técnica. Tenta novamente.");
    } finally { setSaving(false); }
  };

  const scoreCount = allItems.filter(item => scores[keyOf(item)]).length;

  return <section className="evaluation-workspace evaluation-workspace-technical">
    <div className="roster-detail-section-title evaluation-section-title"><span>{sectionNumber}</span><div><h3>Avaliação técnica</h3><p>Fundamentos, comportamentos e ações individuais com registo evolutivo</p></div></div>
    <div className="evaluation-hero evaluation-hero-technical">
      <div className="evaluation-hero-main"><span className="evaluation-kicker">OBSERVAÇÃO INDIVIDUAL · FUTSAL</span><h3>Domínio técnico</h3><p>Classifica todos os indicadores específicos da posição numa única sessão. Cada registo fica associado à data e integra o histórico da atleta.</p></div>
      <div className="evaluation-hero-stats"><div><strong>{allItems.length}</strong><span>indicadores</span></div><div><strong>{groups.length.toString().padStart(2, "0")}</strong><span>domínios</span></div><div><strong>1–5</strong><span>escala</span></div></div>
    </div>

    {canManage && <>
      <ProgressSummary count={scoreCount} total={allItems.length} title="Progresso desta avaliação"/>
      <div className="evaluation-scale-guide"><span className="evaluation-scale-dot"/> Seleciona uma classificação para cada item <strong>1 a 5</strong>. Todos são obrigatórios para guardar a sessão.</div>
      <div className="technical-groups evaluation-groups">
        {groups.map((group, groupIndex) => {
          const groupItems = group.sections.flatMap(section => section.items.map(item => keyOf({ group_name: group.name, subcategory: section.name, item_name: item })));
          const groupCount = groupItems.filter(key => scores[key]).length;
          return <section className="technical-group evaluation-domain-card" key={group.name}>
            <header className="evaluation-domain-heading"><span className="evaluation-domain-number">{String(groupIndex+1).padStart(2,"0")}</span><div><h4>{group.name}</h4><p>{group.sections.length} {group.sections.length===1?"subcategoria":"subcategorias"} · {groupCount}/{groupItems.length} classificados</p></div><span className={groupCount===groupItems.length?"evaluation-domain-status is-complete":"evaluation-domain-status"}>{groupCount===groupItems.length?"Completo":`${groupCount}/${groupItems.length}`}</span></header>
            {group.sections.map((section, sectionIndex) => <div className="technical-subgroup evaluation-subdomain" key={section.name}>
              <div className="evaluation-subdomain-heading"><span>{String(sectionIndex+1).padStart(2,"0")}</span><h5>{section.name}</h5></div>
              <div className="evaluation-item-list">{section.items.map(item => {
                const key = keyOf({ group_name: group.name, subcategory: section.name, item_name: item });
                const itemNumber = allItems.findIndex(candidate => keyOf(candidate) === key) + 1;
                return <div className={`technical-score-row evaluation-item-row ${scores[key]?"has-score":""}`} key={key}>
                  <span className="evaluation-item-number">{String(itemNumber).padStart(2,"0")}</span>
                  <span className="evaluation-item-label">{item}</span>
                  <ScoreControl label={item} value={scores[key]} onChange={score => setScores(current => ({...current,[key]:score}))}/>
                </div>;
              })}</div>
            </div>)}
          </section>;
        })}
      </div>
      <div className="evaluation-save-bar"><div><strong>{scoreCount===allItems.length?"Avaliação completa":`${allItems.length-scoreCount} itens por classificar`}</strong><span>{scoreCount} de {allItems.length} classificações preenchidas</span></div><button type="button" className="primary-button" disabled={saving || scoreCount!==allItems.length} onClick={() => void save()}>{saving?"A guardar…":"Guardar avaliação técnica"}</button></div>
    </>}

    {notice && <p className="physical-evaluation-notice" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="evaluation-history-panel"><div className="evaluation-history-heading"><div><span className="evaluation-kicker">REGISTOS ANTERIORES</span><h4>Histórico técnico</h4><p>Consulta as classificações de cada sessão.</p></div><button type="button" className="physical-history-open" onClick={() => setHistoryOpen(true)} disabled={loading || sessions.length===0}>Ver histórico <span>{sessions.length}</span></button></div>
      {loading ? <div className="roster-empty-history">A carregar avaliações…</div> : sessions.length===0 ? <div className="evaluation-empty-state"><span>—</span><strong>Sem avaliações registadas</strong><p>Quando existir uma sessão, ficará disponível aqui para consulta.</p></div> : <div className="evaluation-history-list">{sessions.slice(0,3).map(session => <div className="evaluation-history-row" key={session.id}><div><strong>{formatDatePt(session.date)}</strong><span>{session.items.length}/{allItems.length} itens registados</span></div><span className="evaluation-history-complete">{session.items.length===allItems.length?"Completa":"Incompleta"}</span></div>)}</div>}
    </div>

    {historyOpen && <div className="physical-modal-backdrop evaluation-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target===event.currentTarget) setHistoryOpen(false); }}>
      <section className="physical-history-modal evaluation-history-modal" role="dialog" aria-modal="true" aria-labelledby="technical-history-title">
        <header><div><span className="evaluation-kicker">REGISTOS ANTERIORES</span><h3 id="technical-history-title">Histórico técnico</h3><p>{sessions.length} {sessions.length===1?"sessão registada":"sessões registadas"}</p></div><button type="button" aria-label="Fechar" onClick={() => setHistoryOpen(false)}>×</button></header>
        <div className="physical-history-modal-content">{sessions.map((session,index) => <article className="physical-session-card evaluation-session-card" key={session.id}>
          <div className="physical-session-title"><div><span>SESSÃO {String(sessions.length-index).padStart(2,"0")}</span><h4>{formatDatePt(session.date)}</h4></div><b>{session.items.length}/{allItems.length}</b></div>
          {groups.map(group => <section className="technical-history-group" key={group.name}><h4>{group.name}</h4>{group.sections.map(section => <div className="technical-history-subgroup" key={section.name}><h5>{section.name}</h5>{section.items.map(item => { const entry=session.items.find(row => row.group_name===group.name && row.subcategory===section.name && row.item_name===item); return <div className="physical-session-item evaluation-history-item" key={item}><span>{item}</span>{entry?<ScoreControl label={item} value={entry.score}/>:<em>Sem registo</em>}</div>; })}</div>)}</section>)}
        </article>)}</div><footer><button type="button" className="primary-button" onClick={() => setHistoryOpen(false)}>Fechar histórico</button></footer>
      </section>
    </div>}
  </section>;
}
