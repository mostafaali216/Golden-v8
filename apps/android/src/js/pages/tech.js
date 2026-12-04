import { scanCode } from "../scan.js";
import { orderNo } from "../orderno.js";
import { partInput } from "../partpick.js";
import { waTemplates } from "../whatsapp.js";
import { faultSelect, deviceKeyOf } from "../appliance.js";
import { kbPanel, warrantyBadge } from "./kb.js";
import { dayPanel, announcementsList, orderOpsPanel } from "./field.js";
import { myLeaves } from "./hr.js";
import { loadWork, startWorkWatch, stopWorkWatch, initOfflineSync, offlineBanner } from "../work.js";
import { sendLocation } from "../native.js";
import { signatureField } from "../signature.js";
import { renderVisitForm } from "../visitform.js";
import { custodyView, advancesView, notificationsView, serialGuides } from "./tech_more.js";
import { gi, openSheet, btn, pill, skel, stagger, searchBox, shortTime, statusPill, field as gfield, empty as gempty, gkFiles } from "../gk.js";
import { h, icon, api, toast, modal, field, fmtDate, fmtDateTime, fmtNum, statusBadge, waLink, empty, skeleton, confirmBox, dataTable, fileGrid, downloadApi } from "../ui.js";

const STATUSES = [["completed", "تمت الزيارة"], ["needs_parts", "محتاج قطع غيار"], ["postponed", "تأجيل"], ["not_completed", "لم تتم"], ["cancelled", "طلب إلغاء"]];

