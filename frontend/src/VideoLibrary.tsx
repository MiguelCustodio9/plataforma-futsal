import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "./lib/supabase";

type VideoCategory = "jogo" | "treino" | "exercicio" | "analise_tatica" | "analise_individual" | "bolas_paradas" | "outro";
const VIDEO_CATEGORIES: { value: VideoCategory; label: string }[] = [
  { value: "jogo", label: "Jogos" }, { value: "treino", label: "Treinos" },
  { value: "exercicio", label: "Exercícios" }, { value: "analise_tatica", label: "Análise tática" },
  { value: "analise_individual", label: "Análise individual" }, { value: "bolas_paradas", label: "Bolas paradas" }, { value: "outro", label: "Outros" }
];
const categoryLabel = (category: VideoCategory) => VIDEO_CATEGORIES.find(item => item.value === category)?.label ?? "Outros";

type VideoRow = {
  id: string;
  title: string;
  description: string | null;
  source_type: "link" | "upload";
  category: VideoCategory;
  video_url: string | null;
  storage_path: string | null;
  created_at: string;
};

type VideoItem = VideoRow & { playbackUrl: string };

export function VideoLibrary({ canManage }: { canManage: boolean }) {
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<VideoCategory>("outro");
  const [activeCategory, setActiveCategory] = useState<VideoCategory | "todos">("todos");
  const [sourceType, setSourceType] = useState<"link" | "upload">("link");
  const [videoUrl, setVideoUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VideoItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data, error: queryError } = await supabase.from("video_library")
        .select("id,title,description,category,source_type,video_url,storage_path,created_at")
        .order("created_at", { ascending: false });
      if (queryError) throw queryError;
      const rows = (data ?? []) as VideoRow[];
      const items = await Promise.all(rows.map(async row => {
        if (row.source_type === "link") return { ...row, playbackUrl: row.video_url ?? "" };
        if (!row.storage_path) return { ...row, playbackUrl: "" };
        const { data: signed, error: signedError } = await supabase.storage.from("match-videos").createSignedUrl(row.storage_path, 3600);
        if (signedError) {
          console.warn("Não foi possível gerar o endereço temporário do vídeo:", signedError.message);
          return { ...row, playbackUrl: "" };
        }
        return { ...row, playbackUrl: signed.signedUrl };
      }));
      setVideos(items);
    } catch (loadError) {
      console.error("Erro ao carregar biblioteca de vídeos:", loadError);
      setError("Não foi possível carregar a biblioteca. Confirma se a migration da biblioteca de vídeos foi aplicada.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const resetForm = () => {
    setTitle("");
    setDescription("");
    setCategory("outro");
    setSourceType("link");
    setVideoUrl("");
    setFile(null);
    setFormOpen(false);
  };

  const saveVideo = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) { setError("Indica um título para o vídeo."); return; }
    if (sourceType === "link") {
      let parsed: URL;
      try { parsed = new URL(videoUrl.trim()); } catch { setError("Introduz um link válido para o vídeo."); return; }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") { setError("O link tem de começar por http:// ou https://."); return; }
    } else if (!file) {
      setError("Seleciona um ficheiro de vídeo.");
      return;
    } else if (!file.type.startsWith("video/")) {
      setError("O ficheiro selecionado não é um vídeo.");
      return;
    } else if (file.size > 100 * 1024 * 1024) {
      setError("O vídeo não pode ultrapassar 100 MB.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    let uploadedPath: string | null = null;
    try {
      if (sourceType === "upload" && file) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
        uploadedPath = `${crypto.randomUUID()}/${safeName}`;
        const { error: uploadError } = await supabase.storage.from("match-videos").upload(uploadedPath, file, {
          cacheControl: "3600", contentType: file.type, upsert: false
        });
        if (uploadError) throw uploadError;
      }
      const { error: insertError } = await supabase.from("video_library").insert({
        title: cleanTitle,
        description: description.trim() || null,
        category,
        source_type: sourceType,
        video_url: sourceType === "link" ? new URL(videoUrl.trim()).toString() : null,
        storage_path: uploadedPath
      });
      if (insertError) throw insertError;
      setNotice("Vídeo adicionado à biblioteca.");
      resetForm();
      await load();
    } catch (saveError) {
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage.from("match-videos").remove([uploadedPath]);
        if (cleanupError) console.warn("Não foi possível limpar o ficheiro após falha ao guardar:", cleanupError.message);
      }
      console.error("Erro ao guardar vídeo:", saveError);
      setError(saveError instanceof Error ? saveError.message : "Não foi possível guardar o vídeo.");
    } finally {
      setSaving(false);
    }
  };

  const removeVideo = async () => {
    if (!deleteTarget || !canManage) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { error: deleteError } = await supabase.from("video_library").delete().eq("id", deleteTarget.id);
      if (deleteError) throw deleteError;
      if (deleteTarget.storage_path) {
        const { error: storageError } = await supabase.storage.from("match-videos").remove([deleteTarget.storage_path]);
        if (storageError) console.warn("O registo foi eliminado, mas o ficheiro não foi removido:", storageError.message);
      }
      setDeleteTarget(null);
      setNotice("Vídeo eliminado da biblioteca.");
      await load();
    } catch (deleteError) {
      console.error("Erro ao eliminar vídeo:", deleteError);
      setError("Não foi possível eliminar o vídeo. Tenta novamente.");
    } finally {
      setSaving(false);
    }
  };

  const filteredVideos = activeCategory === "todos" ? videos : videos.filter(video => video.category === activeCategory);

  return <div className="content video-library">
    <div className="staff-heading">
      <div><span className="eyebrow">MÓDULO · ANÁLISE DE VÍDEO</span><h2>Biblioteca de vídeos</h2><p>Vídeos de jogos, exercícios e momentos de análise, disponíveis para toda a equipa.</p></div>
      <div className="staff-heading-actions">
        {canManage && <button type="button" className="primary-button" onClick={() => { setError(""); setFormOpen(true); }}>＋ Adicionar vídeo</button>}
        <button type="button" className="secondary-button" onClick={() => void load()} disabled={loading}>↻ Atualizar</button>
      </div>
    </div>
    {notice && <p className="club-notice" role="status">{notice}</p>}
    {error && !formOpen && <p className="form-error" role="alert">{error}</p>}
    {loading ? <div className="empty-state"><strong>A carregar vídeos…</strong></div>
      : videos.length === 0 ? <div className="empty-state"><strong>A biblioteca ainda está vazia.</strong><span>Os vídeos adicionados pela equipa técnica ficarão disponíveis aqui para todos.</span></div>
      : <>
        <nav className="video-library-filters" aria-label="Filtrar vídeos por tipo">
          <button type="button" className={activeCategory === "todos" ? "is-active" : ""} onClick={() => setActiveCategory("todos")}>Todos <span>{videos.length}</span></button>
          {VIDEO_CATEGORIES.map(item => { const count = videos.filter(video => video.category === item.value).length; return count > 0 ? <button type="button" key={item.value} className={activeCategory === item.value ? "is-active" : ""} onClick={() => setActiveCategory(item.value)}>{item.label} <span>{count}</span></button> : null; })}
        </nav>
        {filteredVideos.length === 0 ? <div className="empty-state"><strong>Não existem vídeos deste tipo.</strong></div> : <section className="video-library-grid" aria-label="Vídeos disponíveis">
        {filteredVideos.map(video => <article className="video-library-card" key={video.id}>
          <div className="video-library-media">
            {video.source_type === "upload" && video.playbackUrl
              ? <video src={video.playbackUrl} controls preload="metadata" />
              : <a className="video-library-link-preview" href={video.playbackUrl || undefined} target="_blank" rel="noreferrer" aria-label={`Abrir vídeo ${video.title}`}><span aria-hidden="true">▶</span><strong>{video.source_type === "link" ? "Abrir vídeo externo ↗" : "Ficheiro indisponível"}</strong></a>}
          </div>
          <div className="video-library-card-body">
            <div className="video-library-card-meta"><span>{categoryLabel(video.category)}</span><time dateTime={video.created_at}>{new Date(video.created_at).toLocaleDateString("pt-PT")}</time></div>
            <h3>{video.title}</h3>
            {video.description && <p>{video.description}</p>}
            {video.playbackUrl && <a className="video-library-open" href={video.playbackUrl} target="_blank" rel="noreferrer">{video.source_type === "link" ? "Abrir vídeo ↗" : "Abrir ficheiro ↗"}</a>}
            {canManage && <button type="button" className="video-library-delete" onClick={() => setDeleteTarget(video)} aria-label={`Eliminar vídeo ${video.title}`}>Eliminar</button>}
          </div>
        </article>)}
      </section>}
      </>}
    {formOpen && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving) resetForm(); }}>
      <section className="staff-modal video-library-modal" role="dialog" aria-modal="true" aria-labelledby="video-library-form-title">
        <div className="modal-heading"><div><span className="eyebrow">BIBLIOTECA DE VÍDEOS</span><h2 id="video-library-form-title">Adicionar vídeo</h2><p>Partilha um link ou carrega um ficheiro para a biblioteca.</p></div><button type="button" className="icon-button" onClick={resetForm} disabled={saving} aria-label="Fechar">×</button></div>
        <form onSubmit={event => void saveVideo(event)}>
          <label className="video-library-field"><span>Título</span><input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required placeholder="Ex.: Análise do jogo frente ao…" /></label>
          <label className="video-library-field"><span>Tipo de vídeo</span><select value={category} onChange={event => setCategory(event.target.value as VideoCategory)}>{VIDEO_CATEGORIES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label className="video-library-field"><span>Descrição <small>Opcional</small></span><textarea rows={3} value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} placeholder="Contexto, equipa, exercício ou aspetos a analisar…" /></label>
          <div className="video-library-source-toggle"><button type="button" className={sourceType === "link" ? "is-active" : ""} onClick={() => { setSourceType("link"); setFile(null); }}>Adicionar link</button><button type="button" className={sourceType === "upload" ? "is-active" : ""} onClick={() => { setSourceType("upload"); setVideoUrl(""); }}>Carregar ficheiro</button></div>
          {sourceType === "link" ? <label className="video-library-field"><span>Link do vídeo</span><input type="url" value={videoUrl} onChange={event => setVideoUrl(event.target.value)} required placeholder="https://…" /></label>
            : <label className="video-library-field"><span>Ficheiro de vídeo</span><input type="file" accept="video/*" onChange={event => setFile(event.currentTarget.files?.[0] ?? null)} required/><small>MP4, MOV, WEBM ou outro formato de vídeo · máximo 100 MB</small>{file && <small className="video-library-file-name">{file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB</small>}</label>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={resetForm} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : "Adicionar à biblioteca"}</button></div>
        </form>
      </section>
    </div>}
    {deleteTarget && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setDeleteTarget(null); }}>
      <section className="staff-modal video-library-delete-modal" role="dialog" aria-modal="true" aria-labelledby="video-library-delete-title">
        <div className="modal-heading"><div><span className="eyebrow">BIBLIOTECA DE VÍDEOS</span><h2 id="video-library-delete-title">Eliminar vídeo</h2></div><button type="button" className="icon-button" onClick={() => setDeleteTarget(null)} disabled={saving} aria-label="Fechar">×</button></div>
        <p>Queres eliminar <strong>{deleteTarget.title}</strong>? Esta ação não pode ser anulada.</p>
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setDeleteTarget(null)} disabled={saving}>Cancelar</button><button type="button" className="danger-button" onClick={() => void removeVideo()} disabled={saving}>{saving ? "A eliminar…" : "Confirmar eliminação"}</button></div>
      </section>
    </div>}
  </div>;
}
