"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Ban,
  Bell,
  Bot,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Flag,
  Gift,
  Globe,
  KeyRound,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Mail,
  MessageSquareHeart,
  Mic,
  Phone,
  Plus,
  QrCode,
  Save,
  ScrollText,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
  UserCog,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetch, BACKEND_ORIGIN, downloadBlob, formatDateTime, formatINR } from "@/lib/api";

type Tab =
  | "dashboard"
  | "users"
  | "user-logins"
  | "admin-logins"
  | "features"
  | "messages"
  | "subscriptions"
  | "payments"
  | "databases"
  | "developers"
  | "helpdesk"
  | "reviews"
  | "seo"
  | "ai"
  | "voice"
  | "audit"
  | "health"
  | "team"
  | "account";

function initials(name?: string | null) {
  if (!name) return "A";
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

const PROVIDER_DEFAULTS: Record<string, { model: string; base_url: string; keyHint: string }> = {
  openai: { model: "gpt-4o-mini", base_url: "https://api.openai.com/v1", keyHint: "sk-..." },
  anthropic: { model: "claude-3-5-sonnet-20241022", base_url: "", keyHint: "sk-ant-..." },
  gemini: { model: "gemini-1.5-flash", base_url: "", keyHint: "AIza..." },
  groq: { model: "openai/gpt-oss-120b", base_url: "https://api.groq.com/openai/v1", keyHint: "gsk_..." },
  openrouter: { model: "openai/gpt-4o-mini", base_url: "https://openrouter.ai/api/v1", keyHint: "sk-or-v1-..." },
  ollama: { model: "llama3.1", base_url: "http://localhost:11434", keyHint: "Not required for local Ollama" },
  none: { model: "", base_url: "", keyHint: "" },
};

export default function AdminControlPanel() {
  const router = useRouter();
  const { admin, loading, logoutAdmin, setAdminInfo, refreshFeatures } = useAuth();
  const [tab, setTab] = useState<Tab>("dashboard");
  const [greet, setGreet] = useState("Welcome back");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [metrics, setMetrics] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [userLogins, setUserLogins] = useState<any[]>([]);
  const [adminLogins, setAdminLogins] = useState<any>({ total_admin_login_count: 0, records: [] });
  const [features, setFeatures] = useState<any[]>([]);
  const [editingFeature, setEditingFeature] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMsg, setNewMsg] = useState({ title: "", content: "", message_type: "announcement", is_active: true });
  const [plans, setPlans] = useState<any[]>([]);
  const [subRecords, setSubRecords] = useState<any[]>([]);
  const [subFilter, setSubFilter] = useState("");
  const [pmList, setPmList] = useState<any[]>([]);
  const [newPm, setNewPm] = useState({ method_type: "upi", label: "", upi_id: "", upi_number: "", account_holder: "", bank_name: "", account_number: "", ifsc_code: "", notes: "", activate_now: true });
  const [payments, setPayments] = useState<any[]>([]);
  const [solvents, setSolvents] = useState<any[]>([]);
  const [polymers, setPolymers] = useState<any[]>([]);
  const [newSolvent, setNewSolvent] = useState({ name: "", identifier: "", delta_d: 16.0, delta_p: 8.0, delta_h: 8.0, boiling_point_c: 80, chemical_class: "", reference_source: "Hansen (2007)" });
  const [developers, setDevelopers] = useState<any[]>([]);
  const [helpdesk, setHelpdesk] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [newFeature, setNewFeature] = useState({ name: "", slug: "", route: "/features/custom", category: "Custom Module", what_it_does: "", scientific_purpose: "", input_requirements: "", output_description: "", research_use_case: "" });

  const [seo, setSeo] = useState<any>({
    site_title: "",
    title_template: "%s | Science Xpert.AI",
    meta_description: "",
    meta_keywords: "",
    author: "Anmol Rajan",
    canonical_base_url: "http://localhost:3000",
    robots_index: true,
    robots_follow: true,
    og_title: "",
    og_description: "",
    og_image_url: "",
    twitter_card: "summary_large_image",
    google_site_verification: "",
    bing_site_verification: "",
    organization_name: "Science Xpert.AI",
    application_category: "ScientificApplication",
    sitemap_enabled: true,
    custom_head_note: "",
  });
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [health, setHealth] = useState<any>(null);
  const [themeForm, setThemeForm] = useState({ theme_name: "Navy Blue 3D", primary_hex: "#2563eb", accent_hex: "#3b82f6", bg_hex: "#060b16" });

  const [aiCfg, setAiCfg] = useState<any>({
    provider: "none",
    model: "",
    base_url: "",
    api_key: "",
    api_key_configured: false,
    api_key_masked: "",
    temperature: 0.3,
    max_tokens: 1024,
    connected: false,
    source: "none",
  });
  const [aiTestResult, setAiTestResult] = useState<any>(null);
  const [aiTesting, setAiTesting] = useState(false);
  const [searchCfg, setSearchCfg] = useState<any>({
    elsevier_api_key: "",
    elsevier_inst_token: "",
    clarivate_api_key: "",
    serpapi_key: "",
    openalex_api_key: "",
    elsevier_api_key_configured: false,
    elsevier_api_key_masked: "",
    elsevier_inst_token_configured: false,
    elsevier_inst_token_masked: "",
    clarivate_api_key_configured: false,
    clarivate_api_key_masked: "",
    serpapi_key_configured: false,
    serpapi_key_masked: "",
    openalex_api_key_configured: false,
    openalex_api_key_masked: "",
  });
  const [imgCfg, setImgCfg] = useState<any>({
    provider: "pollinations_free",
    model: "",
    account_id: "",
    api_key: "",
    api_key_configured: false,
    api_key_masked: "",
  });
  const [voiceCfg, setVoiceCfg] = useState<any>({
    voice_enabled: true,
    welcome_voice_enabled: true,
    wake_word_enabled: true,
    spoken_replies_enabled: true,
    welcome_template: "Welcome {name} to the Science Xpert.AI.",
    speech_rate: 0.98,
    speech_pitch: 1.05,
    preferred_gender: "female",
  });

  const [adminProf, setAdminProf] = useState<any>(null);
  const [profForm, setProfForm] = useState({ full_name: "", email: "", current_password: "" });
  const [pwForm, setPwForm] = useState({ current_password: "", new_password: "", confirm_password: "" });

  const [selectedUserDetails, setSelectedUserDetails] = useState<any>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [grantForm, setGrantForm] = useState({ plan_id: "", custom_days: "", extend_existing: true, notes: "" });

  // Multi-role Admin Team state (Super Admin only)
  const [teamRoles, setTeamRoles] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [newAdminForm, setNewAdminForm] = useState({ full_name: "", email: "", password: "", admin_role: "operations_admin" });

  // Per-module usage limits & live daily counts + editable developers state
  const [dailyUsage, setDailyUsage] = useState<Record<string, number>>({});
  const [limitDrafts, setLimitDrafts] = useState<Record<number, string>>({});
  const [editingDev, setEditingDev] = useState<any>(null);
  const [newDev, setNewDev] = useState({
    name: "",
    role_title: "",
    software_developed: "ScienceXpert.AI",
    organization: "",
    email: "",
    bio: "",
  });

  const flash = (ok: string, error = "") => {
    setMsg(ok);
    setErr(error);
  };

  useEffect(() => {
    setGreet(greeting());
    if (!loading && !admin) router.replace("/admin/login");
  }, [loading, admin, router]);

  const openUserInspector = async (userId: number) => {
    setDetailsLoading(true);
    setSelectedUserDetails(null);
    try {
      const [details, planRows] = await Promise.all([
        apiFetch(`/admin/users/${userId}/details`, { auth: "admin" }),
        plans.length ? Promise.resolve(plans) : apiFetch("/admin/subscriptions/plans", { auth: "admin" }),
      ]);
      if (!plans.length && Array.isArray(planRows)) setPlans(planRows);
      const list = Array.isArray(planRows) ? planRows : plans;
      setGrantForm({ plan_id: list?.[0]?.id ? String(list[0].id) : "", custom_days: "", extend_existing: true, notes: "" });
      setSelectedUserDetails(details);
    } catch (ex: any) {
      flash("", ex.message);
    } finally {
      setDetailsLoading(false);
    }
  };

  const loadTab = async (t: Tab) => {
    try {
      if (t === "dashboard") {
        const [m, h, v] = await Promise.all([
          apiFetch("/admin/dashboard", { auth: "admin" }),
          apiFetch("/admin/system-health", { auth: "admin" }),
          apiFetch("/admin/voice-settings", { auth: "admin" }),
        ]);
        setMetrics(m);
        setHealth(h);
        setVoiceCfg(v);
      }
      if (t === "users") {
        const res = await apiFetch(`/admin/users?search=${encodeURIComponent(userSearch)}`, { auth: "admin" });
        setUsers(res.items || []);
      }
      if (t === "user-logins") setUserLogins(await apiFetch("/admin/login-records", { auth: "admin" }));
      if (t === "admin-logins") setAdminLogins(await apiFetch("/admin/admin-login-records", { auth: "admin" }));
      if (t === "features") {
        const [fRows, uRes] = await Promise.all([
          apiFetch<any[]>("/public/features", { auth: "none" }),
          apiFetch<any>("/admin/usage/daily-summary", { auth: "admin" }).catch(() => ({ by_slug: {} })),
        ]);
        setFeatures(fRows);
        setDailyUsage(uRes?.by_slug || {});
        const drafts: Record<number, string> = {};
        (fRows || []).forEach((fr: any) => {
          drafts[fr.id] = fr.daily_limit ? String(fr.daily_limit) : "";
        });
        setLimitDrafts(drafts);
      }
      if (t === "messages") setMessages(await apiFetch("/admin/messages", { auth: "admin" }));
      if (t === "subscriptions") {
        setMetrics(await apiFetch("/admin/dashboard", { auth: "admin" }));
        setPlans(await apiFetch("/admin/subscriptions/plans", { auth: "admin" }));
        setSubRecords(await apiFetch(`/admin/subscriptions/records${subFilter ? `?status=${subFilter}` : ""}`, { auth: "admin" }));
      }
      if (t === "payments") {
        setPmList(await apiFetch("/admin/payment-methods", { auth: "admin" }));
        setPayments(await apiFetch("/admin/payments", { auth: "admin" }));
      }
      if (t === "databases") {
        setSolvents(await apiFetch("/drugxpert/solvents", { auth: "none" }));
        setPolymers(await apiFetch("/drugxpert/polymers", { auth: "none" }));
      }
      if (t === "developers") setDevelopers(await apiFetch("/public/developers", { auth: "none" }));
      if (t === "helpdesk") setHelpdesk(await apiFetch("/admin/help-desk", { auth: "admin" }));
      if (t === "reviews") setReviews(await apiFetch("/admin/reviews", { auth: "admin" }));
      if (t === "seo") setSeo(await apiFetch("/admin/seo", { auth: "admin" }));
      if (t === "ai") {
        const [res, sRes, iRes] = await Promise.all([
          apiFetch("/admin/ai-config", { auth: "admin" }),
          apiFetch("/admin/academic-search-config", { auth: "admin" }).catch(() => null),
          apiFetch("/admin/image-config", { auth: "admin" }).catch(() => null),
        ]);
        setAiCfg({ ...res, api_key: "" });
        if (sRes) {
          setSearchCfg({
            ...sRes,
            elsevier_api_key: "",
            elsevier_inst_token: "",
            clarivate_api_key: "",
            serpapi_key: "",
            openalex_api_key: "",
          });
        }
        if (iRes) {
          setImgCfg({ ...iRes, api_key: "" });
        }
        setAiTestResult(null);
      }
      if (t === "voice") setVoiceCfg(await apiFetch("/admin/voice-settings", { auth: "admin" }));
      if (t === "audit") {
        const qs = auditFilter ? `?action=${encodeURIComponent(auditFilter)}` : "";
        setAuditLogs(await apiFetch(`/admin/audit-logs${qs}`, { auth: "admin" }));
      }
      if (t === "health") {
        const h = await apiFetch("/admin/system-health", { auth: "admin" });
        setHealth(h);
        if (h?.theme) setThemeForm({ ...themeForm, ...h.theme });
      }
      if (t === "account") {
        const p = await apiFetch("/admin/profile", { auth: "admin" });
        setAdminProf(p);
        setProfForm({ full_name: p.full_name || "", email: p.email || "", current_password: "" });
      }
      if (t === "team") {
        const res = await apiFetch("/admin/team", { auth: "admin" });
        setTeamRoles(res.roles || []);
        setTeamMembers(res.members || []);
      }
    } catch (e: any) {
      flash("", e.message);
    }
  };

  useEffect(() => {
    if (admin) loadTab(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, tab, subFilter]);

  if (loading || !admin) {
    return <div className="min-h-screen bg-navy-950 flex items-center justify-center text-sm text-navy-300">Signing in...</div>;
  }

  const navGroups: { heading: string; items: { id: Tab; label: string; icon: any }[] }[] = [
    {
      heading: "Workspace",
      items: [
        { id: "dashboard", label: "Overview", icon: LayoutDashboard },
        { id: "users", label: "People", icon: Users },
        { id: "user-logins", label: "Sign-in logs", icon: Flag },
        { id: "admin-logins", label: "Admin logs", icon: ShieldCheck },
      ],
    },
    {
      heading: "Product & reach",
      items: [
        { id: "ai", label: "AI & API keys", icon: Bot },
        { id: "voice", label: "Voice assistant", icon: Mic },
        { id: "seo", label: "Search & SEO", icon: Globe },
        { id: "features", label: "Modules", icon: Layers },
        { id: "messages", label: "Announcements", icon: Bell },
        { id: "developers", label: "Developers", icon: ShieldCheck },
      ],
    },
    {
      heading: "Billing & data",
      items: [
        { id: "subscriptions", label: "Plans & billing", icon: CreditCard },
        { id: "payments", label: "Payments & QR", icon: QrCode },
        { id: "databases", label: "HSP data", icon: Database },
      ],
    },
    {
      heading: "Trust & support",
      items: [
        { id: "helpdesk", label: "Support inbox", icon: LifeBuoy },
        { id: "reviews", label: "Reviews", icon: MessageSquareHeart },
        { id: "audit", label: "Activity log", icon: ScrollText },
        { id: "health", label: "System", icon: Activity },
        ...((!admin?.admin_role || admin.admin_role === "super_admin")
          ? [{ id: "team" as Tab, label: "Admins & roles", icon: Users }]
          : []),
        { id: "account", label: "Your account", icon: UserCog },
      ],
    },
  ];

  const seoChecks = [
    { label: "Title length (30–65 chars)", ok: seo.site_title.length >= 30 && seo.site_title.length <= 65, value: `${seo.site_title.length} chars` },
    { label: "Description (120–165 chars)", ok: seo.meta_description.length >= 120 && seo.meta_description.length <= 165, value: `${seo.meta_description.length} chars` },
    { label: "Canonical URL", ok: /^https?:\/\/.+/.test(seo.canonical_base_url || ""), value: seo.canonical_base_url || "Unset" },
    { label: "Search indexing allowed", ok: Boolean(seo.robots_index), value: seo.robots_index ? "On" : "Off" },
    { label: "Sitemap active", ok: Boolean(seo.sitemap_enabled), value: seo.sitemap_enabled ? "On" : "Off" },
    { label: "Social preview image", ok: Boolean(seo.og_image_url), value: seo.og_image_url ? "Added" : "Optional" },
    { label: "Google verification code", ok: Boolean(seo.google_site_verification), value: seo.google_site_verification ? "Added" : "Not yet" },
  ];

  const providerMeta = PROVIDER_DEFAULTS[aiCfg.provider] || PROVIDER_DEFAULTS.none;

  return (
    <div className="flex min-h-screen bg-navy-950 text-navy-50">
      {/* Human, calm Linear/Stripe-inspired sidebar */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-navy-600/25 bg-navy-900">
        <div className="flex h-14 items-center px-4 border-b border-navy-600/25">
          <BrandLogo size="sm" />
        </div>
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
          {navGroups.map((g) => (
            <div key={g.heading}>
              <div className="px-2.5 pb-1 text-[11px] font-medium text-navy-400">{g.heading}</div>
              <div className="space-y-0.5">
                {g.items.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => { setTab(t.id); flash("", ""); }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors ${
                      tab === t.id
                        ? "bg-navy-800 font-medium text-white shadow-3d-sm"
                        : "text-navy-200 hover:bg-navy-800/55 hover:text-white"
                    }`}
                  >
                    <t.icon className={`h-3.5 w-3.5 shrink-0 ${tab === t.id ? "text-blue-300" : "text-navy-400"}`} />
                    <span className="truncate">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-navy-600/25 p-2.5">
          <div className="flex items-center gap-2 px-1.5 py-1.5">
            <button onClick={() => setTab("account")} className="flex flex-1 items-center gap-2.5 text-left min-w-0">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-[11px] font-semibold text-amber-200">
                {initials(admin.full_name)}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-white">{admin.full_name}</div>
                <div className="truncate text-[10.5px] text-navy-400">{(admin.admin_role || "super_admin").replace(/_/g, " ")}</div>
              </div>
            </button>
            <button
              onClick={async () => { await logoutAdmin(); router.push("/admin/login"); }}
              title="Sign out"
              className="rounded-md p-1.5 text-navy-400 hover:bg-rose-950/50 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-x-auto px-6 py-7 lg:px-10">
        <div className="mx-auto max-w-5xl space-y-6">
          {msg && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
              <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" />{msg}</span>
              <button onClick={() => setMsg("")}><X className="h-3.5 w-3.5" /></button>
            </div>
          )}
          {err && (
            <div className="flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-950/40 px-4 py-2.5 text-xs text-rose-200">
              <span>{err}</span>
              <button onClick={() => setErr("")}><X className="h-3.5 w-3.5" /></button>
            </div>
          )}

          {/* OVERVIEW — calm, human Stripe/Linear style */}
          {tab === "dashboard" && metrics && (
            <div className="space-y-8">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">
                  {greet}, {admin.full_name.split(" ")[0]}
                </h1>
                <p className="mt-1 text-sm text-navy-300">
                  Here&apos;s what&apos;s happening across Science Xpert.AI right now.
                </p>
              </div>

              {/* Single clean hairline metrics strip */}
              <div className="grid grid-cols-2 divide-y divide-navy-700/45 border-y border-navy-600/30 py-5 sm:grid-cols-4 sm:divide-y-0 sm:divide-x">
                <div className="py-2 sm:py-0 sm:pr-6">
                  <div className="text-xs text-navy-300">Registered people</div>
                  <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">{metrics.total_registered_users}</div>
                  <div className="mt-0.5 text-[11px] text-navy-400">{metrics.total_users_ever_logged_in} signed in before</div>
                </div>
                <div className="py-2 sm:py-0 sm:px-6">
                  <div className="text-xs text-navy-300">Active right now</div>
                  <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">{metrics.currently_active_users}</div>
                  <div className="mt-0.5 text-[11px] text-navy-400">{metrics.blocked_users} blocked</div>
                </div>
                <div className="py-2 sm:py-0 sm:px-6">
                  <div className="text-xs text-navy-300">Active plans</div>
                  <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">{metrics.active_subscriptions}</div>
                  <div className="mt-0.5 text-[11px] text-navy-400">{metrics.expired_subscriptions} expired · {metrics.total_subscription_records} total</div>
                </div>
                <div className="py-2 sm:py-0 sm:pl-6">
                  <div className="text-xs text-navy-300">Admin sign-ins</div>
                  <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-white">{metrics.total_admin_login_count}</div>
                  <div className="mt-0.5 text-[11px] text-navy-400">Gate: {metrics.subscription_enabled ? "Paid" : "Free"}</div>
                </div>
              </div>

              {/* Needs attention */}
              <div className="space-y-2.5">
                <h2 className="text-sm font-medium text-white">Needs attention</h2>
                <div className="divide-y divide-navy-700/40 border-y border-navy-600/25 text-sm">
                  <button onClick={() => setTab("payments")} className="flex w-full items-center justify-between py-3 px-2 hover:bg-navy-900/50 transition-colors">
                    <span className="flex items-center gap-3 text-navy-100">
                      <span className={`h-2 w-2 rounded-full ${metrics.pending_payments > 0 ? "bg-amber-400" : "bg-emerald-400"}`} />
                      {metrics.pending_payments > 0
                        ? `${metrics.pending_payments} payment(s) waiting for review`
                        : "No pending payments — all caught up"}
                    </span>
                    <ArrowRight className="h-4 w-4 text-navy-400" />
                  </button>
                  <button onClick={() => setTab("helpdesk")} className="flex w-full items-center justify-between py-3 px-2 hover:bg-navy-900/50 transition-colors">
                    <span className="flex items-center gap-3 text-navy-100">
                      <span className="h-2 w-2 rounded-full bg-blue-400" />
                      {metrics.help_desk_queries} support ticket(s) in inbox
                    </span>
                    <ArrowRight className="h-4 w-4 text-navy-400" />
                  </button>
                  <button onClick={() => setTab("reviews")} className="flex w-full items-center justify-between py-3 px-2 hover:bg-navy-900/50 transition-colors">
                    <span className="flex items-center gap-3 text-navy-100">
                      <span className="h-2 w-2 rounded-full bg-navy-400" />
                      {metrics.reviews_and_comments} review(s) and comments submitted
                    </span>
                    <ArrowRight className="h-4 w-4 text-navy-400" />
                  </button>
                </div>
              </div>

              {/* At a glance — quick configuration summary */}
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <div className="space-y-2.5">
                  <h2 className="text-sm font-medium text-white">Platform status</h2>
                  <div className="divide-y divide-navy-700/40 text-xs">
                    <div className="flex justify-between py-2.5">
                      <span className="text-navy-300">LLM Assistant</span>
                      <button onClick={() => setTab("ai")} className={health?.ai_configured ? "text-emerald-300 hover:underline" : "text-amber-300 hover:underline"}>
                        {health?.ai_configured ? `${health.ai_provider} connected` : "Local tools only · Set key →"}
                      </button>
                    </div>
                    <div className="flex justify-between py-2.5">
                      <span className="text-navy-300">Voice assistant</span>
                      <button onClick={() => setTab("voice")} className="text-navy-100 hover:text-blue-300">
                        {voiceCfg?.voice_enabled ? "On site-wide" : "Paused site-wide"} →
                      </button>
                    </div>
                    <div className="flex justify-between py-2.5">
                      <span className="text-navy-300">Email alerts (SMTP)</span>
                      <span className={health?.smtp_configured ? "text-emerald-300" : "text-navy-400"}>
                        {health?.smtp_configured ? "Connected" : "Not configured"}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="space-y-2.5">
                  <h2 className="text-sm font-medium text-white">Quick shortcuts</h2>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => setTab("users")} className="sx-btn-navy text-xs py-1.5">View people &amp; grant plan</button>
                    <button onClick={() => setTab("ai")} className="sx-btn-navy text-xs py-1.5">Configure Groq / LLM</button>
                    <button onClick={() => setTab("seo")} className="sx-btn-navy text-xs py-1.5">Edit SEO tags</button>
                    <button onClick={() => setTab("account")} className="sx-btn-navy text-xs py-1.5">Change password</button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PEOPLE (User Management + Contact Inspector + Direct Grant) */}
          {tab === "users" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-white">People</h1>
                  <p className="mt-0.5 text-sm text-navy-300">Inspect profiles &amp; contact details, grant or revoke plans, or block accounts.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input className="sx-input w-56 py-1.5 text-xs" placeholder="Search name, email, institute..." value={userSearch} onChange={(e) => setUserSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && loadTab("users")} />
                  <button onClick={() => loadTab("users")} className="sx-btn-navy text-xs py-1.5">Search</button>
                  <button onClick={() => downloadBlob("/admin/users/csv", "science-xpert-users.csv", { auth: "admin" })} className="sx-btn-navy text-xs py-1.5"><FileSpreadsheet className="h-3.5 w-3.5" /> CSV</button>
                </div>
              </div>

              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead>
                    <tr><th>Person</th><th>Contact</th><th>Institution</th><th>Status</th><th>Plan</th><th className="text-right">Actions</th></tr>
                  </thead>
                  <tbody>
                    {users.length === 0 ? (
                      <tr><td colSpan={6} className="py-8 text-center text-navy-400">No matching users found.</td></tr>
                    ) : users.map((u) => (
                      <tr key={u.id} className="hover:bg-navy-900/45">
                        <td>
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-800 text-[11px] font-semibold text-blue-200 border border-navy-600/50">
                              {initials(u.full_name)}
                            </span>
                            <div>
                              <div className="font-medium text-white">{u.full_name}</div>
                              <div className="text-[11px] text-navy-400">{u.designation || formatDateTime(u.created_at)}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="text-navy-100">{u.email}</div>
                          <div className="font-mono text-[10.5px] text-navy-400">{u.phone || "No phone"}</div>
                        </td>
                        <td className="text-navy-200">
                          {u.institution}
                          {u.department && <div className="text-[11px] text-navy-400">{u.department}</div>}
                        </td>
                        <td>
                          <span className="inline-flex items-center gap-1.5 text-xs">
                            <span className={`h-1.5 w-1.5 rounded-full ${u.is_blocked ? "bg-rose-400" : u.is_email_verified ? "bg-emerald-400" : "bg-amber-400"}`} />
                            <span className="capitalize text-navy-100">{u.account_status}</span>
                          </span>
                        </td>
                        <td>
                          <div className="capitalize text-navy-100">{u.subscription_status}</div>
                          {u.subscription_ends_at && <div className="text-[10.5px] text-navy-400">until {formatDateTime(u.subscription_ends_at)}</div>}
                        </td>
                        <td className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button onClick={() => openUserInspector(u.id)} className="sx-btn-navy px-2.5 py-1 text-[11px]"><Eye className="h-3 w-3" /> Details</button>
                            <button onClick={() => openUserInspector(u.id)} className="sx-btn-primary px-2.5 py-1 text-[11px]"><Gift className="h-3 w-3" /> Grant</button>
                            {u.is_blocked ? (
                              <button onClick={async () => { await apiFetch(`/admin/users/${u.id}/unblock`, { auth: "admin", method: "POST" }); flash(`Unblocked ${u.email}`); loadTab("users"); }} className="sx-btn-navy px-2 py-1 text-[11px]"><Undo2 className="h-3 w-3" /></button>
                            ) : (
                              <button onClick={async () => { await apiFetch(`/admin/users/${u.id}/block`, { auth: "admin", method: "POST", body: JSON.stringify({ reason: "Blocked via Admin Console" }) }); flash(`Blocked ${u.email}`); loadTab("users"); }} title="Block user" className="sx-btn-danger px-2 py-1 text-[11px]"><Ban className="h-3 w-3" /></button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(detailsLoading || selectedUserDetails) && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                  <div className="sx-card-3d w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
                    {detailsLoading ? (
                      <div className="py-12 text-center text-sm text-navy-300">Loading profile...</div>
                    ) : selectedUserDetails && (
                      <>
                        <div className="flex items-start justify-between gap-4 border-b border-navy-600/35 pb-4">
                          <div className="flex items-center gap-3">
                            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-600/25 text-base font-semibold text-blue-200">
                              {initials(selectedUserDetails.user.full_name)}
                            </span>
                            <div>
                              <h2 className="text-lg font-semibold text-white">{selectedUserDetails.user.full_name}</h2>
                              <div className="flex flex-wrap gap-3 text-xs text-navy-300 mt-0.5">
                                <span className="inline-flex items-center gap-1"><Mail className="h-3.5 w-3.5" />{selectedUserDetails.user.email}</span>
                                <span className="inline-flex items-center gap-1 font-mono"><Phone className="h-3.5 w-3.5" />{selectedUserDetails.user.profile?.phone || "No phone saved"}</span>
                              </div>
                            </div>
                          </div>
                          <button onClick={() => setSelectedUserDetails(null)} className="rounded-md p-1.5 text-navy-300 hover:bg-navy-800"><X className="h-5 w-5" /></button>
                        </div>

                        <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-3">
                          <div><span className="text-navy-400 block">Institution</span><span className="text-white">{selectedUserDetails.user.institution || "—"}</span></div>
                          <div><span className="text-navy-400 block">Department</span><span className="text-white">{selectedUserDetails.user.profile?.department || "—"}</span></div>
                          <div><span className="text-navy-400 block">Designation</span><span className="text-white">{selectedUserDetails.user.profile?.designation || "—"}</span></div>
                          <div><span className="text-navy-400 block">Joined</span><span className="font-mono text-white">{formatDateTime(selectedUserDetails.user.created_at)}</span></div>
                          <div><span className="text-navy-400 block">Last sign-in</span><span className="font-mono text-white">{formatDateTime(selectedUserDetails.user.last_login_at)}</span></div>
                          <div><span className="text-navy-400 block">Status</span><span className="capitalize text-white">{selectedUserDetails.user.account_status}</span></div>
                          {selectedUserDetails.user.profile?.bio && (
                            <div className="col-span-full"><span className="text-navy-400 block">Bio</span><p className="text-navy-100 mt-0.5 leading-relaxed">{selectedUserDetails.user.profile.bio}</p></div>
                          )}
                        </div>

                        <div className="grid grid-cols-3 divide-x divide-navy-700/40 border-y border-navy-600/25 py-3 text-center text-xs sm:grid-cols-6">
                          {[
                            ["Sign-ins", selectedUserDetails.stats.total_logins],
                            ["Docs", selectedUserDetails.stats.saved_documents],
                            ["Analyses", selectedUserDetails.stats.scientific_analyses],
                            ["Refs", selectedUserDetails.stats.references_saved],
                            ["Tickets", selectedUserDetails.stats.help_desk_tickets],
                            ["Reviews", selectedUserDetails.stats.reviews_count],
                          ].map(([k, v]) => (
                            <div key={String(k)}>
                              <div className="font-mono text-base font-semibold text-white">{String(v)}</div>
                              <div className="text-[10.5px] text-navy-400">{k}</div>
                            </div>
                          ))}
                        </div>

                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            try {
                              const res = await apiFetch<any>(`/admin/users/${selectedUserDetails.user.id}/grant-subscription`, {
                                auth: "admin",
                                method: "POST",
                                body: JSON.stringify({
                                  plan_id: Number(grantForm.plan_id),
                                  custom_days: grantForm.custom_days ? Number(grantForm.custom_days) : null,
                                  extend_existing: grantForm.extend_existing,
                                  notes: grantForm.notes || null,
                                }),
                              });
                              flash(res.message);
                              await openUserInspector(selectedUserDetails.user.id);
                              loadTab("users");
                            } catch (ex: any) { flash("", ex.message); }
                          }}
                          className="rounded-xl border border-blue-500/30 bg-blue-950/15 p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-white flex items-center gap-1.5"><Gift className="h-4 w-4 text-blue-300" /> Grant subscription directly</span>
                            <span className="text-navy-300">Current: <strong className="text-white capitalize">{selectedUserDetails.subscription_summary.status}</strong></span>
                          </div>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <label className="sx-label">Plan</label>
                              <select required className="sx-input text-xs" value={grantForm.plan_id} onChange={(e) => setGrantForm({ ...grantForm, plan_id: e.target.value })}>
                                {plans.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.duration_hours}h)</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="sx-label">Custom days (opt)</label>
                              <input type="number" min={1} max={3650} className="sx-input text-xs font-mono" placeholder="Override duration" value={grantForm.custom_days} onChange={(e) => setGrantForm({ ...grantForm, custom_days: e.target.value })} />
                            </div>
                            <div>
                              <label className="sx-label">Note</label>
                              <input className="sx-input text-xs" placeholder="Complimentary access" value={grantForm.notes} onChange={(e) => setGrantForm({ ...grantForm, notes: e.target.value })} />
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="flex items-center gap-2 text-xs text-navy-200 cursor-pointer">
                              <input type="checkbox" checked={grantForm.extend_existing} onChange={(e) => setGrantForm({ ...grantForm, extend_existing: e.target.checked })} />
                              Extend from current expiry if active
                            </label>
                            <div className="flex gap-2">
                              {selectedUserDetails.subscription_summary.status === "active" && (
                                <button type="button" onClick={async () => {
                                  const res = await apiFetch<any>(`/admin/users/${selectedUserDetails.user.id}/revoke-subscription`, { auth: "admin", method: "POST", body: JSON.stringify({ reason: "Revoked by admin" }) });
                                  flash(res.message);
                                  await openUserInspector(selectedUserDetails.user.id);
                                  loadTab("users");
                                }} className="sx-btn-danger py-1.5 text-xs">Revoke plan</button>
                              )}
                              <button type="submit" className="sx-btn-primary py-1.5 text-xs">Grant subscription</button>
                            </div>
                          </div>
                        </form>

                        {selectedUserDetails.subscriptions.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-navy-200">Subscription history</div>
                            <table className="sx-table">
                              <thead><tr><th>Plan</th><th>Source</th><th>Start</th><th>End</th><th>Status</th></tr></thead>
                              <tbody>
                                {selectedUserDetails.subscriptions.map((s: any) => (
                                  <tr key={s.id}>
                                    <td className="text-white">{s.plan_name}</td>
                                    <td className="text-navy-300">{s.payment_status}</td>
                                    <td className="font-mono text-[11px]">{formatDateTime(s.starts_at)}</td>
                                    <td className="font-mono text-[11px]">{formatDateTime(s.ends_at)}</td>
                                    <td className="capitalize">{s.status}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {selectedUserDetails.login_records.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-navy-200">Recent sign-ins</div>
                            <table className="sx-table">
                              <thead><tr><th>Date</th><th>In</th><th>Out</th><th>IP</th></tr></thead>
                              <tbody>
                                {selectedUserDetails.login_records.map((l: any) => (
                                  <tr key={l.id}>
                                    <td className="font-mono">{l.login_date}</td>
                                    <td className="font-mono text-[11px]">{formatDateTime(l.time_in)}</td>
                                    <td className="font-mono text-[11px]">{formatDateTime(l.time_out)}</td>
                                    <td className="font-mono text-[11px] text-navy-400">{l.ip_address || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* AI & API KEYS (INCLUDING GROQ!) */}
          {tab === "ai" && (
            <div className="space-y-6 max-w-3xl">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-white">AI &amp; API keys</h1>
                  <p className="mt-1 text-sm text-navy-300">
                    Connect OpenAI, Groq, Anthropic, Google Gemini, or local Ollama. Keys are encrypted at rest and never shown in full.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs">
                  <span className={`h-2 w-2 rounded-full ${aiCfg.connected ? "bg-emerald-400" : "bg-amber-400"}`} />
                  <span className="text-navy-200">{aiCfg.connected ? `${aiCfg.provider} active (${aiCfg.source})` : "Local tools only"}</span>
                </span>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await apiFetch<any>("/admin/ai-config", {
                      auth: "admin",
                      method: "PUT",
                      body: JSON.stringify({
                        provider: aiCfg.provider,
                        model: aiCfg.model,
                        base_url: aiCfg.base_url,
                        api_key: aiCfg.api_key || null,
                        clear_api_key: false,
                        temperature: Number(aiCfg.temperature),
                        max_tokens: Number(aiCfg.max_tokens),
                      }),
                    });
                    setAiCfg({ ...res.config, api_key: "" });
                    flash(res.message);
                  } catch (ex: any) { flash("", ex.message); }
                }}
                className="space-y-5 border-t border-navy-600/30 pt-5"
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="sx-label">Provider</label>
                    <select
                      className="sx-input text-sm"
                      value={aiCfg.provider}
                      onChange={(e) => {
                        const p = e.target.value;
                        const def = PROVIDER_DEFAULTS[p] || PROVIDER_DEFAULTS.none;
                        setAiCfg({ ...aiCfg, provider: p, model: def.model, base_url: def.base_url });
                      }}
                    >
                      <option value="none">None (local tools only)</option>
                      <option value="groq">Groq (OpenAI GPT-OSS · ultra-fast)</option>
                      <option value="openrouter">OpenRouter (Unified Gateway · 300+ models)</option>
                      <option value="openai">OpenAI (GPT-4o / 4o-mini)</option>
                      <option value="anthropic">Anthropic (Claude)</option>
                      <option value="gemini">Google Gemini</option>
                      <option value="ollama">Ollama (self-hosted)</option>
                    </select>
                  </div>
                  <div>
                    <label className="sx-label">Model</label>
                    <input className="sx-input text-sm font-mono" placeholder={providerMeta.model || "Model name"} value={aiCfg.model} onChange={(e) => setAiCfg({ ...aiCfg, model: e.target.value })} />
                    {aiCfg.provider === "groq" && (
                      <p className="mt-1 text-[11px] text-navy-400">Available: <code>openai/gpt-oss-120b</code>, <code>openai/gpt-oss-20b</code>, <code>qwen/qwen3.8-27b</code></p>
                    )}
                    {aiCfg.provider === "openrouter" && (
                      <p className="mt-1 text-[11px] text-navy-400">Examples: <code>openai/gpt-4o-mini</code>, <code>anthropic/claude-3.5-sonnet</code>, <code>google/gemini-2.0-flash-001</code>, <code>deepseek/deepseek-chat</code>, <code>meta-llama/llama-3.3-70b-instruct:free</code></p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <label className="sx-label">API key</label>
                      {aiCfg.api_key_configured && (
                        <span className="font-mono text-[11px] text-emerald-300">Saved: {aiCfg.api_key_masked}</span>
                      )}
                    </div>
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="sx-input text-sm font-mono"
                      placeholder={aiCfg.api_key_configured ? "Leave blank to keep saved key, or paste a new one" : (providerMeta.keyHint || "Paste your API key")}
                      value={aiCfg.api_key}
                      onChange={(e) => setAiCfg({ ...aiCfg, api_key: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="sx-label">Base URL (optional)</label>
                    <input className="sx-input text-sm font-mono" placeholder={providerMeta.base_url || "Provider default"} value={aiCfg.base_url} onChange={(e) => setAiCfg({ ...aiCfg, base_url: e.target.value })} />
                  </div>
                  <div>
                    <label className="sx-label">Temperature</label>
                    <input type="number" step="0.1" min={0} max={2} className="sx-input text-sm font-mono" value={aiCfg.temperature} onChange={(e) => setAiCfg({ ...aiCfg, temperature: e.target.value })} />
                  </div>
                  <div>
                    <label className="sx-label">Max tokens</label>
                    <input type="number" min={64} max={8192} className="sx-input text-sm font-mono" value={aiCfg.max_tokens} onChange={(e) => setAiCfg({ ...aiCfg, max_tokens: e.target.value })} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <button type="submit" className="sx-btn-primary text-xs"><Save className="h-3.5 w-3.5" /> Save settings</button>
                  <button
                    type="button"
                    disabled={aiTesting}
                    onClick={async () => {
                      setAiTesting(true);
                      setAiTestResult(null);
                      try { setAiTestResult(await apiFetch("/admin/ai-config/test", { auth: "admin", method: "POST" })); }
                      catch (ex: any) { setAiTestResult({ ok: false, message: ex.message }); }
                      finally { setAiTesting(false); }
                    }}
                    className="sx-btn-navy text-xs"
                  >
                    {aiTesting ? "Checking..." : "Test connection"}
                  </button>
                  {aiCfg.api_key_configured && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiFetch<any>("/admin/ai-config", {
                          auth: "admin",
                          method: "PUT",
                          body: JSON.stringify({ provider: "none", model: "", base_url: "", clear_api_key: true, temperature: 0.3, max_tokens: 1024 }),
                        });
                        setAiCfg({ ...res.config, api_key: "" });
                        flash("Saved API key removed.");
                      }}
                      className="sx-btn-danger text-xs ml-auto"
                    >
                      Remove key
                    </button>
                  )}
                </div>

                {aiTestResult && (
                  <div className={`rounded-lg border px-4 py-2.5 text-xs ${aiTestResult.ok ? "border-emerald-500/35 bg-emerald-950/40 text-emerald-200" : "border-amber-500/35 bg-amber-950/40 text-amber-200"}`}>
                    {aiTestResult.message}
                  </div>
                )}
              </form>

              <div className="border-t border-navy-600/30 pt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight text-white">Academic literature search keys</h2>
                  <p className="mt-1 text-xs text-navy-300">
                    OpenAlex, Crossref, Europe PMC, and PubMed work live with no key. Add optional official API keys below to enable live Scopus, ScienceDirect, Web of Science, and Google Scholar collection in ReviewWritingXpert.
                  </p>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const res = await apiFetch<any>("/admin/academic-search-config", {
                        auth: "admin",
                        method: "PUT",
                        body: JSON.stringify({
                          elsevier_api_key: searchCfg.elsevier_api_key || null,
                          elsevier_inst_token: searchCfg.elsevier_inst_token || null,
                          clarivate_api_key: searchCfg.clarivate_api_key || null,
                          serpapi_key: searchCfg.serpapi_key || null,
                          openalex_api_key: searchCfg.openalex_api_key || null,
                        }),
                      });
                      setSearchCfg({
                        ...res.config,
                        elsevier_api_key: "",
                        elsevier_inst_token: "",
                        clarivate_api_key: "",
                        serpapi_key: "",
                        openalex_api_key: "",
                      });
                      flash(res.message);
                    } catch (ex: any) { flash("", ex.message); }
                  }}
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2"
                >
                  {[
                    { key: "elsevier_api_key", label: "Elsevier API Key (Scopus + ScienceDirect)", hint: "From dev.elsevier.com" },
                    { key: "elsevier_inst_token", label: "Elsevier Institutional Token (optional)", hint: "Optional institutional access token" },
                    { key: "clarivate_api_key", label: "Clarivate API Key (Web of Science)", hint: "WOS Starter API key" },
                    { key: "serpapi_key", label: "SerpAPI Key (Google Scholar)", hint: "Official Google Scholar JSON API" },
                    { key: "openalex_api_key", label: "OpenAlex API Key (optional)", hint: "Dedicated daily rate limit" },
                  ].map((f) => (
                    <div key={f.key} className={f.key === "openalex_api_key" ? "sm:col-span-2" : ""}>
                      <div className="flex items-center justify-between gap-2">
                        <label className="sx-label">{f.label}</label>
                        {searchCfg[`${f.key}_configured`] && (
                          <span className="font-mono text-[10px] text-emerald-300">Saved: {searchCfg[`${f.key}_masked`]}</span>
                        )}
                      </div>
                      <input
                        type="password"
                        autoComplete="new-password"
                        className="sx-input text-xs font-mono"
                        placeholder={searchCfg[`${f.key}_configured`] ? "Leave blank to keep saved key" : f.hint}
                        value={searchCfg[f.key] || ""}
                        onChange={(e) => setSearchCfg({ ...searchCfg, [f.key]: e.target.value })}
                      />
                    </div>
                  ))}
                  <div className="sm:col-span-2 flex flex-wrap gap-2">
                    <button type="submit" className="sx-btn-primary text-xs"><Save className="h-3.5 w-3.5" /> Save search connector keys</button>
                  </div>
                </form>
              </div>

              <div className="border-t border-navy-600/30 pt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight text-white">Image generation provider (DiagramXpert)</h2>
                  <p className="mt-1 text-xs text-navy-300">
                    Use <strong>Cloudflare Workers AI</strong> (<code>@cf/black-forest-labs/flux-1-schnell</code>), free <strong>Pollinations (Flux)</strong>, OpenAI Images, Hugging Face FLUX, or Gemini Imagen with encrypted keys.
                  </p>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const res = await apiFetch<any>("/admin/image-config", {
                        auth: "admin",
                        method: "PUT",
                        body: JSON.stringify({
                          provider: imgCfg.provider,
                          model: imgCfg.model,
                          account_id: imgCfg.account_id || "",
                          api_key: imgCfg.api_key || null,
                          clear_api_key: false,
                        }),
                      });
                      setImgCfg({ ...res.config, api_key: "" });
                      flash(res.message);
                    } catch (ex: any) { flash("", ex.message); }
                  }}
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2"
                >
                  <div>
                    <label className="sx-label">Image provider</label>
                    <select className="sx-input text-xs" value={imgCfg.provider} onChange={(e) => setImgCfg({ ...imgCfg, provider: e.target.value })}>
                      <option value="cloudflare">Cloudflare Workers AI — FLUX.1 Schnell (Recommended)</option>
                      <option value="pollinations_free">Pollinations.ai — Flux (Free · No key required)</option>
                      <option value="openai">OpenAI Images (dall-e-3 / gpt-image-1)</option>
                      <option value="huggingface">Hugging Face Inference (FLUX.1-schnell)</option>
                      <option value="gemini">Google Gemini Imagen (imagen-3.0-generate-002)</option>
                      <option value="disabled">Disabled</option>
                    </select>
                  </div>
                  <div>
                    <label className="sx-label">Model (optional override)</label>
                    <input
                      className="sx-input text-xs font-mono"
                      placeholder={imgCfg.provider === "cloudflare" ? "@cf/black-forest-labs/flux-1-schnell" : "Provider default"}
                      value={imgCfg.model}
                      onChange={(e) => setImgCfg({ ...imgCfg, model: e.target.value })}
                    />
                  </div>
                  {imgCfg.provider === "cloudflare" && (
                    <div className="sm:col-span-2">
                      <label className="sx-label">Cloudflare Account ID</label>
                      <input
                        className="sx-input text-xs font-mono"
                        placeholder="e.g. 32-character hex Account ID from Cloudflare Dashboard → Workers AI"
                        value={imgCfg.account_id || ""}
                        onChange={(e) => setImgCfg({ ...imgCfg, account_id: e.target.value })}
                      />
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <label className="sx-label">{imgCfg.provider === "cloudflare" ? "Cloudflare Workers AI API Token" : "Dedicated Image API Key (optional)"}</label>
                      {imgCfg.api_key_configured && (
                        <span className="font-mono text-[10px] text-emerald-300">Saved: {imgCfg.api_key_masked}</span>
                      )}
                    </div>
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="sx-input text-xs font-mono"
                      placeholder={
                        imgCfg.provider === "pollinations_free"
                          ? "No API key needed for free Pollinations Flux"
                          : imgCfg.provider === "cloudflare"
                          ? "Paste Workers AI API Token (cfut_... or cfat_..., NOT Global API Key cfk_...)"
                          : "Leave blank to keep saved key or reuse matching LLM key"
                      }
                      value={imgCfg.api_key || ""}
                      onChange={(e) => setImgCfg({ ...imgCfg, api_key: e.target.value })}
                    />
                    {imgCfg.provider === "cloudflare" && (
                      <p className="mt-1.5 text-[11px] text-amber-200/90">
                        Use a scoped <strong>API Token</strong> (<code>cfut_...</code> or <code>cfat_...</code>) from Cloudflare Dashboard → <strong>My Profile → API Tokens → Create Token → Workers AI</strong>. Do <strong>not</strong> paste your Global API Key (<code>cfk_...</code>).
                      </p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <button type="submit" className="sx-btn-primary text-xs"><Save className="h-3.5 w-3.5" /> Save image generator settings</button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* VOICE ASSISTANT CONTROLS */}
          {tab === "voice" && (
            <div className="space-y-6 max-w-3xl">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">Voice assistant</h1>
                <p className="mt-1 text-sm text-navy-300">
                  Decide when Shree&apos;s voice features are available site-wide. Users can also mute voice for themselves from their own top bar or preferences.
                </p>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await apiFetch<any>("/admin/voice-settings", {
                      auth: "admin",
                      method: "PUT",
                      body: JSON.stringify({ ...voiceCfg, speech_rate: Number(voiceCfg.speech_rate), speech_pitch: Number(voiceCfg.speech_pitch) }),
                    });
                    setVoiceCfg(res.voice);
                    flash(res.message);
                  } catch (ex: any) { flash("", ex.message); }
                }}
                className="space-y-5 border-t border-navy-600/30 pt-4"
              >
                <div className="divide-y divide-navy-700/40">
                  {([
                    ["voice_enabled", "Allow voice assistant", "Master switch. Turning this off pauses microphone input, greetings, and spoken replies for everyone."],
                    ["welcome_voice_enabled", "Welcome greeting on login", "Greets users by first name when they open their dashboard."],
                    ["wake_word_enabled", 'Show "Hey Shree" mic button', "Lets users toggle microphone listening for the wake phrase."],
                    ["spoken_replies_enabled", "Read replies aloud", "Speaks Shree's answers using browser speech synthesis."],
                  ] as const).map(([key, title, desc]) => (
                    <label key={key} className="flex items-start justify-between gap-4 py-3.5 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-white">{title}</div>
                        <div className="text-xs text-navy-300 mt-0.5">{desc}</div>
                      </div>
                      <input type="checkbox" checked={Boolean(voiceCfg[key])} onChange={(e) => setVoiceCfg({ ...voiceCfg, [key]: e.target.checked })} className="mt-1 h-4 w-4 accent-blue-500" />
                    </label>
                  ))}
                </div>

                <div>
                  <label className="sx-label">Greeting script (use {"{name}"})</label>
                  <input className="sx-input text-sm" value={voiceCfg.welcome_template} onChange={(e) => setVoiceCfg({ ...voiceCfg, welcome_template: e.target.value })} />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="sx-label">Speaking pace ({voiceCfg.speech_rate}×)</label>
                    <input type="range" min="0.7" max="1.3" step="0.02" className="w-full" value={voiceCfg.speech_rate} onChange={(e) => setVoiceCfg({ ...voiceCfg, speech_rate: Number(e.target.value) })} />
                  </div>
                  <div>
                    <label className="sx-label">Pitch ({voiceCfg.speech_pitch})</label>
                    <input type="range" min="0.7" max="1.3" step="0.02" className="w-full" value={voiceCfg.speech_pitch} onChange={(e) => setVoiceCfg({ ...voiceCfg, speech_pitch: Number(e.target.value) })} />
                  </div>
                </div>

                <button type="submit" className="sx-btn-primary text-xs"><Save className="h-3.5 w-3.5" /> Save voice settings</button>
              </form>
            </div>
          )}

          {/* SEARCH & SEO */}
          {tab === "seo" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-white">Search &amp; SEO</h1>
                  <p className="mt-1 text-sm text-navy-300">Manage how Science Xpert.AI appears in Google and social previews.</p>
                </div>
                <div className="flex gap-2">
                  <a href="/robots.txt" target="_blank" rel="noreferrer" className="sx-btn-navy text-xs py-1.5">robots.txt</a>
                  <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="sx-btn-navy text-xs py-1.5">sitemap.xml</a>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 border-t border-navy-600/30 pt-6">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      const res = await apiFetch("/admin/seo", { auth: "admin", method: "PUT", body: JSON.stringify(seo) });
                      setSeo(res.seo);
                      flash("SEO settings saved.");
                    } catch (ex: any) { flash("", ex.message); }
                  }}
                  className="space-y-4 lg:col-span-7"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <div className="flex justify-between"><label className="sx-label">Site title</label><span className="font-mono text-[10px] text-navy-400">{seo.site_title.length}/65</span></div>
                      <input required className="sx-input text-xs" value={seo.site_title} onChange={(e) => setSeo({ ...seo, site_title: e.target.value })} />
                    </div>
                    <div><label className="sx-label">Title template</label><input className="sx-input text-xs font-mono" value={seo.title_template} onChange={(e) => setSeo({ ...seo, title_template: e.target.value })} /></div>
                    <div><label className="sx-label">Canonical URL</label><input required className="sx-input text-xs font-mono" placeholder="https://sciencexpert.ai" value={seo.canonical_base_url} onChange={(e) => setSeo({ ...seo, canonical_base_url: e.target.value })} /></div>
                    <div className="sm:col-span-2">
                      <div className="flex justify-between"><label className="sx-label">Meta description</label><span className="font-mono text-[10px] text-navy-400">{seo.meta_description.length}/160</span></div>
                      <textarea rows={3} required className="sx-input text-xs" value={seo.meta_description} onChange={(e) => setSeo({ ...seo, meta_description: e.target.value })} />
                    </div>
                    <div className="sm:col-span-2"><label className="sx-label">Keywords</label><input className="sx-input text-xs" value={seo.meta_keywords} onChange={(e) => setSeo({ ...seo, meta_keywords: e.target.value })} /></div>
                    <div><label className="sx-label">Author</label><input className="sx-input text-xs" value={seo.author} onChange={(e) => setSeo({ ...seo, author: e.target.value })} /></div>
                    <div><label className="sx-label">Brand name</label><input className="sx-input text-xs" value={seo.organization_name} onChange={(e) => setSeo({ ...seo, organization_name: e.target.value })} /></div>
                    <div><label className="sx-label">Social title (OG)</label><input className="sx-input text-xs" value={seo.og_title} onChange={(e) => setSeo({ ...seo, og_title: e.target.value })} /></div>
                    <div><label className="sx-label">Social image URL</label><input className="sx-input text-xs font-mono" placeholder="https://.../cover.png" value={seo.og_image_url} onChange={(e) => setSeo({ ...seo, og_image_url: e.target.value })} /></div>
                    <div className="sm:col-span-2"><label className="sx-label">Social description</label><textarea rows={2} className="sx-input text-xs" value={seo.og_description} onChange={(e) => setSeo({ ...seo, og_description: e.target.value })} /></div>
                    <div><label className="sx-label">Google verification token</label><input className="sx-input text-xs font-mono" value={seo.google_site_verification} onChange={(e) => setSeo({ ...seo, google_site_verification: e.target.value })} /></div>
                    <div><label className="sx-label">Bing verification token</label><input className="sx-input text-xs font-mono" value={seo.bing_site_verification} onChange={(e) => setSeo({ ...seo, bing_site_verification: e.target.value })} /></div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs pt-2">
                    <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={Boolean(seo.robots_index)} onChange={(e) => setSeo({ ...seo, robots_index: e.target.checked })} /> Allow search indexing</label>
                    <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={Boolean(seo.robots_follow)} onChange={(e) => setSeo({ ...seo, robots_follow: e.target.checked })} /> Follow links</label>
                    <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={Boolean(seo.sitemap_enabled)} onChange={(e) => setSeo({ ...seo, sitemap_enabled: e.target.checked })} /> Enable sitemap</label>
                  </div>
                  <button type="submit" className="sx-btn-primary text-xs"><Save className="h-3.5 w-3.5" /> Save SEO</button>
                </form>

                <div className="space-y-5 lg:col-span-5">
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-navy-200">Google search preview</div>
                    <div className="rounded-lg border border-navy-600/30 bg-white p-4">
                      <div className="text-[11px] text-slate-600 truncate">{seo.canonical_base_url || "https://sciencexpert.ai"}</div>
                      <div className="mt-0.5 text-[15px] font-medium text-[#1a0dab] line-clamp-2">{seo.site_title || "Science Xpert.AI"}</div>
                      <div className="mt-1 text-xs text-slate-700 leading-relaxed line-clamp-3">{seo.meta_description || "Add a clear summary of your platform."}</div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-medium text-navy-200">Readiness checklist</div>
                    <ul className="divide-y divide-navy-700/40 text-xs">
                      {seoChecks.map((c) => (
                        <li key={c.label} className="flex items-center justify-between gap-2 py-2">
                          <span className={c.ok ? "text-emerald-300" : "text-navy-300"}>{c.ok ? "✓" : "○"} {c.label}</span>
                          <span className="font-mono text-[10.5px] text-navy-400 truncate max-w-[120px]">{c.value}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ADMINS & ROLES (Super Admin Only) */}
          {tab === "team" && (
            <div className="space-y-8">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">Admins &amp; roles</h1>
                <p className="mt-1 text-sm text-navy-300">
                  Add team administrators and pick the exact role they need — Super Admin, Operations, Finance &amp; Billing, Content &amp; SEO, or Support.
                </p>
              </div>

              {/* Add Admin Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await apiFetch<any>("/admin/team", {
                      auth: "admin",
                      method: "POST",
                      body: JSON.stringify(newAdminForm),
                    });
                    flash(res.message);
                    setNewAdminForm({ full_name: "", email: "", password: "", admin_role: "operations_admin" });
                    loadTab("team");
                  } catch (ex: any) { flash("", ex.message); }
                }}
                className="grid grid-cols-1 gap-4 border-t border-navy-600/30 pt-6 md:grid-cols-3"
              >
                <div>
                  <h2 className="text-sm font-medium text-white">Add an admin</h2>
                  <p className="mt-1 text-xs text-navy-300">
                    {teamRoles.find((r) => r.code === newAdminForm.admin_role)?.description ||
                      "Permissions are strictly enforced on the backend."}
                  </p>
                </div>
                <div className="space-y-3 md:col-span-2">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="sx-label">Full name</label>
                      <input required className="sx-input text-sm" placeholder="e.g. Rohan Verma" value={newAdminForm.full_name} onChange={(e) => setNewAdminForm({ ...newAdminForm, full_name: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">Admin email</label>
                      <input required type="email" className="sx-input text-sm" placeholder="rohan@sciencexpert.ai" value={newAdminForm.email} onChange={(e) => setNewAdminForm({ ...newAdminForm, email: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">Temporary password</label>
                      <input required minLength={8} type="password" className="sx-input text-sm" placeholder="A-Z, a-z, 0-9 (8+)" value={newAdminForm.password} onChange={(e) => setNewAdminForm({ ...newAdminForm, password: e.target.value })} />
                    </div>
                    <div>
                      <label className="sx-label">Admin type / role</label>
                      <select className="sx-input text-sm" value={newAdminForm.admin_role} onChange={(e) => setNewAdminForm({ ...newAdminForm, admin_role: e.target.value })}>
                        {(teamRoles.length ? teamRoles : [
                          { code: "super_admin", label: "Super Admin" },
                          { code: "operations_admin", label: "Operations Admin" },
                          { code: "finance_admin", label: "Finance & Billing Admin" },
                          { code: "content_admin", label: "Content & SEO Admin" },
                          { code: "support_admin", label: "Support Admin" },
                        ]).map((r: any) => (
                          <option key={r.code} value={r.code}>{r.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button type="submit" className="sx-btn-primary text-xs">
                    <Plus className="h-3.5 w-3.5" /> Add admin account
                  </button>
                </div>
              </form>

              {/* Current Team Table */}
              <div className="space-y-2">
                <h2 className="text-sm font-medium text-white">Team members ({teamMembers.length})</h2>
                <div className="overflow-x-auto border-t border-navy-600/30">
                  <table className="sx-table">
                    <thead>
                      <tr><th>Admin</th><th>Role</th><th>Status</th><th>Last sign-in</th><th className="text-right">Actions</th></tr>
                    </thead>
                    <tbody>
                      {teamMembers.map((m) => (
                        <tr key={m.id}>
                          <td>
                            <div className="flex items-center gap-2.5">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-[11px] font-semibold text-amber-200">
                                {initials(m.full_name)}
                              </span>
                              <div>
                                <div className="font-medium text-white">
                                  {m.full_name} {m.is_self && <span className="ml-1 text-[10px] text-blue-300">(you)</span>}
                                </div>
                                <div className="text-[11px] text-navy-400">{m.email}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <select
                              value={m.admin_role}
                              onChange={async (e) => {
                                try {
                                  const res = await apiFetch<any>(`/admin/team/${m.id}`, {
                                    auth: "admin",
                                    method: "PUT",
                                    body: JSON.stringify({ admin_role: e.target.value }),
                                  });
                                  flash(res.message);
                                  loadTab("team");
                                } catch (ex: any) { flash("", ex.message); }
                              }}
                              className="sx-input py-1 text-xs w-48"
                            >
                              {teamRoles.map((r: any) => (
                                <option key={r.code} value={r.code}>{r.label}</option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <span className="inline-flex items-center gap-1.5 text-xs">
                              <span className={`h-1.5 w-1.5 rounded-full ${m.is_active ? "bg-emerald-400" : "bg-rose-400"}`} />
                              {m.is_active ? "Active" : "Paused"}
                            </span>
                          </td>
                          <td className="font-mono text-[11px] text-navy-300">
                            {formatDateTime(m.last_login_at)}
                            <div className="text-[10px] text-navy-400">{m.login_count} sign-ins</div>
                          </td>
                          <td className="text-right">
                            <div className="inline-flex gap-1.5">
                              {!m.is_self && (
                                <>
                                  <button
                                    onClick={async () => {
                                      try {
                                        const res = await apiFetch<any>(`/admin/team/${m.id}`, {
                                          auth: "admin",
                                          method: "PUT",
                                          body: JSON.stringify({ is_active: !m.is_active }),
                                        });
                                        flash(res.message);
                                        loadTab("team");
                                      } catch (ex: any) { flash("", ex.message); }
                                    }}
                                    className="sx-btn-navy px-2.5 py-1 text-[11px]"
                                  >
                                    {m.is_active ? "Pause" : "Activate"}
                                  </button>
                                  <button
                                    onClick={async () => {
                                      try {
                                        const res = await apiFetch<any>(`/admin/team/${m.id}`, { auth: "admin", method: "DELETE" });
                                        flash(res.message);
                                        loadTab("team");
                                      } catch (ex: any) { flash("", ex.message); }
                                    }}
                                    className="sx-btn-danger px-2 py-1 text-[11px]"
                                    title="Remove admin"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Role Permission Reference */}
              <div className="space-y-2 border-t border-navy-600/30 pt-5">
                <h2 className="text-sm font-medium text-white">Role permissions</h2>
                <div className="divide-y divide-navy-700/40 text-xs">
                  {teamRoles.map((r: any) => (
                    <div key={r.code} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-3">
                      <span className="font-medium text-white">{r.label}</span>
                      <span className="text-navy-300 sm:col-span-2">{r.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* YOUR ACCOUNT & PASSWORD */}
          {tab === "account" && (
            <div className="space-y-8 max-w-3xl">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">Your account</h1>
                <p className="mt-1 text-sm text-navy-300">Update your admin name, sign-in email, or password.</p>
              </div>
              {adminProf && (
                <div className="grid grid-cols-3 divide-x divide-navy-700/45 border-y border-navy-600/30 py-4 text-xs">
                  <div className="pr-4"><span className="text-navy-400 block">Created</span><span className="font-mono text-white">{formatDateTime(adminProf.created_at)}</span></div>
                  <div className="px-4"><span className="text-navy-400 block">Last sign-in</span><span className="font-mono text-white">{formatDateTime(adminProf.last_login_at)}</span></div>
                  <div className="pl-4"><span className="text-navy-400 block">Total sign-ins</span><span className="font-mono font-semibold text-white">{adminProf.total_logins}</span></div>
                </div>
              )}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await apiFetch<any>("/admin/profile", { auth: "admin", method: "PUT", body: JSON.stringify(profForm) });
                    setAdminInfo(res.admin);
                    setProfForm((f) => ({ ...f, current_password: "" }));
                    flash(res.message);
                    loadTab("account");
                  } catch (ex: any) { flash("", ex.message); }
                }}
                className="grid grid-cols-1 gap-4 md:grid-cols-3"
              >
                <div><h2 className="text-sm font-medium text-white">Details</h2><p className="mt-1 text-xs text-navy-300">Confirm with your current password.</p></div>
                <div className="space-y-3 md:col-span-2">
                  <input required className="sx-input text-sm" placeholder="Full name" value={profForm.full_name} onChange={(e) => setProfForm({ ...profForm, full_name: e.target.value })} />
                  <input required type="email" className="sx-input text-sm" placeholder="Admin email" value={profForm.email} onChange={(e) => setProfForm({ ...profForm, email: e.target.value })} />
                  <input required type="password" className="sx-input text-sm" placeholder="Current password to confirm" value={profForm.current_password} onChange={(e) => setProfForm({ ...profForm, current_password: e.target.value })} />
                  <button type="submit" className="sx-btn-primary text-xs"><Save className="h-3.5 w-3.5" /> Save details</button>
                </div>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (pwForm.new_password !== pwForm.confirm_password) { flash("", "Passwords do not match."); return; }
                  try {
                    const res = await apiFetch<any>("/admin/change-password", { auth: "admin", method: "POST", body: JSON.stringify(pwForm) });
                    setPwForm({ current_password: "", new_password: "", confirm_password: "" });
                    flash(res.message);
                  } catch (ex: any) { flash("", ex.message); }
                }}
                className="grid grid-cols-1 gap-4 border-t border-navy-600/30 pt-6 md:grid-cols-3"
              >
                <div><h2 className="text-sm font-medium text-white">Password</h2><p className="mt-1 text-xs text-navy-300">At least 8 characters with uppercase, lowercase, and a number.</p></div>
                <div className="space-y-3 md:col-span-2">
                  <input required type="password" className="sx-input text-sm" placeholder="Current password" value={pwForm.current_password} onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })} />
                  <input required minLength={8} type="password" className="sx-input text-sm" placeholder="New password" value={pwForm.new_password} onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })} />
                  <input required minLength={8} type="password" className="sx-input text-sm" placeholder="Confirm new password" value={pwForm.confirm_password} onChange={(e) => setPwForm({ ...pwForm, confirm_password: e.target.value })} />
                  <button type="submit" className="sx-btn-navy text-xs"><KeyRound className="h-3.5 w-3.5" /> Update password</button>
                </div>
              </form>
            </div>
          )}

          {/* ACTIVITY LOG */}
          {tab === "audit" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><h1 className="text-2xl font-semibold tracking-tight text-white">Activity log</h1><p className="mt-1 text-sm text-navy-300">Every sign-in, price edit, key change, block, and grant recorded cleanly.</p></div>
                <div className="flex gap-2">
                  <input className="sx-input w-52 py-1.5 text-xs" placeholder="Filter by action..." value={auditFilter} onChange={(e) => setAuditFilter(e.target.value)} />
                  <button onClick={() => loadTab("audit")} className="sx-btn-navy text-xs py-1.5">Filter</button>
                </div>
              </div>
              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
                  <tbody>
                    {auditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="font-mono text-[11px] whitespace-nowrap text-navy-300">{formatDateTime(l.created_at)}</td>
                        <td className="text-navy-100"><span className="capitalize text-navy-400">{l.actor_type}</span> · {l.actor_email || "—"}</td>
                        <td className="font-mono text-blue-300">{l.action}</td>
                        <td className="font-mono text-navy-300">{l.target || "—"}</td>
                        <td className="font-mono text-[10.5px] text-navy-400 max-w-xs truncate">{l.details ? JSON.stringify(l.details) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SYSTEM HEALTH & THEME */}
          {tab === "health" && health && (
            <div className="space-y-8 max-w-3xl">
              <div><h1 className="text-2xl font-semibold tracking-tight text-white">System</h1><p className="mt-1 text-sm text-navy-300">Live runtime status of your database, storage, and connected services.</p></div>
              <div className="divide-y divide-navy-700/40 border-y border-navy-600/30 text-sm">
                {[
                  ["Database engine", health.database_dialect.toUpperCase()],
                  ["Environment", health.app_env],
                  ["Email delivery (SMTP)", health.smtp_configured ? "Configured" : "Not configured"],
                  ["AI provider", health.ai_configured ? `${health.ai_provider} (connected)` : "Local tools only"],
                  ["Payment gateway", health.payment_gateway_provider],
                  ["Uploads storage", `${health.upload_size_mb} MB (${health.upload_files_count} files)`],
                  ["HSP database", `${health.polymers_count} polymers · ${health.solvents_count} solvents`],
                  ["Alert email", health.admin_notification_email],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between py-3 text-xs">
                    <span className="text-navy-300">{k}</span>
                    <span className="font-mono text-white">{v}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={async (e) => { e.preventDefault(); await apiFetch("/admin/theme", { auth: "admin", method: "PUT", body: JSON.stringify(themeForm) }); flash("Theme metadata saved."); }} className="space-y-3">
                <h2 className="text-sm font-medium text-white">Default branding metadata</h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div><label className="sx-label">Theme name</label><input className="sx-input text-xs" value={themeForm.theme_name} onChange={(e) => setThemeForm({ ...themeForm, theme_name: e.target.value })} /></div>
                  <div><label className="sx-label">Primary</label><input className="sx-input text-xs font-mono" value={themeForm.primary_hex} onChange={(e) => setThemeForm({ ...themeForm, primary_hex: e.target.value })} /></div>
                  <div><label className="sx-label">Accent</label><input className="sx-input text-xs font-mono" value={themeForm.accent_hex} onChange={(e) => setThemeForm({ ...themeForm, accent_hex: e.target.value })} /></div>
                  <div><label className="sx-label">Background</label><input className="sx-input text-xs font-mono" value={themeForm.bg_hex} onChange={(e) => setThemeForm({ ...themeForm, bg_hex: e.target.value })} /></div>
                </div>
                <button type="submit" className="sx-btn-navy text-xs"><Save className="h-3.5 w-3.5" /> Save</button>
              </form>
            </div>
          )}

          {/* SIGN-IN LOGS */}
          {tab === "user-logins" && (
            <div className="space-y-5">
              <div className="flex items-end justify-between">
                <div><h1 className="text-2xl font-semibold tracking-tight text-white">Sign-in logs</h1><p className="mt-1 text-sm text-navy-300">Complete user session history.</p></div>
                <button onClick={() => downloadBlob("/admin/login-records/pdf", "user-login-records.pdf", { auth: "admin" })} className="sx-btn-primary text-xs py-1.5"><Download className="h-3.5 w-3.5" /> PDF</button>
              </div>
              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead><tr><th>Name</th><th>Email</th><th>Institution</th><th>Date</th><th>In</th><th>Out</th></tr></thead>
                  <tbody>
                    {userLogins.map((r) => (
                      <tr key={r.id}><td className="font-medium text-white">{r.user_name}</td><td>{r.email}</td><td>{r.institution}</td><td className="font-mono">{r.login_date}</td><td className="font-mono text-[11px]">{formatDateTime(r.time_in)}</td><td className="font-mono text-[11px]">{formatDateTime(r.time_out)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ADMIN LOGS */}
          {tab === "admin-logins" && (
            <div className="space-y-5">
              <div className="flex items-end justify-between">
                <div><h1 className="text-2xl font-semibold tracking-tight text-white">Admin logs</h1><p className="mt-1 text-sm text-navy-300">{adminLogins.total_admin_login_count} total admin sign-ins.</p></div>
                <button onClick={() => downloadBlob("/admin/admin-login-records/pdf", "admin-login-records.pdf", { auth: "admin" })} className="sx-btn-primary text-xs py-1.5"><Download className="h-3.5 w-3.5" /> PDF</button>
              </div>
              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead><tr><th>Admin</th><th>Email</th><th>Date</th><th>In</th><th>Out</th></tr></thead>
                  <tbody>
                    {(adminLogins.records || []).map((r: any) => (
                      <tr key={r.id}><td className="font-medium text-white">{r.admin_name}</td><td>{r.admin_email}</td><td className="font-mono">{r.login_date}</td><td className="font-mono text-[11px]">{formatDateTime(r.time_in)}</td><td className="font-mono text-[11px]">{formatDateTime(r.time_out)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODULES */}
          {tab === "features" && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">Modules, access &amp; daily limits</h1>
                <p className="mt-1 text-sm text-navy-300">
                  Control which modules are <strong>Free</strong> vs <strong>Paid (Subscription)</strong>, set per-user <strong>daily usage limits</strong> (leave blank or 0 for unlimited), and <strong>enable or disable</strong> any service.
                </p>
              </div>
              <div className="border-t border-navy-600/30 divide-y divide-navy-700/40">
                {features.map((f) => {
                  const usedCount = dailyUsage[f.slug] || 0;
                  return (
                    <div key={f.id} className="flex flex-col gap-3 py-3.5 xl:flex-row xl:items-center xl:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">
                          <span className="font-mono text-xs text-navy-400">{f.display_order}</span>
                          <span>{f.name}</span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              f.is_protected
                                ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                                : "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                            }`}
                          >
                            {f.is_protected ? "Paid (Sub)" : "Free"}
                          </span>
                          {!f.is_enabled && (
                            <span className="rounded-full border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
                              Disabled
                            </span>
                          )}
                          <span className="rounded-full border border-navy-600/60 bg-navy-900 px-2 py-0.5 text-[10px] text-navy-300">
                            {usedCount} uses today
                          </span>
                        </div>
                        <div className="text-xs text-navy-300 line-clamp-1 pl-5 mt-0.5">{f.briefing?.what_it_does}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1.5 rounded-lg border border-navy-700/70 bg-navy-950/60 px-2 py-1">
                          <label className="text-[10px] text-navy-300 whitespace-nowrap">Daily limit:</label>
                          <input
                            type="number"
                            min={0}
                            max={100000}
                            placeholder="∞"
                            className="w-16 rounded border border-navy-600/60 bg-navy-900 px-1.5 py-0.5 text-[11px] text-white font-mono focus:outline-none focus:border-cyan-400"
                            value={limitDrafts[f.id] ?? (f.daily_limit ? String(f.daily_limit) : "")}
                            onChange={(e) => setLimitDrafts((prev) => ({ ...prev, [f.id]: e.target.value }))}
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const raw = (limitDrafts[f.id] ?? "").trim();
                              const val = raw === "" ? 0 : Math.max(0, Math.floor(Number(raw)));
                              if (!Number.isFinite(val)) { flash("", "Enter a valid number."); return; }
                              await apiFetch(`/admin/features/${f.id}`, { auth: "admin", method: "PUT", body: JSON.stringify({ daily_limit: val }) });
                              await refreshFeatures();
                              flash(`${f.name} daily limit set to ${val === 0 ? "Unlimited" : `${val}/day`}.`);
                              loadTab("features");
                            }}
                            className="rounded bg-cyan-600/30 border border-cyan-400/40 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/40"
                          >
                            Save
                          </button>
                        </div>
                        <button
                          onClick={async () => {
                            await apiFetch(`/admin/features/${f.id}`, { auth: "admin", method: "PUT", body: JSON.stringify({ is_protected: !f.is_protected }) });
                            await refreshFeatures();
                            flash(`${f.name} set to ${!f.is_protected ? "Paid (Subscription)" : "Free"}.`);
                            loadTab("features");
                          }}
                          className={f.is_protected ? "sx-btn-navy px-2.5 py-1 text-[11px]" : "rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25"}
                        >
                          {f.is_protected ? "Make Free" : "Make Paid"}
                        </button>
                        <button onClick={() => setEditingFeature({ ...f, ...f.briefing })} className="sx-btn-navy px-2.5 py-1 text-[11px]"><Edit3 className="h-3 w-3" /> Edit text</button>
                        <button onClick={async () => { await apiFetch(`/admin/features/${f.id}`, { auth: "admin", method: "PUT", body: JSON.stringify({ is_enabled: !f.is_enabled }) }); await refreshFeatures(); flash(`${f.name} ${!f.is_enabled ? "enabled" : "disabled"}.`); loadTab("features"); }} className={f.is_enabled ? "sx-btn-navy px-2.5 py-1 text-[11px]" : "sx-btn-primary px-2.5 py-1 text-[11px]"}>{f.is_enabled ? "Disable" : "Enable"}</button>
                        {!f.is_core && <button onClick={async () => { await apiFetch(`/admin/features/${f.id}`, { auth: "admin", method: "DELETE" }); await refreshFeatures(); flash("Removed."); loadTab("features"); }} className="sx-btn-danger px-2 py-1 text-[11px]"><Trash2 className="h-3.5 w-3.5" /></button>}
                      </div>
                    </div>
                  );
                })}
              </div>

              {editingFeature && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                  <form onSubmit={async (e) => { e.preventDefault(); await apiFetch(`/admin/features/${editingFeature.id}`, { auth: "admin", method: "PUT", body: JSON.stringify({ what_it_does: editingFeature.what_it_does, scientific_purpose: editingFeature.scientific_purpose, input_requirements: editingFeature.input_requirements, output_description: editingFeature.output_description, research_use_case: editingFeature.research_use_case }) }); await refreshFeatures(); setEditingFeature(null); flash("Briefing saved."); loadTab("features"); }} className="sx-card-3d w-full max-w-xl p-6 space-y-3 max-h-[90vh] overflow-y-auto">
                    <div className="flex items-center justify-between"><h3 className="text-base font-semibold text-white">Edit briefing — {editingFeature.name}</h3><button type="button" onClick={() => setEditingFeature(null)}><X className="h-4 w-4 text-navy-300" /></button></div>
                    <div><label className="sx-label">What it does</label><textarea rows={2} className="sx-input text-xs" value={editingFeature.what_it_does || ""} onChange={(e) => setEditingFeature({ ...editingFeature, what_it_does: e.target.value })} /></div>
                    <div><label className="sx-label">Purpose</label><textarea rows={2} className="sx-input text-xs" value={editingFeature.scientific_purpose || ""} onChange={(e) => setEditingFeature({ ...editingFeature, scientific_purpose: e.target.value })} /></div>
                    <div><label className="sx-label">Inputs</label><textarea rows={2} className="sx-input text-xs" value={editingFeature.input_requirements || ""} onChange={(e) => setEditingFeature({ ...editingFeature, input_requirements: e.target.value })} /></div>
                    <div><label className="sx-label">Outputs</label><textarea rows={2} className="sx-input text-xs" value={editingFeature.output_description || ""} onChange={(e) => setEditingFeature({ ...editingFeature, output_description: e.target.value })} /></div>
                    <div><label className="sx-label">Use case</label><textarea rows={2} className="sx-input text-xs" value={editingFeature.research_use_case || ""} onChange={(e) => setEditingFeature({ ...editingFeature, research_use_case: e.target.value })} /></div>
                    <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setEditingFeature(null)} className="sx-btn-navy text-xs">Cancel</button><button type="submit" className="sx-btn-primary text-xs">Save</button></div>
                  </form>
                </div>
              )}

              <form onSubmit={async (e) => { e.preventDefault(); try { await apiFetch("/admin/features", { auth: "admin", method: "POST", body: JSON.stringify(newFeature) }); await refreshFeatures(); flash("Module added."); setNewFeature({ name: "", slug: "", route: "/features/custom", category: "Custom Module", what_it_does: "", scientific_purpose: "", input_requirements: "", output_description: "", research_use_case: "" }); loadTab("features"); } catch (ex: any) { flash("", ex.message); } }} className="space-y-3 border-t border-navy-600/30 pt-5">
                <h2 className="text-sm font-medium text-white">Add a custom module</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input required className="sx-input text-xs" placeholder="Name" value={newFeature.name} onChange={(e) => setNewFeature({ ...newFeature, name: e.target.value })} />
                  <input required className="sx-input text-xs" placeholder="slug-id" value={newFeature.slug} onChange={(e) => setNewFeature({ ...newFeature, slug: e.target.value })} />
                  <input required className="sx-input text-xs" placeholder="/dashboard" value={newFeature.route} onChange={(e) => setNewFeature({ ...newFeature, route: e.target.value })} />
                </div>
                <textarea className="sx-input text-xs" placeholder="Short description" value={newFeature.what_it_does} onChange={(e) => setNewFeature({ ...newFeature, what_it_does: e.target.value })} />
                <button type="submit" className="sx-btn-primary text-xs"><Plus className="h-3.5 w-3.5" /> Add module</button>
              </form>
            </div>
          )}

          {/* ANNOUNCEMENTS */}
          {tab === "messages" && (
            <div className="space-y-6 max-w-3xl">
              <div><h1 className="text-2xl font-semibold tracking-tight text-white">Announcements</h1><p className="mt-1 text-sm text-navy-300">Post maintenance notices or updates directly on every researcher&apos;s home screen.</p></div>
              <form onSubmit={async (e) => { e.preventDefault(); await apiFetch("/admin/messages", { auth: "admin", method: "POST", body: JSON.stringify(newMsg) }); flash("Announcement posted."); setNewMsg({ title: "", content: "", message_type: "announcement", is_active: true }); loadTab("messages"); }} className="space-y-3 border-t border-navy-600/30 pt-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input required className="sx-input text-sm" placeholder="Headline" value={newMsg.title} onChange={(e) => setNewMsg({ ...newMsg, title: e.target.value })} />
                  <select className="sx-input text-sm" value={newMsg.message_type} onChange={(e) => setNewMsg({ ...newMsg, message_type: e.target.value })}><option value="announcement">Announcement</option><option value="maintenance">Maintenance</option><option value="subscription">Billing notice</option><option value="info">Info</option></select>
                </div>
                <textarea required rows={3} className="sx-input text-sm" placeholder="Write a short note..." value={newMsg.content} onChange={(e) => setNewMsg({ ...newMsg, content: e.target.value })} />
                <button type="submit" className="sx-btn-primary text-xs">Post announcement</button>
              </form>
              <div className="divide-y divide-navy-700/40 border-t border-navy-600/30">
                {messages.map((m) => (
                  <div key={m.id} className="flex items-start justify-between gap-4 py-3.5">
                    <div><div className="text-sm font-medium text-white">{m.title} <span className="ml-2 text-[11px] font-normal text-navy-400">{m.message_type}</span></div><p className="text-xs text-navy-300 mt-0.5">{m.content}</p></div>
                    <button onClick={async () => { await apiFetch(`/admin/messages/${m.id}`, { auth: "admin", method: "DELETE" }); loadTab("messages"); }} className="text-rose-400 hover:text-rose-300 p-1"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* PLANS & BILLING */}
          {tab === "subscriptions" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><h1 className="text-2xl font-semibold tracking-tight text-white">Plans &amp; billing</h1><p className="mt-1 text-sm text-navy-300">Turn subscription checks on or off and set INR prices.</p></div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={async () => { const next = !metrics?.subscription_enabled; await apiFetch("/admin/subscriptions/toggle", { auth: "admin", method: "PUT", body: JSON.stringify({ enabled: next }) }); flash(`Subscription gate turned ${next ? "ON" : "OFF"}.`); loadTab("subscriptions"); }} className={`${metrics?.subscription_enabled ? "sx-btn-danger" : "sx-btn-primary"} text-xs py-1.5`}>
                    {metrics?.subscription_enabled ? "Gate: Paid (switch to Free)" : "Gate: Free (switch to Paid)"}
                  </button>
                  <button onClick={() => downloadBlob("/admin/subscriptions/records/csv", "subscription-records.csv", { auth: "admin" })} className="sx-btn-navy text-xs py-1.5"><FileSpreadsheet className="h-3.5 w-3.5" /> CSV</button>
                  <button onClick={() => downloadBlob("/admin/subscriptions/records/pdf", "subscription-records.pdf", { auth: "admin" })} className="sx-btn-navy text-xs py-1.5"><Download className="h-3.5 w-3.5" /> PDF</button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 border-t border-navy-600/30 pt-5">
                {plans.map((p) => (
                  <div key={p.id} className="sx-card p-4 space-y-2.5">
                    <div className="text-xs font-medium text-navy-200">{p.name}</div>
                    <div className="font-mono text-xl font-semibold text-white">{formatINR(p.amount_inr)}</div>
                    <div className="flex gap-2">
                      <input type="number" min={1} defaultValue={p.amount_inr} id={`plan-${p.id}`} className="sx-input py-1 text-xs font-mono" />
                      <button onClick={async () => { const el = document.getElementById(`plan-${p.id}`) as HTMLInputElement; const val = Number(el?.value); if (!val || val <= 0) return; await apiFetch(`/admin/subscriptions/plans/${p.id}`, { auth: "admin", method: "PUT", body: JSON.stringify({ amount_inr: val }) }); flash(`Updated ${p.name}.`); loadTab("subscriptions"); }} className="sx-btn-primary px-3 py-1 text-xs">Save</button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="space-y-3">
                <div className="flex items-center justify-between"><h2 className="text-sm font-medium text-white">Records</h2><select className="sx-input w-36 py-1 text-xs" value={subFilter} onChange={(e) => setSubFilter(e.target.value)}><option value="">All</option><option value="active">Active</option><option value="expired">Expired</option></select></div>
                <table className="sx-table">
                  <thead><tr><th>Person</th><th>Plan</th><th>Amount</th><th>Start</th><th>End</th><th>Status</th></tr></thead>
                  <tbody>
                    {subRecords.map((s) => (
                      <tr key={s.id}><td>{s.user_name}<div className="text-navy-400">{s.user_email}</div></td><td>{s.plan_name}</td><td className="font-mono">{s.formatted_inr}</td><td className="font-mono text-[11px]">{formatDateTime(s.starts_at)}</td><td className="font-mono text-[11px]">{formatDateTime(s.ends_at)}</td><td className="capitalize">{s.status}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PAYMENTS & QR */}
          {tab === "payments" && (
            <div className="space-y-6">
              <div><h1 className="text-2xl font-semibold tracking-tight text-white">Payments &amp; QR</h1><p className="mt-1 text-sm text-navy-300">Verify UTR references before plans activate, and manage your active UPI/QR details.</p></div>
              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead><tr><th>Person</th><th>Plan</th><th>UTR</th><th>Status</th><th className="text-right">Action</th></tr></thead>
                  <tbody>
                    {payments.length === 0 ? <tr><td colSpan={5} className="py-6 text-center text-navy-400">No payment submissions yet.</td></tr> : payments.map((p) => (
                      <tr key={p.id}>
                        <td>{p.user_name}<div className="text-navy-400">{p.user_email}</div></td>
                        <td>{p.plan_name} · <span className="font-mono">{p.formatted_inr}</span></td>
                        <td className="font-mono">{p.transaction_reference}</td>
                        <td className="capitalize">{p.verification_status}</td>
                        <td className="text-right">
                          {p.verification_status === "pending" && (
                            <div className="inline-flex gap-1.5">
                              <button onClick={async () => { await apiFetch(`/admin/payments/${p.id}/review`, { auth: "admin", method: "POST", body: JSON.stringify({ action: "approve", admin_remarks: "Verified" }) }); flash("Approved & activated."); loadTab("payments"); }} className="sx-btn-primary px-2.5 py-1 text-[11px]"><CheckCircle2 className="h-3 w-3" /> Approve</button>
                              <button onClick={async () => { await apiFetch(`/admin/payments/${p.id}/review`, { auth: "admin", method: "POST", body: JSON.stringify({ action: "reject", admin_remarks: "Could not verify" }) }); flash("Rejected."); loadTab("payments"); }} className="sx-btn-danger px-2.5 py-1 text-[11px]"><XCircle className="h-3 w-3" /> Reject</button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 pt-2 border-t border-navy-600/30">
                <form onSubmit={async (e) => { e.preventDefault(); await apiFetch("/admin/payment-methods", { auth: "admin", method: "POST", body: JSON.stringify(newPm) }); flash("Saved payment method."); setNewPm({ method_type: "upi", label: "", upi_id: "", upi_number: "", account_holder: "", bank_name: "", account_number: "", ifsc_code: "", notes: "", activate_now: true }); loadTab("payments"); }} className="space-y-3">
                  <h2 className="text-sm font-medium text-white">Add payment method</h2>
                  <div className="grid grid-cols-2 gap-2.5">
                    <select className="sx-input text-xs" value={newPm.method_type} onChange={(e) => setNewPm({ ...newPm, method_type: e.target.value })}><option value="upi">UPI</option><option value="qr">QR Code</option><option value="barcode">Barcode</option><option value="bank">Bank Transfer</option></select>
                    <input required className="sx-input text-xs" placeholder="Label" value={newPm.label} onChange={(e) => setNewPm({ ...newPm, label: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="UPI ID" value={newPm.upi_id} onChange={(e) => setNewPm({ ...newPm, upi_id: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="Account holder" value={newPm.account_holder} onChange={(e) => setNewPm({ ...newPm, account_holder: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="Bank name" value={newPm.bank_name} onChange={(e) => setNewPm({ ...newPm, bank_name: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="Account number" value={newPm.account_number} onChange={(e) => setNewPm({ ...newPm, account_number: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="IFSC" value={newPm.ifsc_code} onChange={(e) => setNewPm({ ...newPm, ifsc_code: e.target.value })} />
                    <input className="sx-input text-xs" placeholder="UPI number" value={newPm.upi_number} onChange={(e) => setNewPm({ ...newPm, upi_number: e.target.value })} />
                  </div>
                  <textarea className="sx-input text-xs" placeholder="Instructions..." value={newPm.notes} onChange={(e) => setNewPm({ ...newPm, notes: e.target.value })} />
                  <button type="submit" className="sx-btn-primary text-xs">Save &amp; activate</button>
                </form>
                <div className="space-y-3">
                  {pmList.map((pm) => (
                    <div key={pm.id} className={`sx-card p-4 space-y-2 ${pm.is_active ? "border-emerald-500/40" : ""}`}>
                      <div className="flex items-center justify-between"><div className="text-sm font-medium text-white">{pm.label}</div>{pm.is_active ? <span className="text-[11px] text-emerald-300">Active</span> : <button onClick={async () => { await apiFetch(`/admin/payment-methods/${pm.id}/activate`, { auth: "admin", method: "POST" }); loadTab("payments"); }} className="sx-btn-navy px-2 py-1 text-[10px]">Set active</button>}</div>
                      <div className="font-mono text-xs text-navy-300">{pm.upi_id} {pm.account_holder && `· ${pm.account_holder}`}</div>
                      {pm.image_url && <img src={`${BACKEND_ORIGIN}${pm.image_url}`} alt="QR" className="h-24 rounded bg-white p-1" />}
                      <label className="sx-btn-navy cursor-pointer text-[11px] inline-flex py-1"><Upload className="h-3 w-3" /> Upload QR / barcode<input type="file" accept="image/*" className="hidden" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const fd = new FormData(); fd.append("file", file); await apiFetch(`/admin/payment-methods/${pm.id}/upload-image`, { auth: "admin", method: "POST", body: fd }); flash("Image uploaded."); loadTab("payments"); }} /></label>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* HSP DATA */}
          {tab === "databases" && (
            <div className="space-y-6">
              <div><h1 className="text-2xl font-semibold tracking-tight text-white">HSP data</h1><p className="mt-1 text-sm text-navy-300">{polymers.length} polymers and {solvents.length} solvents powering DrugXpert.</p></div>
              <form onSubmit={async (e) => { e.preventDefault(); try { await apiFetch("/drugxpert/admin/solvents", { auth: "admin", method: "POST", body: JSON.stringify(newSolvent) }); flash(`Added ${newSolvent.name}.`); loadTab("databases"); } catch (ex: any) { flash("", ex.message); } }} className="space-y-3 border-t border-navy-600/30 pt-5">
                <h2 className="text-sm font-medium text-white">Add a solvent</h2>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <input required className="sx-input text-xs" placeholder="Name" value={newSolvent.name} onChange={(e) => setNewSolvent({ ...newSolvent, name: e.target.value })} />
                  <input required className="sx-input text-xs" placeholder="CAS" value={newSolvent.identifier} onChange={(e) => setNewSolvent({ ...newSolvent, identifier: e.target.value })} />
                  <input required type="number" step="0.1" className="sx-input text-xs font-mono" placeholder="δD" value={newSolvent.delta_d} onChange={(e) => setNewSolvent({ ...newSolvent, delta_d: Number(e.target.value) })} />
                  <input required type="number" step="0.1" className="sx-input text-xs font-mono" placeholder="δP" value={newSolvent.delta_p} onChange={(e) => setNewSolvent({ ...newSolvent, delta_p: Number(e.target.value) })} />
                  <input required type="number" step="0.1" className="sx-input text-xs font-mono" placeholder="δH" value={newSolvent.delta_h} onChange={(e) => setNewSolvent({ ...newSolvent, delta_h: Number(e.target.value) })} />
                  <input className="sx-input text-xs" placeholder="Class" value={newSolvent.chemical_class} onChange={(e) => setNewSolvent({ ...newSolvent, chemical_class: e.target.value })} />
                  <input required className="sx-input text-xs col-span-2" placeholder="Reference" value={newSolvent.reference_source} onChange={(e) => setNewSolvent({ ...newSolvent, reference_source: e.target.value })} />
                </div>
                <button type="submit" className="sx-btn-primary text-xs"><Plus className="h-3.5 w-3.5" /> Add solvent</button>
              </form>
              <div className="overflow-x-auto border-t border-navy-600/30">
                <table className="sx-table">
                  <thead><tr><th>Name</th><th>CAS</th><th>δD</th><th>δP</th><th>δH</th><th>Source</th><th></th></tr></thead>
                  <tbody>
                    {solvents.map((s) => (
                      <tr key={s.id}><td className="text-white font-medium">{s.name}</td><td className="font-mono text-navy-300">{s.identifier}</td><td className="font-mono">{s.delta_d}</td><td className="font-mono">{s.delta_p}</td><td className="font-mono">{s.delta_h}</td><td className="text-navy-300">{s.reference_source}</td><td><button onClick={async () => { await apiFetch(`/drugxpert/admin/solvents/${s.id}`, { auth: "admin", method: "DELETE" }); loadTab("databases"); }} className="text-rose-400 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* DEVELOPERS */}
          {tab === "developers" && (
            <div className="space-y-6 max-w-3xl">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-white">Developers</h1>
                <p className="mt-1 text-sm text-navy-300">Add, edit, delete profiles and upload portraits shown on the About the Developers page.</p>
              </div>
              <div className="grid grid-cols-1 gap-4">
                {developers.map((d) => (
                  <div key={d.id} className="sx-card p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-4">
                        {d.photo_url ? (
                          <img src={`${BACKEND_ORIGIN}${d.photo_url}`} alt={d.name} className="h-16 w-16 rounded-xl object-contain bg-slate-100 p-0.5 border border-cyan-400/30" />
                        ) : (
                          <span className="flex h-16 w-16 items-center justify-center rounded-xl bg-navy-800 text-lg font-semibold text-blue-200">{initials(d.name)}</span>
                        )}
                        <div>
                          <div className="font-semibold text-white text-lg">{d.name}</div>
                          <div className="text-xs text-cyan-300">{d.role_title} · {d.software_developed}</div>
                          <div className="text-[11px] text-navy-400">{d.organization || ""}{d.email ? ` · ${d.email}` : ""}</div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => setEditingDev({ ...d })} className="sx-btn-navy text-xs py-1.5 px-2.5"><Edit3 className="h-3.5 w-3.5" /> Edit</button>
                        <label className="sx-btn-navy cursor-pointer text-xs inline-flex py-1.5 px-2.5"><Upload className="h-3.5 w-3.5" /> Photo<input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append("file", f); await apiFetch(`/admin/developers/${d.id}/photo`, { auth: "admin", method: "POST", body: fd }); flash("Photo updated."); loadTab("developers"); }} /></label>
                        <button type="button" onClick={async () => { await apiFetch(`/admin/developers/${d.id}`, { auth: "admin", method: "DELETE" }); flash("Developer removed."); loadTab("developers"); }} className="sx-btn-danger text-xs py-1.5 px-2.5"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                    <p className="text-xs text-navy-200 leading-relaxed whitespace-pre-wrap">{d.bio}</p>
                  </div>
                ))}
              </div>

              {editingDev && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiFetch(`/admin/developers/${editingDev.id}`, {
                          auth: "admin",
                          method: "PUT",
                          body: JSON.stringify({
                            name: editingDev.name,
                            role_title: editingDev.role_title,
                            software_developed: editingDev.software_developed,
                            organization: editingDev.organization || null,
                            email: editingDev.email || null,
                            bio: editingDev.bio || "",
                          }),
                        });
                        setEditingDev(null);
                        flash("Developer profile updated.");
                        loadTab("developers");
                      } catch (ex: any) { flash("", ex.message); }
                    }}
                    className="sx-card-3d w-full max-w-xl p-6 space-y-3"
                  >
                    <div className="flex items-center justify-between"><h3 className="text-base font-semibold text-white">Edit developer profile</h3><button type="button" onClick={() => setEditingDev(null)}><X className="h-4 w-4 text-navy-300" /></button></div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div><label className="sx-label">Name</label><input required className="sx-input text-xs" value={editingDev.name || ""} onChange={(e) => setEditingDev({ ...editingDev, name: e.target.value })} /></div>
                      <div><label className="sx-label">Role title</label><input required className="sx-input text-xs" value={editingDev.role_title || ""} onChange={(e) => setEditingDev({ ...editingDev, role_title: e.target.value })} /></div>
                      <div><label className="sx-label">Software developed</label><input className="sx-input text-xs" value={editingDev.software_developed || ""} onChange={(e) => setEditingDev({ ...editingDev, software_developed: e.target.value })} /></div>
                      <div><label className="sx-label">Organization</label><input className="sx-input text-xs" value={editingDev.organization || ""} onChange={(e) => setEditingDev({ ...editingDev, organization: e.target.value })} /></div>
                      <div className="sm:col-span-2"><label className="sx-label">Email (optional)</label><input className="sx-input text-xs" value={editingDev.email || ""} onChange={(e) => setEditingDev({ ...editingDev, email: e.target.value })} /></div>
                      <div className="sm:col-span-2"><label className="sx-label">Bio</label><textarea rows={4} className="sx-input text-xs" value={editingDev.bio || ""} onChange={(e) => setEditingDev({ ...editingDev, bio: e.target.value })} /></div>
                    </div>
                    <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setEditingDev(null)} className="sx-btn-navy text-xs">Cancel</button><button type="submit" className="sx-btn-primary text-xs">Save changes</button></div>
                  </form>
                </div>
              )}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch("/admin/developers", {
                      auth: "admin",
                      method: "POST",
                      body: JSON.stringify({
                        name: newDev.name,
                        role_title: newDev.role_title,
                        software_developed: newDev.software_developed || "ScienceXpert.AI",
                        organization: newDev.organization || null,
                        email: newDev.email || null,
                        bio: newDev.bio || "",
                      }),
                    });
                    setNewDev({ name: "", role_title: "", software_developed: "ScienceXpert.AI", organization: "", email: "", bio: "" });
                    flash("Developer profile added.");
                    loadTab("developers");
                  } catch (ex: any) { flash("", ex.message); }
                }}
                className="space-y-3 border-t border-navy-600/30 pt-5"
              >
                <h2 className="text-sm font-medium text-white">Add a new developer / guide</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input required className="sx-input text-xs" placeholder="Full Name" value={newDev.name} onChange={(e) => setNewDev({ ...newDev, name: e.target.value })} />
                  <input required className="sx-input text-xs" placeholder="Role Title (e.g. Project Guide)" value={newDev.role_title} onChange={(e) => setNewDev({ ...newDev, role_title: e.target.value })} />
                  <input className="sx-input text-xs" placeholder="Organization" value={newDev.organization} onChange={(e) => setNewDev({ ...newDev, organization: e.target.value })} />
                  <input className="sx-input text-xs" placeholder="Email (optional)" value={newDev.email} onChange={(e) => setNewDev({ ...newDev, email: e.target.value })} />
                </div>
                <textarea rows={3} className="sx-input text-xs" placeholder="Short biography" value={newDev.bio} onChange={(e) => setNewDev({ ...newDev, bio: e.target.value })} />
                <button type="submit" className="sx-btn-primary text-xs"><Plus className="h-3.5 w-3.5" /> Add developer profile</button>
              </form>
            </div>
          )}

          {/* SUPPORT INBOX */}
          {tab === "helpdesk" && (
            <div className="space-y-5">
              <div><h1 className="text-2xl font-semibold tracking-tight text-white">Support inbox</h1><p className="mt-1 text-sm text-navy-300">{helpdesk.length} submitted queries.</p></div>
              <div className="divide-y divide-navy-700/40 border-t border-navy-600/30">
                {helpdesk.length === 0 ? <p className="py-8 text-sm text-navy-400">No support queries yet.</p> : helpdesk.map((q) => (
                  <div key={q.id} className="py-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between"><div className="text-sm font-medium text-white">{q.subject}</div><span className="capitalize text-navy-300">{q.status}</span></div>
                    <div className="text-navy-400">{q.name} ({q.email}) · {q.query_category} · {formatDateTime(q.created_at)}</div>
                    <p className="text-navy-100">{q.message}</p>
                    <div className="flex gap-2 pt-1"><input id={`hd-${q.id}`} className="sx-input py-1.5 text-xs" defaultValue={q.admin_response || ""} placeholder="Write a reply..." /><button onClick={async () => { const val = (document.getElementById(`hd-${q.id}`) as HTMLInputElement).value; await apiFetch(`/admin/help-desk/${q.id}`, { auth: "admin", method: "PUT", body: JSON.stringify({ status: "resolved", admin_response: val }) }); flash(`Query #${q.id} resolved.`); loadTab("helpdesk"); }} className="sx-btn-primary px-3 py-1.5 text-xs shrink-0">Resolve</button></div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* REVIEWS */}
          {tab === "reviews" && (
            <div className="space-y-5">
              <div><h1 className="text-2xl font-semibold tracking-tight text-white">Reviews &amp; feedback</h1><p className="mt-1 text-sm text-navy-300">{reviews.length} submissions.</p></div>
              <div className="divide-y divide-navy-700/40 border-t border-navy-600/30">
                {reviews.length === 0 ? <p className="py-8 text-sm text-navy-400">No reviews yet.</p> : reviews.map((r) => (
                  <div key={r.id} className="flex items-start justify-between gap-4 py-4 text-xs">
                    <div><div className="text-sm font-medium text-white">{r.review_title || r.feedback_type} <span className="text-amber-300 font-normal ml-1">{r.rating}/5</span></div><div className="text-navy-400">{r.name} ({r.email}) · {formatDateTime(r.created_at)}</div><p className="mt-1 text-navy-100">{r.comment}</p></div>
                    <button onClick={async () => { await apiFetch(`/admin/reviews/${r.id}`, { auth: "admin", method: "DELETE" }); loadTab("reviews"); }} className="text-rose-400 hover:text-rose-300 p-1"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
