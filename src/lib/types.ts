export type PropertyType = 'apartment' | 'house' | 'villa' | 'chalet' | 'studio' | 'loft';
export type PropertyStatus = 'active' | 'setup' | 'inactive';
export type BookingStatus = 'confirmed' | 'pending' | 'checked_in' | 'checked_out' | 'cancelled';
export type BookingSource = 'direct' | 'airbnb' | 'booking_com' | 'vrbo' | 'other';
export type CleaningType = 'turnover' | 'deep_clean' | 'mid_stay' | 'inspection';
export type CleaningStatus = 'todo' | 'in_progress' | 'blocked' | 'done';
export type CleanReadiness = 'not_ready' | 'awaiting_inspection' | 'guest_ready';
export type InspectionStatus = 'pending' | 'passed' | 'failed';
export type MaintenanceCategory = 'plumbing' | 'electrical' | 'hvac' | 'appliance' | 'structural' | 'other';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type MaintenanceStatus = 'open' | 'scheduled' | 'in_progress' | 'resolved';
export type InventoryCategory = 'linens' | 'toiletries' | 'kitchen' | 'cleaning' | 'safety' | 'electronics' | 'other';

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface Property {
  id: string;
  name: string;
  code: string;
  type: PropertyType;
  status: PropertyStatus;
  address: string;
  city: string;
  country: string;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;
  nightlyRate: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
  stats?: { upcomingStays: number; openTasks: number };
  readiness?: PropertyReadinessInfo;
}

export interface Booking {
  id: string;
  propertyId: string;
  propertyName: string;
  guestName: string;
  guestEmail: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  source: BookingSource;
  status: BookingStatus;
  totalAmount: number;
  notes: string;
  createdAt: string;
}

export interface CleanPhoto {
  id: string;
  itemId?: string | null;
  caption?: string;
  mime?: string;
  size?: number;
  uploadedBy?: string;
  uploadedAt?: string;
}

export interface CleanChecklistItem {
  id: string;
  zone: string;
  zoneLabel: string;
  area: string;
  title: string;
  instruction: string;
  done: boolean;
  doneAt: string | null;
  doneBy: string | null;
  photos: CleanPhoto[];
}

export interface CleanInspection {
  status: InspectionStatus;
  inspectedBy: string | null;
  inspectedAt: string | null;
  notes: string;
}

export interface CleanZoneProgress {
  id: string;
  label: string;
  total: number;
  done: number;
}

export interface CleanProgress {
  done: number;
  total: number;
  remaining: number;
  pct: number;
  zones: CleanZoneProgress[];
}

export interface CleanSummary {
  readiness: CleanReadiness;
  templateVersion: number;
  checkoutAt: string | null;
  nextCheckInAt: string | null;
  dueAt: string | null;
  dueSource: 'check_in' | 'turnover_hours' | 'scheduled' | null;
  progress: CleanProgress;
  inspection: CleanInspection;
  photoCount: number;
}

export interface CleanState extends CleanSummary {
  checklist: CleanChecklistItem[];
  photos: CleanPhoto[];
}

export interface CleanTeam {
  id: string;
  name: string;
  lead: string;
  members: string[];
}

export interface CleaningTask {
  id: string;
  propertyId: string;
  propertyName: string;
  bookingId: string | null;
  type: CleaningType;
  scheduledFor: string;
  assignee: string;
  teamId?: string | null;
  teamName?: string | null;
  teamMembers?: string[];
  status: CleaningStatus;
  notes: string;
  createdAt: string;
  dueAt?: string;
  overdue?: boolean;
  clean?: CleanSummary;
}

export interface CleaningTaskDetail extends Omit<CleaningTask, 'clean'> {
  clean: CleanState;
}

export interface PropertyReadinessInfo {
  readiness: CleanReadiness;
  atRisk: boolean;
  overdueTurnovers: number;
  openTurnovers: number;
  nextGuest: string | null;
  nextCheckInAt: string | null;
  nextCheckInDate: string | null;
  activeTaskId: string | null;
  activeDueAt: string | null;
  activeProgress: CleanProgress | null;
}

export interface MaintenanceTicket {
  id: string;
  propertyId: string;
  propertyName: string;
  title: string;
  category: MaintenanceCategory;
  priority: Priority;
  status: MaintenanceStatus;
  assignee: string;
  estimatedCost: number;
  reportedAt: string;
  notes: string;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  propertyId: string | null;
  propertyName: string | null;
  name: string;
  category: InventoryCategory;
  quantity: number;
  unit: string;
  parLevel: number;
  unitCost: number;
  supplier: string;
  updatedAt: string;
}

export interface ActivityEntry {
  id: string;
  type: string;
  message: string;
  at: string;
  actor: string;
}

export interface DashboardData {
  stats: {
    properties: number;
    activeProperties: number;
    setupProperties: number;
    upcomingCheckIns: number;
    upcomingCheckOuts: number;
    openCleaning: number;
    overdueCleaning: number;
    awaitingInspection?: number;
    guestReadyProperties?: number;
    awaitingInspectionProperties?: number;
    atRiskProperties?: number;
    openMaintenance: number;
    urgentMaintenance: number;
    revenueThisMonth: number;
    bookingsThisMonth: number;
  };
  checkIns: Booking[];
  checkOuts: Booking[];
  cleaningTasks: CleaningTask[];
  maintenanceAlerts: MaintenanceTicket[];
  activity: ActivityEntry[];
  generatedAt: string;
}

export interface Settings {
  orgName: string;
  contactEmail: string;
  timezone: string;
  currency: string;
  notifications: {
    bookingEmails: boolean;
    cleaningReminders: boolean;
    maintenanceAlerts: boolean;
    weeklyDigest: boolean;
  };
  operations: {
    defaultTurnoverHours: number;
    autoAssignCleaners: boolean;
    autoAssignMaintenance: boolean;
    requireInspection: boolean;
  };
}

export interface StaffMember {
  id: string;
  name: string;
  role: string;
}

export interface ListResponse<T> {
  items: T[];
}
