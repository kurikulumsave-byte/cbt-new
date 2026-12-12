import{r as t,j as e,a as Ma}from"./vendor-react-OQdzRKsF.js";import{m as Ge}from"./react-CaA2HQh1.js";import{h as Pa,g as Ta,f as Ba,s as Ua,r as Aa,e as La,a as b}from"./index-DtoWMCV9.js";import{n as Ea,r as Ka,g as Da,a as We,V as _e,ab as Ia,b as qe,L as Qe,E as Ye,c as Ze,ac as Ja,ad as Ra,R as A,f as Ha,B as $a,G as za,i as Fa,A as Oa,ae as Ga,I as Wa,af as Ve,s as Xe,ag as _a,D as ea,ah as qa,a7 as aa,ai as ta,aj as Qa,X as Ya}from"./vendor-icons-YKAzzuFv.js";import{A as Za}from"./index-CwXmbBhV.js";function p(i){const m=Math.max(0,Number(i)||0);return m<1024?`${m} B`:m<1024*1024?`${(m/1024).toFixed(1)} KB`:m<1024*1024*1024?`${(m/(1024*1024)).toFixed(2)} MB`:`${(m/(1024*1024*1024)).toFixed(2)} GB`}const rt=({onShowNotification:i,onUpdateBranding:m})=>{const[sa,q]=t.useState(!1),[w,Q]=t.useState(""),[y,Y]=t.useState(""),[L,Z]=t.useState(""),[V,X]=t.useState(!0),[ee,ae]=t.useState(!0),[te,se]=t.useState(!1),[re,ne]=t.useState(!1),[E,le]=t.useState(!1),[N,K]=t.useState("otomatis"),[S,D]=t.useState([]),[C,I]=t.useState("manual"),[J,ie]=t.useState("1"),[oe,de]=t.useState("07:30"),[ce,me]=t.useState("09:30"),[ue,pe]=t.useState("10:00"),[xe,be]=t.useState("12:00"),[he,ge]=t.useState(10),[h,fe]=t.useState(null),[c,ra]=t.useState("admin"),ke=t.useRef("admin");ke.current=c;const[je,M]=t.useState(""),[ve,R]=t.useState(""),[we,H]=t.useState(""),[$,na]=t.useState(!1),[z,la]=t.useState(!1),[ye,Ne]=t.useState(!1),[o,ia]=t.useState(null),[oa,Se]=t.useState("database"),[da,Ce]=t.useState(null),[ca,P]=t.useState(!1),[F,O]=t.useState(""),[G,W]=t.useState(""),[Me,g]=t.useState(""),[f,Pe]=t.useState(!1),[Te,ma]=t.useState(()=>{const a="https://ais-pre-lxg4f4stetkr3ntw77gbvm-705052598858.asia-southeast1.run.app";if(typeof window>"u")return a;const s=window.location.origin;return s.includes("localhost")||s.includes("127.0.0.1")?a:`${s.replace("://ais-dev-","://ais-pre-")}${Pa()}`}),[Be,Ue]=t.useState(!1),[Ae,Le]=t.useState(!1),[k,Ee]=t.useState(()=>{if(typeof window>"u")return"portal";const a=window.location.hostname;return a.includes("localhost")||a.includes("127.0.0.1")||a.startsWith("ais-dev-")||a.startsWith("ais-pre-")?"portal":"iframe"}),[_,Ke]=t.useState(()=>Ta()),[T,De]=t.useState(null),Ie=t.useRef(null),ua=typeof window<"u"&&(window.location.hostname.startsWith("ais-")||window.location.hostname==="localhost"||window.location.hostname==="127.0.0.1"),Je=async a=>{De(a);const s=a==="full"?"cbt-public_html.zip":"cbt-update-hosting.zip";try{const n=await b(`/api/admin/download-hosting-zip?type=${a}`,{timeoutMs:6e4,retries:0});if(!n.ok){const x=await n.json().catch(()=>null);i("error",(x==null?void 0:x.error)||"Paket ZIP hosting belum tersedia.");return}const r=await n.blob(),u=URL.createObjectURL(r),l=document.createElement("a");l.href=u,l.download=s,document.body.appendChild(l),l.click(),l.remove(),setTimeout(()=>URL.revokeObjectURL(u),4e3),i("success",`File ${s} berhasil diunduh.`)}catch{i("error","Gagal mengunduh file paket hosting.")}finally{De(null)}},B=async()=>{q(!0);try{const[a,s,n]=await Promise.all([b("/api/admin/settings"),b("/api/admin/db-stats"),b("/api/admin/staff-credentials")]);if(a.ok){const r=await a.json();Q(r.namaSekolah||""),Y(r.judulKegiatan||""),Z(r.logoSekolah||""),X(r.antiKecuranganAktif!==!1),ae(r.layarPenuhAktif!==!1),se(!!r.tampilNilai),ne(!!r.autoSubmitExit),le(!!r.sesiModeAktif),K(r.sesiPembagian==="kelas"?"kelas":"otomatis"),D(Array.isArray(r.sesi1Kelas)?r.sesi1Kelas:[]),I(r.sesiKontrolMode==="jadwal"?"jadwal":"manual"),ie(r.sesiAktifManual==="2"||r.sesiAktifManual==="semua"?r.sesiAktifManual:"1"),de(r.sesi1JamMulai||"07:30"),me(r.sesi1JamSelesai||"09:30"),pe(r.sesi2JamMulai||"10:00"),be(r.sesi2JamSelesai||"12:00"),ge(typeof r.antreanMuatDanKirimDetik=="number"?r.antreanMuatDanKirimDetik:10)}if(s.ok){const r=await s.json();ia(r)}if(n.ok){const r=await n.json();fe(r);const u=ke.current;M(l=>l||(u==="admin"?r.adminUsername||"admin":r.karyawanUsername||"guru"))}}catch{i("error","Gagal memuat pengaturan dari server database.")}finally{q(!1)}};t.useEffect(()=>{B(),Ba().then(Ke);const a=Ua(Ke),s=Aa.subscribeDebounced(n=>n.type==="db:config"||n.type==="db:hasil"||n.type==="db:sesi"||n.type==="db:siswa"||n.type==="db:mapel"||n.type==="db:soal",()=>B(),1800);return()=>{s(),a()}},[]);const Re=a=>{ra(a),R(""),H(""),h&&M(a==="admin"?h.adminUsername||"admin":h.karyawanUsername||"guru")},pa=async a=>{a.preventDefault();const s=je.trim(),n=ve.trim(),r=we.trim();if(!s||s.length<3){i("error","Username minimal 3 karakter (huruf/angka/._-).");return}if(n&&n.length<6){i("error","Password baru minimal 6 karakter.");return}if(!r){i("error","Masukkan password admin saat ini untuk mengonfirmasi perubahan akun.");return}Ne(!0);try{const u=await b("/api/admin/staff-credentials",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({target:c,currentAdminPassword:r,newUsername:s,newPassword:n})}),l=await u.json().catch(()=>({}));if(!u.ok||!l.success){i("error",l.error||"Gagal menyimpan perubahan akun.");return}fe(l),R(""),H(""),M(c==="admin"?l.adminUsername:l.karyawanUsername),i("success",l.message||"Kredensial akun berhasil diperbarui.")}catch{i("error","Terjadi kesalahan jaringan saat menyimpan kredensial.")}finally{Ne(!1)}},xa=async a=>{if(a.preventDefault(),!w||!y){i("error","Nama Sekolah dan Judul Kegiatan wajib diisi!");return}try{(await b("/api/admin/settings",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({namaSekolah:w.trim(),judulKegiatan:y.trim(),logoSekolah:L,antiKecuranganAktif:V,layarPenuhAktif:ee,tampilNilai:te,autoSubmitExit:re,sesiModeAktif:E,sesiPembagian:N,sesi1Kelas:S,sesiKontrolMode:C,sesiAktifManual:J,sesi1JamMulai:oe,sesi1JamSelesai:ce,sesi2JamMulai:ue,sesi2JamSelesai:xe,antreanMuatDanKirimDetik:he})})).ok?(i("success","Pengaturan identitas, keamanan & pembagian 2 sesi berhasil disimpan!"),m()):i("error","Gagal menyimpan pengaturan.")}catch{i("error","Terjadi kesalahan jaringan.")}},ba=a=>{var r;const s=(r=a.target.files)==null?void 0:r[0];if(!s)return;if(s.size>1*1024*1024){i("error","Logo terlalu besar! Maksimal ukuran file logo adalah 1 MB.");return}const n=new FileReader;n.onload=()=>{typeof n.result=="string"&&(Z(n.result),i("success","Logo sekolah berhasil diunggah."))},n.readAsDataURL(s)},ha=()=>{O(""),W(""),g(""),P(!0)},ga=async a=>{if(a.preventDefault(),g(""),!F.trim()||!G.trim()){g("Username dan password admin wajib diisi untuk konfirmasi.");return}Pe(!0);try{const s=await b("/api/admin/database/reset",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:F.trim(),password:G.trim()})}),n=await s.json().catch(()=>({}));if(!s.ok||!n.success){g(n.error||"Username atau password admin tidak sesuai!");return}P(!1),O(""),W(""),g(""),i("success",n.message||"Seluruh data database berhasil dihapus."),await B(),m()}catch{g("Terjadi kesalahan jaringan saat mereset database.")}finally{Pe(!1)}},j=(Te||"").trim().replace(/\/+$/,""),fa=La()||j,ka=/:\/\/ais-(pre|dev)-/i.test(j),U=a=>a.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"),He=U(w.trim()||"PORTAL UJIAN CBT SEKOLAH"),ja=U(y.trim()||"Asesmen Berbasis Komputer (CBT Online)"),va=`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --obsidian: #08101f;
      --navy: #0f1e38;
      --royal: #1a3668;
      --gold: #d4a738;
      --gold-soft: #f5e6b8;
      --emerald: #059669;
      --emerald-bright: #10b981;
      --surface: #ffffff;
      --canvas: #f6f8fb;
      --ink: #0f172a;
      --muted: #475569;
      --subtle: #64748b;
      --line: #e2e8f0;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: transparent;
      color: var(--ink);
      padding: 14px;
      -webkit-font-smoothing: antialiased;
      line-height: 1.55;
    }
    .portal-shell {
      max-width: 1020px;
      margin: 0 auto;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 22px;
      overflow: hidden;
      box-shadow: 0 24px 60px -18px rgba(8, 16, 31, 0.16);
    }
    /* Luxury Executive Hero */
    .hero {
      position: relative;
      padding: 34px 36px 36px;
      color: #ffffff;
      background:
        radial-gradient(circle at 88% 12%, rgba(212, 167, 56, 0.18), transparent 36%),
        radial-gradient(circle at 12% 90%, rgba(16, 185, 129, 0.16), transparent 42%),
        linear-gradient(135deg, var(--obsidian) 0%, var(--navy) 55%, var(--royal) 100%);
      overflow: hidden;
    }
    .hero::before {
      content: '';
      position: absolute;
      inset: 0;
      background-image:
        linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px);
      background-size: 32px 32px;
      pointer-events: none;
    }
    .hero-top {
      position: relative;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 24px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      margin-bottom: 26px;
    }
    .brand-kicker {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--gold-soft);
    }
    .live-clock-box {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 10px 16px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.14);
      backdrop-filter: blur(8px);
    }
    .clock-date {
      font-size: 12px;
      color: #cbd5e1;
      text-align: right;
    }
    .clock-time {
      font-family: 'JetBrains Mono', monospace;
      font-size: 20px;
      font-weight: 700;
      color: #ffffff;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.03em;
      white-space: nowrap;
    }
    .clock-zone {
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-weight: 700;
      color: var(--gold-soft);
      margin-left: 4px;
    }
    .hero-main {
      position: relative;
      display: grid;
      grid-template-columns: 1.45fr 1fr;
      gap: 28px;
      align-items: center;
    }
    .hero-title {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: clamp(24px, 3.4vw, 34px);
      font-weight: 800;
      line-height: 1.18;
      letter-spacing: -0.02em;
      color: #ffffff;
      margin-bottom: 10px;
      text-wrap: balance;
    }
    .hero-desc {
      font-size: 14.5px;
      color: #cbd5e1;
      max-width: 54ch;
      margin-bottom: 24px;
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 14px 28px;
      border-radius: 12px;
      background: linear-gradient(135deg, var(--emerald-bright) 0%, var(--emerald) 100%);
      color: #ffffff;
      text-decoration: none;
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.01em;
      border: 1px solid rgba(255, 255, 255, 0.22);
      box-shadow: 0 14px 30px -8px rgba(16, 185, 129, 0.5);
      transition: transform 0.16s ease, box-shadow 0.16s ease;
      white-space: nowrap;
    }
    .btn-primary:hover {
      transform: translateY(-2px);
      box-shadow: 0 18px 36px -8px rgba(16, 185, 129, 0.62);
    }
    .hero-anchors {
      display: flex;
      align-items: center;
      gap: 18px;
      font-size: 13px;
      font-weight: 600;
    }
    .hero-anchors a {
      color: #e2e8f0;
      text-decoration: none;
      border-bottom: 1px solid rgba(226, 232, 240, 0.3);
      padding-bottom: 2px;
      transition: color 0.15s ease, border-color 0.15s ease;
      white-space: nowrap;
    }
    .hero-anchors a:hover {
      color: var(--gold-soft);
      border-color: var(--gold-soft);
    }
    .hero-summary-card {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 16px;
      padding: 20px 22px;
      display: grid;
      gap: 14px;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.09);
      font-size: 13px;
    }
    .summary-row:last-child {
      padding-bottom: 0;
      border-bottom: 0;
    }
    .summary-label { color: #cbd5e1; }
    .summary-val {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-weight: 700;
      color: #ffffff;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    /* Body Sections */
    .section {
      padding: 30px 36px;
      border-top: 1px solid var(--line);
    }
    .section-muted {
      background: var(--canvas);
    }
    .section-head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
      margin-bottom: 20px;
    }
    .section-kicker {
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 4px;
    }
    .section-title {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.015em;
      color: var(--ink);
    }
    .schedule-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .seg-group {
      display: inline-flex;
      background: #e2e8f0;
      padding: 3px;
      border-radius: 10px;
      gap: 2px;
    }
    .seg-btn {
      border: 0;
      background: transparent;
      color: var(--muted);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      padding: 6px 12px;
      border-radius: 8px;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
      white-space: nowrap;
    }
    .seg-btn.active {
      background: #ffffff;
      color: var(--ink);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
    }
    .btn-refresh {
      border: 1px solid var(--line);
      background: #ffffff;
      color: var(--ink);
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      padding: 7px 14px;
      border-radius: 10px;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
      white-space: nowrap;
    }
    .btn-refresh:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }
    .schedule-table-wrap {
      border: 1px solid var(--line);
      border-radius: 14px;
      overflow-x: auto;
      background: #ffffff;
    }
    table.sched-table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      font-size: 13.5px;
    }
    .sched-table th {
      padding: 12px 16px;
      background: #f8fafc;
      border-bottom: 1px solid var(--line);
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--subtle);
      white-space: nowrap;
    }
    .sched-table td {
      padding: 14px 16px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: middle;
      font-variant-numeric: tabular-nums;
    }
    .sched-table tr:last-child td { border-bottom: 0; }
    .mapel-name {
      font-weight: 700;
      color: var(--ink);
    }
    .mono-cell {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12.5px;
      color: var(--muted);
      white-space: nowrap;
    }
    .status-text {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      font-weight: 700;
      white-space: nowrap;
    }
    .status-live { color: #047857; }
    .status-upcoming { color: #b45309; }
    .status-done { color: #64748b; }
    .sched-state {
      padding: 28px 20px;
      text-align: center;
      color: var(--subtle);
      font-size: 13.5px;
    }
    /* Tata Tertib Editorial Grid */
    .rules-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    .rule-item {
      background: #ffffff;
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 18px 20px;
      display: flex;
      gap: 14px;
      align-items: flex-start;
    }
    .rule-num {
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      font-weight: 700;
      color: #1d4ed8;
      background: #eff6ff;
      border: 1px solid #dbeafe;
      width: 34px;
      height: 34px;
      border-radius: 9px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
    }
    .rule-title {
      font-family: 'Plus Jakarta Sans', sans-serif;
      font-size: 14px;
      font-weight: 700;
      color: var(--ink);
      margin-bottom: 4px;
    }
    .rule-body {
      font-size: 13px;
      color: var(--muted);
      line-height: 1.55;
    }
    .portal-footer {
      padding: 18px 36px;
      background: #ffffff;
      border-top: 1px solid var(--line);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12.5px;
      color: var(--subtle);
    }
    .portal-footer strong { color: var(--ink); }
    @media (max-width: 820px) {
      .hero { padding: 26px 20px 28px; }
      .hero-main { grid-template-columns: 1fr; gap: 20px; }
      .section { padding: 24px 20px; }
      .rules-grid { grid-template-columns: 1fr; }
      .portal-footer { padding: 16px 20px; }
      .clock-date { text-align: left; }
    }
    @media (max-width: 520px) {
      .btn-primary { width: 100%; }
      .live-clock-box { width: 100%; justify-content: space-between; }
    }
  </style>
</head>
<body>
  <div class="portal-shell">
    <header class="hero">
      <div class="hero-top">
        <div class="brand-kicker" id="school-kicker">${He}</div>
        <div class="live-clock-box" aria-live="polite">
          <div>
            <div class="clock-date" id="live-date-id">Memuat tanggal...</div>
          </div>
          <div>
            <span class="clock-time" id="live-clock-id">00:00:00</span><span class="clock-zone">WIB</span>
          </div>
        </div>
      </div>

      <div class="hero-main">
        <div>
          <h1 class="hero-title" id="activity-title">${ja}</h1>
          <p class="hero-desc" id="activity-desc">Pastikan perangkat terhubung ke internet stabil dan ikuti tata tertib resmi sebelum memasuki ruang ujian.</p>
          <div class="hero-actions">
            <a class="btn-primary" href="${j}" target="_blank" rel="noopener noreferrer">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
              <span>Masuk Ruang Ujian CBT</span>
            </a>
            <div class="hero-anchors">
              <a href="#jadwal-hari-ini">Jadwal Hari Ini</a>
              <a href="#tata-tertib">Tata Tertib</a>
            </div>
          </div>
        </div>

        <aside class="hero-summary-card" aria-label="Ringkasan Sesi Hari Ini">
          <div class="summary-row">
            <span class="summary-label">Jadwal Hari Ini</span>
            <span class="summary-val" id="summary-total-mapel">Memuat...</span>
          </div>
          <div class="summary-row">
            <span class="summary-label">Sedang Berlangsung</span>
            <span class="summary-val" id="summary-active-mapel">—</span>
          </div>
          <div class="summary-row">
            <span class="summary-label">Keamanan Ujian</span>
            <span class="summary-val">AES-256 &amp; Auto-Save</span>
          </div>
        </aside>
      </div>
    </header>

    <section class="section" id="jadwal-hari-ini">
      <div class="section-head">
        <div>
          <div class="section-kicker">Agenda Pelaksanaan</div>
          <h2 class="section-title">Jadwal Ujian Hari Ini</h2>
        </div>
        <div class="schedule-controls">
          <div class="seg-group" role="tablist" aria-label="Filter Jenjang">
            <button type="button" class="seg-btn active" data-tingkat="all">Semua</button>
${(_.filter(a=>String(a.status||"Aktif").toLowerCase()!=="nonaktif").length>0?_.filter(a=>String(a.status||"Aktif").toLowerCase()!=="nonaktif"):_).map(a=>`            <button type="button" class="seg-btn" data-tingkat="${U(a.id_tingkat)}">${U(a.nama_tingkat)}</button>`).join(`
`)}
          </div>
          <button type="button" class="btn-refresh" id="btn-reload-schedule">Muat Ulang</button>
        </div>
      </div>

      <div class="schedule-table-wrap">
        <div id="schedule-container" class="sched-state">Mengambil jadwal ujian terbaru dari server...</div>
      </div>
    </section>

    <section class="section section-muted" id="tata-tertib">
      <div class="section-head">
        <div>
          <div class="section-kicker">Pedoman Resmi Peserta</div>
          <h2 class="section-title">Tata Tertib Ujian Online</h2>
        </div>
      </div>

      <div class="rules-grid">
        <div class="rule-item">
          <div class="rule-num">01</div>
          <div>
            <h3 class="rule-title">Autentikasi Kartu Peserta</h3>
            <p class="rule-body">Login menggunakan <strong>NIS</strong> dan password resmi yang tertera pada kartu ujian. Periksa nama, NIS, dan kelas sebelum memulai soal.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">02</div>
          <div>
            <h3 class="rule-title">Kesiapan Perangkat &amp; Jadwal</h3>
            <p class="rule-body">Pastikan perangkat memiliki daya baterai cukup, koneksi internet stabil, dan login sesuai jadwal mata pelajaran masing-masing kelas.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">03</div>
          <div>
            <h3 class="rule-title">Wajib Mode Layar Penuh</h3>
            <p class="rule-body">Selama ujian berlangsung, perangkat wajib tetap berada dalam mode layar penuh (fullscreen) menggunakan browser Google Chrome atau Safari terbaru.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">04</div>
          <div>
            <h3 class="rule-title">Larangan Berpindah Tab atau Aplikasi</h3>
            <p class="rule-body">Dilarang berpindah tab, meminimalkan layar, menyalin soal, atau mengambil tangkapan layar. Sistem mencatat pelanggaran secara otomatis.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">05</div>
          <div>
            <h3 class="rule-title">Penyimpanan Lokal &amp; Kirim Jawaban</h3>
            <p class="rule-body">Jawaban tersimpan otomatis di perangkat saat koneksi terganggu dan terenkripsi ke server. Pastikan menekan tombol <strong>Serahkan</strong> hingga muncul konfirmasi selesai.</p>
          </div>
        </div>
        <div class="rule-item">
          <div class="rule-num">06</div>
          <div>
            <h3 class="rule-title">Sanksi &amp; Prosedur Susulan</h3>
            <p class="rule-body">Pelanggaran berulang atau melewati batas maksimal mengunci sesi ujian. Peserta wajib melapor kepada pengawas ruang untuk tindak lanjut.</p>
          </div>
        </div>
      </div>
    </section>

    <footer class="portal-footer">
      <span>Dikelola oleh Panitia Ujian · <strong id="footer-school-name">${He}</strong></span>
      <span>Waktu sinkronisasi otomatis mengikuti zona <strong>WIB (UTC+7)</strong></span>
    </footer>
  </div>

  <script>
    (function () {
      var API_BASE = '${fa}';
      var serverOffsetMs = 0;
      var allSchedules = [];
      var activeTingkat = 'all';

      var hariList = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      var bulanList = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

      function getNowWibParts() {
        var now = new Date(Date.now() + serverOffsetMs);
        var wib = new Date(now.getTime() + 7 * 3600 * 1000);
        return {
          hari: hariList[wib.getUTCDay()],
          tgl: wib.getUTCDate(),
          bulan: bulanList[wib.getUTCMonth()],
          tahun: wib.getUTCFullYear(),
          hh: String(wib.getUTCHours()).padStart(2, '0'),
          mm: String(wib.getUTCMinutes()).padStart(2, '0'),
          ss: String(wib.getUTCSeconds()).padStart(2, '0')
        };
      }

      function tickClock() {
        var p = getNowWibParts();
        var dateEl = document.getElementById('live-date-id');
        var clockEl = document.getElementById('live-clock-id');
        if (dateEl) dateEl.textContent = p.hari + ', ' + p.tgl + ' ' + p.bulan + ' ' + p.tahun;
        if (clockEl) clockEl.textContent = p.hh + ':' + p.mm + ':' + p.ss;
      }

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function extractTime(str) {
        if (!str) return '—';
        var m = String(str).match(/(\\d{2}:\\d{2})/);
        return m ? m[1] : String(str);
      }

      function renderScheduleTable() {
        var container = document.getElementById('schedule-container');
        if (!container) return;

        var filtered = allSchedules.filter(function (item) {
          return activeTingkat === 'all' || String(item.tingkat) === String(activeTingkat);
        });

        if (filtered.length === 0) {
          container.className = 'sched-state';
          container.textContent = activeTingkat === 'all'
            ? 'Belum ada jadwal ujian yang dijadwalkan untuk hari ini.'
            : 'Tidak ada jadwal ujian hari ini untuk Kelas ' + activeTingkat + '.';
          return;
        }

        var rowsHtml = filtered.map(function (item) {
          var mulai = extractTime(item.jadwal);
          var selesai = extractTime(item.jadwalSelesai);
          var rentang = item.jadwal ? (selesai !== '—' ? mulai + ' – ' + selesai + ' WIB' : mulai + ' WIB') : 'Sesuai Pengawas';
          var statusCls = item.status === 'berlangsung' ? 'status-live' : (item.status === 'akan_datang' ? 'status-upcoming' : 'status-done');
          var statusLabel = item.status === 'berlangsung' ? 'Sedang Berlangsung' : (item.status === 'akan_datang' ? 'Belum Dimulai' : 'Selesai');

          return '<tr>' +
            '<td class="mapel-name">' + escapeHtml(item.nama) + '</td>' +
            '<td class="mono-cell">Kelas ' + escapeHtml(item.tingkat) + '</td>' +
            '<td class="mono-cell">' + escapeHtml(rentang) + '</td>' +
            '<td class="mono-cell">' + escapeHtml(item.durasi) + ' Menit</td>' +
            '<td><span class="status-text ' + statusCls + '">' + statusLabel + '</span></td>' +
          '</tr>';
        }).join('');

        container.className = '';
        container.innerHTML =
          '<table class="sched-table">' +
            '<thead><tr><th>Mata Pelajaran</th><th>Jenjang</th><th>Waktu (WIB)</th><th>Durasi</th><th>Status</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>';
      }

      function loadTodaySchedule() {
        var container = document.getElementById('schedule-container');
        if (container && allSchedules.length === 0) {
          container.className = 'sched-state';
          container.textContent = 'Mengambil jadwal ujian terbaru dari server...';
        }
        fetch(API_BASE + '/api/public/today-schedule', { cache: 'no-store' })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (data) {
            if (data.serverTimeIso) {
              var srvMs = Date.parse(data.serverTimeIso);
              if (!isNaN(srvMs)) serverOffsetMs = srvMs - Date.now();
            }
            if (data.namaSekolah) {
              var sk = document.getElementById('school-kicker');
              var fs = document.getElementById('footer-school-name');
              if (sk) sk.textContent = data.namaSekolah;
              if (fs) fs.textContent = data.namaSekolah;
            }
            if (data.judulKegiatan) {
              var at = document.getElementById('activity-title');
              if (at) at.textContent = data.judulKegiatan;
            }
            allSchedules = Array.isArray(data.schedules) ? data.schedules : [];
            var activeCount = allSchedules.filter(function (s) { return s.status === 'berlangsung'; }).length;
            var totalEl = document.getElementById('summary-total-mapel');
            var activeEl = document.getElementById('summary-active-mapel');
            if (totalEl) totalEl.textContent = allSchedules.length + ' Mata Pelajaran';
            if (activeEl) activeEl.textContent = activeCount + ' Aktif';
            tickClock();
            renderScheduleTable();
          })
          .catch(function () {
            var totalEl = document.getElementById('summary-total-mapel');
            var activeEl = document.getElementById('summary-active-mapel');
            if (totalEl) totalEl.textContent = 'Cek di Ruang CBT';
            if (activeEl) activeEl.textContent = 'Terhubung ke Portal';
            if (container) {
              container.className = 'sched-state';
              container.textContent = 'Jadwal langsung dapat dilihat setelah masuk ke Ruang Ujian CBT atau klik Muat Ulang.';
            }
          });
      }

      var filterBtns = document.querySelectorAll('.seg-btn[data-tingkat]');
      filterBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          activeTingkat = btn.getAttribute('data-tingkat') || 'all';
          filterBtns.forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          renderScheduleTable();
        });
      });

      var reloadBtn = document.getElementById('btn-reload-schedule');
      if (reloadBtn) reloadBtn.addEventListener('click', loadTodaySchedule);

      tickClock();
      setInterval(tickClock, 1000);
      loadTodaySchedule();
      setInterval(loadTodaySchedule, 60000);
    })();
  <\/script>
