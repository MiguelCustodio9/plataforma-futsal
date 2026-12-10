import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";
import "./NotificationCenter.css";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  url: string | null;
  event_type: string;
  created_at: string;
  read_at: string | null;
};


const notificationGroupLabel = (eventType: string) => {
  const type = eventType.toLocaleLowerCase("pt-PT");
  if (type.includes("training") || type.includes("treino")) return "Treinos";
  if (type.includes("match") || type.includes("game") || type.includes("jogo")) return "Jogos";
  if (type.includes("video")) return "Biblioteca de vídeos";
  if (type.includes("injury") || type.includes("medical") || type.includes("les") || type.includes("health")) return "Informação das atletas";
  if (type.includes("evaluation") || type.includes("avali")) return "Avaliações";
  if (type.includes("result") || type.includes("competition") || type.includes("compet")) return "Competições e resultados";
  if (type.includes("player") || type.includes("athlete") || type.includes("atleta") || type.includes("profile")) return "Plantel";
  return "Outras notificações";
};

const dateLabel = (value: string) => new Intl.DateTimeFormat("pt-PT", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
}).format(new Date(value));

export function NotificationCenter({ profileId }: { profileId: string }) {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
  const groupedItems = useMemo(() => {
    const groups = new Map<string, NotificationRow[]>();
    for (const item of items) {
      const label = notificationGroupLabel(item.event_type || "");
      const current = groups.get(label) ?? [];
      current.push(item);
      groups.set(label, current);
    }
    return Array.from(groups.entries()).map(([label, notifications]) => ({
      label,
      notifications,
      unread: notifications.filter(item => !item.read_at).length,
    }));
  }, [items]);
  const unread = items.filter(item => !item.read_at).length;

  const load = useCallback(async () => {
    if (!profileId) return;
    setLoading(true);
    try {
      const notificationQuery = supabase.from("push_notifications") as unknown as {
        select?: (columns: string) => {
          eq?: (column: string, value: string) => {
            order?: (column: string, options: { ascending: boolean }) => {
              limit?: (count: number) => Promise<{ data: NotificationRow[] | null; error: { message?: string } | null }>;
            };
          };
        };
      };
      // Unit-test mocks and offline shells may not expose this optional table.
      if (typeof notificationQuery?.select !== "function") {
        setItems([]);
        setError("");
        return;
      }
      const result = await notificationQuery.select("id,title,body,url,event_type,created_at,read_at")
        .eq?.("profile_id", profileId)
        ?.order?.("created_at", { ascending: false })
        ?.limit?.(30);
      if (!result) {
        setItems([]);
        setError("");
      } else if (result.error) {
        setError("Não foi possível carregar as notificações.");
      } else {
        setItems((result.data ?? []) as NotificationRow[]);
        setError("");
      }
    } catch {
      setError("Não foi possível carregar as notificações.");
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(interval);
  }, [load]);

  const markRead = async (id: string) => {
    const now = new Date().toISOString();
    setItems(current => current.map(item => item.id === id ? { ...item, read_at: now } : item));
    const { error: updateError } = await supabase.from("push_notifications")
      .update({ read_at: now }).eq("id", id).eq("profile_id", profileId);
    if (updateError) { setError("Não foi possível atualizar o estado da notificação."); void load(); }
  };

  const markAllRead = async () => {
    if (!profileId || unread === 0) return;
    const now = new Date().toISOString();
    setItems(current => current.map(item => item.read_at ? item : { ...item, read_at: now }));
    const { error: updateError } = await supabase.from("push_notifications")
      .update({ read_at: now }).eq("profile_id", profileId).is("read_at", null);
    if (updateError) { setError("Não foi possível marcar todas como lidas."); void load(); }
  };

  if (!profileId) return null;
  return <div className="notification-center">
    <button type="button" className={"notification-center-trigger" + (open ? " is-open" : "")}
      aria-label="Abrir notificações" aria-expanded={open} onClick={() => { setOpen(value => !value); if (!open) void load(); }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
      <span>Notificações</span>
      {unread > 0 && <span className="notification-center-count">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <section className="notification-center-panel" aria-label="Histórico de notificações">
      <header className="notification-center-heading">
        <div><strong>Notificações</strong><span>{unread ? unread + " por ler" : "Tudo em dia"}</span></div>
        <div className="notification-center-heading-actions"><button type="button" className="notification-center-mark-all" onClick={() => void markAllRead()} disabled={unread === 0}>Marcar todas como lidas</button><button type="button" className="notification-center-close" aria-label="Fechar notificações" onClick={() => setOpen(false)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
      </header>
      {error && <p className="notification-center-error" role="alert">{error}</p>}
      {loading && items.length === 0 ? <p className="notification-center-empty">A carregar notificações…</p>
        : items.length === 0 ? <p className="notification-center-empty">Ainda não tens notificações.</p>
        : <div className="notification-center-list">{groupedItems.map(group => {
          const groupKey = group.label;
          const expanded = expandedGroups.includes(groupKey);
          if (group.notifications.length === 1) {
            const item = group.notifications[0];
            return <a key={item.id} className={"notification-center-item" + (!item.read_at ? " is-unread" : "")}
              href={item.url && item.url !== "/" ? item.url : import.meta.env.BASE_URL} onClick={() => { void markRead(item.id); setOpen(false); }}>
              <span className="notification-center-dot" aria-hidden="true" />
              <span className="notification-center-copy"><strong>{item.title}</strong><span>{item.body}</span><time>{dateLabel(item.created_at)}</time></span>
            </a>;
          }
          return <div className="notification-center-group" key={groupKey}>
            <button type="button" className="notification-center-group-toggle" aria-expanded={expanded}
              onClick={() => setExpandedGroups(current => expanded ? current.filter(value => value !== groupKey) : [...current, groupKey])}>
              <span className="notification-center-group-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h16M4 12h16M4 19h16" /></svg></span>
              <span className="notification-center-group-copy"><strong>{group.label}</strong><span>{group.notifications.length} notificações · {group.unread ? group.unread + " por ler" : "todas lidas"}</span></span>
              <span className="notification-center-group-count">{group.notifications.length}</span>
              <svg className={"notification-center-group-chevron" + (expanded ? " is-expanded" : "")} viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            {expanded && <div className="notification-center-group-items">{group.notifications.map(item =>
              <a key={item.id} className={"notification-center-item" + (!item.read_at ? " is-unread" : "")}
                href={item.url && item.url !== "/" ? item.url : import.meta.env.BASE_URL} onClick={() => { void markRead(item.id); setOpen(false); }}>
                <span className="notification-center-dot" aria-hidden="true" />
                <span className="notification-center-copy"><strong>{item.title}</strong><span>{item.body}</span><time>{dateLabel(item.created_at)}</time></span>
              </a>
            )}</div>}
          </div>;
        })}</div>}
      <footer className="notification-center-footer">São apresentadas as 30 notificações mais recentes.</footer>
    </section>}
  </div>;
}
