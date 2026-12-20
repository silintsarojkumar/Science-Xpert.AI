"use client";

import React from "react";
import {
  Atom,
  Beaker,
  BookmarkCheck,
  BookOpen,
  ClipboardList,
  FileSearch,
  FileText,
  FlaskConical,
  GitBranch,
  GraduationCap,
  Library,
  LifeBuoy,
  MessageSquareHeart,
  ShieldAlert,
  Sparkles,
  Users,
} from "lucide-react";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Beaker,
  Atom,
  BookOpen,
  FileText,
  Library,
  GraduationCap,
  GitBranch,
  BookmarkCheck,
  ShieldAlert,
  FileSearch,
  ClipboardList,
  Users,
  LifeBuoy,
  MessageSquareHeart,
  Sparkles,
  FlaskConical,
};

export const FeatureIcon: React.FC<{ name: string; className?: string }> = ({
  name,
  className = "h-4 w-4",
}) => {
  const Icon = ICON_MAP[name] || FlaskConical;
  return <Icon className={className} />;
};
