import { useEffect, useState } from "react";

type CookiePreferences = {
  necessary: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
  version: 1;
};

const COOKIE_NAME = "nucleo_cookie_consent";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

function readPreferences(): CookiePreferences | null {
  const entry = document.cookie.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${COOKIE_NAME}=`));
  if (!entry) return null;
  try {
    const value = JSON.parse(decodeURIComponent(entry.slice(COOKIE_NAME.length + 1))) as Partial<CookiePreferences>;
    if (value.version !== 1 || value.necessary !== true ||
      typeof value.analytics !== "boolean" || typeof value.marketing !== "boolean") return null;
    return value as CookiePreferences;
  } catch {
    return null;
  }
}

function savePreferences(analytics: boolean, marketing: boolean) {
  const value: CookiePreferences = {
    necessary: true,
    analytics,
    marketing,
    updatedAt: new Date().toISOString(),
    version: 1,
  };
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_NAME}=${encodeURIComponent(JSON.stringify(value))}; Path=${import.meta.env.BASE_URL}; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

export function CookieConsent() {
  const [preferences, setPreferences] = useState<CookiePreferences | null>(null);
  const [visible, setVisible] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);

  useEffect(() => {
    const saved = readPreferences();
    if (saved) {
      setPreferences(saved);
      setAnalytics(saved.analytics);
      setMarketing(saved.marketing);
      window.dispatchEvent(new CustomEvent("nucleo:cookie-consent-changed", { detail: saved }));
    } else {
      setVisible(true);
    }
  }, []);

  const persist = (allowAnalytics: boolean, allowMarketing: boolean) => {
    savePreferences(allowAnalytics, allowMarketing);
    const saved = readPreferences();
    setPreferences(saved);
    if (saved) window.dispatchEvent(new CustomEvent("nucleo:cookie-consent-changed", { detail: saved }));
    setVisible(false);
    setCustomizing(false);
  };

  return (
    <>
      <button
        type="button"
        className="cookie-settings-trigger"
        onClick={() => { setCustomizing(true); setVisible(true); }}
        aria-label="Abrir definições de cookies"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0 3 3 3 3 0 0 0 3 3 3 3 0 0 0 3 3 9 9 0 1 1-9-9Z" /><path d="M8 12h.01M12 16h.01M7 17h.01" /></svg>
        <span>Cookies</span>
      </button>

      {visible && (
        <div className="cookie-consent-layer" role="presentation">
          <section className="cookie-consent-panel" role="region" aria-label="Preferências de cookies" aria-labelledby="cookie-consent-title">
            <div className="cookie-consent-heading">
              <span className="cookie-consent-kicker">NÚCLEO SPORTING CP CB</span>
              <button type="button" className="cookie-consent-close" onClick={() => {
                if (preferences) { setVisible(false); setCustomizing(false); }
              }} aria-label="Fechar definições" disabled={!preferences}>×</button>
            </div>
            <h2 id="cookie-consent-title">{customizing ? "Definições de cookies" : "A tua privacidade importa"}</h2>
            <p className="cookie-consent-copy">
              Utilizamos cookies e armazenamento local para manter a sessão segura e garantir o funcionamento da plataforma.
              Podes escolher se autorizas categorias opcionais. Neste momento não temos ferramentas de análise ou publicidade ativas. Os conteúdos externos só são carregados quando os abres ou pedes expressamente.
            </p>

            {customizing ? (
              <div className="cookie-preference-list">
                <div className="cookie-preference-row">
                  <div><strong>Estritamente necessários</strong><small>Autenticação, segurança e funcionamento básico. Sempre ativos.</small></div>
                  <span className="cookie-always-on">Sempre ativos</span>
                </div>
                <label className="cookie-preference-row" htmlFor="cookie-analytics">
                  <div><strong>Estatística e desempenho</strong><small>Não existe atualmente qualquer ferramenta de estatística ligada a esta categoria.</small></div>
                  <input id="cookie-analytics" type="checkbox" checked={analytics} onChange={(event) => setAnalytics(event.target.checked)} />
                </label>
                <label className="cookie-preference-row" htmlFor="cookie-marketing">
                  <div><strong>Marketing</strong><small>Não existe atualmente qualquer ferramenta de publicidade ou marketing ligada a esta categoria.</small></div>
                  <input id="cookie-marketing" type="checkbox" checked={marketing} onChange={(event) => setMarketing(event.target.checked)} />
                </label>
                <button type="button" className="cookie-primary-action" onClick={() => persist(analytics, marketing)}>Guardar preferências</button>
              </div>
            ) : (
              <div className="cookie-consent-actions">
                <button type="button" className="cookie-primary-action" onClick={() => persist(true, true)}>Aceitar todas</button>
                <button type="button" className="cookie-secondary-action" onClick={() => persist(false, false)}>Rejeitar opcionais</button>
                <button type="button" className="cookie-text-action" onClick={() => setCustomizing(true)}>Personalizar preferências</button>
              </div>
            )}
            <p className="cookie-consent-footnote">
              A tua escolha fica guardada neste navegador durante 180 dias. Podes alterá-la a qualquer momento em «Cookies».
              {" "}<a href={`${import.meta.env.BASE_URL}privacidade.html`}>Consultar Política de Privacidade e Cookies</a>
            </p>
          </section>
        </div>
      )}
    </>
  );
}
