import type { LucideIcon } from 'lucide-react';
import {
  Banknote,
  BarChart3,
  BedDouble,
  Bell,
  Briefcase,
  Calendar,
  CalendarPlus,
  ClipboardList,
  FlaskConical,
  Hourglass,
  Images,
  Inbox,
  LayoutDashboard,
  MessageCircle,
  MessagesSquare,
  Package,
  PawPrint,
  Pill,
  Receipt,
  ShoppingCart,
  Scissors,
  GraduationCap,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Syringe,
  Upload,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import type { Permission } from '@sincvete/shared';
import {
  DASHBOARD_NAV_GROUPS,
  type DashboardNavGroup,
  type DashboardNavGroupId,
} from '@/components/dashboard/dashboard-nav-catalog';

export interface ClinicSidebarNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** null = top-level (Dashboard). */
  groupId: DashboardNavGroupId | null;
  /** Only show when AppShell enables my-settlements nav. */
  requiresMySettlements?: boolean;
  /** Hide unless the session holds this permission (pages still enforce it server-side). */
  requiresPermission?: Permission;
  /** Only show when Academia / Tutoriales is enabled for this deployment. */
  requiresAcademia?: boolean;
}

/** Browse destinations for the clinic sidebar — same module groups as dashboard. */
export const CLINIC_SIDEBAR_NAV_ITEMS: ClinicSidebarNavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, groupId: null },

  { label: 'Sala de espera', href: '/sala-espera', icon: Hourglass, groupId: 'clinical' },
  { label: 'Consultas', href: '/consultas', icon: Stethoscope, groupId: 'clinical' },
  { label: 'Laboratorio', href: '/laboratorio', icon: FlaskConical, groupId: 'clinical' },
  { label: 'Imágenes', href: '/imagenes', icon: Images, groupId: 'clinical' },
  { label: 'Farmacia', href: '/farmacia', icon: Pill, groupId: 'clinical' },
  {
    label: 'SENASA',
    href: '/farmacia/senasa',
    icon: ShieldCheck,
    groupId: 'clinical',
    requiresPermission: 'clinical:read',
  },
  { label: 'IA clínica', href: '/ia-clinica', icon: Sparkles, groupId: 'clinical' },

  { label: 'Tutores', href: '/tutores', icon: Users, groupId: 'patients' },
  { label: 'Pacientes', href: '/pacientes', icon: PawPrint, groupId: 'patients' },
  {
    label: 'Historias clínicas',
    href: '/historia-clinica',
    icon: ClipboardList,
    groupId: 'patients',
    requiresPermission: 'clinical:read',
  },

  { label: 'Agenda', href: '/agenda', icon: Calendar, groupId: 'agenda' },
  { label: 'Turnos', href: '/agenda/turnos', icon: CalendarPlus, groupId: 'agenda' },
  { label: 'Vacunación', href: '/vacunacion', icon: Syringe, groupId: 'agenda' },
  { label: 'Cirugías', href: '/cirugias', icon: Scissors, groupId: 'agenda' },
  { label: 'Recordatorios', href: '/recordatorios', icon: Bell, groupId: 'agenda' },

  { label: 'Internación', href: '/internacion', icon: BedDouble, groupId: 'hospitalization' },

  { label: 'Inventario', href: '/inventario', icon: Package, groupId: 'management' },
  { label: 'Compras', href: '/compras', icon: ShoppingCart, groupId: 'management' },
  { label: 'Facturación', href: '/facturacion', icon: Receipt, groupId: 'management' },
  { label: 'Caja', href: '/caja', icon: Banknote, groupId: 'management' },

  { label: 'Profesionales', href: '/profesionales', icon: Briefcase, groupId: 'professionals' },
  {
    label: 'Interconsultas',
    href: '/interconsultas',
    icon: MessagesSquare,
    groupId: 'professionals',
  },
  { label: 'Liquidaciones', href: '/liquidaciones', icon: Wallet, groupId: 'professionals' },
  {
    label: 'Mis liquidaciones',
    href: '/liquidaciones/mis-liquidaciones',
    icon: Wallet,
    groupId: 'professionals',
    requiresMySettlements: true,
  },

  { label: 'Reportes', href: '/reportes', icon: BarChart3, groupId: 'reports' },
  { label: 'Auditoría', href: '/auditoria', icon: ScrollText, groupId: 'reports' },

  { label: 'WhatsApp', href: '/whatsapp', icon: MessageCircle, groupId: 'communication' },
  { label: 'Notificaciones', href: '/notificaciones', icon: Inbox, groupId: 'communication' },

  {
    label: 'Usuarios y permisos',
    href: '/usuarios',
    icon: UserCog,
    groupId: 'users',
    requiresPermission: 'users:manage',
  },

  { label: 'Importar datos', href: '/importar', icon: Upload, groupId: 'settings' },
  {
    label: 'Tutoriales',
    href: '/academia',
    icon: GraduationCap,
    groupId: 'settings',
    requiresAcademia: true,
  },
  { label: 'Configuración', href: '/configuracion', icon: Settings, groupId: 'settings' },
];