export async function techHome(root, user) {
  initOfflineSync(); if (!document.querySelector(".offline-banner")) document.body.append(offlineBanner());
  let tab = "jobs", unread = 0, filter = "today", viewingDetail=false;
  const cairoToday = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
  let selectedDate = cairoToday();
  let knownNotifications=new Set();
  const tabBar = () => h("nav", { class: "chips tech-tabs", "aria-label": "أقسام" }, [["jobs", "مهامي"], ["archive", "أرشيف زياراتي"], ["statement", "كشف حسابي"], ["custody", "عهدتي"], ["adv", "السلف"], ["leave", "إجازاتي"], ["notes", "الإشعارات"], ["day", "يومي"], ["ann", "الإعلانات"]].map(([v, l]) => h("button", { class: `chip ${v === tab ? "on" : ""}`, onClick: () => { tab = v; v === "jobs" ? list() : v === "archive" ? archive() : v === "statement" ? statement() : more(); } }, l, v === "notes" && unread > 0 && h("span", { class: "dot" }, unread))));
  async function archive() {
    tab = "archive";
    const st = { name: "", date: "", phone: "", report: "", visitNumber: "" }; let page = 1, items = [], total = 0;
    const feed = h("div", { class: "gk-timeline" }), more = h("div", { class: "gk-more" });
    const qs = () => { const q = new URLSearchParams({ page: String(page), limit: "30" }); for (const [k, v] of Object.entries(st)) if (String(v).trim()) q.set(k, String(v).trim()); return q; };
    const card = v => h("article", { class: "gk-tl-card static" },
      h("div", { class: "gk-tl-top" }, h("b", null, v.customerName), statusPill(v.status, v.statusLabel)),
      h("small", null, `${v.visitNumber}${v.globalVisitNumber ? " · الشركة الأم: " + v.globalVisitNumber : ""} · ${shortTime(v.submittedAt)}`), (v.installDate || v.purchaseDate) && h("small", { class: "gk-muted" }, `التركيب: ${v.installDate ? fmtDate(v.installDate) : "—"} · الشراء: ${v.purchaseDate ? fmtDate(v.purchaseDate) : "—"}`),
      h("div", { class: "gk-tl-meta" }, [v.phone1, v.phone2].filter(Boolean).length > 0 && h("span", { dir: "ltr" }, gi("phone", 14), [v.phone1, v.phone2].filter(Boolean).join(" · ")), h("span", null, gi("cash", 14), `${fmtNum(v.customerCharge)} جنيه`)),
      v.report && h("p", { class: "gk-muted" }, v.report),
      v.customerSignatureAbsent && h("small", null, `سبب عدم توقيع العميل: ${v.customerSignatureReason}`),
      v.parts.length > 0 && h("div", { class: "gk-tags" }, v.parts.map(p => pill(`${p.itemName} ×${p.qty}`, "blue"))),
      v.files.length > 0 && gkFiles(v.files));
    const draw = fresh => { feed.replaceChildren(...(items.length ? items.map(card) : [gempty("لا توجد زيارات مطابقة", "غيّر الفلاتر أو امسحها لعرض الأرشيف.", "archive")])); if (fresh) stagger(feed, ".gk-tl-card"); more.replaceChildren(items.length < total ? btn(`تحميل المزيد (${fmtNum(total - items.length)})`, "ghost", async () => { page++; try { const d = await api("GET", `/api/tech/visits?${qs()}`); items = items.concat(d.items); total = d.total; draw(false); } catch (e) { toast(e.message, "err"); } }) : h("small", { class: "gk-total" }, `${fmtNum(total)} زيارة`)); };
    const render = async () => { page = 1; feed.replaceChildren(skel(4)); try { const d = await api("GET", `/api/tech/visits?${qs()}`); items = d.items; total = d.total; draw(true); } catch (e) { feed.replaceChildren(h("div", { class: "gk-err" }, e.message)); } };
    const filters = () => { const date = h("input", { type: "date", value: st.date }), phone = h("input", { type: "search", value: st.phone, placeholder: "رقم الهاتف" }), report = h("input", { value: st.report, placeholder: "كلمات من التقرير" }), vn = h("input", { value: st.visitNumber, placeholder: "رقم الزيارة أو العام" });
      const s = openSheet({ title: "تصفية الأرشيف", body: h("div", { class: "gk-form" }, gfield("التاريخ", date), gfield("الهاتف", phone), gfield("التقرير", report), gfield("رقم الزيارة", vn)), footer: [btn("مسح", "ghost", () => { Object.assign(st, { date: "", phone: "", report: "", visitNumber: "" }); s.close(); render(); }), btn("تطبيق", "gold", () => { Object.assign(st, { date: date.value, phone: phone.value, report: report.value, visitNumber: vn.value }); s.close(); render(); }, "check")] }); };
    root.replaceChildren(h("main", { class: "tech-main gk-page" }, tabBar(), h("div", { class: "gk-sticky" }, h("div", { class: "gk-search-row" }, searchBox("اسم العميل", v => { st.name = v; render(); }), h("button", { class: "gk-icon-link", type: "button", "aria-label": "تصفية", onClick: filters }, gi("filter", 22)))), feed, more));
    await render();
  }
  async function statement() {
    tab="statement"; const box=h("div"), month=h("input",{type:"month",value:new Date().toISOString().slice(0,7)}), print=h("button",{class:"btn gold",onClick:()=>exportPDF()} ,"تصدير PDF مشفر"); let reportData;
    async function loadStatement(){box.replaceChildren(skeleton());try{reportData=await api("GET",`/api/me/statement?month=${month.value}`);const d=reportData,card=(label,value)=>h("div",{class:"stat"},h("small",null,label),h("strong",null,`${fmtNum(value)} ${d.currency||"EGP"}`));box.replaceChildren(h("section",{class:"card"},h("h2",null,`كشف شهر ${d.month}`),h("p",{class:"muted"},d.technician),h("div",{class:"stats"},card("الراتب الأساسي",d.baseSalary),card("أجر الزيارات",d.earned),card("خصم التكرار",d.repeatDeduction),card("الخصومات",d.deductionTotal),card("السلف",d.advanceTotal),card("الصافي",d.net))),h("section",{class:"card",style:"margin-top:12px"},h("h3",null,"تفاصيل الزيارات"),d.visits.length?dataTable(["التاريخ","الزيارة / البلاغ","العميل","الحالة","الأجر","التقرير"],d.visits.map(v=>h("tr",null,h("td",null,fmtDate(v.date)),h("td",null,`${v.visitNumber} / #${v.orderNumber}`),h("td",null,v.customerName),h("td",null,statusBadge(v.status,v.statusLabel)),h("td",null,`${fmtNum(v.earning)}${v.paymentEligible?"":" (غير مستحق)"}`),h("td",null,v.report||"—")))):empty("لا توجد زيارات لهذا الشهر")),h("section",{class:"card",style:"margin-top:12px"},h("h3",null,"الخصومات والسلف"),h("p",null,`الخصومات: ${d.deductions.map(x=>`${x.reason} (${fmtNum(x.amount)})`).join("، ")||"لا توجد"}`),h("p",null,`السلف المعتمدة: ${d.advances.map(x=>`${x.purpose} (${fmtNum(x.amount)})`).join("، ")||"لا توجد"}`)));}catch(e){box.replaceChildren(h("div",{class:"form-error"},e.message));}}
    async function renderStatementPages(d){
      if(!window.html2canvas){await new Promise((resolve,reject)=>{const script=document.createElement("script");script.src="/vendor/html2canvas.min.js";script.onload=resolve;script.onerror=()=>reject(new Error("تعذر تحميل أداة تجهيز PDF"));document.head.append(script);});}
      const root=h("div",{class:"salary-export-root"});
      document.body.append(root);
      const money=v=>`${new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(v)||0)} ${d.currency||"EGP"}`;
      const metric=(label,value,total=false)=>h("div",{class:`salary-export-metric${total?" total":""}`},h("span",{class:"salary-export-label"},label),h("span",{class:"salary-export-value"},money(value)));
      const fieldNode=(label,value,wide=false)=>h("div",{class:`salary-export-field${wide?" salary-export-wide":""}`},h("strong",null,`${label}:`),String(value??"").trim()||"—");
      const pages=[];
      const page=(title,content,index,total)=>h("section",{class:"salary-export-page"},h("header",{class:"salary-export-head"},h("img",{class:"salary-export-logo",src:"/logo.webp",alt:"Golden"}),h("div",null,h("div",{class:"salary-export-brand"},"Golden"),h("div",{class:"salary-export-title"},title),h("div",{class:"salary-export-sub"},`كشف شهر ${d.month} · ${d.technician}`))),h("div",{class:"salary-export-body"},content),h("footer",{class:"salary-export-foot"},h("span",null,"كشف حساب شخصي"),h("span",null,"الصفحة ",h("bdi",{dir:"ltr"},String(index))," من ",h("bdi",{dir:"ltr"},String(total)))));
      const overview=h("div",null,h("div",{class:"salary-export-section"},"ملخص الحساب"),h("div",{class:"salary-export-summary"},metric("الراتب الأساسي",d.baseSalary),metric("أجر الزيارات المستحقة",d.earned),metric("خصم التكرار",d.repeatDeduction),metric("إجمالي الخصومات",d.deductionTotal),metric("السلف المعتمدة",d.advanceTotal),metric("صافي المستحق",d.net,true)),h("div",{class:"salary-export-note"},"يشمل الكشف الزيارات المسجلة خلال الشهر المحدد؛ الزيارات غير المستحقة موضحة في صفحات التفاصيل."));
      const addPage=(title,content)=>{const el=page(title,content,pages.length+1,0);root.append(el);pages.push(el);return el;};
      const packUnits=(title,units)=>{let body=null;const openPage=()=>{const el=addPage(title,h("div",{class:"salary-export-section"},title));body=el.querySelector(".salary-export-body");};for(const unit of units){if(!body)openPage();body.append(unit);if(body.scrollHeight>body.clientHeight+1){body.removeChild(unit);if(body.children.length>1)openPage();body.append(unit);}}};
      const textChunks=(value,limit=1000)=>{const text=String(value??"");if(!text)return[];const chunks=[];let start=0;while(start<text.length){let end=Math.min(start+limit,text.length);if(end<text.length){const breakAt=Math.max(text.lastIndexOf(" ",end),text.lastIndexOf("\n",end));if(breakAt>start+Math.floor(limit*.65))end=breakAt+1;}chunks.push(text.slice(start,end));start=end;}return chunks;};
      addPage("الملخص المالي",overview);
      const visitUnits=[];
      for(const v of d.visits){const visitNo=`${v.visitNumber} · #${v.orderNumber}`;visitUnits.push(h("article",{class:"salary-export-card"},h("div",{class:"salary-export-vhead"},h("span",{dir:"ltr"},visitNo),h("span",{class:"salary-export-status"},`${v.statusLabel}${v.paymentEligible?" · مستحق":" · غير مستحق"}`)),h("div",{class:"salary-export-fields"},fieldNode("التاريخ",fmtDate(v.date)),fieldNode("العميل",v.customerName),fieldNode("نوع المنتج",v.productType),fieldNode("الجهاز",[v.brand,v.model,v.serialNumber].filter(Boolean).join(" / ")),fieldNode("رقم الشركة الأم",v.globalVisitNumber),fieldNode("أجر الزيارة",money(v.earning)),fieldNode("خصم التكرار",money(v.repeatDeduction)))));textChunks(v.report).forEach((chunk,i)=>visitUnits.push(h("article",{class:"salary-export-card"},h("div",{class:"salary-export-vhead"},h("span",{dir:"ltr"},visitNo),h("span",{class:"salary-export-status"},i?"تكملة التقرير":"التقرير")),h("div",{class:"salary-export-report"},chunk))));const partsText=(v.parts||[]).map(x=>`${x.itemName} ×${x.qty}`).join("، ");textChunks(partsText).forEach((chunk,i)=>visitUnits.push(h("article",{class:"salary-export-card"},h("div",{class:"salary-export-vhead"},h("span",{dir:"ltr"},visitNo),h("span",{class:"salary-export-status"},i?"تكملة القطع":"القطع")),h("div",{class:"salary-export-report"},chunk))));}
      if(!visitUnits.length)visitUnits.push(h("div",{class:"salary-export-list"},"لا توجد زيارات لهذا الشهر"));
      packUnits("تفاصيل الزيارات",visitUnits);
      const adjustmentUnits=[];for(const x of d.deductions)adjustmentUnits.push(h("div",{class:"salary-export-list"},h("strong",null,`خصم · ${x.reason||"بدون سبب"}`),h("div",null,`${money(x.amount)} · ${fmtDate(x.date)}`)));if(!d.deductions.length)adjustmentUnits.push(h("div",{class:"salary-export-list"},"لا توجد خصومات مسجلة"));for(const x of d.advances)adjustmentUnits.push(h("div",{class:"salary-export-list"},h("strong",null,`سلفة · ${x.purpose||"بدون بيان"}`),h("div",null,`${money(x.amount)} · ${fmtDate(x.date)}`),x.notes&&h("div",null,x.notes)));if(!d.advances.length)adjustmentUnits.push(h("div",{class:"salary-export-list"},"لا توجد سلف معتمدة"));
      packUnits("الخصومات والسلف",adjustmentUnits);
      pages.forEach((el,i)=>el.querySelector(".salary-export-foot span:last-child").replaceChildren("الصفحة ",h("bdi",{dir:"ltr"},String(i+1))," من ",h("bdi",{dir:"ltr"},String(pages.length))));
      if(pages.length>40)throw new Error("يتجاوز الكشف حد 40 صفحة للتصدير؛ اختر شهرًا أقل ازدحامًا.");
      if(pages.some(el=>{const body=el.querySelector(".salary-export-body");return body.scrollHeight>body.clientHeight+1;}))throw new Error("تعذر تنسيق كل التفاصيل دون قص؛ قلّل طول بعض التقارير وحاول مرة أخرى.");
      try{await document.fonts?.ready;await Promise.all([...root.querySelectorAll("img")].map(im=>im.complete?Promise.resolve():new Promise(resolve=>{let timer=setTimeout(done,5000);function done(){clearTimeout(timer);resolve();}im.addEventListener("load",done,{once:true});im.addEventListener("error",done,{once:true});})));await new Promise(resolve=>setTimeout(resolve,50));const images=[];for(const el of root.querySelectorAll(".salary-export-page")){const canvas=await window.html2canvas(el,{scale:1.25,backgroundColor:"#ffffff",logging:false,useCORS:true});images.push(canvas.toDataURL("image/jpeg",0.76));}return images;}finally{root.remove();}
    }
    async function exportPDF(){if(!reportData)return;const password=h("input",{type:"password",autocomplete:"new-password",placeholder:"8 أحرف على الأقل"}),confirm=h("input",{type:"password",autocomplete:"new-password",placeholder:"أعد كتابة كلمة المرور"}),err=h("div",{class:"form-error",hidden:true});let dlg;const submit=h("button",{class:"btn gold",onClick:async e=>{if(password.value.length<8||password.value.length>128){err.textContent="كلمة المرور يجب أن تكون بين 8 و128 حرفًا";err.hidden=false;return;}if(password.value!==confirm.value){err.textContent="كلمتا المرور غير متطابقتين";err.hidden=false;return;}e.currentTarget.disabled=true;try{toast("جاري تنسيق الصفحات وتجهيز ملف PDF…");const pages=await renderStatementPages(reportData);if(pages.length>40)throw new Error("يتجاوز الكشف حد 40 صفحة للتصدير؛ اختر شهرًا أقل ازدحامًا.");const body=JSON.stringify({month:month.value,password:password.value,pages});if(new Blob([body]).size>14_000_000)throw new Error("حجم الكشف كبير جدًا للتصدير؛ جرّب تصدير شهر أقل ازدحامًا.");await downloadApi("/api/me/statement/pdf",`Golden-statement-${month.value}.pdf`,{method:"POST",body});password.value="";confirm.value="";dlg.close();toast("تم تنزيل كشف PDF مشفر ومنسق. احتفظ بكلمة المرور لفتحه.");}catch(x){err.textContent=x.message;err.hidden=false;e.currentTarget.disabled=false;}}},"إنشاء وتنزيل PDF");dlg=modal({title:"تشفير كشف الحساب",subtitle:"كلمة المرور مطلوبة لفتح الملف. لا تُحفظ في النظام؛ احتفظ بها لتتمكن من فتح الكشف لاحقًا.",body:h("div",{class:"form-grid"},err,field("كلمة مرور PDF",password,{wide:true}),field("تأكيد كلمة المرور",confirm,{wide:true})),footer:[h("button",{class:"btn ghost",onClick:()=>dlg.close()},"إلغاء"),submit]});}
    root.replaceChildren(h("main",{class:"tech-main"},tabBar(),h("section",{class:"card"},h("h2",null,"كشف حسابي الشهري"),h("div",{class:"form-grid"},field("الشهر",month),print)),box));month.onchange=loadStatement;await loadStatement();
  }
  async function more() {
    const box = h("div"); root.replaceChildren(h("main", { class: "tech-main" }, tabBar(), box));
    try { await ({ custody: () => custodyView(box), adv: () => advancesView(box), leave: () => myLeaves(box), day: () => dayPanel(box, user), ann: () => announcementsList(box, user), notes: () => notificationsView(box, () => { unread = 0; }) })[tab](); } catch (e) { box.replaceChildren(h("div", { class: "form-error" }, e.message)); }
  }
  async function list() {
    tab = "jobs";
    viewingDetail=false; stopWorkWatch();
    root.replaceChildren(h("main", { class: "tech-main" }, skeleton()));
    try {
      const { items, doneToday, offline, at } = await loadWork(); startWorkWatch(() => { if (!viewingDetail) list(); }); if (offline) toast("وضع بدون اتصال — بيانات آخر تحميل", "err");
      const today = cairoToday();
      const scheduled = items.filter(o => {
        const day = String(o.scheduledFor || "").slice(0, 10);
        if (filter === "all") return true;
        if (filter === "upcoming") return !!day && day > today;
        if (filter === "date") return day === selectedDate;
        return !day || day <= today;   // اليوم + المتأخر + غير المؤرَّخ حتى لا تختفي مهام مفتوحة
      });
      const filterBar = h("div", { class: "tech-filters" },
        h("div", { class: "chips", role: "group", "aria-label": "تصفية المهام حسب الموعد" }, [["all", "الكل"], ["today", "اليوم"], ["upcoming", "القادم"]].map(([value, label]) => h("button", { class: `chip ${filter === value ? "on" : ""}`, onClick: () => { filter = value; selectedDate = today; list(); } }, label))),
        field("بحث بتاريخ محدد", h("input", { type: "date", value: selectedDate, "aria-label": "بحث بتاريخ محدد", onChange: e => { if (!e.currentTarget.value) return; selectedDate = e.currentTarget.value; filter = selectedDate === today ? "today" : "date"; list(); } })));
      const emptyText = filter === "today" ? "لا توجد مهام مجدولة اليوم" : filter === "upcoming" ? "لا توجد مهام قادمة" : filter === "date" ? `لا توجد مهام بتاريخ ${fmtDate(selectedDate)}` : "لا توجد مهام الآن";
      const total = doneToday + items.length, pct = total ? Math.round(doneToday / total * 100) : 0;
      const jobCard = o => {
        const phone = String(o.phone1 || o.phone2 || "").trim(), tel = phone.replace(/[^\d+]/g, "");
        const wa = waLink(phone, `مرحبًا ${o.customerName}، أنا ${user.displayName} من مركز Golden للصيانة في طريقي إليك.`);
        const map = o.locationUrl || (o.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address)}` : "");
        return h("article", { class: `job-card st-${o.status} ${o.isUrgent ? "urgent" : ""}` },
          h("button", { class: "job-main", onClick: () => detail(o.id) },
            h("span", { class: "job-ico" }, icon("wrench", 22)),
            h("span", { class: "grow" }, h("b", null, o.isUrgent ? "🔴 عاجل · " : "", o.customerName), h("span", null, `بلاغ #${orderNo(o)}${o.globalVisitNumber ? ` · الشركة الأم: ${o.globalVisitNumber}` : ""} · ${[o.productType, o.applianceType, o.visitType === "installation" ? "تركيب" : "صيانة"].filter(Boolean).join(" · ")}`), o.address && h("small", null, o.address)),
            h("span", { class: "job-side" }, statusBadge(o.status, o.statusLabel), o.scheduledFor && h("small", null, fmtDate(o.scheduledFor)))),
          h("div", { class: "job-actions" },
            tel && h("a", { class: "ja call", href: `tel:${tel}` }, icon("phone", 18), "اتصال"),
            wa && h("button", { class: "ja wa", type: "button", onClick: () => waTemplates(o, user) }, icon("chat", 18), "واتساب"),
            map && h("a", { class: "ja map", href: map, target: "_blank", rel: "noopener" }, icon("pin", 18), "الموقع"),
            h("button", { class: "ja go", type: "button", onClick: () => detail(o.id) }, "ابدأ الزيارة", icon("back", 18))));
      };
      root.replaceChildren(h("main", { class: "tech-main" }, tabBar(),
        h("section", { class: "tech-hero" },
          h("div", { class: "ring", style: `--p:${pct}` }, h("div", null, h("strong", { class: "num" }, `${fmtNum(doneToday)}/${fmtNum(total)}`), h("small", null, "منجزة اليوم"))),
          h("div", { class: "grow" }, h("span", { class: "eyebrow" }, "أهلاً بك"), h("h2", null, user.displayName), h("p", null, `${fmtNum(scheduled.length)} مهمة بالعرض الآن`))),
        filterBar,
        scheduled.length ? scheduled.map(jobCard)
          : empty(emptyText, `أنجزت ${fmtNum(doneToday)} زيارة اليوم. اختر «الكل» أو تاريخًا آخر لعرض مواعيد مختلفة.`),
        h("button", { class: "btn block ghost", onClick: list }, icon("back", 16), "تحديث القائمة")));
    } catch (e) { root.replaceChildren(h("main", { class: "tech-main" }, h("div", { class: "form-error" }, e.message))); }
  }

  async function detail(id) {
    viewingDetail=true; stopWorkWatch(); sendLocation(id);
    root.replaceChildren(h("main", { class: "tech-main" }, skeleton()));
    let data, catalog;
    try { [data, catalog] = await Promise.all([api("GET", `/api/orders/${id}`), api("GET", "/api/catalog")]); } catch (e) { toast(e.message, "err"); return list(); }
    const o = data.order, prevVisit = data.visits.find(v => v.status === "needs_parts");
    const st = { status: "", files: [], parts: prevVisit?.parts?.map(p => ({ ...p })) || [] };
    const brand = h("select", { id: "t-brand" }, h("option", { value: "" }, "اختر الماركة…"), catalog.map(b => h("option", { value: b.name, selected: b.name === o.brand }, b.name)));
    const actualFault = faultSelect(() => deviceKeyOf(o.productType, o.applianceType), o.reportedFault, false); actualFault.id = "t-fault";
    const model = h("select", { id: "t-model" }); const fillModels = () => { const b = catalog.find(x => x.name === brand.value); model.replaceChildren(h("option", { value: "" }, "اختر الموديل…"), (b?.models || []).map(m => h("option", { value: m.name, selected: m.name === o.model }, m.name))); }; fillModels(); brand.addEventListener("change", fillModels);
    const codeIn = h("input", { id: "t-code", placeholder: "مثال E1 (اختياري)", dir: "ltr", autocomplete: "off" });
    const wctx = () => ({ brand: brand.value, model: model.value, device: deviceKeyOf(o.productType, o.applianceType), installDate: installIn.value, purchaseDate: purchaseIn.value, fault: actualFault.value, code: codeIn.value.trim() });
    const wb = warrantyBadge(wctx), kbp = kbPanel(wctx), updHints = () => { wb.refresh(); kbp.refresh(); };
    { let seen = false; const iv = setInterval(() => { if (wb.el.isConnected) seen = true; else if (seen) return clearInterval(iv); updHints(); }, 1200); setTimeout(updHints, 400); }
    const serial = h("input", { id: "t-serial", value: o.serialNumber || "", autocomplete: "off", dir: "ltr" }), installIn = h("input", { type: "date", id: "t-install", max: new Date().toLocaleDateString("en-CA") }), purchaseIn = h("input", { type: "date", id: "t-purchase", max: new Date().toLocaleDateString("en-CA") }), devNote = h("small", { class: "muted", style: "display:block;margin-top:6px" }), knownNote = h("small", { class: "muted", style: "display:block;margin-top:6px;color:var(--gold-700,#9a6b00)" }), report = h("textarea", { id: "t-report", placeholder: "اكتب ما تم فحصه وإصلاحه…" }), resDate = h("input", { type: "date" }), reason = h("textarea", { placeholder: "سبب التأجيل" });
    const aiPhoto=h("input",{type:"file",accept:"image/jpeg,image/png,image/webp",hidden:true}), aiResult=h("div",{class:"muted"}), aiBtn=h("button",{class:"btn sm",type:"button",onClick:()=>aiPhoto.click()},"قراءة الماركة والموديل والسيريال من صورة الملصق");
    /* تواريخ الجهاز تُحفظ مع السيريال: أول مرة يدخلها الفني، وبعدها تظهر تلقائيًا ولا تُعدَّل إلا من المدير/المصرّح له */
    let devTimer, devSeq = 0;
    async function lookupDevice() {
      const v = serial.value.trim(), n = ++devSeq;
      if (v.replace(/[^A-Za-z0-9]/g, "").length < 4) { for (const el of [installIn, purchaseIn]) { el.disabled = false; } devNote.textContent = ""; return; }
      try {
        const d = await api("GET", `/api/devices/lookup?serial=${encodeURIComponent(v)}`); if (n !== devSeq) return;
        if (d.known) { let ch = []; if (d.known.brand && d.known.brand !== brand.value) { if (!Array.from(brand.options).some(x => x.value === d.known.brand)) brand.append(h("option", { value: d.known.brand }, d.known.brand)); brand.value = d.known.brand; fillModels(); ch.push("الماركة"); }
          if (d.known.model && d.known.model !== model.value) { if (!Array.from(model.options).some(x => x.value === d.known.model)) model.append(h("option", { value: d.known.model }, d.known.model)); model.value = d.known.model; ch.push("الموديل"); }
          if (d.known.applianceType && d.known.applianceType !== o.applianceType) { st.applianceType = d.known.applianceType; ch.push(`نوع الجهاز (${d.known.applianceType})`); } else st.applianceType = null;
          knownNote.textContent = ch.length ? `تم تصحيح ${ch.join(" و")} تلقائيًا حسب السيريال المسجل سابقًا.` : ""; }
        if (d.found) {
          for (const [el, val] of [[installIn, d.installDate], [purchaseIn, d.purchaseDate]]) { if (val) { el.value = val; el.disabled = true; } else el.disabled = false; }
          devNote.textContent = (d.installDate || d.purchaseDate) ? "تم جلب التواريخ المحفوظة لهذا الجهاز، ولا يمكن تعديلها إلا من الإدارة." : "";
        } else { installIn.disabled = purchaseIn.disabled = false; devNote.textContent = "جهاز جديد: أدخل تاريخ التركيب والشراء وسيُحفظان مع السيريال."; }
      } catch { /* لا نمنع الإرسال عند ضعف الاتصال */ }
    }
    serial.addEventListener("input", () => { clearTimeout(devTimer); devTimer = setTimeout(lookupDevice, 450); }); setTimeout(lookupDevice, 0);
    async function readLabel(file){if(!file)return;aiBtn.disabled=true;aiResult.textContent="جاري تحليل صورة الملصق…";try{const compressed=await compressImage(file),data=await blobToDataUrl(compressed.blob);const r=await api("POST","/api/serial-ai/extract",{imageBase64:data,brand:brand.value,model:model.value});if(r.brand&&!Array.from(brand.options).some(x=>x.value===r.brand))brand.append(h("option",{value:r.brand},r.brand));if(r.brand)brand.value=r.brand;fillModels();if(r.model&&!Array.from(model.options).some(x=>x.value===r.model))model.append(h("option",{value:r.model},r.model));if(r.model)model.value=r.model;if(r.serial)serial.value=r.serial;serial.dispatchEvent(new Event("input"));aiResult.textContent=`النتيجة للمراجعة قبل الاعتماد · ثقة تقريبية ${Math.round((r.confidence||0)*100)}%${r.note?` · ${r.note}`:""}`;}catch(e){aiResult.textContent=e.message;toast(e.message,"err");}finally{aiBtn.disabled=false;aiPhoto.value="";}}
    aiPhoto.onchange=()=>readLabel(aiPhoto.files?.[0]);
    const charge = h("input", { type: "number", min: 0, step: "0.01", inputmode: "decimal", placeholder: "0", id: "t-charge" }), extra = h("div"), partsBox = h("div"), problems = h("div", { hidden: true }), sendBtn = h("button", { class: "btn gold lg block" }, icon("check", 18), "إرسال تقرير الزيارة");
    const choices = h("div", { class: "choices", role: "radiogroup", "aria-label": "حالة الزيارة" }, STATUSES.map(([v, l]) => h("button", { type: "button", class: `choice ${v}`, role: "radio", onClick: () => { st.status = v; choices.querySelectorAll(".choice").forEach(c => { const on = c.classList.contains(v); c.classList.toggle("on", on); c.setAttribute("aria-checked", on); }); drawExtra(); } }, l)));
    function drawParts() {
      partsBox.replaceChildren(...st.parts.map((p, i) => { const np = partInput(p.itemName, "ابحث باسم القطعة أو الكود", it => { if (!p.unitPrice && it.price) { p.unitPrice = it.price; drawParts(); } }), n = np.input, q = h("input", { type: "number", min: 1, value: p.qty }), pr = h("input", { type: "number", min: 0, value: p.unitPrice || "", placeholder: "السعر", class: "price" }); n.oninput = () => p.itemName = n.value; q.oninput = () => p.qty = Number(q.value); pr.oninput = () => p.unitPrice = Number(pr.value); const src = st.status === "completed" ? h("select", { "aria-label": "مصدر القطعة", class: "src" }, h("option", { value: "" }, "عادية"), h("option", { value: "cust", selected: p.fromCustody && !p.toWaste }, "من عهدتي"), h("option", { value: "waste", selected: p.toWaste }, "تالف (من عهدتي)")) : null; const rep = src ? h("label", { class: "check rep" }, h("input", { type: "checkbox", checked: !!p.replaced, onChange: e => p.replaced = e.currentTarget.checked }), " استبدلت قطعة تالفة") : null; src?.addEventListener("change", () => { p.fromCustody = src.value === "cust"; p.toWaste = src.value === "waste"; p.replaced = p.replaced && p.fromCustody; drawParts(); }); return h("div", { class: "part-row" }, np, q, pr, src, rep, h("button", { class: "icon-btn", type: "button", "aria-label": "حذف", onClick: () => { st.parts.splice(i, 1); drawParts(); } }, icon("x"))); }), h("button", { class: "btn sm", type: "button", onClick: () => { st.parts.push({ itemName: "", qty: 1, unitPrice: 0 }); drawParts(); } }, icon("plus", 15), "إضافة قطعة"));
    }
    function drawExtra() { extra.replaceChildren(...[st.status === "postponed" ? h("div", { class: "form-grid" }, field("الموعد الجديد", resDate), field("السبب", reason)) : null, ["needs_parts", "completed"].includes(st.status) ? h("div", null, h("span", { class: "field-label" }, st.status === "needs_parts" ? "القطع المطلوبة" : "القطع المستبدلة (إن وجدت)"), partsBox) : null, st.status === "completed" ? h("div", { class: "form-grid" }, field("المبلغ الذي حصّلته من العميل (جنيه)", charge, { hint: "اتركه 0 إن لم تحصّل شيئًا" })) : null].filter(Boolean)); if (["needs_parts", "completed"].includes(st.status) && st.status === "needs_parts" && !st.parts.length) st.parts.push({ itemName: "", qty: 1, unitPrice: 0 }); drawParts(); }
    const previews = h("div", { class: "previews" }), mediaStatus = h("div", { class: "media-status", "aria-live": "polite" }), submitError = h("div", { class: "form-error", hidden: true });
    let compressing = false, sending = false;
    const compressBtn = h("button", { class: "btn sm", type: "button", disabled: true, hidden: true, onClick: compressFiles }, "ضغط وتجهيز المرفقات"); // الضغط تلقائي الآن؛ الزر مخفي
    function updateMediaControls() { const ready = st.files.length > 0 && st.files.every(f => f.ready); compressBtn.disabled = compressing || sending || !st.files.length || ready; sendBtn.disabled = compressing || sending; }
    function reviewVisit() {
      return new Promise(resolve => {
        const sigField = signatureField({ label: "توقيع العميل" }); sigField.setAccent((catalog || []).find(x => x.name === brand.value)?.color); brand.addEventListener("change", () => sigField.setAccent((catalog || []).find(x => x.name === brand.value)?.color)); const absent = h("input", { type: "checkbox" }), why = h("textarea", { placeholder: "سبب عدم الحصول على توقيع العميل", hidden: true });
        absent.onchange = () => { why.hidden = !absent.checked; sigField.el.hidden = absent.checked; };
        const dev = `${brand.value} ${model.value}`.trim() || "—";
        const sections = [
          { title: "بيانات العميل", rows: [["رقم البلاغ", String(o.orderNumber ?? id)], ["العميل", o.customerName], ["الهاتف الأساسي", o.phone1 || "—"], ["الهاتف الاحتياطي", o.phone2 || "—"], ["العنوان", o.address || "—"], ["البريد الإلكتروني", o.email || "—"]] },
          { title: "بيانات الجهاز والزيارة", rows: [["المنتج ونوع الزيارة", [o.productType, o.applianceType, o.visitType === "installation" ? "تركيب" : "صيانة"].filter(Boolean).join(" · ") || "—"], ["العطل المبدئي", o.reportedFault || "—"], ["العطل الفعلي", actualFault.value || "—"], ["الجهاز", dev], ["السيريال", serial.value || "—"], ["رقم زيارة الشركة الأم", o.globalVisitNumber || "—"], ["تاريخ التركيب", installIn.value || "—"], ["تاريخ الشراء", purchaseIn.value || "—"], ["الفني", user.displayName], ["ملاحظات البلاغ", o.notes || "—"]] },
        ];
        const values = sections.flatMap(x => x.rows).concat([["التقرير", report.value || "—"], ["المبلغ المحصل", `${Number(charge.value) || 0} جنيه`], ["القطع المستبدلة", st.parts.filter(p => p.itemName.trim()).map(p => `${p.itemName} ×${p.qty}`).join("، ") || "لا توجد"]]);
        const body = h("div", null, h("div", { class: "kv" }, values.map(([k, v]) => h("div", { class: "wide" }, h("small", null, k), h("b", null, v)))), h("p", { class: "sig-label" }, "توقيع العميل"), sigField.el, h("label", { class: "toggle-row" }, absent, " لم يتم الحصول على توقيع العميل"), why);
        let finished = false; const close = value => { if (finished) return; finished = true; m.close(); resolve(value); };
        const m = modal({ title: "مراجعة ملخص الزيارة", subtitle: "راجع البيانات ثم خذ توقيع العميل", wide: true, body, onClose: () => { if (!finished) { finished = true; resolve(null); } }, footer: [h("button", { class: "btn ghost", onClick: () => close(null) }, "إلغاء"), h("button", { class: "btn gold", onClick: async e => {
          if (!sigField.data && !absent.checked) { toast("يلزم توقيع العميل أو تحديد عدم الحصول عليه", "err"); return; }
          if (absent.checked && why.value.trim().length < 4) { toast("اكتب سبب عدم الحصول على التوقيع", "err"); why.focus(); return; }
          e.currentTarget.disabled = true;
          const b = (catalog || []).find(x => x.name === brand.value);
          const summary = await renderVisitForm({ title: "تقرير زيارة صيانة", number: `بلاغ رقم ${o.orderNumber ?? id}`, dateText: new Date().toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" }), brandName: b?.name || brand.value, logoPath: b?.hasLogo ? `/api/brands/${b.id}/logo` : null, accent: b?.color || null, sections, report: report.value, parts: st.parts.filter(p => p.itemName.trim()).map(p => ({ name: p.itemName, qty: p.qty })), charge: charge.value, signatureData: absent.checked ? null : sigField.data, absentReason: absent.checked ? why.value.trim() : "" });
          close({ summary, absent: absent.checked, reason: absent.checked ? why.value.trim() : "" });
        } }, "نعم، أرسل الزيارة")] });
      });
    }
    function drawPrev() { previews.replaceChildren(...st.files.map((f, i) => h("div", { class: "pv" }, f.mime.startsWith("image/") ? h("img", { src: f.previewUrl, alt: f.fileName }) : h("div", { class: "vid" }, "فيديو"), h("em", null, { serial: "السيريال", replaced_part: "القطعة", after_repair: "بعد" }[f.kind]), h("small", { class: "pv-size" }, `${f.ready ? "جاهز" : "قبل التجهيز"} · ${formatBytes(f.size)}`), h("button", { type: "button", "aria-label": "حذف المرفق", disabled: compressing || sending, onClick: () => { URL.revokeObjectURL(f.previewUrl); st.files.splice(i, 1); drawPrev(); updateMediaControls(); } }, icon("x", 12))))); updateMediaControls(); }
    function chooseSource(camera, gallery) {
      let chooser;
      chooser = modal({ title: "اختيار مصدر المرفق", body: h("div", { class: "media-choice" }, h("button", { class: "btn gold", onClick: () => { chooser.close(); camera.click(); } }, icon("camera", 18), "التصوير بالكاميرا"), h("button", { class: "btn", onClick: () => { chooser.close(); gallery.click(); } }, "الاختيار من المعرض")) });
    }
    const shot = (kind, label, hint) => {
      const accept = kind === "serial" ? "image/*" : "image/*,video/*";
      const camera = h("input", { type: "file", accept, capture: "environment", multiple: kind !== "serial", hidden: true });
      const gallery = h("input", { type: "file", accept, multiple: kind !== "serial", hidden: true });
      for (const input of [camera, gallery]) input.addEventListener("change", () => {
        for (const file of Array.from(input.files || [])) {
          if (st.files.length >= 14) { toast("الحد الأقصى 14 مرفقًا للزيارة", "err"); break; }
          if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) { toast("اختر صورة أو فيديو فقط", "err"); continue; }
          if (kind === "serial" && !file.type.startsWith("image/")) { toast("مرفق السيريال يجب أن يكون صورة", "err"); continue; }
          if (file.size > 120 * 1024 * 1024) { toast("حجم الملف أكبر من الحد المسموح (120 ميجابايت)", "err"); continue; }
          st.files.push({ kind, file, fileName: file.name, mime: file.type, size: file.size, previewUrl: URL.createObjectURL(file), ready: false, dataBase64: "" });
          if(kind==="serial"&&file.type.startsWith("image/"))readLabel(file);
        }
        input.value = ""; drawPrev(); compressFiles();
      });
      return h("div", { class: "shot-wrap" }, h("button", { type: "button", class: "shot", onClick: () => chooseSource(camera, gallery) }, icon("camera", 24), label, h("small", null, hint), h("small", null, "كاميرا أو معرض · صورة أو فيديو")), camera, gallery);
    };
    async function compressFiles() {
      if (compressing || sending || !st.files.length) return;
      compressing = true; updateMediaControls();
      let completed = 0;
      for (const f of st.files) {
        if (f.ready) { completed++; continue; }
        mediaStatus.className = "media-status";
        mediaStatus.textContent = `جاري الضغط التلقائي لـ ${f.fileName} (${completed + 1} من ${st.files.length})…`;
        try {
          const result = f.mime.startsWith("image/") ? await compressImage(f.file) : await compressVideo(f.file);
          const canonicalMime = (result.blob.type || f.mime).split(";")[0];
          const blob = new Blob([result.blob], { type: canonicalMime });
          f.dataBase64 = await blobToDataUrl(blob); f.mime = canonicalMime; f.size = blob.size; f.ready = true; f.didCompress = result.compressed;
          if (result.compressed && canonicalMime === "image/jpeg") f.fileName = `${f.fileName.replace(/\.[^.]+$/, "")}.jpg`;
          if (result.blob !== f.file) { URL.revokeObjectURL(f.previewUrl); f.previewUrl = URL.createObjectURL(blob); }
          completed++; drawPrev();
        } catch (e) { try { f.dataBase64 = await blobToDataUrl(f.file); f.ready = true; f.didCompress = false; completed++; } catch { f.error = e.message; } }
      }
      compressing = false; updateMediaControls();
      if (st.files.some(f => !f.ready && !f.error)) return compressFiles();
      const failed = st.files.filter(f => !f.ready);
      mediaStatus.className = failed.length ? "media-status error" : "media-status success";
      const unchanged = st.files.filter(f => f.ready && !f.didCompress).length;
      mediaStatus.textContent = failed.length ? `تعذر تجهيز ${failed.map(f => f.fileName).join("، ")}. جرّب ملفًا أصغر أو أعد اختياره.` : `تم تجهيز ${st.files.length} مرفقًا، بإجمالي ${formatBytes(st.files.reduce((sum, f) => sum + f.size, 0))}.${unchanged ? ` بقي ${unchanged} ملفًا كما هو لأن التحويل لم يقلّل حجمه.` : ""}`;
    }
    sendBtn.addEventListener("click", async () => {
      if (sending || compressing) return;
      const miss = []; if (!st.status) miss.push("اختر حالة الزيارة"); if (!brand.value) miss.push("اختر ماركة الجهاز"); if (!model.value) miss.push("اختر موديل الجهاز");
      if (["completed", "not_completed", "needs_parts"].includes(st.status) && report.value.trim().length < 3) miss.push("اكتب تقريرًا مختصرًا");
      if (st.status === "needs_parts" && !st.parts.some(p => p.itemName.trim())) miss.push("أضف قطعة غيار واحدة على الأقل");
      if (st.status === "postponed" && (!resDate.value || !reason.value.trim())) miss.push("حدد موعد التأجيل وسببه");
      if (st.status === "completed" && !st.files.some(f => f.kind === "serial")) miss.push("صوّر سيريال الجهاز");
      if (st.status === "completed") { if (!purchaseIn.disabled && !purchaseIn.value) miss.push("تاريخ الشراء إجباري"); if (o.visitType === "installation" && !installIn.disabled && !installIn.value) miss.push("تاريخ التركيب إجباري في زيارات التركيب"); }
      if (st.files.some(f => !f.ready)) miss.push("انتظر لحظات حتى ينتهي تجهيز المرفقات تلقائيًا");
      if (st.files.reduce((sum, f) => sum + f.size, 0) > 24 * 1024 * 1024) miss.push("إجمالي المرفقات أكبر من 24 ميجابايت؛ احذف بعض الملفات أو قلّل حجمها");
      problems.hidden = !miss.length; problems.replaceChildren(...(miss.length ? [h("b", null, "أكمل البيانات التالية:"), h("ul", null, miss.map(m => h("li", null, m)))] : []));
      if (miss.length) { problems.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      const approval=await reviewVisit(); if(!approval)return;
      if(st.files.length>12){toast("احذف بعض المرفقات لإضافة التوقيع والملخص (الحد الأقصى 14)","err");return;}
      sending = true; updateMediaControls(); submitError.hidden = true; sendBtn.replaceChildren(icon("check", 18), "جاري حفظ الزيارة…");
      try {
        const generated=[{kind:"visit_summary",fileName:"visit-summary.png",mime:"image/png",dataBase64:approval.summary}];
        const r = await api("POST", `/api/orders/${id}/visit`, { status: st.status, applianceType: st.applianceType || undefined, brand: brand.value, model: model.value, actualFault: actualFault.value || null, serialNumber: serial.value, installDate: installIn.disabled ? null : (installIn.value || null), purchaseDate: purchaseIn.disabled ? null : (purchaseIn.value || null), signatureAbsent:approval.absent, signatureAbsenceReason:approval.reason, report: report.value, rescheduleDate: resDate.value || null, postponeReason: reason.value, customerCharge: st.status === "completed" ? Number(charge.value) || 0 : 0, parts: st.parts.filter(p => p.itemName.trim()).map(p => ({ replaced: !!p.replaced, itemName: p.itemName, qty: p.qty, unitPrice: p.unitPrice || 0, fromCustody: st.status === "completed" && !!p.fromCustody, toWaste: st.status === "completed" && !!p.toWaste })), files: [...st.files.map(({ kind, fileName, mime, dataBase64 }) => ({ kind, fileName, mime, dataBase64 })),...generated] });
        for (const f of st.files) URL.revokeObjectURL(f.previewUrl);
        renderSubmitted(r);
      } catch (e) { sending = false; updateMediaControls(); submitError.textContent = `لم يتم حفظ الزيارة: ${e.message}`; submitError.hidden = false; sendBtn.replaceChildren(icon("check", 18), "إعادة إرسال الزيارة"); sendBtn.scrollIntoView({ behavior: "smooth", block: "center" }); }
    });
    const wa = waLink(o.phone1, `مرحبًا ${o.customerName}، أنا ${user.displayName} من مركز Golden للصيانة في طريقي إليك.`);
    root.replaceChildren(h("main", { class: "tech-main" },
      h("button", { class: "btn sm", style: "margin-bottom:14px", onClick: list }, "← رجوع للمهام"),
      h("section", { class: "card job-detail" },
        h("div", null, h("span", { class: "eyebrow" }, `بلاغ #${orderNo(o)}`), h("h2", { style: "font-size:24px;color:var(--navy-800)" }, o.customerName), h("div", { style: "margin-top:6px" }, statusBadge(o.status, o.statusLabel))),
        h("div", { class: "kv" }, h("div", null, h("small", null, "المنتج"), h("b", null, [o.productType, o.applianceType, o.visitType === "installation" ? "تركيب" : "صيانة"].filter(Boolean).join(" · ")), o.reportedFault && h("div", null, h("small", null, "وصف العطل"), h("b", null, o.reportedFault))), h("div", null, h("small", null, "الموعد"), h("b", null, fmtDate(o.scheduledFor))), h("div", null, h("small", null, "الهاتف الأساسي"), h("b", { dir: "ltr", style: "text-align:right" }, o.phone1 || "—")), h("div", null, h("small", null, "الهاتف الاحتياطي"), h("b", { dir: "ltr", style: "text-align:right" }, o.phone2 || "—")), h("div", { class: "wide" }, h("small", null, "العنوان"), h("b", null, o.address || "—")), o.notes && h("div", { class: "wide" }, h("small", null, "ملاحظات"), h("b", null, o.notes))),
        h("div", { class: "contact" }, o.phone1 && h("a", { class: "btn", href: `tel:${o.phone1}` }, icon("phone", 16), `الأساسي: ${o.phone1}`), o.phone2 && h("a", { class: "btn", href: `tel:${o.phone2}` }, icon("phone", 16), `الاحتياطي: ${o.phone2}`), wa && h("button", { class: "btn", type: "button", onClick: () => waTemplates(o, user) }, "واتساب"), o.locationUrl && h("a", { class: "btn", href: o.locationUrl, target: "_blank", rel: "noopener" }, icon("pin", 16), "الموقع على الخريطة")),
        orderOpsPanel(o, user, () => detail(o.id)),
        prevVisit?.report && h("div", { class: "missing" }, "زيارة سابقة لطلب قطع الغيار: ", prevVisit.report)),
      h("section", { class: "card job-detail", style: "margin-top:14px" },
        h("h3", { style: "font-size:18px;color:var(--navy-800)" }, "تقرير الزيارة"), problems.classList.add("missing") || problems,
        h("div", null, h("span", { class: "field-label", style: "display:block;margin-bottom:8px" }, "حالة الزيارة"), choices), extra,
        h("div", { class: "form-grid" }, field("الماركة", brand), field("الموديل", model), field("العطل الفعلي", actualFault, { wide: true }), field("كود العطل على الجهاز", codeIn), h("div", { class: "field wide hints" }, wb.el, kbp.el), field("السيريال", h("div", { class: "serial-row" }, serial, h("button", { class: "btn sm", type: "button", title: "مسح باركود", onClick: async () => { const v = await scanCode(); if (v) { serial.value = v; serial.dispatchEvent(new Event("input", { bubbles: true })); serial.dispatchEvent(new Event("change", { bubbles: true })); } } }, icon("camera", 16), "مسح")), { wide: true }), field("تاريخ التركيب", installIn), field("تاريخ الشراء", purchaseIn)),devNote,knownNote,aiResult,h("button", { class: "btn sm", type: "button", onClick: () => { const b = catalog.find(x => x.name === brand.value); b ? serialGuides(b.id) : toast("اختر الماركة أولاً", "err"); } }, "كيف أجد السيريال؟"),
        field("التقرير", report),
        h("div", null, h("span", { class: "field-label", style: "display:block;margin-bottom:8px" }, "الصور والفيديوهات"), h("div", { class: "shots" }, shot("serial", "صورة السيريال", "مطلوبة عند إتمام الزيارة"), shot("replaced_part", "القطعة المستبدلة", "اختياري"), shot("after_repair", "بعد الإصلاح", "اختياري")), h("div", { class: "media-tools" }, compressBtn, mediaStatus), previews),
        submitError, sendBtn)));
    function renderSubmitted(result) {
      const followup = result.requiresFollowup;
      const message = result.queued ? "تم حفظ الزيارة على جهازك، وستُرسل تلقائيًا للإدارة بمجرد عودة الإنترنت." : followup ? "تم تسجيل الزيارة وإرسالها إلى الإدارة لاعتمادها." : st.status === "completed" ? "تم تسجيل الزيارة وتحديث حالة البلاغ إلى «تمت الزيارة»." : st.status === "postponed" ? "تم تسجيل التأجيل وتحديث موعد البلاغ." : st.status === "needs_parts" ? "تم تسجيل طلب قطع الغيار." : "تم حفظ حالة الزيارة وتحديث البلاغ.";
      root.replaceChildren(h("main", { class: "tech-main" }, h("section", { class: "card tech-success" }, h("div", { class: "success-mark" }, icon("check", 32)), h("span", { class: "eyebrow" }, "تم الحفظ بنجاح"), h("h2", null, "تم تسجيل الزيارة بنجاح"), h("p", null, message), h("p", { class: "muted" }, `بلاغ #${o.orderNumber ?? id}${result.visitId ? ` · زيارة رقم ${result.visitId}` : ""}`), h("button", { class: "btn gold", onClick: list }, "العودة إلى مهامي"))));
    }
  }
  const pollNotifications=async()=>{
    if(!root.isConnected)return;
    try{
      const items=await api("GET","/api/me/notifications"), fresh=items.filter(n=>!knownNotifications.has(String(n.id)));
      unread=items.filter(n=>!n.read_at).length;
      for(const n of fresh){knownNotifications.add(String(n.id));if(n.type==="order_assigned")toast(n.title||"تم توزيع بلاغ جديد عليك");}
      if(fresh.some(n=>n.type==="order_assigned")&&tab==="jobs"&&!viewingDetail)list();
      else if(tab==="notes"&&fresh.length)more();
    }catch{}
  };
  api("GET","/api/me/notifications").then(items=>{knownNotifications=new Set(items.map(n=>String(n.id)));unread=items.filter(n=>!n.read_at).length;}).catch(()=>{});
  const notificationTimer=setInterval(()=>{if(!root.isConnected){clearInterval(notificationTimer);return;}pollNotifications();},20000);
  list();
}

function formatBytes(bytes) { return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} ك.ب` : `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`; }

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("تعذر تجهيز الملف للإرسال"));
    reader.readAsDataURL(blob);
  });
}

/** ضغط الصور محليًا على الجهاز قبل رفعها. */
async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error("تعذر قراءة الصورة")); img.src = url; });
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذر ضغط الصورة على هذا الجهاز");
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.76));
    if (!blob) throw new Error("تعذر ضغط الصورة");
    const supportedOriginal = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
    return blob.size < file.size || !supportedOriginal ? { blob, compressed: true } : { blob: file, compressed: false };
  } finally { URL.revokeObjectURL(url); }
}

/** إعادة ترميز الفيديو محليًا إلى 720p و16 إطارًا في الثانية عند دعم المتصفح. */
async function compressVideo(file) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error("ضغط الفيديو غير مدعوم على هذا المتصفح؛ جرّب فيديو أقصر أو أحدث المتصفح");
  const url = URL.createObjectURL(file), video = document.createElement("video");
  video.preload = "metadata"; video.muted = true; video.playsInline = true; video.src = url;
  let recorder, raf, timeout;
  try {
    await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = () => reject(new Error("تعذر قراءة الفيديو")); video.load(); });
    if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 180) throw new Error("يجب ألا تزيد مدة الفيديو عن 3 دقائق لضغطه على الجهاز");
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale)); canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("تعذر ضغط الفيديو على هذا الجهاز");
    const output = canvas.captureStream(16), source = video.captureStream?.() || video.mozCaptureStream?.();
    if (!source) throw new Error("متصفحك لا يدعم ضغط الفيديو؛ جرّب أحدث إصدار من Chrome");
    source.getAudioTracks().forEach(track => output.addTrack(track));
    const formats = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"];
    const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error("لا يوجد تنسيق فيديو مضغوط مدعوم على هذا المتصفح");
    const chunks = [];
    recorder = new MediaRecorder(output, { mimeType, videoBitsPerSecond: 800000, audioBitsPerSecond: 96000 });
    const result = new Promise((resolve, reject) => {
      recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
      recorder.onerror = () => reject(new Error("تعذر ضغط الفيديو"));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
    });
    recorder.start(250);
    const stop = () => { if (recorder?.state !== "inactive") recorder.stop(); };
    video.addEventListener("ended", stop, { once: true });
    await video.play();
    const paint = () => { if (recorder.state === "inactive") return; ctx.drawImage(video, 0, 0, canvas.width, canvas.height); raf = requestAnimationFrame(paint); };
    paint();
    timeout = setTimeout(stop, Math.ceil(video.duration * 1000) + 5000);
    const blob = await result;
    if (blob.size >= file.size) return { blob: file, compressed: false };
    return { blob, compressed: true };
  } catch (error) {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    throw error;
  } finally {
    clearTimeout(timeout); if (raf) cancelAnimationFrame(raf);
    video.pause(); video.src = ""; URL.revokeObjectURL(url);
  }
}
