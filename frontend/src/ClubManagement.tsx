import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";

type Club = {
  id: string;
  name: string;
  short_name: string | null;
  country: string | null;
  city: string | null;
  sport: string | null;
  website: string | null;
  logo_path: string | null;
};

type ClubDraft = {
  name: string;
  short_name: string;
  country: string;
  city: string;
  sport: string;
  other_sport: string;
  website: string;
};

const emptyDraft = (): ClubDraft => ({
  name: "", short_name: "", country: "Portugal", city: "",
  sport: "Futsal", other_sport: "", website: "",
});

export function ClubManagement({ canManage }: { canManage: boolean }) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [logoUrls, setLogoUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [sportFilter, setSportFilter] = useState("Todas");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClubDraft>(emptyDraft());
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data, error: loadError } = await supabase
        .from("clubs")
        .select("id,name,short_name,country,city,sport,website,logo_path")
        .order("name", { ascending: true });
      if (loadError) throw loadError;
      const rows = (data ?? []) as Club[];
      setClubs(rows);
      const paths = rows.filter((club) => club.logo_path).map((club) => club.logo_path as string);
      const entries = await Promise.all(paths.map(async (path) => {
        const { data: signed, error: signedError } = await supabase.storage
          .from("profile-photos").createSignedUrl(path, 3600);
        return signedError || !signed?.signedUrl ? null : [path, signed.signedUrl] as const;
      }));
      setLogoUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry !== null)));
    } catch (loadError) {
      console.error("Erro ao carregar clubes:", loadError);
      setError("Não foi possível carregar a lista de clubes. Confirma as permissões e tenta novamente.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => clubs.filter((club) => {
    const term = [club.name, club.short_name, club.city, club.country, club.sport].filter(Boolean).join(" ").toLocaleLowerCase("pt-PT");
    const sport = club.sport || "Por identificar";
    return term.includes(query.trim().toLocaleLowerCase("pt-PT")) &&
      (sportFilter === "Todas" || sport === sportFilter);
  }), [clubs, query, sportFilter]);

  const reset = () => {
    setDraft(emptyDraft());
    setEditing(null);
    setLogoFile(null);
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoPreview("");
  };

  const openCreate = () => {
    reset();
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const openEdit = (club: Club) => {
    reset();
    setEditing(club.id);
    setDraft({
      name: club.name,
      short_name: club.short_name ?? "",
      country: club.country ?? "",
      city: club.city ?? "",
      sport: ["Futsal", "Futebol"].includes(club.sport ?? "") ? club.sport! : club.sport ? "Outra" : "Futsal",
      other_sport: club.sport && !["Futsal", "Futebol"].includes(club.sport) ? club.sport : "",
      website: club.website ?? "",
    });
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const chooseLogo = (file?: File) => {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("O logótipo deve estar em PNG, JPG ou WEBP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("O logótipo não pode ultrapassar 5 MB.");
      return;
    }
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
    setError("");
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    const name = draft.name.trim();
    if (name.length < 2) {
      setError("O nome do clube deve ter pelo menos dois caracteres.");
      return;
    }
    if (draft.sport === "Outra" && !draft.other_sport.trim()) {
      setError("Indica a modalidade do clube.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    let uploadedPath: string | null = null;
    try {
      const sport = draft.sport === "Outra" ? draft.other_sport.trim() : draft.sport;
      const payload = {
        name,
        short_name: draft.short_name.trim() || null,
        country: draft.country.trim() || null,
        city: draft.city.trim() || null,
        sport,
        website: draft.website.trim() || null,
      };
      let clubId = editing;
      if (editing) {
        const { error: updateError } = await supabase.from("clubs").update(payload).eq("id", editing);
        if (updateError) throw updateError;
      } else {
        const { data, error: insertError } = await supabase.from("clubs").insert(payload).select("id").single();
        if (insertError) throw insertError;
        clubId = data.id as string;
      }
      if (logoFile && clubId) {
        const extension = logoFile.type === "image/png" ? "png" : logoFile.type === "image/webp" ? "webp" : "jpg";
        uploadedPath = `clubs/${clubId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from("profile-photos")
          .upload(uploadedPath, logoFile, { contentType: logoFile.type, upsert: false });
        if (uploadError) throw uploadError;
        const { error: logoError } = await supabase.from("clubs").update({ logo_path: uploadedPath }).eq("id", clubId);
        if (logoError) throw logoError;
      }
      setNotice(editing ? "Clube atualizado com sucesso." : "Clube adicionado à lista central.");
      setModalOpen(false);
      reset();
      await load();
    } catch (saveError) {
      if (uploadedPath) await supabase.storage.from("profile-photos").remove([uploadedPath]);
      console.error("Erro ao guardar clube:", saveError);
      const message = saveError instanceof Error ? saveError.message : "";
      setError(message.toLowerCase().includes("duplicate") || message.toLowerCase().includes("clubs_name_country_unique")
        ? "Já existe um clube com esse nome e país."
        : message || "Não foi possível guardar o clube. Verifica os dados e tenta novamente.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="content club-management">
      <div className="staff-heading">
        <div>
          <span className="eyebrow">COMPETIÇÕES · BASE CENTRAL</span>
          <h2>Clubes</h2>
          <p>Uma lista central partilhada pelo histórico desportivo e pela gestão das competições.</p>
        </div>
        <div className="staff-heading-actions">
          {canManage && <button className="primary-button" type="button" onClick={openCreate}>+ Adicionar clube</button>}
          <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button>
        </div>
      </div>
      <section className="staff-stats" aria-label="Resumo de clubes">
        <article><span>Total de clubes</span><strong>{clubs.length}</strong></article>
        <article><span>Futsal</span><strong>{clubs.filter((club) => club.sport === "Futsal").length}</strong></article>
        <article><span>Outras modalidades</span><strong>{clubs.filter((club) => club.sport && !["Futsal", "Futebol"].includes(club.sport)).length}</strong></article>
      </section>
      <section className="staff-toolbar" aria-label="Pesquisa e filtros de clubes">
        <label className="search-field"><span>Pesquisar clube</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, localidade ou país…" /></label>
        <label><span>Modalidade</span><select value={sportFilter} onChange={(event) => setSportFilter(event.target.value)}><option value="Todas">Todas as modalidades</option><option value="Futsal">Futsal</option><option value="Futebol">Futebol</option>{Array.from(new Set(clubs.map((club) => club.sport).filter((sport): sport is string => sport !== null && sport !== undefined && sport !== "" && !["Futsal", "Futebol"].includes(sport)))).sort((a,b)=>a.localeCompare(b,"pt-PT")).map((sport)=><option key={sport} value={sport}>{sport}</option>)}<option value="Por identificar">Por identificar</option></select></label>
      </section>
      {notice && <p className="club-notice" role="status">{notice}</p>}
      {error && !modalOpen && <p className="form-error" role="alert">{error}</p>}
      <section className="staff-table-wrap" aria-label="Lista de clubes">
        <div className="table-title"><div><h3>Clubes registados</h3><span>{filtered.length} resultado(s)</span></div></div>
        {loading ? <div className="empty-state"><strong>A carregar clubes…</strong></div>
          : error && clubs.length === 0 ? <div className="empty-state"><strong>{error}</strong><button className="secondary-button" onClick={() => void load()}>Tentar novamente</button></div>
          : filtered.length === 0 ? <div className="empty-state"><strong>Não foram encontrados clubes.</strong><span>{query || sportFilter !== "Todas" ? "Altera a pesquisa ou os filtros." : "Adiciona o primeiro clube à base central."}</span></div>
          : <div className="club-list">
            {filtered.map((club) => <article className="club-row" key={club.id}>
              <div className="club-identity">
                {club.logo_path && logoUrls[club.logo_path] ? <img src={logoUrls[club.logo_path]} alt={`Emblema de ${club.name}`} /> : <span className="club-logo-placeholder" aria-hidden="true">{club.name.slice(0,1).toLocaleUpperCase("pt-PT")}</span>}
                <div><strong>{club.name}</strong><span>{[club.short_name, club.sport || "Modalidade por identificar", club.city, club.country].filter(Boolean).join(" · ")}</span></div>
              </div>
              <div className="club-row-actions">{canManage ? <button className="secondary-button" type="button" onClick={() => openEdit(club)}>Editar</button> : <span className="club-readonly-label">Consulta</span>}</div>
            </article>)}
          </div>}
      </section>
      {modalOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) { setModalOpen(false); reset(); } }}>
        <section className="staff-modal roster-modal club-management-modal" role="dialog" aria-modal="true" aria-labelledby="club-editor-title">
          <div className="modal-heading"><div><span className="eyebrow">BASE CENTRAL DE CLUBES</span><h2 id="club-editor-title">{editing ? "Editar clube" : "Adicionar clube"}</h2><p>Os dados ficam disponíveis para as competições e para o histórico de carreira.</p></div><button type="button" className="icon-button" onClick={() => { setModalOpen(false); reset(); }} disabled={saving} aria-label="Fechar">×</button></div>
          <form onSubmit={(event) => void save(event)}>
            <label><span>Nome oficial do clube *</span><input required minLength={2} maxLength={160} value={draft.name} onChange={(event) => setDraft((current) => ({...current,name:event.target.value}))} placeholder="Nome do clube" /></label>
            <div className="form-grid">
              <label><span>Nome abreviado</span><input maxLength={40} value={draft.short_name} onChange={(event) => setDraft((current) => ({...current,short_name:event.target.value}))} placeholder="Ex.: NSCB" /></label>
              <label><span>Modalidade *</span><select required value={draft.sport} onChange={(event) => setDraft((current) => ({...current,sport:event.target.value,other_sport:event.target.value === "Outra" ? current.other_sport : ""}))}><option value="Futsal">Futsal</option><option value="Futebol">Futebol</option><option value="Outra">Outra</option></select></label>
              {draft.sport === "Outra" && <label><span>Indica a modalidade *</span><input required value={draft.other_sport} onChange={(event) => setDraft((current) => ({...current,other_sport:event.target.value}))} placeholder="Ex.: Basquetebol" /></label>}
              <label><span>País</span><input maxLength={100} value={draft.country} onChange={(event) => setDraft((current) => ({...current,country:event.target.value}))} placeholder="Portugal" /></label>
              <label><span>Localidade</span><input maxLength={120} value={draft.city} onChange={(event) => setDraft((current) => ({...current,city:event.target.value}))} placeholder="Castelo Branco" /></label>
              <label><span>Website</span><input type="url" maxLength={300} value={draft.website} onChange={(event) => setDraft((current) => ({...current,website:event.target.value}))} placeholder="https://" /></label>
            </div>
            <div className="club-logo-editor">
              <div><strong>Emblema do clube <small>Opcional</small></strong><p>PNG, JPG ou WEBP · Máximo 5 MB.</p></div>
              <label className="roster-club-logo-picker"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseLogo(event.target.files?.[0])} />Escolher emblema</label>
              {logoPreview && <div className="roster-club-logo-preview"><img src={logoPreview} alt="Pré-visualização do emblema" /><span>Pré-visualização</span><button type="button" className="text-danger-button" onClick={() => { setLogoFile(null); URL.revokeObjectURL(logoPreview); setLogoPreview(""); }}>Retirar</button></div>}
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setModalOpen(false); reset(); }} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : editing ? "Guardar alterações" : "Adicionar clube"}</button></div>
          </form>
        </section>
      </div>}
    </div>
  );
}
