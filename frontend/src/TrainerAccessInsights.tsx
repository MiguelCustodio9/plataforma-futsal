import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type Activity = {
  id: string;
  profile_id: string;
  event_type: "app" | "training" | "match" | "video";
  content_id: string | null;
  content_title: string | null;
  created_at: string;
  display_name: string | null;
};

const labels: Record<Activity["event_type"], string> = {
  app: "Acesso à plataforma",
  training: "Treino",
  match: "Jogo",
  video: "Vídeo",
};
const dateLabel = (value: string) => new Date(value).toLocaleString("pt-PT", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});

export function TrainerAccessInsights() {
  const [rows, setRows] = useState<Activity[]>([]);
  const [currentProfileId, setCurrentProfileId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | Activity["event_type"]>("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setError("Não foi possível identificar a sessão atual.");
      setRows([]);
      setLoading(false);
      return;
    }
    setCurrentProfileId(authData.user.id);
    const { data, error: resultError } = await supabase
      .from("trainer_access_activity")
      .select("id,profile_id,event_type,content_id,content_title,created_at,display_name")
      .neq("profile_id", authData.user.id)
      .order("created_at", { ascending: false })
      .limit(500);
    if (resultError) {
      setError("Não foi possível carregar os registos de atividade.");
      setRows([]);
    } else {
      setRows((data ?? []) as Activity[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const otherUsersRows = useMemo(() => rows.filter(row => row.profile_id !== currentProfileId), [rows, currentProfileId]);

  const filtered = useMemo(() => otherUsersRows.filter(row => {
    const matchesType = filter === "all" || row.event_type === filter;
    const text = [row.display_name ?? "", row.content_title ?? ""].join(" ").toLocaleLowerCase("pt-PT");
    return matchesType && text.includes(query.toLocaleLowerCase("pt-PT"));
  }), [otherUsersRows, filter, query]);

  const totals = useMemo(() => ({
    app: otherUsersRows.filter(row => row.event_type === "app").length,
    training: otherUsersRows.filter(row => row.event_type === "training").length,
    match: otherUsersRows.filter(row => row.event_type === "match").length,
    video: otherUsersRows.filter(row => row.event_type === "video").length,
  }), [otherUsersRows]);

  return <section className="trainer-access-panel">
    <div className="trainer-access-heading">
      <div><span className="eyebrow">CONTROLO DE UTILIZAÇÃO · PRIVADO</span><h3>Atividade e acessos</h3><p>Consulta quem entrou na plataforma e quem abriu cada treino, jogo ou vídeo.</p></div>
      <button type="button" className="secondary-button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button>
    </div>
    <div className="trainer-access-stats">
      <article><span>Acessos à plataforma</span><strong>{totals.app}</strong></article>
      <article><span>Treinos consultados</span><strong>{totals.training}</strong></article>
      <article><span>Jogos consultados</span><strong>{totals.match}</strong></article>
      <article><span>Aberturas de vídeos</span><strong>{totals.video}</strong></article>
    </div>
    <div className="trainer-access-toolbar">
      <div className="trainer-access-filters">
        {([["all","Tudo"],["app","Acessos"],["training","Treinos"],["match","Jogos"],["video","Vídeos"]] as const).map(([value,label]) =>
          <button type="button" key={value} className={filter === value ? "is-active" : ""} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Pesquisar pessoa ou conteúdo…" aria-label="Pesquisar atividade" />
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <div className="empty-state"><strong>A carregar atividade…</strong></div>
      : filtered.length ? <div className="trainer-access-table-wrap"><table className="trainer-access-table"><thead><tr><th>Pessoa</th><th>Atividade</th><th>Conteúdo</th><th>Data e hora</th></tr></thead><tbody>
        {filtered.map(row => <tr key={row.id}><td><strong>{row.display_name || "Utilizador"}</strong></td><td><span className={"trainer-access-type trainer-access-type-" + row.event_type}>{labels[row.event_type]}</span></td><td>{row.content_title || (row.event_type === "app" ? "Entrada na aplicação" : "Sem título")}</td><td>{dateLabel(row.created_at)}</td></tr>)}
      </tbody></table></div> : <div className="empty-state"><strong>Sem registos para apresentar.</strong><span>À medida que a equipa consultar a plataforma, os acessos aparecerão aqui.</span></div>}
    <p className="field-note">Os vídeos externos registam uma abertura do link, não a reprodução completa nem as visualizações internas do YouTube ou Instagram. São apresentados até aos últimos 500 registos.</p>
  </section>;
}
