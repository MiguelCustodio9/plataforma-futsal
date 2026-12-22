import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase } from "./lib/supabase";
import { recordAccessActivity } from "./lib/accessActivity";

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

type VideoItem = VideoRow & { playbackUrl: string; isMatch?: boolean; thumbnailUrl?: string | null; instagramEmbedUrl?: string | null };

type ParticipantRow = { id: string; club_id: string; age_group: string | null };
type ClubRow = { id: string; name: string; short_name: string | null };
type MatchVideoRow = {
  id: string;
  video_url: string | null;
  match_date: string | null;
  home_score: number | null;
  away_score: number | null;
  home_is_own_team: boolean;
  away_is_own_team: boolean;
  home_participant_id: string | null;
  away_participant_id: string | null;
  opponent_club_id: string | null;
};

const instagramEmbedUrl = (rawUrl: string | null) => {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "instagram.com" && host !== "instagr.am") return null;
    const match = url.pathname.match(/^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)\/?/);
    if (!match) return null;
    const kind = match[1] === "reels" ? "reel" : match[1];
    return "https://www.instagram.com/" + kind + "/" + match[2] + "/embed/";
  } catch { return null; }
};

const youtubeThumbnail = (rawUrl: string | null) => {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./, "");
    let id = "";
    if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    else if (host.endsWith("youtube.com") || host === "youtube-nocookie.com") {
      id = url.searchParams.get("v") ?? url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/)?.[1] ?? "";
    }
    return id ? "https://img.youtube.com/vi/" + id + "/hqdefault.jpg" : null;
  } catch { return null; }
};

