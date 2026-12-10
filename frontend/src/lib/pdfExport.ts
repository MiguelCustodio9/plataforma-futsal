import { supabase } from "./supabase";

export type PdfPerson = { name: string; subtitle?: string; age?: string; photoUrl?: string };
export type PdfSection = { title: string; rows?: [string, string][]; paragraphs?: string[]; table?: { headers: string[]; rows: (string | number)[][] }; people?: PdfPerson[] };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character] ?? character);

export async function openClubPdf(title: string, subtitle: string, sections: PdfSection[], fileName: string, targetWindow?: Window) {
  if (targetWindow && !targetWindow.closed) targetWindow.close();
  let brandMark = '<span class="crest">N</span>';
  try {
    const { data: emblemPath, error } = await supabase.rpc("get_platform_club_emblem_path");
    if (!error && emblemPath) {
      const { data: emblemUrl } = supabase.storage.from("platform-branding").getPublicUrl(emblemPath);
      if (emblemUrl.publicUrl) brandMark = `<img class="crest-image" src="${escapeHtml(emblemUrl.publicUrl)}" alt="Emblema do Núcleo">`;
    }
  } catch { /* O PDF mantém o monograma se o emblema não estiver disponível. */ }
  const body = sections.map((section, index) => {
    const rows = section.rows?.length
      ? `<div class="facts">${section.rows.map(([label, value]) => `<div class="fact"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || "—")}</strong></div>`).join("")}</div>`
      : "";
    const paragraphs = section.paragraphs?.map(value => `<p>${escapeHtml(value)}</p>`).join("") ?? "";
    const table = section.table
      ? `<table><thead><tr>${section.table.headers.map(value => `<th>${escapeHtml(value)}</th>`).join("")}</tr></thead><tbody>${section.table.rows.map(row => `<tr>${row.map(value => `<td>${escapeHtml(String(value ?? "—"))}</td>`).join("")}</tr>`).join("")}</tbody></table>`
      : "";
    const people = section.people?.length ? `<div class="people-grid">${section.people.map(person => `<article class="person-card">${person.photoUrl ? `<img src="${escapeHtml(person.photoUrl)}" alt="">` : `<span class="person-placeholder">SCP</span>`}<div><strong>${escapeHtml(person.name)}</strong><small>${escapeHtml([person.subtitle, person.age].filter(Boolean).join(" · "))}</small></div></article>`).join("")}</div>` : "";
    return `<section class="report-section"><div class="section-kicker">SECÇÃO ${String(index + 1).padStart(2, "0")}</div><h2>${escapeHtml(section.title)}</h2>${rows}${paragraphs}${table}${people}</section>`;
  }).join("");
  const reportHtml = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${escapeHtml(fileName)}</title><style>
    @page{size:A4;margin:17mm 16mm 18mm}
    *{box-sizing:border-box}body{margin:0;color:#14251c;font:10pt/1.55 Arial,sans-serif;background:#fff}
    .cover{min-height:245mm;display:flex;flex-direction:column;justify-content:space-between;padding:18mm 15mm;background:linear-gradient(145deg,#071d13,#0d3b27 66%,#12613a);color:#fff;page-break-after:always;position:relative;overflow:hidden}
    .brand{display:flex;align-items:center;gap:12px;font-size:10pt;font-weight:700;letter-spacing:2px}.crest{width:42px;height:42px;border:1px solid #b7dfc5;border-radius:12px;display:grid;place-items:center;font-size:17pt;color:#fff}.crest-image{width:54px;height:54px;object-fit:contain;background:transparent}
    .cover-label{font-size:9pt;letter-spacing:3px;color:#b8dfc7;font-weight:700}.cover h1{font-size:34pt;line-height:1.08;letter-spacing:-1.3px;max-width:145mm;margin:10mm 0 5mm}.cover p{font-size:12pt;color:#d4eadb;max-width:125mm}.cover-foot{display:flex;justify-content:space-between;border-top:1px solid #ffffff44;padding-top:7mm;color:#c5e0ce;font-size:8pt;letter-spacing:1.2px}
    .report-top{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #087443;padding-bottom:7mm;margin-bottom:12mm}.report-top strong{font-size:9pt;letter-spacing:1.5px;color:#0b5633}.report-top span{font-size:8pt;color:#718278}
    .report-section{margin:0 0 12mm;break-inside:avoid}.section-kicker{font-size:7pt;letter-spacing:2px;color:#14804d;font-weight:700}.report-section h2{font-size:17pt;line-height:1.2;margin:2mm 0 5mm;color:#0b2b1c;letter-spacing:-.4px}.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3mm}.fact{padding:4mm 4.5mm;border:1px solid #dce8df;border-radius:3mm;background:#f7faf8;min-height:17mm}.fact span{display:block;color:#718278;font-size:7.5pt;margin-bottom:1mm}.fact strong{font-size:9.5pt;color:#173c29;overflow-wrap:anywhere}
    p{margin:2mm 0;color:#42564a}.people-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4mm}.person-card{display:flex;align-items:center;gap:4mm;padding:3mm;border:1px solid #dce8df;border-radius:3mm;background:#f7faf8;break-inside:avoid}.person-card img,.person-placeholder{width:20mm;height:20mm;border-radius:50%;object-fit:cover;flex:none}.person-placeholder{display:grid;place-items:center;background:#0b3b26;color:#fff;font-weight:800}.person-card strong,.person-card small{display:block}.person-card small{color:#718278;margin-top:1mm}table{width:100%;border-collapse:collapse;font-size:8.5pt;margin-top:3mm}th{background:#0b3b26;color:#fff;text-align:left;font-size:7.5pt;letter-spacing:.4px}th,td{padding:3mm 2.5mm;border-bottom:1px solid #dce8df;vertical-align:top}tbody tr:nth-child(even){background:#f5f8f6}
    .report-footer{position:fixed;bottom:-10mm;left:0;right:0;border-top:1px solid #dce8df;padding-top:3mm;display:flex;justify-content:space-between;color:#809087;font-size:7pt}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.cover{min-height:260mm}}
  </style></head><body><div class="cover"><div class="brand">${brandMark}<span>NÚCLEO SPORTING CP CASTELO BRANCO<br><small style="font-weight:400;letter-spacing:1px">SOMOS NÚCLEO · DESDE 1992</small></span></div><div><div class="cover-label">DOCUMENTO OFICIAL · PLATAFORMA DESPORTIVA</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div><div class="cover-foot"><span>NÚCLEO SPORTING CP CB</span><span>${new Date().toLocaleDateString("pt-PT")}</span></div></div><main><div class="report-top"><strong>NÚCLEO SPORTING CP CASTELO BRANCO</strong><span>${escapeHtml(title.toLocaleUpperCase("pt-PT"))}</span></div>${body}</main><div class="report-footer"><span>SOMOS NÚCLEO · DESDE 1982</span><span>Documento gerado pela plataforma · ${new Date().toLocaleDateString("pt-PT")}</span></div><script>window.addEventListener("load",()=>setTimeout(()=>window.print(),350));</script></body></html>`;
  const reportBlob = new Blob([reportHtml], { type: "text/html;charset=utf-8" });
  const reportUrl = URL.createObjectURL(reportBlob);
  const downloadLink = document.createElement("a");
  downloadLink.href = reportUrl;
  downloadLink.download = (fileName.replace(/\\.pdf$/i, "").replace(/[^a-z0-9_-]+/gi, "-") || "relatorio") + ".html";
  document.body.appendChild(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  window.setTimeout(() => URL.revokeObjectURL(reportUrl), 1000);
}