export function filterClinicSidebarNavItems(
  items: readonly ClinicSidebarNavItem[],
  opts: {
    entitledHrefs: string[] | null;
    showMySettlementsNav: boolean;
    academiaEnabled?: boolean;
    isEntitled: (href: string) => boolean;
    permissions?: readonly string[];
  }
): ClinicSidebarNavItem[] {
  return items.filter((item) => {
    if (item.requiresMySettlements && !opts.showMySettlementsNav) return false;
    if (item.requiresAcademia && !opts.academiaEnabled) return false;
    if (item.requiresPermission && !opts.permissions?.includes(item.requiresPermission)) {
      return false;
    }
    return opts.isEntitled(item.href);
  });
}

export function groupClinicSidebarNavItems(items: readonly ClinicSidebarNavItem[]): {
  topLevel: ClinicSidebarNavItem[];
  groups: Array<{ group: DashboardNavGroup; items: ClinicSidebarNavItem[] }>;
} {
  const topLevel = items.filter((item) => item.groupId == null);
  const groups = DASHBOARD_NAV_GROUPS.map((group) => ({
    group,
    items: items.filter((item) => item.groupId === group.id),
  })).filter((entry) => entry.items.length > 0);

  return { topLevel, groups };
}

/**
 * Active when this href is the longest catalog match for the pathname.
 * Avoids `/agenda` staying active on `/agenda/turnos`.
 */
export function isSidebarNavItemActive(
  pathname: string,
  href: string,
  catalogHrefs: readonly string[] = CLINIC_SIDEBAR_NAV_ITEMS.map((item) => item.href)
): boolean {
  const matches = catalogHrefs
    .filter((candidate) => pathname === candidate || pathname.startsWith(`${candidate}/`))
    .sort((a, b) => b.length - a.length);
  if (matches.length === 0) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }
  return matches[0] === href;
}

export function findActiveSidebarGroupId(
  pathname: string,
  items: readonly ClinicSidebarNavItem[],
  resolveHubGroupId?: (pathname: string) => DashboardNavGroupId | null
): DashboardNavGroupId | null {
  const fromHub = resolveHubGroupId?.(pathname) ?? null;
  if (fromHub) return fromHub;

  // Prefer longest matching href so /liquidaciones/mis-liquidaciones wins over /liquidaciones.
  const matches = items
    .filter((item) => item.groupId != null && isSidebarNavItemActive(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length);
  return matches[0]?.groupId ?? null;
}

/** Destination for a sidebar group: hub page, or the only child when there is one. */
export function getSidebarGroupDestination(
  groupId: DashboardNavGroupId,
  items: readonly ClinicSidebarNavItem[],
  hubPath: (groupId: DashboardNavGroupId) => string
): string {
  if (items.length === 1) return items[0]!.href;
  return hubPath(groupId);
}
