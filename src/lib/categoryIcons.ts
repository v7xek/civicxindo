import { GraduationCap, Sprout, HandHeart, House, HeartPulse, Baby, Hammer, Accessibility, Briefcase, type LucideIcon } from "lucide-react";
import type { Category } from "./types";

export const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  education: GraduationCap,
  agriculture: Sprout,
  pension: HandHeart,
  housing: House,
  health: HeartPulse,
  women: Baby,
  skills: Hammer,
  disability: Accessibility,
  livelihood: Briefcase,
};
