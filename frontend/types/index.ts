export interface UserSubscriptionInfo {
  status: "active" | "expired" | "none" | string;
  plan_name: string | null;
  plan_code: string | null;
  starts_at: string | null;
  ends_at: string | null;
  message: string | null;
}

export interface UserInfo {
  id: number;
  full_name: string;
  email: string;
  institution: string;
  is_email_verified: boolean;
  is_blocked: boolean;
  role: string;
  created_at: string | null;
  last_login_at: string | null;
  pending_email: string | null;
  profile: {
    department: string | null;
    designation: string | null;
    bio: string | null;
    phone: string | null;
  };
  subscription: UserSubscriptionInfo;
}

export interface AdminInfo {
  id: number;
  full_name: string;
  email: string;
  role: "admin";
  admin_role?: "super_admin" | "operations_admin" | "finance_admin" | "content_admin" | "support_admin" | string;
}

export interface FeatureBriefing {
  what_it_does: string;
  scientific_purpose: string;
  input_requirements: string;
  output_description: string;
  research_use_case: string;
}

export interface FeatureItem {
  id: number;
  slug: string;
  name: string;
  display_order: number;
  route: string;
  icon: string;
  is_enabled: boolean;
  is_core: boolean;
  is_protected: boolean;
  daily_limit?: number | null;
  category: string;
  briefing: FeatureBriefing;
}

export interface Polymer {
  id: number;
  name: string;
  identifier: string;
  delta_d: number;
  delta_p: number;
  delta_h: number;
  ro: number | null;
  category: string | null;
  reference_source: string;
}

export interface Solvent {
  id: number;
  name: string;
  identifier: string;
  delta_d: number;
  delta_p: number;
  delta_h: number;
  molar_volume: number | null;
  boiling_point_c: number | null;
  chemical_class: string | null;
  reference_source: string;
}
