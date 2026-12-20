export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "/api/v1";

export const BACKEND_ORIGIN = API_BASE.startsWith("http")
  ? API_BASE.replace(/\/api\/v1\/?$/, "")
  : "";

export function getToken(kind: "user" | "admin" = "user"): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(kind === "admin" ? "sx_admin_token" : "sx_user_token");
}

export function setToken(token: string, kind: "user" | "admin" = "user") {
  if (typeof window === "undefined") return;
  localStorage.setItem(kind === "admin" ? "sx_admin_token" : "sx_user_token", token);
}

export function clearToken(kind: "user" | "admin" = "user") {
  if (typeof window === "undefined") return;
  localStorage.removeItem(kind === "admin" ? "sx_admin_token" : "sx_user_token");
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface FetchOpts extends RequestInit {
  auth?: "user" | "admin" | "none";
}

export async function apiFetch<T = any>(path: string, opts: FetchOpts = {}): Promise<T> {
  const { auth = "user", headers, ...rest } = opts;
  const h: Record<string, string> = {
    ...(headers as Record<string, string>),
  };

  if (!(rest.body instanceof FormData) && !h["Content-Type"]) {
    h["Content-Type"] = "application/json";
  }

  if (auth !== "none") {
    const tok = getToken(auth);
    if (tok) {
      h["Authorization"] = `Bearer ${tok}`;
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: h,
  });

  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data.detail || data.message || msg;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, msg);
  }

  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    return (await res.json()) as T;
  }
  return (await res.blob()) as unknown as T;
}

export async function downloadBlob(
  path: string,
  filename: string,
  opts: FetchOpts = {}
): Promise<void> {
  const { auth = "user", headers, ...rest } = opts;
  const h: Record<string, string> = {
    ...(headers as Record<string, string>),
  };
  if (rest.body && !(rest.body instanceof FormData) && !h["Content-Type"]) {
    h["Content-Type"] = "application/json";
  }
  if (auth !== "none") {
    const tok = getToken(auth);
    if (tok) h["Authorization"] = `Bearer ${tok}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...rest, headers: h });
  if (!res.ok) {
    let msg = `Export failed (${res.status})`;
    try {
      const d = await res.json();
      msg = d.detail || msg;
    } catch {
      // noop
    }
    throw new ApiError(res.status, msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

export function exportSvgElementToPng(svgEl: SVGSVGElement, filename: string) {
  const serializer = new XMLSerializer();
  const source = serializer.serializeToString(svgEl);
  const svgBlob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    const bbox = svgEl.getBoundingClientRect();
    const scale = 2;
    canvas.width = Math.max(800, bbox.width * scale);
    canvas.height = Math.max(500, bbox.height * scale);
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#070e20";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}
