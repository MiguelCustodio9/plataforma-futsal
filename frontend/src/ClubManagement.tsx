import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";
import geo from "countrycitystatejson/client";

type Club = {
  id: string;
  name: string;
  short_name: string | null;
  country: string | null;
  city: string | null;
  sport: string | null;
  logo_path: string | null;
};

type Pavilion = { id: string; name: string; country: string; city: string | null; address: string | null; is_active: boolean };
type PavilionDraft = { name: string; country: string; city: string; address: string };

type ClubDraft = {
  name: string;
  short_name: string;
  country: string;
  city: string;
  sport: string;
  other_sport: string;
};

const countries = geo.getCountries().map((country) => {
  const localized = new Intl.DisplayNames(["pt-PT"], { type: "region" }).of(country.shortName);
  return { code: country.shortName, name: String(localized && localized !== country.shortName ? localized : country.name ?? country.shortName) };
}).sort((a, b) => a.name.localeCompare(b.name, "pt-PT"));

const emptyDraft = (): ClubDraft => ({
  name: "", short_name: "", country: "PT", city: "",
  sport: "Futsal", other_sport: "",
});

export function ClubManagement({ canManage }: { canManage: boolean }) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [pavilions, setPavilions] = useState<Pavilion[]>([]);
  const [selectedPavilionIds, setSelectedPavilionIds] = useState<string[]>([]);
  const [primaryPavilionId, setPrimaryPavilionId] = useState<string>("");
  const [pavilionCreateOpen, setPavilionCreateOpen] = useState(false);
  const [pavilionDraft, setPavilionDraft] = useState<PavilionDraft>({ name: "", country: "Portugal", city: "", address: "" });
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
        .select("id,name,short_name,country,city,sport,logo_path")
        .order("name", { ascending: true });
      if (loadError) throw loadError;
      const [pavilionRes, associationRes] = await Promise.all([
        supabase.from("pavilions").select("id,name,country,city,address,is_active").eq("is_active", true).order("name"),
        supabase.from("pavilion_clubs").select("club_id,pavilion_id")
      ]);
      if (pavilionRes.error) throw pavilionRes.error;
      if (associationRes.error) throw associationRes.error;
      const rows = (data ?? []) as Club[];
      setClubs(rows);
      setPavilions((pavilionRes.data ?? []) as Pavilion[]);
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
      (sportFilter === "Todas" || sport === sportFilter || (sportFilter === "Outras modalidades" && sport !== "Futsal"));
  }), [clubs, query, sportFilter]);

  const reset = () => {
    setDraft(emptyDraft());
    setEditing(null);
    setSelectedPavilionIds([]);
    setPrimaryPavilionId("");
    setPavilionCreateOpen(false);
    setPavilionDraft({ name: "", country: "Portugal", city: "", address: "" });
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
    setSelectedPavilionIds([]);
    setPrimaryPavilionId("");
    void supabase.from("pavilion_clubs").select("pavilion_id,is_primary").eq("club_id", club.id).then(({ data, error: associationError }) => {
      if (associationError) { setError("Não foi possível carregar os pavilhões associados a este clube."); return; }
      const associations = data ?? [];
      setSelectedPavilionIds(associations.map((row) => row.pavilion_id as string));
      setPrimaryPavilionId((associations.find((row) => row.is_primary)?.pavilion_id as string | undefined) ?? "");
    });
    setDraft({
      name: club.name,
      short_name: club.short_name ?? "",
      country: countries.find((country) => country.name === club.country || country.code === club.country)?.code ?? "",
      city: club.city ?? "",
      sport: ["Futsal", "Futebol"].includes(club.sport ?? "") ? club.sport! : club.sport ? "Outra" : "Futsal",
      other_sport: club.sport && !["Futsal", "Futebol"].includes(club.sport) ? club.sport : "",
    });
    setError("");
    setNotice("");
    setModalOpen(true);
  };

  const createPavilion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    const name = pavilionDraft.name.trim();
    if (name.length < 2) { setError("O nome do pavilhão deve ter pelo menos dois caracteres."); return; }
    setSaving(true);
    setError("");
    try {
      const payload = {
        name,
        country: pavilionDraft.country.trim() || "Portugal",
        city: pavilionDraft.city.trim() || null,
        address: pavilionDraft.address.trim() || null,
      };
      const { data, error: insertError } = await supabase.from("pavilions")
        .insert(payload).select("id,name,country,city,address,is_active").single();
      if (insertError) throw insertError;
      const created = data as Pavilion;
      setPavilions((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name, "pt-PT")));
      setSelectedPavilionIds((current) => current.includes(created.id) ? current : [...current, created.id]);
      setPrimaryPavilionId((current) => current || created.id);
      setPavilionDraft({ name: "", country: "Portugal", city: "", address: "" });
      setPavilionCreateOpen(false);
      setNotice("Pavilhão criado e selecionado para associação a este clube. Guarda o clube para confirmar a associação.");
    } catch (createError) {
      const message = createError instanceof Error ? createError.message : "";
      setError(message.toLowerCase().includes("duplicate") || message.toLowerCase().includes("pavilions_name_city_unique")
        ? "Já existe um pavilhão com esse nome e localidade."
        : message || "Não foi possível criar o pavilhão.");
    } finally { setSaving(false); }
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
        country: countries.find((country) => country.code === draft.country)?.name ?? null,
        city: draft.city.trim() || null,
        sport,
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
      if (!clubId) throw new Error("Não foi possível identificar o clube para associar os pavilhões.");
      const { error: clearAssociationsError } = await supabase.from("pavilion_clubs").delete().eq("club_id", clubId);
      if (clearAssociationsError) throw clearAssociationsError;
      if (selectedPavilionIds.length) {
        const { error: associationSaveError } = await supabase.from("pavilion_clubs").insert(selectedPavilionIds.map((pavilion_id) => ({ club_id: clubId, pavilion_id, is_primary: pavilion_id === primaryPavilionId })));
        if (associationSaveError) throw associationSaveError;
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
        <article><span>Outras modalidades</span><strong>{clubs.filter((club) => club.sport && club.sport !== "Futsal").length}</strong></article>
      </section>
      <section className="staff-toolbar" aria-label="Pesquisa e filtros de clubes">
        <label className="search-field"><span>Pesquisar clube</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, localidade ou país…" /></label>
        <label><span>Modalidade</span><select value={sportFilter} onChange={(event) => setSportFilter(event.target.value)}><option value="Todas">Todas as modalidades</option><option value="Futsal">Futsal</option><option value="Futebol">Futebol</option><option value="Outras modalidades">Outras modalidades</option>{Array.from(new Set(clubs.map((club) => club.sport).filter((sport): sport is string => sport !== null && sport !== undefined && sport !== "" && !["Futsal", "Futebol"].includes(sport)))).sort((a,b)=>a.localeCompare(b,"pt-PT")).map((sport)=><option key={sport} value={sport}>{sport}</option>)}<option value="Por identificar">Por identificar</option></select></label>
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
          <div className="modal-heading club-editor-heading"><div><span className="eyebrow">BASE CENTRAL DE CLUBES</span><h2 id="club-editor-title">{editing ? "Editar clube" : "Adicionar clube"}</h2><p>Organiza a identificação, localização e imagem oficial do clube.</p></div><button type="button" className="icon-button" onClick={() => { setModalOpen(false); reset(); }} disabled={saving} aria-label="Fechar">×</button></div>
          <form className="club-editor-form" onSubmit={(event) => void save(event)}>
            <section className="club-form-section">
              <div className="club-form-section-heading"><span className="club-form-step">01</span><div><h3>Identificação</h3><p>Nome pelo qual o clube será reconhecido na plataforma.</p></div></div>
              <div className="club-form-fields club-form-fields-identity">
                <label className="club-form-field club-form-field-wide"><span>Nome oficial do clube <i>Obrigatório</i></span><input required minLength={2} maxLength={160} value={draft.name} onChange={(event) => setDraft((current) => ({...current,name:event.target.value}))} placeholder="Ex.: Núcleo Sporting CP Castelo Branco" autoFocus /></label>
                <label className="club-form-field"><span>Nome abreviado <small>Opcional</small></span><input maxLength={40} value={draft.short_name} onChange={(event) => setDraft((current) => ({...current,short_name:event.target.value}))} placeholder="Ex.: NSCB" /></label>
                <label className="club-form-field"><span>Modalidade <i>Obrigatório</i></span><select required value={draft.sport} onChange={(event) => setDraft((current) => ({...current,sport:event.target.value,other_sport:event.target.value === "Outra" ? current.other_sport : ""}))}><option value="Futsal">Futsal</option><option value="Futebol">Futebol</option><option value="Outra">Outra modalidade</option></select></label>
                {draft.sport === "Outra" && <label className="club-form-field"><span>Indica a modalidade <i>Obrigatório</i></span><input required value={draft.other_sport} onChange={(event) => setDraft((current) => ({...current,other_sport:event.target.value}))} placeholder="Ex.: Basquetebol" /></label>}
              </div>
            </section>
            <section className="club-form-section">
              <div className="club-form-section-heading"><span className="club-form-step">02</span><div><h3>Localização</h3><p>Informação geográfica para distinguir clubes com nomes semelhantes.</p></div></div>
              <div className="club-form-fields">
                <label className="club-form-field"><span>País <small>Opcional</small></span><select value={draft.country} onChange={(event) => setDraft((current) => ({...current,country:event.target.value}))}><option value="">Selecionar país</option>{countries.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}</select></label>
                <label className="club-form-field"><span>Localidade <small>Opcional</small></span><input maxLength={120} value={draft.city} onChange={(event) => setDraft((current) => ({...current,city:event.target.value}))} placeholder="Ex.: Castelo Branco" /></label>
              </div>
            </section>

            <section className="club-form-section club-pavilion-association-section">
              <div className="club-form-section-heading"><span className="club-form-step">03</span><div><h3>Pavilhões do clube</h3><p>Seleciona os recintos onde este clube pode disputar jogos. Um pavilhão pode estar associado a vários clubes.</p></div></div>
              <div className="club-pavilion-section-actions">
                {canManage && <button type="button" className="secondary-button" onClick={() => { setPavilionCreateOpen((open) => !open); setError(""); }}>{pavilionCreateOpen ? "Cancelar criação" : "+ Criar pavilhão"}</button>}
                <span>{selectedPavilionIds.length} {selectedPavilionIds.length === 1 ? "pavilhão selecionado" : "pavilhões selecionados"}</span>
              </div>
              {pavilionCreateOpen && canManage && <form className="club-pavilion-create-form" onSubmit={(event) => void createPavilion(event)}>
                <strong>Novo pavilhão</strong>
                <div className="club-form-fields">
                  <label className="club-form-field"><span>Nome do pavilhão <i>Obrigatório</i></span><input required minLength={2} maxLength={160} value={pavilionDraft.name} onChange={(event) => setPavilionDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Ex.: Pavilhão Municipal" /></label>
                  <label className="club-form-field"><span>País</span><input value={pavilionDraft.country} onChange={(event) => setPavilionDraft((current) => ({ ...current, country: event.target.value }))} placeholder="Portugal" /></label>
                  <label className="club-form-field"><span>Localidade</span><input value={pavilionDraft.city} onChange={(event) => setPavilionDraft((current) => ({ ...current, city: event.target.value }))} placeholder="Castelo Branco" /></label>
                  <label className="club-form-field"><span>Morada <small>Opcional</small></span><input value={pavilionDraft.address} onChange={(event) => setPavilionDraft((current) => ({ ...current, address: event.target.value }))} placeholder="Rua, número…" /></label>
                </div>
                <div className="modal-actions"><button type="submit" className="primary-button" disabled={saving}>{saving ? "A criar…" : "Criar e selecionar"}</button></div>
              </form>}
              {pavilions.length === 0 ? <div className="empty-state"><strong>Ainda não existem pavilhões ativos.</strong><span>Cria o primeiro pavilhão aqui, na ficha do clube.</span></div> : <div className="club-pavilion-checklist">{pavilions.map((pavilion) => <label key={pavilion.id} className="club-pavilion-option"><input type="checkbox" checked={selectedPavilionIds.includes(pavilion.id)} onChange={(event) => { if (event.target.checked) { setSelectedPavilionIds((current) => [...current, pavilion.id]); setPrimaryPavilionId((current) => current || pavilion.id); } else { setSelectedPavilionIds((current) => current.filter((id) => id !== pavilion.id)); setPrimaryPavilionId((current) => current === pavilion.id ? selectedPavilionIds.find((id) => id !== pavilion.id) ?? "" : current); } }} /><span><strong>{pavilion.name}</strong><small>{[pavilion.city, pavilion.country, pavilion.address].filter(Boolean).join(" · ") || "Localização não indicada"}</small></span></label>)}</div>
              {selectedPavilionIds.length > 0 && <label className="club-form-field club-pavilion-primary-field"><span>Pavilhão principal <small>Opcional</small></span><select value={primaryPavilionId} onChange={(event) => setPrimaryPavilionId(event.target.value)}><option value="">Sem pavilhão principal</option>{pavilions.filter((pavilion) => selectedPavilionIds.includes(pavilion.id)).map((pavilion) => <option key={pavilion.id} value={pavilion.id}>{pavilion.name}{pavilion.city ? " · " + pavilion.city : ""}</option>)}</select></label>}}
            </section>
            <section className="club-form-section club-form-logo-section">
              <div className="club-form-section-heading"><span className="club-form-step">04</span><div><h3>Emblema do clube</h3><p>Identidade visual apresentada junto ao nome do clube.</p></div></div>
              <div className="club-logo-editor">
                <div className="club-logo-current">
                  {logoPreview ? <img src={logoPreview} alt="Pré-visualização do novo emblema" /> :
                    editing && clubs.find((club) => club.id === editing)?.logo_path && logoUrls[clubs.find((club) => club.id === editing)!.logo_path!] ?
                      <img src={logoUrls[clubs.find((club) => club.id === editing)!.logo_path!]} alt="Emblema atual do clube" /> :
                      <span aria-hidden="true">{draft.name.trim().slice(0,1).toLocaleUpperCase("pt-PT") || "?"}</span>}
                </div>
                <div className="club-logo-copy"><strong>{logoPreview ? "Novo emblema selecionado" : editing && clubs.find((club) => club.id === editing)?.logo_path ? "Emblema atual" : "Sem emblema definido"}</strong><p>PNG, JPG ou WEBP · Máximo 5 MB. A imagem atual mantém-se se não escolheres outra.</p>
                  <label className="roster-club-logo-picker"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => chooseLogo(event.target.files?.[0])} />{logoPreview || (editing && clubs.find((club) => club.id === editing)?.logo_path) ? "Substituir emblema" : "Escolher emblema"}</label>
                  {logoPreview && <button type="button" className="text-danger-button" onClick={() => { setLogoFile(null); URL.revokeObjectURL(logoPreview); setLogoPreview(""); }}>Cancelar nova imagem</button>}
                </div>
              </div>
            </section>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="club-form-footer"><span><i>*</i> Campos obrigatórios</span><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => { setModalOpen(false); reset(); }} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : editing ? "Guardar alterações" : "Adicionar clube"}</button></div></div>
          </form>
        </section>
      </div>}
    </div>
  );
}
