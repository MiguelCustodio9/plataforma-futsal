import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import { ClubManagement } from "./ClubManagement";

type Competition = {
  id: string;
  name: string;
  season_label: string;
  sport: string;
  gender: string;
  age_group: string | null;
  created_at: string;
};
type Club = { id: string; name: string; short_name: string | null; country: string | null; city: string | null; sport: string | null; logo_path: string | null };
type Participant = { id: string; competition_id: string; club_id: string; team_name: string; age_group: string | null; created_at: string };
const AGE_GROUPS = ["Seniores", "Juniores", "Juvenis", "Iniciados", "Infantis", "Benjamins", "Traquinas", "Petizes"] as const;
type Draft = { name: string; season_label: string; sport: string; other_sport: string; gender: string; age_group: string };
const emptyDraft = (): Draft => ({ name: "", season_label: "2026/2027", sport: "Futsal", other_sport: "", gender: "Feminino", age_group: "Seniores" });

export function CompetitionManagement({ canManage }: { canManage: boolean }) {
  const [activeTab, setActiveTab] = useState<"competitions" | "clubs">("competitions");
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [saving, setSaving] = useState(false);
  const [participantCompetition, setParticipantCompetition] = useState<Competition | null>(null);
  const [participantClub, setParticipantClub] = useState("");
  const [participantTeam, setParticipantTeam] = useState("");
  const [participantAgeGroup, setParticipantAgeGroup] = useState("Seniores");
  const [participantSaving, setParticipantSaving] = useState(false);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [competitionResult, clubResult, participantResult] = await Promise.all([
        supabase.from("competitions").select("id,name,season_label,sport,gender,age_group,created_at").order("season_label", { ascending: false }).order("name"),
        supabase.from("clubs").select("id,name,short_name,country,city,sport,logo_path").order("name"),
        supabase.from("competition_participants").select("id,competition_id,club_id,team_name,age_group,created_at").order("team_name")
      ]);
      if (competitionResult.error) throw competitionResult.error;
      if (clubResult.error) throw clubResult.error;
      if (participantResult.error) throw participantResult.error;
      setCompetitions((competitionResult.data ?? []) as Competition[]);
      setClubs((clubResult.data ?? []) as Club[]);
      setParticipants((participantResult.data ?? []) as Participant[]);
    } catch (loadError) {
      console.error("Erro ao carregar competições:", loadError);
      setError("Não foi possível carregar as competições. Confirma se a migration do módulo foi aplicada e tenta novamente.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => competitions.filter((item) =>
    [item.name, item.season_label, item.sport, item.gender].join(" ").toLocaleLowerCase("pt-PT").includes(query.trim().toLocaleLowerCase("pt-PT"))
  ), [competitions, query]);

  const openCreate = () => { setEditing(null); setDraft(emptyDraft()); setError(""); setModalOpen(true); };
  const openEdit = (item: Competition) => {
    setEditing(item.id);
    setDraft({ name: item.name, season_label: item.season_label, sport: ["Futsal", "Futebol"].includes(item.sport) ? item.sport : "Outra", other_sport: ["Futsal", "Futebol"].includes(item.sport) ? "" : item.sport, gender: item.gender, age_group: item.age_group ?? "Seniores" });
    setError(""); setModalOpen(true);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    const name = draft.name.trim();
    const season = draft.season_label.trim();
    const sport = draft.sport === "Outra" ? draft.other_sport.trim() : draft.sport;
    if (name.length < 2 || season.length < 4 || !sport) { setError("Preenche o nome, época e modalidade."); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const payload = { name, season_label: season, sport, gender: draft.gender, age_group: draft.age_group };
      const result = editing
        ? await supabase.from("competitions").update(payload).eq("id", editing)
        : await supabase.from("competitions").insert(payload);
      if (result.error) throw result.error;
      setModalOpen(false);
      setNotice(editing ? "Competição atualizada." : "Competição criada.");
      await load();
    } catch (saveError) {
      console.error("Erro ao guardar competição:", saveError);
      const message = saveError instanceof Error ? saveError.message : "";
      setError(message.toLowerCase().includes("duplicate") ? "Já existe uma competição com esta identificação para a época indicada." : message || "Não foi possível guardar a competição.");
    } finally { setSaving(false); }
  };

  const addParticipant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !participantCompetition) return;
    if (!participantClub || participantTeam.trim().length < 1) return;
    setParticipantSaving(true); setError("");
    try {
      const { error: insertError } = await supabase.from("competition_participants").insert({
        competition_id: participantCompetition.id, club_id: participantClub, team_name: participantTeam.trim(), age_group: participantAgeGroup
      });
      if (insertError) throw insertError;
      setParticipantTeam("");
      setParticipantAgeGroup(participantCompetition.age_group ?? "Seniores");
      await load();
    } catch (saveError) {
      console.error("Erro ao adicionar participante:", saveError);
      const message = saveError instanceof Error ? saveError.message : "";
      setError(message.toLowerCase().includes("duplicate") ? "Esta equipa já está inscrita nesta competição." : message || "Não foi possível adicionar a equipa.");
    } finally { setParticipantSaving(false); }
  };

  const removeParticipant = async (participant: Participant) => {
    if (!canManage || !window.confirm("Retirar esta equipa da competição?")) return;
    setError("");
    const { error: deleteError } = await supabase.from("competition_participants").delete().eq("id", participant.id);
    if (deleteError) { setError(deleteError.message); return; }
    await load();
  };

  const participantClubName = (id: string) => clubs.find((club) => club.id === id)?.name ?? "Clube não encontrado";
  const countParticipants = (id: string) => participants.filter((entry) => entry.competition_id === id).length;

  return <div className="content competition-module">
    <div className="competition-module-tabs" role="tablist" aria-label="Secções de competições">
      <button type="button" role="tab" aria-selected={activeTab === "competitions"} className={activeTab === "competitions" ? "is-active" : ""} onClick={() => setActiveTab("competitions")}>Competições</button>
      <button type="button" role="tab" aria-selected={activeTab === "clubs"} className={activeTab === "clubs" ? "is-active" : ""} onClick={() => setActiveTab("clubs")}>Clubes</button>
    </div>
    {activeTab === "clubs" ? <ClubManagement canManage={canManage} /> : <>
    <div className="staff-heading">
      <div><span className="eyebrow">COMPETIÇÕES · ORGANIZAÇÃO DESPORTIVA</span><h2>Competições</h2><p>Regista as provas oficiais e associa as equipas participantes. Os calendários e resultados serão geridos na etapa seguinte.</p></div>
      <div className="staff-heading-actions">{canManage && <button className="primary-button" type="button" onClick={openCreate}>+ Criar competição</button>}<button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button></div>
    </div>
    <section className="staff-stats competition-stats" aria-label="Resumo de competições">
      <article><span>Total de competições</span><strong>{competitions.length}</strong></article>
      <article><span>Equipas inscritas</span><strong>{participants.length}</strong></article>
      <article><span>Clubes na base central</span><strong>{clubs.length}</strong></article>
    </section>
    <section className="staff-toolbar"><label className="search-field"><span>Pesquisar competição</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, época, modalidade ou género…" /></label></section>
    {notice && <p className="club-notice" role="status">{notice}</p>}
    {error && !modalOpen && <p className="form-error" role="alert">{error}</p>}
    <section className="staff-table-wrap">
      <div className="table-title"><div><h3>Competições registadas</h3><span>{filtered.length} resultado(s)</span></div></div>
      {loading ? <div className="empty-state"><strong>A carregar competições…</strong></div>
        : error && competitions.length === 0 ? <div className="empty-state"><strong>{error}</strong><button className="secondary-button" onClick={() => void load()}>Tentar novamente</button></div>
        : filtered.length === 0 ? <div className="empty-state"><strong>Ainda não existem competições.</strong><span>Cria a primeira competição para começar a organizar as equipas participantes.</span></div>
        : <div className="competition-list">{filtered.map((item) => {
          const entries = participants.filter((entry) => entry.competition_id === item.id);
          return <article className="competition-card" key={item.id}>
            <div className="competition-card-main"><div className="competition-card-mark">🏆</div><div className="competition-card-copy"><h3>{item.name}</h3><div className="competition-card-meta"><span>{item.season_label}</span><span>{item.sport}</span><span>{item.gender}</span><span>{item.age_group ?? "Escalão não definido"}</span></div><p>{entries.length} equipa(s) inscrita(s)</p></div></div>
            <div className="competition-card-actions"><button type="button" className="secondary-button" onClick={() => { setParticipantAgeGroup(item.age_group ?? "Seniores"); setParticipantCompetition(item); }}>Equipas participantes</button>{canManage && <button type="button" className="secondary-button" onClick={() => openEdit(item)}>Editar</button>}</div>
          </article>;
        })}</div>}
    </section>

    {modalOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setModalOpen(false); }}>
      <section className="staff-modal roster-modal competition-editor-modal" role="dialog" aria-modal="true" aria-labelledby="competition-editor-title">
        <div className="modal-heading"><div><span className="eyebrow">NOVA PROVA DESPORTIVA</span><h2 id="competition-editor-title">{editing ? "Editar competição" : "Criar competição"}</h2><p>Identifica a competição e a época a que pertence.</p></div><button type="button" className="icon-button" onClick={() => setModalOpen(false)} disabled={saving} aria-label="Fechar">×</button></div>
        <form className="competition-editor-form" onSubmit={(event) => void save(event)}>
          <label><span>Nome da competição <b>Obrigatório</b></span><input required minLength={2} maxLength={160} value={draft.name} onChange={(event) => setDraft((current) => ({...current,name:event.target.value}))} placeholder="Ex.: Campeonato Distrital" autoFocus /></label>
          <div className="competition-form-grid">
            <label><span>Época <b>Obrigatório</b></span><input required maxLength={20} value={draft.season_label} onChange={(event) => setDraft((current) => ({...current,season_label:event.target.value}))} placeholder="2026/2027" /></label>
            <label><span>Modalidade <b>Obrigatório</b></span><select required value={draft.sport} onChange={(event) => setDraft((current) => ({...current,sport:event.target.value,other_sport:event.target.value === "Outra" ? current.other_sport : ""}))}><option>Futsal</option><option>Futebol</option><option>Outra</option></select></label>
            <label><span>Género <b>Obrigatório</b></span><select required value={draft.gender} onChange={(event) => setDraft((current) => ({...current,gender:event.target.value}))}><option>Feminino</option><option>Masculino</option><option>Misto</option></select></label>
            <label><span>Escalão da competição <b>Obrigatório</b></span><select required value={draft.age_group} onChange={(event) => setDraft((current) => ({...current,age_group:event.target.value}))}>{AGE_GROUPS.map((ageGroup) => <option key={ageGroup} value={ageGroup}>{ageGroup}</option>)}</select></label>
            {draft.sport === "Outra" && <label><span>Indica a modalidade <b>Obrigatório</b></span><input required value={draft.other_sport} onChange={(event) => setDraft((current) => ({...current,other_sport:event.target.value}))} placeholder="Ex.: Andebol" /> </label>}
          </div>
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setModalOpen(false)} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : editing ? "Guardar alterações" : "Criar competição"}</button></div>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </div>}

    {participantCompetition && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setParticipantCompetition(null); }}>
      <section className="staff-modal roster-modal competition-editor-modal" role="dialog" aria-modal="true" aria-labelledby="participants-title">
        <div className="modal-heading"><div><span className="eyebrow">{participantCompetition.season_label} · {participantCompetition.sport} · {participantCompetition.gender} · {participantCompetition.age_group ?? "Escalão por definir"}</span><h2 id="participants-title">Equipas participantes</h2><p>{participantCompetition.name}</p></div><button type="button" className="icon-button" onClick={() => setParticipantCompetition(null)} aria-label="Fechar">×</button></div>
        {canManage && <form className="competition-participant-form" onSubmit={(event) => void addParticipant(event)}>
          <label><span>Clube</span><select required value={participantClub} onChange={(event) => setParticipantClub(event.target.value)}><option value="">Selecionar clube</option>{clubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}</select></label>
          <label><span>Escalão da equipa</span><select required value={participantAgeGroup} onChange={(event) => setParticipantAgeGroup(event.target.value)}>{AGE_GROUPS.map((ageGroup) => <option key={ageGroup} value={ageGroup}>{ageGroup}</option>)}</select></label>
          <label><span>Designação da equipa</span><input required maxLength={100} value={participantTeam} onChange={(event) => setParticipantTeam(event.target.value)} placeholder="Ex.: Equipa A" /></label>
          <button type="submit" className="primary-button" disabled={participantSaving || clubs.length === 0}>{participantSaving ? "A adicionar…" : "Adicionar equipa"}</button>
        </form>}
        <div className="competition-participant-list">
          {participants.filter((entry) => entry.competition_id === participantCompetition.id).map((entry) => <div className="competition-participant-row" key={entry.id}><div><strong>{entry.team_name} · {entry.age_group ?? "Escalão não definido"}</strong><span>{participantClubName(entry.club_id)}</span></div>{canManage && <button type="button" className="text-danger-button" onClick={() => void removeParticipant(entry)}>Retirar</button>}</div>)}
          {countParticipants(participantCompetition.id) === 0 && <div className="empty-state"><strong>Sem equipas inscritas.</strong><span>Adiciona os clubes e identifica a equipa de cada um.</span></div>}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </div>}
    </>}
  </div>;
}