export function VideoLibrary({ canManage, initialVideoId }: { canManage: boolean; initialVideoId?: string }) {
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();
  const [formOpen, setFormOpen] = useState(false);
  const [editingVideo, setEditingVideo] = useState<VideoItem | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<VideoCategory>("outro");
  const [activeCategory, setActiveCategory] = useState<VideoCategory | "todos">("todos");
  const [sourceType, setSourceType] = useState<"link" | "upload">("link");
  const [videoUrl, setVideoUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VideoItem | null>(null);
  const [loadedExternalPreviews, setLoadedExternalPreviews] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [libraryRes, matchRes, participantRes, clubRes] = await Promise.all([
        supabase.from("video_library").select("id,title,description,category,source_type,video_url,storage_path,created_at").order("created_at", { ascending: false }),
        supabase.from("competition_matches").select("id,video_url,match_date,home_score,away_score,home_is_own_team,away_is_own_team,home_participant_id,away_participant_id,opponent_club_id,opponent_age_group,match_type").not("video_url", "is", null).or("home_is_own_team.eq.true,away_is_own_team.eq.true"),
        supabase.from("competition_participants").select("id,club_id,age_group"),
        supabase.from("clubs").select("id,name,short_name")
      ]);
      if (libraryRes.error) throw libraryRes.error;
      if (matchRes.error) throw matchRes.error;
      const rows = (libraryRes.data ?? []) as VideoRow[];
      const items = await Promise.all(rows.map(async row => {
        if (row.source_type === "link") return { ...row, playbackUrl: row.video_url ?? "", thumbnailUrl: youtubeThumbnail(row.video_url), instagramEmbedUrl: instagramEmbedUrl(row.video_url) };
        if (!row.storage_path) return { ...row, playbackUrl: "" };
        const { data: signed, error: signedError } = await supabase.storage.from("match-videos").createSignedUrl(row.storage_path, 3600);
        if (signedError) {
          console.warn("Não foi possível gerar o endereço temporário do vídeo:", signedError.message);
          return { ...row, playbackUrl: "" };
        }
        return { ...row, playbackUrl: signed.signedUrl };
      }));
      const participants = new Map<string, ParticipantRow>(
        ((participantRes.data ?? []) as ParticipantRow[]).map(item => [item.id, item])
      );
      const clubs = new Map<string, ClubRow>(
        ((clubRes.data ?? []) as ClubRow[]).map(item => [item.id, item])
      );
      const matchRows = (matchRes.data ?? []) as MatchVideoRow[];
      const matchVideos: VideoItem[] = matchRows
        .filter((match): match is MatchVideoRow & { video_url: string } => typeof match.video_url === "string" && match.video_url.length > 0)
        .map(match => {
          const opponentParticipantId = match.home_is_own_team ? match.away_participant_id : match.home_participant_id;
          const participant = opponentParticipantId ? participants.get(opponentParticipantId) : undefined;
          const opponent = match.opponent_club_id
            ? clubs.get(match.opponent_club_id)
            : participant ? clubs.get(participant.club_id) : undefined;
          const dateLabel = match.match_date ? new Date(match.match_date + "T12:00:00").toLocaleDateString("pt-PT") : "";
          const title = opponent?.name ? "Jogo frente a " + opponent.name : "Vídeo de jogo";
          const score = match.home_score !== null && match.away_score !== null ? "Resultado: " + match.home_score + " – " + match.away_score : "";
          return {
            id: "match-" + match.id, title, description: [dateLabel, score].filter(Boolean).join(" · ") || "Vídeo associado à ficha do jogo",
            category: "jogo" as VideoCategory, source_type: "link" as const, video_url: match.video_url,
            storage_path: null, created_at: match.match_date ?? new Date().toISOString(), playbackUrl: match.video_url,
            isMatch: true, thumbnailUrl: youtubeThumbnail(match.video_url), instagramEmbedUrl: instagramEmbedUrl(match.video_url)
          };
        });
      setVideos([...items, ...matchVideos].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    } catch (loadError) {
      console.error("Erro ao carregar biblioteca de vídeos:", loadError);
      setError("Não foi possível carregar a biblioteca. Confirma se a migration da biblioteca de vídeos foi aplicada.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!initialVideoId || !videos.some(video => video.id === initialVideoId)) return;
    document.getElementById("notification-video-" + initialVideoId)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [initialVideoId, videos]);

  const resetForm = () => {
    setEditingVideo(null);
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
    } else if (!file && !editingVideo) {
      setError("Seleciona um ficheiro de vídeo.");
      return;
    } else if (file && !file.type.startsWith("video/")) {
      setError("O ficheiro selecionado não é um vídeo.");
      return;
    } else if (file && file.size > 100 * 1024 * 1024) {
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
      const payload = {
        title: cleanTitle,
        description: description.trim() || null,
        category,
        source_type: sourceType,
        video_url: sourceType === "link" ? new URL(videoUrl.trim()).toString() : null,
        storage_path: sourceType === "upload" ? (uploadedPath ?? editingVideo?.storage_path ?? null) : null
      };
      const saveResult = editingVideo
        ? await supabase.from("video_library").update(payload).eq("id", editingVideo.id)
        : await supabase.from("video_library").insert(payload);
      if (saveResult.error) throw saveResult.error;
      if (editingVideo?.storage_path && editingVideo.storage_path !== payload.storage_path) {
        const { error: oldFileError } = await supabase.storage.from("match-videos").remove([editingVideo.storage_path]);
        if (oldFileError) console.warn("O vídeo foi atualizado, mas o ficheiro antigo não foi removido:", oldFileError.message);
      }
      setNotice(editingVideo ? "Vídeo atualizado com sucesso." : "Vídeo adicionado à biblioteca.");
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
      <div><h2>Biblioteca de vídeos</h2><p>Vídeos de jogos, exercícios e momentos de análise, disponíveis para toda a equipa.</p></div>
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
        {filteredVideos.map(video => <article id={"notification-video-" + video.id} className="video-library-card" key={video.id}>
          <div className="video-library-media">
            {video.source_type === "upload" && video.playbackUrl
              ? <video src={video.playbackUrl} controls preload="metadata" onPlay={() => void recordAccessActivity("video", video.id, video.title)} />
              : video.instagramEmbedUrl
                ? <a className="video-library-instagram-preview" onClick={() => void recordAccessActivity("video", video.id, video.title)} href={video.playbackUrl || undefined} target="_blank" rel="noreferrer" aria-label={"Abrir publicação Instagram " + video.title}>
                    <span className="video-library-instagram-mark" aria-hidden="true">◎</span>
                    <span className="video-library-instagram-label">INSTAGRAM</span>
                    <span className="video-library-instagram-play" aria-hidden="true">▶</span>
                    <strong>Ver publicação ou Reel</strong>
                    <small>ABRIR NO INSTAGRAM ↗</small>
                  </a>
                : video.thumbnailUrl && loadedExternalPreviews.includes(video.id)
                ? <a className="video-library-thumbnail" href={video.playbackUrl || undefined} target="_blank" rel="noreferrer" aria-label={"Abrir vídeo " + video.title}><img src={video.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /><span aria-hidden="true">▶</span></a>
                : video.thumbnailUrl
                  ? <button type="button" className="video-library-external-preview" onClick={() => setLoadedExternalPreviews(current => current.includes(video.id) ? current : [...current, video.id])}>
                      <span aria-hidden="true">▶</span><strong>Carregar miniatura do YouTube</strong><small>O pedido ao YouTube só acontece depois de carregares aqui.</small>
                    </button>
                  : <a className="video-library-link-preview" onClick={() => void recordAccessActivity("video", video.id, video.title)} href={video.playbackUrl || undefined} target="_blank" rel="noreferrer" aria-label={"Abrir vídeo " + video.title}><span aria-hidden="true">▶</span><strong>{video.source_type === "link" ? "Abrir vídeo externo ↗" : "Ficheiro indisponível"}</strong></a>}
          </div>
          <div className="video-library-card-body">
            <div className="video-library-card-meta"><span>{video.isMatch ? "Vídeo de jogo" : categoryLabel(video.category)}</span><time dateTime={video.created_at}>{new Date(video.created_at).toLocaleDateString("pt-PT")}</time></div>
            <h3>{video.title}</h3>
            {video.description && <p>{video.description}</p>}
            {video.playbackUrl && <a className="video-library-open" href={video.playbackUrl} target="_blank" rel="noreferrer">{video.source_type === "link" ? "Abrir vídeo ↗" : "Abrir ficheiro ↗"}</a>}
            {canManage && !video.isMatch && <div className="video-library-card-actions"><button type="button" className="video-library-edit" onClick={() => { setEditingVideo(video); setTitle(video.title); setDescription(video.description ?? ""); setCategory(video.category); setSourceType(video.source_type); setVideoUrl(video.video_url ?? ""); setFile(null); setError(""); setFormOpen(true); }}>✎ Editar</button><button type="button" className="video-library-delete" onClick={() => setDeleteTarget(video)} aria-label={`Eliminar vídeo ${video.title}`}><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg> Eliminar</button></div>}
          </div>
        </article>)}
      </section>}
      </>}
    {formOpen && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving) resetForm(); }}>
      <section className="staff-modal video-library-modal" role="dialog" aria-modal="true" aria-labelledby="video-library-form-title">
        <div className="modal-heading"><div><span className="eyebrow">BIBLIOTECA DE VÍDEOS</span><h2 id="video-library-form-title">{editingVideo ? "Editar vídeo" : "Adicionar vídeo"}</h2><p>{editingVideo ? "Atualiza os dados ou substitui o vídeo da biblioteca." : "Partilha um link ou carrega um ficheiro para a biblioteca."}</p></div><button type="button" className="icon-button" onClick={resetForm} disabled={saving} aria-label="Fechar">×</button></div>
        <form onSubmit={event => void saveVideo(event)}>
          <label className="video-library-field"><span>Título</span><input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required placeholder="Ex.: Análise do jogo frente ao…" /></label>
          <label className="video-library-field"><span>Tipo de vídeo</span><select value={category} onChange={event => setCategory(event.target.value as VideoCategory)}>{VIDEO_CATEGORIES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label className="video-library-field"><span>Descrição <small>Opcional</small></span><textarea rows={3} value={description} onChange={event => setDescription(event.target.value)} maxLength={1000} placeholder="Contexto, equipa, exercício ou aspetos a analisar…" /></label>
          <div className="video-library-source-toggle"><button type="button" className={sourceType === "link" ? "is-active" : ""} onClick={() => { setSourceType("link"); setFile(null); }}>Adicionar link</button><button type="button" className={sourceType === "upload" ? "is-active" : ""} onClick={() => { setSourceType("upload"); setVideoUrl(""); }}>Carregar ficheiro</button></div>
          {sourceType === "link" ? <label className="video-library-field"><span>Link do vídeo</span><input type="url" value={videoUrl} onChange={event => setVideoUrl(event.target.value)} required placeholder="YouTube ou Instagram · https://…" /><small>Suporta vídeos do YouTube e publicações/reels públicos do Instagram.</small></label>
            : <label className="video-library-field"><span>Ficheiro de vídeo</span><input type="file" accept="video/*" onChange={event => setFile(event.currentTarget.files?.[0] ?? null)} required={!editingVideo}/><small>{editingVideo ? "Seleciona um ficheiro apenas se quiseres substituir o vídeo atual. " : ""}MP4, MOV, WEBM ou outro formato de vídeo · máximo 100 MB</small>{editingVideo?.storage_path && !file && <small className="video-library-file-name">Vídeo atual mantido se não selecionares outro ficheiro.</small>}{file && <small className="video-library-file-name">{file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB</small>}</label>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions"><button type="button" className="secondary-button" onClick={resetForm} disabled={saving}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : editingVideo ? "Guardar alterações" : "Adicionar à biblioteca"}</button></div>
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
