import { supabase } from "./supabase";

const recorded = new Map<string, number>();

export async function recordAccessActivity(
  eventType: "app" | "training" | "match" | "video",
  contentId?: string | null,
  contentTitle?: string | null,
) {
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return;
    const key = [user.id, eventType, contentId ?? "overview"].join(":");
    const now = Date.now();
    if (now - (recorded.get(key) ?? 0) < 3000) return;
    recorded.set(key, now);
    const { error } = await supabase.from("access_activity").insert({
      profile_id: user.id,
      event_type: eventType,
      content_id: contentId ?? null,
      content_title: contentTitle?.trim() || null,
    });
    if (error) {
      recorded.delete(key);
      console.warn("Não foi possível registar a consulta:", error.message);
    }
  } catch (error) {
    console.warn("Não foi possível registar a consulta:", error);
  }
}
