import { AtSign, Globe, Instagram, Mail, MessageCircle, Phone, Send } from "lucide-react";

import type { StudioContactKind } from "@/lib/partner-studio";

const ICONS: Record<StudioContactKind, React.ComponentType<{ className?: string }>> = {
  telegram: Send,
  vk: AtSign,
  whatsapp: MessageCircle,
  instagram: Instagram,
  phone: Phone,
  email: Mail,
  website: Globe
};

export function StudioContactIcon({ kind, className }: { kind: StudioContactKind; className?: string }) {
  const Icon = ICONS[kind];
  return <Icon className={className} />;
}
