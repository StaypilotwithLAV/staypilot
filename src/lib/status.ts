export type Tone = 'teal' | 'navy' | 'green' | 'amber' | 'rose' | 'slate' | 'violet';

export const PROPERTY_TYPES: Record<string, string> = {
  apartment: 'Apartment',
  house: 'House',
  villa: 'Villa',
  chalet: 'Chalet',
  studio: 'Studio',
  loft: 'Loft',
};

export const PROPERTY_STATUS: Record<string, string> = {
  active: 'Active',
  setup: 'Setup',
  inactive: 'Inactive',
};

export const BOOKING_STATUS: Record<string, string> = {
  confirmed: 'Confirmed',
  pending: 'Pending',
  checked_in: 'Checked in',
  checked_out: 'Checked out',
  cancelled: 'Cancelled',
};

export const BOOKING_SOURCES: Record<string, string> = {
  direct: 'Direct',
  airbnb: 'Airbnb',
  booking_com: 'Booking.com',
  vrbo: 'Vrbo',
  other: 'Other',
};

export const CLEANING_TYPES: Record<string, string> = {
  turnover: 'Turnover',
  deep_clean: 'Deep clean',
  mid_stay: 'Mid-stay',
  inspection: 'Inspection',
};

export const CLEANING_STATUS: Record<string, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
};

export const CLEAN_READINESS: Record<string, string> = {
  not_ready: 'Not ready',
  awaiting_inspection: 'Awaiting inspection',
  guest_ready: 'Guest ready',
};

export const INSPECTION_STATUS: Record<string, string> = {
  pending: 'Pending',
  passed: 'Passed',
  failed: 'Failed',
};

export const MAINTENANCE_CATEGORIES: Record<string, string> = {
  plumbing: 'Plumbing',
  electrical: 'Electrical',
  hvac: 'HVAC',
  appliance: 'Appliance',
  structural: 'Structural',
  other: 'Other',
};

export const PRIORITIES: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const MAINTENANCE_STATUS: Record<string, string> = {
  open: 'Open',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  resolved: 'Resolved',
};

export const INVENTORY_CATEGORIES: Record<string, string> = {
  linens: 'Linens',
  toiletries: 'Toiletries',
  kitchen: 'Kitchen',
  cleaning: 'Cleaning',
  safety: 'Safety',
  electronics: 'Electronics',
  other: 'Other',
};

export const TONE_CLASSES: Record<Tone, string> = {
  teal: 'bg-teal-50 text-teal-700 ring-teal-600/15',
  navy: 'bg-navy-50 text-navy-700 ring-navy-600/15',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  rose: 'bg-rose-50 text-rose-700 ring-rose-600/15',
  slate: 'bg-slate-100 text-slate-600 ring-slate-500/15',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/15',
};

export const DOT_CLASSES: Record<Tone, string> = {
  teal: 'bg-teal-500',
  navy: 'bg-navy-600',
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  slate: 'bg-slate-400',
  violet: 'bg-violet-500',
};

export const propertyStatusTone = (s: string): Tone =>
  s === 'active' ? 'green' : s === 'setup' ? 'amber' : 'slate';

export const bookingStatusTone = (s: string): Tone =>
  s === 'confirmed' ? 'teal'
    : s === 'pending' ? 'amber'
      : s === 'checked_in' ? 'green'
        : s === 'checked_out' ? 'slate'
          : 'rose';

export const cleaningStatusTone = (s: string): Tone =>
  s === 'done' ? 'green' : s === 'in_progress' ? 'teal' : s === 'blocked' ? 'rose' : 'slate';

export const readinessTone = (s: string): Tone =>
  s === 'guest_ready' ? 'green' : s === 'awaiting_inspection' ? 'violet' : 'amber';

export const inspectionTone = (s: string): Tone =>
  s === 'passed' ? 'green' : s === 'failed' ? 'rose' : 'slate';

export const maintenanceStatusTone = (s: string): Tone =>
  s === 'resolved' ? 'green' : s === 'in_progress' ? 'teal' : s === 'scheduled' ? 'violet' : 'amber';

export const priorityTone = (p: string): Tone =>
  p === 'urgent' ? 'rose' : p === 'high' ? 'amber' : p === 'medium' ? 'teal' : 'slate';

export const priorityBar = (p: string): string =>
  p === 'urgent' ? 'bg-rose-500' : p === 'high' ? 'bg-amber-400' : p === 'medium' ? 'bg-teal-400' : 'bg-slate-300';