</body>
</html>`,wa=`<div style="width: 100%; max-width: 100%; overflow: hidden; border-radius: 14px; border: 1px solid #cbd5e1; background: #f8fafc;">
  <iframe
    src="${j}"
    title="Aplikasi CBT Ujian Online"
    style="width: 100%; height: 85vh; min-height: 760px; border: 0; display: block;"
    allow="fullscreen *; autoplay; clipboard-read; clipboard-write"
    allowfullscreen
    loading="lazy"
    referrerpolicy="strict-origin-when-cross-origin"
  ></iframe>
</div>`,$e=k==="portal"?va:wa,ze=async(a,s)=>{try{await navigator.clipboard.writeText(a),s==="url"?(Ue(!0),setTimeout(()=>Ue(!1),2e3),i("success","URL Aplikasi berhasil disalin ke clipboard!")):(Le(!0),setTimeout(()=>Le(!1),2e3),i("success","Kode Embed Google Sites berhasil disalin ke clipboard!"))}catch{i("error","Gagal menyalin otomatis. Silakan blok teks lalu tekan Ctrl+C.")}};return e.jsxs("div",{className:"space-y-6",children:[e.jsxs("div",{children:[e.jsx("h2",{className:"text-2xl font-bold text-slate-800 font-display",children:"Pengaturan Sekolah & Ujian"}),e.jsx("p",{className:"text-sm text-slate-500",children:"Sesuaikan identitas instansi, unggah logo sekolah, dan atur kebijakan keamanan ujian pada sistem."})]}),e.jsxs("div",{className:"grid grid-cols-1 xl:grid-cols-12 gap-6 items-start",children:[e.jsxs("div",{className:"xl:col-span-7 space-y-6",children:[e.jsxs("div",{className:"bg-white rounded-xl shadow-sm border border-slate-100 p-6 space-y-4",children:[e.jsxs("h3",{className:"text-base font-bold text-slate-800 font-display flex items-center gap-2 border-b border-slate-100 pb-2.5",children:[e.jsx(Ea,{className:"w-5 h-5 text-blue-600"}),e.jsx("span",{children:"Identitas & Kebijakan Ujian"})]}),e.jsxs("form",{onSubmit:xa,className:"space-y-4",children:[e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-semibold text-slate-600 uppercase mb-1",children:"Nama Instansi / Sekolah"}),e.jsx("input",{id:"settings-school-name",type:"text",placeholder:"SMK NEGERI INDONESIA JAYA",value:w,onChange:a=>Q(a.target.value),className:"w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm font-semibold",required:!0})]}),e.jsxs("div",{children:[e.jsx("label",{className:"block text-xs font-semibold text-slate-600 uppercase mb-1",children:"Judul Agenda Kegiatan Ujian"}),e.jsx("input",{id:"settings-activity-title",type:"text",placeholder:"ASESMEN SUMATIF AKHIR SEMESTER BERBASIS CBT",value:y,onChange:a=>Y(a.target.value),className:"w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-blue-500 text-sm font-semibold text-slate-700",required:!0})]}),e.jsxs("div",{className:"flex gap-4 items-center bg-slate-50 p-4 rounded-lg border border-slate-100",children:[e.jsx("div",{className:"w-16 h-16 rounded-lg bg-white border border-slate-200 shrink-0 flex items-center justify-center overflow-hidden p-1",children:L?e.jsx("img",{src:L,alt:"Logo Sekolah",className:"w-full h-full object-contain"}):e.jsx("span",{className:"text-[10px] text-slate-300 font-semibold text-center",children:"No Logo"})}),e.jsxs("div",{children:[e.jsx("span",{className:"block text-xs font-bold text-slate-700",children:"Logo Instansi Sekolah"}),e.jsx("p",{className:"text-[10px] text-slate-400 mb-2",children:"Unggah file logo PNG/JPG (Maksimal 1MB, rasio ideal 1:1)."}),e.jsxs("button",{id:"btn-upload-logo",type:"button",onClick:()=>{var a;return(a=Ie.current)==null?void 0:a.click()},className:"flex items-center gap-1.5 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 px-3 py-1.5 rounded-md transition cursor-pointer",children:[e.jsx(Ka,{className:"w-3.5 h-3.5 text-slate-400"}),e.jsx("span",{children:"Pilih Berkas Logo"})]}),e.jsx("input",{id:"settings-logo-file",type:"file",ref:Ie,accept:"image/*",onChange:ba,className:"hidden"})]})]}),e.jsx("div",{className:"bg-red-50/50 rounded-lg p-4 border border-red-100/80 space-y-2",children:e.jsxs("div",{className:"flex justify-between items-center",children:[e.jsxs("div",{children:[e.jsx("span",{className:"block text-xs font-bold text-red-700 uppercase",children:"Anti-Kecurangan Tingkat Tinggi"}),e.jsx("p",{className:"text-[10px] text-slate-500",children:"Mendeteksi siswa yang berpindah tab/jendela saat ujian berlangsung."})]}),e.jsxs("label",{className:"relative inline-flex items-center cursor-pointer select-none",children:[e.jsx("input",{id:"settings-anti-cheat-toggle",type:"checkbox",checked:V,onChange:a=>X(a.target.checked),className:"sr-only peer"}),e.jsx("div",{className:"w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-red-600"})]})]})}),e.jsx("div",{className:"bg-blue-50/50 rounded-lg p-4 border border-blue-100/80 space-y-2",children:e.jsxs("div",{className:"flex justify-between items-center",children:[e.jsxs("div",{children:[e.jsx("span",{className:"block text-xs font-bold text-blue-700 uppercase",children:"Wajibkan Layar Penuh (Fullscreen)"}),e.jsx("p",{className:"text-[10px] text-slate-500",children:"Meminta browser siswa masuk ke mode layar penuh saat ujian dimulai."})]}),e.jsxs("label",{className:"relative inline-flex items-center cursor-pointer select-none",children:[e.jsx("input",{id:"settings-fullscreen-toggle",type:"checkbox",checked:ee,onChange:a=>ae(a.target.checked),className:"sr-only peer"}),e.jsx("div",{className:"w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"})]})]})}),e.jsxs("div",{className:"bg-slate-50 rounded-lg p-4 border border-slate-200 flex justify-between items-center gap-4",children:[e.jsxs("div",{children:[e.jsx("span",{className:"block text-xs font-bold text-slate-700 uppercase",children:"Tampilkan Nilai Setelah Ujian"}),e.jsx("p",{className:"text-[10px] text-slate-500",children:"Menampilkan ringkasan skor otomatis kepada siswa setelah menyerahkan jawaban."})]}),e.jsxs("label",{className:"relative inline-flex items-center cursor-pointer select-none shrink-0",children:[e.jsx("input",{id:"settings-tampil-nilai-toggle",type:"checkbox",checked:te,onChange:a=>se(a.target.checked),className:"sr-only peer"}),e.jsx("div",{className:"w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"})]})]}),e.jsxs("div",{className:"bg-amber-50/70 rounded-lg p-4 border border-amber-200/80 flex justify-between items-center gap-4",children:[e.jsxs("div",{children:[e.jsx("span",{className:"block text-xs font-bold text-amber-800 uppercase",children:"Auto-Submit Saat Keluar Tab / Minimize"}),e.jsx("p",{className:"text-[10px] text-slate-600 leading-relaxed mt-0.5",children:"Jika diaktifkan, siswa yang berpindah tab atau meminimalkan jendela langsung disubmit otomatis dengan jawaban yang sudah diisi (tetap memperoleh nilai) dan kembali ke halaman identitas siswa."})]}),e.jsxs("label",{className:"relative inline-flex items-center cursor-pointer select-none shrink-0",children:[e.jsx("input",{id:"settings-auto-submit-exit-toggle",type:"checkbox",checked:re,onChange:a=>ne(a.target.checked),className:"sr-only peer"}),e.jsx("div",{className:"w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-600"})]})]}),e.jsxs("div",{className:"bg-indigo-50/50 rounded-xl p-4 border border-indigo-200/80 space-y-4",children:[e.jsxs("div",{className:"flex justify-between items-center gap-4",children:[e.jsxs("div",{className:"flex items-start gap-2.5",children:[e.jsx("div",{className:"w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5",children:e.jsx(Da,{className:"w-4 h-4"})}),e.jsxs("div",{children:[e.jsx("span",{className:"block text-xs font-bold text-indigo-900 uppercase",children:"Pengaturan 2 Sesi (Login, Muat Soal & Kirim Jawaban)"}),e.jsx("p",{className:"text-[11px] text-slate-600 leading-relaxed mt-0.5",children:"Membagi 1.000 siswa menjadi Sesi 1 dan Sesi 2 saat login & muat soal, serta menyebar antrean pengiriman jawaban agar server hosting 5 GB tetap ringan."})]})]}),e.jsxs("label",{className:"relative inline-flex items-center cursor-pointer select-none shrink-0",children:[e.jsx("input",{id:"settings-2sesi-toggle",type:"checkbox",checked:E,onChange:a=>le(a.target.checked),className:"sr-only peer"}),e.jsx("div",{className:"w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"})]})]}),E&&e.jsxs("div",{className:"space-y-4 pt-3 border-t border-indigo-200/70",children:[e.jsxs("div",{className:"space-y-2",children:[e.jsx("label",{className:"block text-[11px] font-bold text-slate-700 uppercase",children:"1. Cara Pembagian Peserta (Sesi 1 & Sesi 2)"}),e.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-2",children:[e.jsxs("button",{type:"button",onClick:()=>K("otomatis"),className:`px-3 py-2 rounded-lg border text-left text-xs transition cursor-pointer ${N==="otomatis"?"bg-white border-indigo-600 text-indigo-900 font-bold shadow-xs":"bg-white/60 border-slate-200 text-slate-600 hover:bg-white"}`,children:["Otomatis 50:50 per Kelas",e.jsx("span",{className:"block text-[10px] font-normal text-slate-500 mt-0.5",children:"Separuh kelas awal Sesi 1, separuh akhir Sesi 2"})]}),e.jsxs("button",{type:"button",onClick:()=>K("kelas"),className:`px-3 py-2 rounded-lg border text-left text-xs transition cursor-pointer ${N==="kelas"?"bg-white border-indigo-600 text-indigo-900 font-bold shadow-xs":"bg-white/60 border-slate-200 text-slate-600 hover:bg-white"}`,children:["Pilih Manual Kelas Sesi 1",e.jsx("span",{className:"block text-[10px] font-normal text-slate-500 mt-0.5",children:"Tentukan kelas Sesi 1, sisanya otomatis Sesi 2"})]})]}),N==="kelas"&&e.jsxs("div",{className:"bg-white rounded-lg border border-indigo-100 p-3 space-y-2",children:[e.jsxs("div",{className:"flex items-center justify-between text-[11px]",children:[e.jsxs("span",{className:"font-semibold text-slate-700",children:["Klik kelas yang masuk ",e.jsx("strong",{children:"Sesi 1"})," (",S.length," dipilih):"]}),S.length>0&&e.jsx("button",{type:"button",onClick:()=>D([]),className:"text-[10px] font-bold text-red-600 hover:underline cursor-pointer",children:"Reset Pilihan"})]}),o!=null&&o.availableClasses&&o.availableClasses.length>0?e.jsx("div",{className:"flex flex-wrap gap-1.5 max-h-36 overflow-y-auto",children:o.availableClasses.map(a=>{const s=S.some(n=>n.toLowerCase()===a.toLowerCase());return e.jsxs("button",{type:"button",onClick:()=>D(n=>s?n.filter(r=>r.toLowerCase()!==a.toLowerCase()):[...n,a]),className:`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${s?"bg-indigo-600 border-indigo-600 text-white":"bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"}`,children:[a," ",s?"(S1)":"(S2)"]},a)})}):e.jsx("p",{className:"text-[11px] text-slate-400",children:"Daftar kelas akan muncul otomatis setelah data siswa diimpor."})]})]}),e.jsxs("div",{className:"space-y-2",children:[e.jsx("label",{className:"block text-[11px] font-bold text-slate-700 uppercase",children:"2. Kontrol Buka Sesi (Login & Muat Soal)"}),e.jsxs("div",{className:"inline-flex bg-white p-1 rounded-lg border border-slate-200 w-full sm:w-auto",children:[e.jsx("button",{type:"button",onClick:()=>I("manual"),className:`flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${C==="manual"?"bg-indigo-600 text-white shadow-xs":"text-slate-600 hover:text-slate-900"}`,children:"Kontrol Manual Proktor"}),e.jsx("button",{type:"button",onClick:()=>I("jadwal"),className:`flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${C==="jadwal"?"bg-indigo-600 text-white shadow-xs":"text-slate-600 hover:text-slate-900"}`,children:"Jadwal Jam Otomatis (WIB)"})]}),C==="manual"?e.jsx("div",{className:"grid grid-cols-3 gap-2",children:[{val:"1",label:"Buka Sesi 1",sub:"Sesi 2 ditahan"},{val:"2",label:"Buka Sesi 2",sub:"Sesi 1 selesai"},{val:"semua",label:"Buka Sesi 1 & 2",sub:"Semua boleh masuk"}].map(a=>e.jsxs("button",{type:"button",onClick:()=>ie(a.val),className:`p-2.5 rounded-lg border text-center transition cursor-pointer ${J===a.val?"bg-emerald-600 border-emerald-600 text-white shadow-xs":"bg-white border-slate-200 text-slate-700 hover:border-indigo-300"}`,children:[e.jsx("span",{className:"block text-xs font-bold",children:a.label}),e.jsx("span",{className:`block text-[10px] mt-0.5 ${J===a.val?"text-emerald-100":"text-slate-400"}`,children:a.sub})]},a.val))}):e.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white rounded-lg border border-indigo-100 p-3",children:[e.jsxs("div",{className:"space-y-1.5",children:[e.jsxs("span",{className:"text-[11px] font-bold text-indigo-800 flex items-center gap-1",children:[e.jsx(We,{className:"w-3.5 h-3.5"}),"Jam Login & Muat Soal Sesi 1 (WIB)"]}),e.jsxs("div",{className:"flex items-center gap-2",children:[e.jsx("input",{type:"time",value:oe,onChange:a=>de(a.target.value),className:"flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"}),e.jsx("span",{className:"text-xs text-slate-400",children:"s/d"}),e.jsx("input",{type:"time",value:ce,onChange:a=>me(a.target.value),className:"flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"})]})]}),e.jsxs("div",{className:"space-y-1.5",children:[e.jsxs("span",{className:"text-[11px] font-bold text-indigo-800 flex items-center gap-1",children:[e.jsx(We,{className:"w-3.5 h-3.5"}),"Jam Login & Muat Soal Sesi 2 (WIB)"]}),e.jsxs("div",{className:"flex items-center gap-2",children:[e.jsx("input",{type:"time",value:ue,onChange:a=>pe(a.target.value),className:"flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"}),e.jsx("span",{className:"text-xs text-slate-400",children:"s/d"}),e.jsx("input",{type:"time",value:xe,onChange:a=>be(a.target.value),className:"flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-mono"})]})]})]})]}),e.jsxs("div",{className:"bg-white rounded-lg border border-indigo-100 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3",children:[e.jsxs("div",{children:[e.jsx("label",{htmlFor:"settings-antrean-detik",className:"block text-[11px] font-bold text-slate-700 uppercase",children:"3. Sebaran Gelombang Muat Soal & Kirim Jawaban"}),e.jsx("p",{className:"text-[10px] text-slate-500 mt-0.5 leading-relaxed",children:"Menyebar klik Mulai Kerjakan & Serahkan Jawaban ke dalam 2 gelombang jeda pendek agar CPU/RAM hosting tidak macet."})]}),e.jsxs("select",{id:"settings-antrean-detik",value:he,onChange:a=>ge(Number(a.target.value)),className:"px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-800 bg-slate-50 shrink-0 cursor-pointer",children:[e.jsx("option",{value:0,children:"0 detik (Langsung)"}),e.jsx("option",{value:5,children:"Sebar 5 detik"}),e.jsx("option",{value:10,children:"Sebar 10 detik (Disarankan)"}),e.jsx("option",{value:15,children:"Sebar 15 detik"}),e.jsx("option",{value:20,children:"Sebar 20 detik"}),e.jsx("option",{value:30,children:"Sebar 30 detik"})]})]})]})]}),e.jsx("div",{className:"pt-4 border-t border-slate-100 flex justify-end",children:e.jsxs("button",{id:"btn-save-branding",type:"submit",className:"flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2.5 rounded-xl shadow-xs transition-all duration-150 text-sm cursor-pointer",children:[e.jsx(_e,{className:"w-4 h-4"}),e.jsx("span",{children:"Simpan Pengaturan"})]})})]})]}),e.jsxs("div",{className:"bg-white rounded-2xl shadow-xs border border-slate-200/90 p-6 space-y-5",children:[e.jsxs("div",{className:"flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3",children:[e.jsxs("div",{className:"flex items-center gap-2.5",children:[e.jsx("div",{className:"w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0",children:e.jsx(Ia,{className:"w-4.5 h-4.5"})}),e.jsxs("div",{children:[e.jsx("h3",{className:"text-base font-bold text-slate-900 font-display leading-tight",children:"Ubah Akun Admin & Karyawan"}),e.jsx("p",{className:"text-[11px] text-slate-500 mt-0.5",children:"Perbarui username dan password masuk untuk Proktor Admin maupun Karyawan/Guru"})]})]}),e.jsxs("div",{className:"inline-flex bg-slate-100 p-1 rounded-xl shrink-0",children:[e.jsx("button",{id:"btn-tab-cred-admin",type:"button",onClick:()=>Re("admin"),className:`px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${c==="admin"?"bg-white text-slate-900 shadow-xs":"text-slate-500 hover:text-slate-800"}`,children:"Akun Admin"}),e.jsx("button",{id:"btn-tab-cred-karyawan",type:"button",onClick:()=>Re("karyawan"),className:`px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${c==="karyawan"?"bg-white text-slate-900 shadow-xs":"text-slate-500 hover:text-slate-800"}`,children:"Akun Karyawan"})]})]}),e.jsx(Za,{mode:"wait",children:e.jsxs(Ge.form,{initial:{opacity:0,y:6},animate:{opacity:1,y:0},exit:{opacity:0,y:-4},transition:{duration:.16,ease:[.16,1,.3,1]},onSubmit:pa,className:"space-y-4",children:[e.jsxs("div",{className:"flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs",children:[e.jsx("span",{className:"text-slate-600 font-medium",children:c==="admin"?"Username Admin Aktif:":"Username Karyawan / Guru Aktif:"}),e.jsx("span",{className:"font-mono font-bold text-slate-900",children:h?c==="admin"?h.adminUsername:h.karyawanUsername:"—"})]}),e.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-4",children:[e.jsxs("div",{children:[e.jsxs("label",{htmlFor:"staff-cred-username",className:"block text-xs font-semibold text-slate-600 uppercase mb-1",children:["Username ",c==="admin"?"Admin":"Karyawan"," Baru"]}),e.jsxs("div",{className:"relative",children:[e.jsx(qe,{className:"w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none"}),e.jsx("input",{id:"staff-cred-username",type:"text",required:!0,minLength:3,maxLength:50,value:je,onChange:a=>M(a.target.value),placeholder:c==="admin"?"Misal: admin":"Misal: guru",className:"w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm font-semibold text-slate-800 transition-all duration-150"})]})]}),e.jsxs("div",{children:[e.jsx("label",{htmlFor:"staff-cred-new-password",className:"block text-xs font-semibold text-slate-600 uppercase mb-1",children:"Password Baru (Opsional)"}),e.jsxs("div",{className:"relative",children:[e.jsx(Qe,{className:"w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none"}),e.jsx("input",{id:"staff-cred-new-password",type:$?"text":"password",minLength:6,maxLength:100,value:ve,onChange:a=>R(a.target.value),placeholder:"Kosongkan jika tetap sama",className:"w-full pl-9 pr-9 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm font-mono text-slate-800 transition-all duration-150"}),e.jsx("button",{type:"button",onClick:()=>na(a=>!a),className:"absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer","aria-label":$?"Sembunyikan password baru":"Tampilkan password baru",children:$?e.jsx(Ye,{className:"w-4 h-4"}):e.jsx(Ze,{className:"w-4 h-4"})})]})]})]}),e.jsxs("div",{children:[e.jsxs("label",{htmlFor:"staff-cred-current-password",className:"block text-xs font-semibold text-slate-600 uppercase mb-1",children:["Konfirmasi Password Admin Saat Ini ",e.jsx("span",{className:"text-red-500",children:"*"})]}),e.jsxs("div",{className:"relative",children:[e.jsx(Ja,{className:"w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none"}),e.jsx("input",{id:"staff-cred-current-password",type:z?"text":"password",required:!0,value:we,onChange:a=>H(a.target.value),placeholder:"Masukkan password admin aktif untuk menyimpan perubahan",className:"w-full pl-9 pr-9 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 text-sm font-mono text-slate-800 transition-all duration-150"}),e.jsx("button",{type:"button",onClick:()=>la(a=>!a),className:"absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer","aria-label":z?"Sembunyikan konfirmasi password":"Tampilkan konfirmasi password",children:z?e.jsx(Ye,{className:"w-4 h-4"}):e.jsx(Ze,{className:"w-4 h-4"})})]}),e.jsx("p",{className:"text-[11px] text-slate-400 mt-1",children:"Password disimpan terenkripsi menggunakan scrypt dan langsung berlaku pada login berikutnya."})]}),e.jsx("div",{className:"pt-2 border-t border-slate-100 flex justify-end",children:e.jsxs("button",{id:"btn-save-staff-credentials",type:"submit",disabled:ye,className:"flex items-center gap-1.5 bg-slate-900 hover:bg-blue-600 disabled:opacity-60 text-white font-semibold px-5 py-2.5 rounded-xl shadow-xs transition-all duration-150 text-xs cursor-pointer",children:[e.jsx(_e,{className:"w-4 h-4"}),e.jsx("span",{children:ye?"Menyimpan...":c==="admin"?"Simpan Akun Admin":"Simpan Akun Karyawan"})]})})]},c)})]})]}),e.jsxs("div",{className:"xl:col-span-5 space-y-6",children:[e.jsxs("div",{className:"bg-white rounded-2xl shadow-xs border border-slate-200/90 p-6 space-y-5",children:[e.jsxs("div",{className:"flex justify-between items-center border-b border-slate-100 pb-3",children:[e.jsxs("div",{className:"flex items-center gap-2.5",children:[e.jsx(Ra,{className:"w-5 h-5 text-emerald-600"}),e.jsxs("div",{children:[e.jsx("h3",{className:"text-base font-bold text-slate-800 font-display",children:"Status & Statistik Basis Data"}),e.jsx("p",{className:"text-[11px] text-slate-400",children:"Statistik entitas, penggunaan memori & kapasitas hosting"})]})]}),e.jsx("button",{type:"button",onClick:B,className:"p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-blue-600 hover:bg-slate-50 transition-colors duration-150 cursor-pointer",title:"Muat Ulang Statistik Database",children:e.jsx(A,{className:`w-4 h-4 ${sa?"animate-spin text-blue-600":""}`})})]}),e.jsxs("div",{className:"grid grid-cols-2 gap-3 tabular-nums",children:[e.jsxs("div",{className:"p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70",children:[e.jsxs("div",{className:"flex items-center gap-2 text-blue-600 mb-1",children:[e.jsx(Ha,{className:"w-4 h-4"}),e.jsx("span",{className:"text-[10px] font-bold uppercase text-slate-500",children:"Data Siswa"})]}),e.jsx("span",{className:"text-xl font-black text-slate-800 font-display",children:o?o.siswa.toLocaleString("id-ID"):"—"})]}),e.jsxs("div",{className:"p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70",children:[e.jsxs("div",{className:"flex items-center gap-2 text-indigo-600 mb-1",children:[e.jsx($a,{className:"w-4 h-4"}),e.jsx("span",{className:"text-[10px] font-bold uppercase text-slate-500",children:"Mata Pelajaran"})]}),e.jsx("span",{className:"text-xl font-black text-slate-800 font-display",children:o?o.mapel.toLocaleString("id-ID"):"—"})]}),e.jsxs("div",{className:"p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70",children:[e.jsxs("div",{className:"flex items-center gap-2 text-amber-600 mb-1",children:[e.jsx(za,{className:"w-4 h-4"}),e.jsx("span",{className:"text-[10px] font-bold uppercase text-slate-500",children:"Butir Soal"})]}),e.jsx("span",{className:"text-xl font-black text-slate-800 font-display",children:o?o.soal.toLocaleString("id-ID"):"—"})]}),e.jsxs("div",{className:"p-3.5 rounded-xl bg-slate-50/90 border border-slate-200/70",children:[e.jsxs("div",{className:"flex items-center gap-2 text-emerald-600 mb-1",children:[e.jsx(Fa,{className:"w-4 h-4"}),e.jsx("span",{className:"text-[10px] font-bold uppercase text-slate-500",children:"Hasil Tersimpan"})]}),e.jsx("span",{className:"text-xl font-black text-slate-800 font-display",children:o?o.hasil.toLocaleString("id-ID"):"—"})]})]}),e.jsxs("div",{className:"px-4 py-3 rounded-xl bg-blue-50/70 border border-blue-100 flex items-center justify-between",children:[e.jsxs("div",{className:"flex items-center gap-2.5",children:[e.jsx(Oa,{className:"w-4 h-4 text-blue-600"}),e.jsx("span",{className:"text-xs font-semibold text-blue-900",children:"Sesi Ujian Tercatat"})]}),e.jsx("span",{className:"text-sm font-black text-blue-700 font-mono tabular-nums",children:o?o.sesiAktif.toLocaleString("id-ID"):"—"})]}),(o==null?void 0:o.memory)&&(()=>{const a=o.memory,s=oa==="database",n=s?a.dbUsedBytes:a.storageUsedBytes,r=s?a.dbQuotaBytes:a.storageQuotaBytes,u=s?a.dbRemainingBytes:a.storageRemainingBytes,l=s?a.dbPercentUsed:a.storagePercentUsed,x=46,Fe=2*Math.PI*x,ya=(n>0?Math.max(1.5,l):0)/100*Fe,Na=l>=85?"#dc2626":l>=65?"#d97706":s?"#2563eb":"#059669",Oe=Math.max(1,a.tables.reduce((d,v)=>d+v.bytes,0));return e.jsxs("div",{className:"pt-3 border-t border-slate-100 space-y-4",children:[e.jsxs("div",{className:"flex flex-wrap items-center justify-between gap-2",children:[e.jsxs("div",{className:"flex items-center gap-1.5",children:[e.jsx(Ga,{className:"w-4 h-4 text-blue-600"}),e.jsx("span",{className:"text-xs font-bold text-slate-800 uppercase tracking-wide",children:"Kapasitas & Memori Terpakai"})]}),e.jsxs("div",{className:"inline-flex bg-slate-100 p-0.5 rounded-lg",children:[e.jsxs("button",{type:"button",onClick:()=>Se("database"),className:`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all duration-150 cursor-pointer ${s?"bg-white text-blue-700 shadow-xs":"text-slate-500 hover:text-slate-800"}`,children:["Database (",p(a.dbQuotaBytes),")"]}),e.jsxs("button",{type:"button",onClick:()=>Se("storage"),className:`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all duration-150 cursor-pointer ${s?"text-slate-500 hover:text-slate-800":"bg-white text-emerald-700 shadow-xs"}`,children:["Total Hosting (",p(a.storageQuotaBytes),")"]})]})]}),e.jsxs("div",{className:"bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-5 tabular-nums",children:[e.jsxs("div",{className:"relative w-32 h-32 shrink-0 flex items-center justify-center",children:[e.jsxs("svg",{viewBox:"0 0 120 120",className:"w-full h-full -rotate-90",children:[e.jsx("circle",{cx:"60",cy:"60",r:x,fill:"none",stroke:"#e2e8f0",strokeWidth:"12"}),e.jsx("circle",{cx:"60",cy:"60",r:x,fill:"none",stroke:Na,strokeWidth:"12",strokeDasharray:`${ya} ${Fe}`,strokeDashoffset:0,strokeLinecap:"round",className:"transition-all duration-500"})]}),e.jsxs("div",{className:"absolute inset-0 flex flex-col items-center justify-center text-center",children:[e.jsx("span",{className:"text-lg font-black text-slate-900 font-display leading-none",children:l<.01&&n>0?"<0.01%":`${l}%`}),e.jsx("span",{className:"text-[10px] font-semibold text-slate-400 mt-1",children:s?"DB MySQL":"Hosting Terpakai"})]})]}),e.jsxs("div",{className:"flex-1 w-full space-y-2.5 text-xs",children:[e.jsxs("div",{className:"flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-200/80",children:[e.jsxs("div",{className:"flex items-center gap-2",children:[e.jsx("span",{className:`w-2.5 h-2.5 rounded-xs shrink-0 ${l>=85?"bg-red-600":l>=65?"bg-amber-600":s?"bg-blue-600":"bg-emerald-600"}`}),e.jsx("span",{className:"font-semibold text-slate-600",children:"Sudah Terpakai"})]}),e.jsx("span",{className:"font-bold text-slate-900 font-mono",children:p(n)})]}),e.jsxs("div",{className:"flex items-center justify-between p-2.5 rounded-xl bg-white border border-slate-200/80",children:[e.jsxs("div",{className:"flex items-center gap-2",children:[e.jsx("span",{className:"w-2.5 h-2.5 rounded-xs bg-slate-300 shrink-0"}),e.jsx("span",{className:"font-semibold text-slate-600",children:"Belum Terpakai"})]}),e.jsx("span",{className:"font-bold text-emerald-700 font-mono",children:p(u)})]}),e.jsxs("div",{className:"flex items-center justify-between px-1 text-[11px] text-slate-500",children:[e.jsx("span",{children:s?"Kuota Disk Hosting":`File Web & Esai (${a.storageFileCount} berkas)`}),e.jsx("span",{className:"font-mono font-semibold text-slate-700",children:p(r)})]})]})]}),e.jsxs("div",{className:"space-y-2.5",children:[e.jsxs("div",{className:"flex items-center justify-between text-[11px]",children:[e.jsx("span",{className:"font-bold text-slate-700 uppercase tracking-wide",children:"Rincian Memori per Tabel"}),e.jsxs("span",{className:"font-mono text-slate-400 tabular-nums",children:["Total ",p(a.dbUsedBytes)]})]}),e.jsx("div",{className:"space-y-2 tabular-nums",children:a.tables.map(d=>{const v=Math.round(d.bytes/Oe*100),Sa=d.bytes>0?Math.max(6,Math.round(d.bytes/Oe*200)):0,Ca=da===d.key;return e.jsxs("div",{onMouseEnter:()=>Ce(d.key),onMouseLeave:()=>Ce(null),className:`p-2.5 rounded-xl border transition-colors duration-150 ${Ca?"border-blue-300 bg-blue-50/30":"border-slate-100 bg-slate-50/60"}`,children:[e.jsxs("div",{className:"flex items-center justify-between gap-2 text-xs mb-1.5",children:[e.jsxs("div",{className:"flex items-center gap-2 min-w-0",children:[e.jsx("span",{className:"font-semibold text-slate-800 truncate",children:d.label}),e.jsxs("span",{className:"text-[10px] font-mono text-slate-400 shrink-0",children:["(",d.rows.toLocaleString("id-ID")," baris)"]})]}),e.jsxs("div",{className:"flex items-center gap-2 shrink-0 font-mono text-[11px]",children:[e.jsx("span",{className:"font-bold text-slate-800",children:p(d.bytes)}),e.jsxs("span",{className:"text-slate-400 w-9 text-right",children:[v,"%"]})]})]}),e.jsxs("svg",{viewBox:"0 0 200 6",className:"w-full h-1.5 block",preserveAspectRatio:"none",children:[e.jsx("rect",{x:"0",y:"0",width:"200",height:"6",rx:"3",fill:"#e2e8f0"}),e.jsx("rect",{x:"0",y:"0",width:Sa,height:"6",rx:"3",fill:d.color})]})]},d.key)})})]}),e.jsxs("div",{className:"rounded-xl bg-slate-900 text-slate-200 p-4 space-y-2.5 text-xs",children:[e.jsxs("div",{className:"flex items-center justify-between gap-2",children:[e.jsxs("div",{className:"flex items-center gap-2 font-bold text-white",children:[e.jsx(Wa,{className:"w-4 h-4 text-blue-400 shrink-0"}),e.jsx("span",{children:"Hal yang Perlu Diketahui"})]}),e.jsxs("span",{className:`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${a.insights.healthStatus==="kritis"?"bg-red-500/20 text-red-300":a.insights.healthStatus==="perhatian"?"bg-amber-500/20 text-amber-300":"bg-emerald-500/20 text-emerald-300"}`,children:["Kapasitas ",a.insights.healthStatus==="kritis"?"Hampir Penuh":a.insights.healthStatus==="perhatian"?"Sedang":"Optimal"]})]}),e.jsxs("div",{className:"grid grid-cols-2 gap-2 text-[11px] bg-slate-800/80 rounded-lg p-2.5 tabular-nums",children:[e.jsxs("div",{children:[e.jsx("span",{className:"text-slate-400 block",children:"Tabel Terbesar"}),e.jsx("span",{className:"font-bold text-white block truncate",children:a.insights.largestTableLabel})]}),e.jsxs("div",{children:[e.jsx("span",{className:"text-slate-400 block",children:"Rata-rata / Soal"}),e.jsx("span",{className:"font-bold text-blue-300 font-mono block",children:p(a.insights.avgBytesPerSoal)})]})]}),e.jsx("ul",{className:"space-y-1 text-[11px] text-slate-300 leading-relaxed list-disc pl-4",children:a.insights.notes.map((d,v)=>e.jsx("li",{children:d},v))})]})]})})(),e.jsx("div",{className:"pt-4 border-t border-slate-100",children:e.jsxs("div",{className:"rounded-xl border border-red-200 bg-red-50/60 p-4 space-y-3",children:[e.jsxs("div",{className:"flex items-start gap-2.5",children:[e.jsx(Ve,{className:"w-5 h-5 text-red-600 shrink-0 mt-0.5"}),e.jsxs("div",{children:[e.jsx("h4",{className:"text-xs font-bold text-red-800 uppercase tracking-wide",children:"Hapus Semua Isi Data Database"}),e.jsxs("p",{className:"text-[11px] text-red-700/80 leading-relaxed mt-0.5",children:["Hanya menghapus isi data Siswa, Mata Pelajaran, Bank Soal, Hasil Ujian, dan Sesi Ujian. ",e.jsx("strong",{children:"Struktur tabel database dan pengaturan sekolah tetap utuh"})," sehingga tidak perlu setup ulang."]})]})]}),e.jsxs("button",{id:"btn-open-reset-database",type:"button",onClick:ha,className:"w-full inline-flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white font-semibold px-4 py-2.5 rounded-xl shadow-xs transition-colors duration-150 text-xs cursor-pointer whitespace-nowrap shrink-0",children:[e.jsx(Xe,{className:"w-4 h-4 shrink-0"}),e.jsx("span",{children:"Hapus Isi Data Database"})]})]})})]}),ua&&e.jsxs("div",{className:"bg-white rounded-xl shadow-sm border border-emerald-200/80 p-6 space-y-4",children:[e.jsxs("div",{className:"flex items-center gap-2.5 border-b border-slate-100 pb-3",children:[e.jsx(_a,{className:"w-5 h-5 text-emerald-600 shrink-0"}),e.jsxs("div",{children:[e.jsx("h3",{className:"text-base font-bold text-slate-800 font-display",children:"Unduh File Upload Hosting (public_html)"}),e.jsxs("p",{className:"text-[11px] text-slate-500",children:["Paket build produksi siap ekstrak ke folder ",e.jsx("span",{className:"font-mono font-semibold",children:"public_html"})," di Virtualmin / cPanel"]})]})]}),e.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-3",children:[e.jsxs("button",{id:"btn-download-hosting-update",type:"button",disabled:T!==null,onClick:()=>Je("update"),className:"flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs transition cursor-pointer",children:[T==="update"?e.jsx(A,{className:"w-4 h-4 animate-spin shrink-0"}):e.jsx(ea,{className:"w-4 h-4 shrink-0"}),e.jsx("span",{children:"Unduh Update Aman (Tanpa timpa config.php)"})]}),e.jsxs("button",{id:"btn-download-hosting-full",type:"button",disabled:T!==null,onClick:()=>Je("full"),className:"flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-xs font-bold transition cursor-pointer",children:[T==="full"?e.jsx(A,{className:"w-4 h-4 animate-spin shrink-0"}):e.jsx(ea,{className:"w-4 h-4 shrink-0"}),e.jsx("span",{children:"Unduh Paket Lengkap Instalasi Baru"})]})]}),e.jsxs("p",{className:"text-[11px] text-slate-500 leading-relaxed",children:["Untuk hosting yang sudah berjalan, gunakan tombol hijau (",e.jsx("strong",{children:"Update Aman"}),"): hapus folder ",e.jsx("span",{className:"font-mono",children:"assets/"})," lama di ",e.jsx("span",{className:"font-mono",children:"public_html"}),", lalu upload & ekstrak ",e.jsx("span",{className:"font-mono",children:"cbt-update-hosting.zip"})," agar ",e.jsx("span",{className:"font-mono",children:"api/config.php"})," tidak tertimpa."]})]}),e.jsxs("div",{className:"bg-white rounded-xl shadow-sm border border-slate-100 p-6 space-y-4",children:[e.jsxs("div",{className:"flex items-center gap-2.5 border-b border-slate-100 pb-3",children:[e.jsx(qa,{className:"w-5 h-5 text-blue-600 shrink-0"}),e.jsxs("div",{children:[e.jsx("h3",{className:"text-base font-bold text-slate-800 font-display",children:"Integrasi Blogger & Google Sites"}),e.jsx("p",{className:"text-[11px] text-slate-400",children:"Salin URL atau kode HTML siap pakai untuk ditempel di Blogger maupun Google Sites"})]})]}),e.jsxs("div",{children:[e.jsx("label",{htmlFor:"google-sites-url-input",className:"block text-[11px] font-semibold text-slate-600 uppercase mb-1",children:"URL Publik Aplikasi (Shared URL)"}),e.jsxs("div",{className:"flex gap-2",children:[e.jsx("input",{id:"google-sites-url-input",type:"url",value:Te,onChange:a=>ma(a.target.value),className:"flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono text-slate-700 focus:outline-none focus:border-blue-500"}),e.jsxs("button",{id:"btn-copy-gsites-url",type:"button",onClick:()=>ze(j,"url"),className:"inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0",children:[Be?e.jsx(aa,{className:"w-3.5 h-3.5 text-emerald-600"}):e.jsx(ta,{className:"w-3.5 h-3.5 text-slate-500"}),e.jsx("span",{children:Be?"Tersalin":"Salin URL"})]})]})]}),e.jsxs("div",{className:"flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-lg",children:[e.jsx("button",{type:"button",onClick:()=>Ee("portal"),className:`flex-1 px-3 py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${k==="portal"?"bg-white text-blue-700 shadow-sm":"text-slate-600 hover:text-slate-800"}`,children:"Kartu Portal Blogger/Sites (Pasti Muncul)"}),e.jsx("button",{type:"button",onClick:()=>Ee("iframe"),className:`flex-1 px-3 py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${k==="iframe"?"bg-white text-blue-700 shadow-sm":"text-slate-600 hover:text-slate-800"}`,children:"Iframe Penuh (Hosting Sendiri)"})]}),ka&&k==="iframe"&&e.jsxs("div",{className:"rounded-lg bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-900 leading-relaxed",children:[e.jsx("strong",{children:"Catatan Penting Iframe:"})," URL preview sementara terkadang dibatasi header iframe oleh browser pada blog pihak ketiga. Untuk Blogger HP & Desktop tanpa kendala, gunakan tab ",e.jsx("strong",{children:"Kartu Portal Blogger/Sites"}),", atau gunakan domain hosting Anda sendiri pada kolom URL di atas."]}),e.jsxs("div",{children:[e.jsxs("div",{className:"flex items-center justify-between mb-1",children:[e.jsxs("label",{htmlFor:"google-sites-embed-code",className:"flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 uppercase",children:[e.jsx(Qa,{className:"w-3.5 h-3.5 text-blue-600"}),e.jsx("span",{children:k==="portal"?"Kode HTML Portal (Blogger & Sites)":"Kode HTML Iframe Layar Penuh"})]}),e.jsxs("button",{id:"btn-copy-gsites-embed",type:"button",onClick:()=>ze($e,"embed"),className:"inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0",children:[Ae?e.jsx(aa,{className:"w-3.5 h-3.5"}):e.jsx(ta,{className:"w-3.5 h-3.5"}),e.jsx("span",{children:Ae?"Kode Tersalin!":"Salin Kode HTML"})]})]}),e.jsx("textarea",{id:"google-sites-embed-code",readOnly:!0,rows:8,value:$e,onClick:a=>a.target.select(),className:"w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-900 text-emerald-300 font-mono text-[11px] leading-relaxed focus:outline-none resize-none"})]}),e.jsxs("div",{className:"rounded-lg bg-blue-50/70 border border-blue-100 p-3 text-[11px] text-slate-600 space-y-1",children:[e.jsx("p",{className:"font-bold text-blue-900",children:"Cara Pasang di Google Sites & Blogger:"}),e.jsxs("p",{children:[e.jsx("strong",{children:"Google Sites:"})," Buka halaman Sites → klik ",e.jsx("strong",{children:"Sisipkan (Insert) → Sematkan (Embed) → Sematkan Kode"})," → tempel kode HTML di atas → klik ",e.jsx("strong",{children:"Berikutnya → Sisipkan"}),"."]}),e.jsxs("p",{children:[e.jsx("strong",{children:"Blogger:"})," Buka ",e.jsx("strong",{children:"Halaman Baru"})," → ubah ke ",e.jsx("strong",{children:"Tampilan HTML (<>)"})," → tempel kode HTML di atas → klik ",e.jsx("strong",{children:"Publikasikan"}),"."]})]})]})]})]}),ca&&typeof document<"u"&&Ma.createPortal(e.jsx("div",{className:"fixed inset-0 z-[9990] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4",role:"dialog","aria-modal":"true","aria-labelledby":"reset-db-modal-title",children:e.jsxs(Ge.div,{initial:{opacity:0,scale:.97,y:8},animate:{opacity:1,scale:1,y:0},transition:{duration:.18,ease:[.16,1,.3,1]},className:"bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden",children:[e.jsxs("div",{className:"flex items-center justify-between px-5 py-4 bg-red-600 text-white",children:[e.jsxs("div",{className:"flex items-center gap-2.5",children:[e.jsx(Ve,{className:"w-5 h-5 shrink-0"}),e.jsx("h3",{id:"reset-db-modal-title",className:"font-bold text-sm font-display",children:"Konfirmasi Hapus Isi Data Database"})]}),e.jsx("button",{type:"button",onClick:()=>!f&&P(!1),className:"p-1 rounded-lg hover:bg-red-700/80 text-white/90 hover:text-white transition cursor-pointer","aria-label":"Tutup modal",children:e.jsx(Ya,{className:"w-4 h-4"})})]}),e.jsxs("form",{onSubmit:ga,className:"p-5 space-y-4",children:[e.jsxs("div",{className:"rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-900 space-y-1.5",children:[e.jsx("p",{className:"font-bold",children:"Hanya isi data yang dihapus (tabel tetap utuh)!"}),e.jsxs("p",{className:"text-red-800 leading-relaxed",children:["Seluruh baris data pada ",e.jsx("span",{className:"font-semibold",children:"Siswa"}),", ",e.jsx("span",{className:"font-semibold",children:"Mata Pelajaran"}),", ",e.jsx("span",{className:"font-semibold",children:"Bank Soal"}),", ",e.jsx("span",{className:"font-semibold",children:"Hasil Ujian"}),", dan ",e.jsx("span",{className:"font-semibold",children:"Sesi Ujian"})," akan dikosongkan. Struktur tabel database dan pengaturan sekolah tetap aman sehingga tidak perlu setup ulang."]})]}),e.jsxs("div",{className:"space-y-3",children:[e.jsxs("div",{children:[e.jsx("label",{htmlFor:"reset-admin-username",className:"block text-xs font-semibold text-slate-700 mb-1",children:"User Admin"}),e.jsxs("div",{className:"relative",children:[e.jsx(qe,{className:"w-4 h-4 text-slate-400 absolute left-3 top-2.5"}),e.jsx("input",{id:"reset-admin-username",type:"text",autoComplete:"username",placeholder:"Masukkan username admin",value:F,onChange:a=>O(a.target.value),disabled:f,className:"w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-red-500 text-sm",required:!0})]})]}),e.jsxs("div",{children:[e.jsx("label",{htmlFor:"reset-admin-password",className:"block text-xs font-semibold text-slate-700 mb-1",children:"Password Admin"}),e.jsxs("div",{className:"relative",children:[e.jsx(Qe,{className:"w-4 h-4 text-slate-400 absolute left-3 top-2.5"}),e.jsx("input",{id:"reset-admin-password",type:"password",autoComplete:"current-password",placeholder:"Masukkan password admin",value:G,onChange:a=>W(a.target.value),disabled:f,className:"w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:border-red-500 text-sm",required:!0})]})]})]}),Me&&e.jsx("div",{className:"rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700",children:Me}),e.jsxs("div",{className:"flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100",children:[e.jsx("button",{id:"btn-cancel-reset-database",type:"button",disabled:f,onClick:()=>P(!1),className:"px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0",children:"Batal"}),e.jsx("button",{id:"btn-confirm-reset-database",type:"submit",disabled:f,className:"inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm transition cursor-pointer whitespace-nowrap shrink-0",children:f?e.jsxs(e.Fragment,{children:[e.jsx(A,{className:"w-3.5 h-3.5 animate-spin"}),e.jsx("span",{children:"Menghapus Database..."})]}):e.jsxs(e.Fragment,{children:[e.jsx(Xe,{className:"w-3.5 h-3.5"}),e.jsx("span",{children:"Hapus Semua Data"})]})})]})]})]})}),document.body)]})};export{rt as AdminPengaturan};
