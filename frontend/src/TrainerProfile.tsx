import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type PointerEvent } from "react";
import { useAutoDismissMessage } from "./lib/useAutoDismissMessage";
import { supabase } from "./lib/supabase";

type TrainerProfileRow = {
  id: string;
  name: string;
  full_name: string;
  birth_date: string | null;
  photo_path: string | null;
  staff_member_roles: { role_name: string }[] | null;
};

type TrainerProfileProps = {
  profileId: string;
  displayName: string;
  onProfileUpdated: (name: string) => void;
};

function calculateAge(birthDate: string): number | null {
  if (!birthDate) return null;
  const birth = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  if (today.getMonth() < birth.getMonth() ||
      (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

function photoExtension(file: File): string {
  return file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
}

export function TrainerProfile({ profileId, displayName, onProfileUpdated }: TrainerProfileProps) {
  const [record, setRecord] = useState<TrainerProfileRow | null>(null);
  const [name, setName] = useState(displayName);
  const [fullName, setFullName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [cropSource, setCropSource] = useState("");
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const cropStageRef = useRef<HTMLDivElement>(null);
  const cropImageRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ pointerId: number; x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useAutoDismissMessage();

  const age = useMemo(() => calculateAge(birthDate), [birthDate]);
  const functions = useMemo(
    () => (record?.staff_member_roles ?? []).map((item) => item.role_name),
    [record],
  );

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data, error: queryError } = await supabase
        .from("staff_members")
        .select("id, name, full_name, birth_date, photo_path, staff_member_roles(role_name)")
        .eq("profile_id", profileId)
        .maybeSingle();
      if (queryError) throw queryError;
      if (!data) throw new Error("Não foi encontrada uma ficha Staff associada à tua conta.");
      const row = data as TrainerProfileRow;
      setRecord(row);
      setName(row.name);
      setFullName(row.full_name);
      setBirthDate(row.birth_date ?? "");
      setPhotoPath(row.photo_path);
      if (row.photo_path) {
        const { data: signed, error: photoError } = await supabase.storage
          .from("profile-photos")
          .createSignedUrl(row.photo_path, 3600);
        if (photoError) {
          console.warn("Não foi possível carregar a fotografia do perfil:", photoError.message);
          setPhotoUrl("");
        } else {
          setPhotoUrl(signed.signedUrl);
        }
      } else {
        setPhotoUrl("");
      }
    } catch (loadError) {
      console.error("Erro ao carregar o perfil do Treinador Principal:", loadError);
      setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar o teu perfil.");
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => { void loadProfile(); }, [loadProfile]);

  // Libertar pré-visualizações locais quando são substituídas ou o componente desmonta.
  useEffect(() => {
    if (!cropSource) return;
    return () => URL.revokeObjectURL(cropSource);
  }, [cropSource]);

  useEffect(() => {
    if (!photoUrl.startsWith("blob:")) return;
    return () => URL.revokeObjectURL(photoUrl);
  }, [photoUrl]);

  const choosePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setError("");
    setNotice("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("A fotografia tem de estar em formato JPG, PNG ou WEBP.");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("A fotografia não pode ultrapassar 5 MB.");
      event.target.value = "";
      return;
    }
    const nextSource = URL.createObjectURL(file);
    setCropSource(nextSource);
    setCropZoom(1);
    setCropOffset({ x: 0, y: 0 });
  };

  const closeCrop = () => {
    setCropSource("");
    dragRef.current = null;
  };

  const startCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!cropStageRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      offsetX: cropOffset.x,
      offsetY: cropOffset.y,
    };
  };

  const moveCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const stage = cropStageRef.current;
    const image = cropImageRef.current;
    if (!stage || !image?.naturalWidth || !image.naturalHeight) return;
    const size = stage.clientWidth;
    const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight) * cropZoom;
    const renderedWidth = image.naturalWidth * scale;
    const renderedHeight = image.naturalHeight * scale;
    const maxX = Math.max(0, (renderedWidth - size) / 2);
    const maxY = Math.max(0, (renderedHeight - size) / 2);
    setCropOffset({
      x: Math.max(-maxX, Math.min(maxX, drag.offsetX + event.clientX - drag.x)),
      y: Math.max(-maxY, Math.min(maxY, drag.offsetY + event.clientY - drag.y)),
    });
  };

  const finishCropDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const applyCrop = () => {
    const image = cropImageRef.current;
    const stage = cropStageRef.current;
    if (!image || !stage || !image.naturalWidth || !image.naturalHeight) {
      setError("Não foi possível preparar a fotografia. Tenta novamente.");
      return;
    }
    const size = stage.clientWidth;
    const baseScale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
    const scale = baseScale * cropZoom;
    const renderedWidth = image.naturalWidth * scale;
    const renderedHeight = image.naturalHeight * scale;
    const left = (size - renderedWidth) / 2 + cropOffset.x;
    const top = (size - renderedHeight) / 2 + cropOffset.y;
    const sourceX = Math.max(0, Math.min(image.naturalWidth, -left / scale));
    const sourceY = Math.max(0, Math.min(image.naturalHeight, -top / scale));
    const sourceSize = Math.min(size / scale, image.naturalWidth - sourceX, image.naturalHeight - sourceY);
    const outputSize = Math.max(1, Math.min(1024, Math.round(sourceSize)));
    const canvas = document.createElement("canvas");
    canvas.width = outputSize;
    canvas.height = outputSize;
    const context = canvas.getContext("2d");
    if (!context || sourceSize <= 0) {
      setError("Não foi possível preparar a fotografia. Tenta novamente.");
      return;
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, outputSize, outputSize);
    canvas.toBlob((blob) => {
      if (!blob) {
        setError("Não foi possível processar a fotografia. Tenta novamente.");
        return;
      }
      const cropped = new File([blob], "fotografia-perfil.jpg", { type: "image/jpeg", lastModified: Date.now() });
      setSelectedPhoto(cropped);
      setRemovePhoto(false);
      setPhotoUrl(URL.createObjectURL(blob));
      closeCrop();
      setError("");
      setNotice("Enquadramento da fotografia preparado. Guarda as alterações para o aplicar.");
    }, "image/jpeg", 0.94);
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanFullName = fullName.trim();
    if (!cleanName || cleanName.length > 80 || !cleanFullName || cleanFullName.length > 200 ||
        !birthDate || birthDate > new Date().toISOString().slice(0, 10)) {
      setError("Confirma o nome, o nome completo e uma data de nascimento válida.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    let uploadedPath: string | null = null;
    const previousPath = photoPath;
    try {
      let nextPhotoPath = removePhoto ? null : photoPath;
      if (selectedPhoto) {
        uploadedPath = `${profileId}/${crypto.randomUUID()}.${photoExtension(selectedPhoto)}`;
        const { error: uploadError } = await supabase.storage
          .from("profile-photos")
          .upload(uploadedPath, selectedPhoto, { contentType: selectedPhoto.type, upsert: false });
        if (uploadError) throw uploadError;
        nextPhotoPath = uploadedPath;
      }

      const { error: updateError } = await supabase.rpc("update_own_trainer_profile", {
        p_name: cleanName,
        p_full_name: cleanFullName,
        p_birth_date: birthDate,
        p_photo_path: nextPhotoPath,
      });
      if (updateError) throw updateError;

      if (previousPath && previousPath !== nextPhotoPath) {
        const { error: removeError } = await supabase.storage.from("profile-photos").remove([previousPath]);
        if (removeError) console.warn("Não foi possível remover a fotografia anterior:", removeError.message);
      }

      setPhotoPath(nextPhotoPath);
      setSelectedPhoto(null);
      setRemovePhoto(false);
      onProfileUpdated(cleanName);
      setNotice("Perfil atualizado com sucesso.");
      await loadProfile();
    } catch (saveError) {
      if (uploadedPath) {
        await supabase.storage.from("profile-photos").remove([uploadedPath]);
      }
      console.error("Erro ao guardar o perfil do Treinador Principal:", saveError);
      setError(saveError && typeof saveError === "object" && "message" in saveError && typeof saveError.message === "string" ? saveError.message : saveError instanceof Error ? saveError.message : "Não foi possível guardar as alterações.");
    } finally {
      setSaving(false);
    }
  };

  const clearPhoto = () => {
    setSelectedPhoto(null);
    setRemovePhoto(true);
    setPhotoUrl("");
  };

  if (loading) {
    return <div className="content trainer-profile-content trainer-profile-redesign"><div className="empty-state"><strong>A carregar o teu perfil…</strong></div></div>;
  }

  if (!record) {
    return <div className="content trainer-profile-content"><div className="empty-state"><strong>Não foi possível abrir o perfil.</strong><p>{error}</p><button className="secondary-button" onClick={() => void loadProfile()}>Tentar novamente</button></div></div>;
  }

  return (
    <div className="content trainer-profile-content">
      <div className="trainer-profile-heading trainer-profile-redesign-heading">
        <div><span className="eyebrow">ESPAÇO PESSOAL · TREINADOR PRINCIPAL</span><h2>O meu perfil</h2><p>Consulta e atualiza os teus dados pessoais. A função é definida pelo Administrador Principal.</p></div>
      </div>

      <form className="trainer-profile-form" onSubmit={(event) => void saveProfile(event)}>
        <section className="trainer-profile-identity trainer-profile-redesign-identity">
          <div className="trainer-profile-photo-wrap">
            {photoUrl ? <img className="trainer-profile-photo" src={photoUrl} alt="Fotografia de perfil" /> : <div className="trainer-profile-photo-placeholder" aria-hidden="true">{name.trim().slice(0, 1).toLocaleUpperCase("pt-PT") || "T"}</div>}
            <label className="secondary-button trainer-photo-select" htmlFor="trainer-profile-photo">Alterar fotografia</label>
            <input id="trainer-profile-photo" className="trainer-photo-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={choosePhoto} />
            {(photoUrl || photoPath) && <button className="text-danger-button" type="button" onClick={clearPhoto}>Remover fotografia</button>}
            <small>JPG, PNG ou WEBP · Máximo 5 MB · Enquadramento ajustável</small>
          </div>
          <div className="trainer-profile-summary">
            <span className="eyebrow">FUNÇÃO NA PLATAFORMA</span>
            <h3>{functions.length ? functions.join(" · ") : "Treinador Principal"}</h3>
            <p>A função não pode ser alterada neste perfil. Qualquer alteração é feita pelo Administrador Principal.</p>
          </div>
        </section>

        <section className="trainer-profile-section trainer-profile-redesign-section">
          <div className="trainer-profile-section-heading"><div><span className="trainer-form-step">01</span><h3>Dados pessoais</h3></div><span>EDITÁVEIS</span></div>
          <div className="trainer-profile-fields">
            <label htmlFor="trainer-profile-name">Nome<input id="trainer-profile-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
            <label htmlFor="trainer-profile-full-name">Nome completo<input id="trainer-profile-full-name" value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={200} required /></label>
            <label htmlFor="trainer-profile-birth-date">Data de nascimento<input id="trainer-profile-birth-date" type="date" lang="pt-PT" value={birthDate} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setBirthDate(event.target.value)} required /></label>
            <div className="trainer-profile-age"><span>Idade atual</span><strong>{age === null ? "—" : `${age} anos`}</strong></div>
          </div>
        </section>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="demo-notice" role="status">{notice}</p>}
        <div className="trainer-profile-actions"><button type="button" className="secondary-button" onClick={() => { void loadProfile(); setSelectedPhoto(null); setRemovePhoto(false); }} disabled={saving}>Repor alterações</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "A guardar…" : "Guardar alterações"}</button></div>
      </form>

      {cropSource && (
        <div className="trainer-crop-backdrop">
          <section className="trainer-crop-dialog" role="dialog" aria-modal="true" aria-labelledby="trainer-crop-title">
            <div className="trainer-crop-heading">
              <div><span className="eyebrow">FOTOGRAFIA DE PERFIL</span><h3 id="trainer-crop-title">Ajustar fotografia</h3></div>
              <p>Arrasta a imagem para escolher o enquadramento e ajusta a ampliação.</p>
            </div>
            <div
              ref={cropStageRef}
              className="trainer-crop-stage"
              onPointerDown={startCropDrag}
              onPointerMove={moveCropDrag}
              onPointerUp={finishCropDrag}
              onPointerCancel={finishCropDrag}
              onLostPointerCapture={finishCropDrag}
              role="img"
              aria-label="Pré-visualização do enquadramento da fotografia; arrasta para posicionar"
            >
              <img
                ref={cropImageRef}
                src={cropSource}
                alt=""
                draggable={false}
                style={{ transform: `translate(${cropOffset.x}px, ${cropOffset.y}px) scale(${cropZoom})` }}
              />
              <span className="trainer-crop-guide" aria-hidden="true" />
            </div>
            <label className="trainer-crop-zoom" htmlFor="trainer-crop-zoom">
              <span>Ampliação da fotografia</span>
              <strong>{cropZoom.toFixed(1)}×</strong>
              <input
                id="trainer-crop-zoom"
                type="range"
                min="1"
                max="3"
                step="0.05"
                value={cropZoom}
                onChange={(event) => {
                  setCropZoom(Number(event.target.value));
                  setCropOffset({ x: 0, y: 0 });
                }}
              />
            </label>
            <div className="trainer-crop-actions">
              <button type="button" className="secondary-button" onClick={closeCrop}>Cancelar</button>
              <button type="button" className="primary-button" onClick={applyCrop}>Aplicar enquadramento</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
